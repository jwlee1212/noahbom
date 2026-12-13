import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CRITERIA as c, LayoutSession, analyzePassage, evaluate, issueFigure, recommend, resizeForMeasure, trySizes,
  type Furniture, type RecommendItem, type Room, type SizeChoice,
} from '../src/index.js';
import { original, room } from './fixtures.js';

const BED: SizeChoice[] = [
  { width: 100, depth: 200, label: '싱글' }, { width: 110, depth: 200, label: '슈퍼싱글' }, { width: 150, depth: 200, label: '퀸' },
];
const DESK: SizeChoice[] = [
  { width: 80, depth: 60, label: '80cm' }, { width: 100, depth: 60, label: '100cm' }, { width: 120, depth: 60, label: '120cm' }, { width: 140, depth: 70, label: '140cm' },
];
const WARDROBE: SizeChoice[] = [
  { width: 80, depth: 60, doorType: 'hinged', label: '여닫이 80' }, { width: 100, depth: 60, doorType: 'hinged', label: '여닫이 100' },
  { width: 120, depth: 60, doorType: 'hinged', label: '여닫이 120' },
];

const items = (): RecommendItem[] => [
  { id: 'bed', kind: 'bed', sizes: BED },
  { id: 'desk', kind: 'desk', sizes: DESK },
  { id: 'wardrobe', kind: 'wardrobe', sizes: WARDROBE },
];

const emptyRoom: Room = {
  width: 320, depth: 400,
  doors: [{ id: 'door', wall: 'bottom', offset: 20, length: 80, hinge: 'start', swing: 'in' }],
  windows: [{ wall: 'top', offset: 100, length: 120 }],
};

describe('추천', () => {
  it('빈방에 세 가구를 놓는 서로 다른 두 안을 찾고, 두 안 모두 불편이 없다', () => {
    const t0 = Date.now();
    const res = recommend({ room: emptyRoom, items: items(), priority: 'bed' });
    const ms = Date.now() - t0;
    expect(res.failure).toBeUndefined();
    expect(res.options).toHaveLength(2);
    expect(res.explored).toBeGreaterThan(100);
    for (const o of res.options) {
      const ev = evaluate(emptyRoom, o.layout);
      expect(ev.issues.filter(i => i.severity === 'conflict')).toEqual([]);
      expect(o.layout.furniture).toHaveLength(3);
      expect(o.highlights[0]).toMatch(/침대/);
    }
    const [a, b] = res.options as [typeof res.options[0], typeof res.options[0]];
    expect(a.score).toBeGreaterThanOrEqual(b.score);
    const differ = ['bed', 'desk', 'wardrobe'].some(id => a.metrics.walls[id] !== b.metrics.walls[id]
      || a.metrics.sizes[id]!.label !== b.metrics.sizes[id]!.label);
    expect(differ).toBe(true);
    expect(res.reasons.length).toBeGreaterThan(0);
    expect(res.reasons[0]!.text).toMatch(/^[AB]안은 /);
    expect(ms).toBeLessThan(15000);
  });

  it('여유 있는 통로를 고르면 넓은 방에서도 가구를 키우기보다 빈 바닥을 넓힌다', () => {
    const wide: Room = { ...emptyRoom, depth: 300 };
    const pass = recommend({ room: wide, items: items(), priority: 'passage' });
    const bed = recommend({ room: wide, items: items(), priority: 'bed' });
    const area = (o: typeof pass.options[number]) => o.metrics.freeFloor.w * o.metrics.freeFloor.h;
    expect(pass.options[0]!.metrics.sizes.bed!.width).toBeLessThan(bed.options[0]!.metrics.sizes.bed!.width);
    expect(area(pass.options[0]!)).toBeGreaterThan(area(bed.options[0]!));
    // 둘 다 100cm를 넘는 통로 폭은 이유 문장으로 비교하지 않는다.
    for (const r of [...pass.reasons, ...bed.reasons]) expect(r.text).not.toMatch(/100cm 넘게 · 100cm 넘게/);
  });

  it('B안은 옷장 규격만 다른 안보다 벽이나 침대·책상이 다른 안을 고른다', () => {
    const wide: Room = { ...emptyRoom, depth: 300 };
    const res = recommend({ room: wide, items: items(), priority: 'bed' });
    const [a, b] = res.options as [typeof res.options[0], typeof res.options[0]];
    const meaningful = ['bed', 'desk', 'wardrobe'].some(id => a!.metrics.walls[id] !== b!.metrics.walls[id])
      || ['bed', 'desk'].some(id => a!.metrics.sizes[id]!.label !== b!.metrics.sizes[id]!.label);
    expect(meaningful).toBe(true);
  });

  it('우선순위를 따른다: 넓은 침대를 고르면 침대가 통로 우선보다 작지 않다', () => {
    const bedFirst = recommend({ room: emptyRoom, items: items(), priority: 'bed' }).options[0]!;
    const passFirst = recommend({ room: emptyRoom, items: items(), priority: 'passage' }).options[0]!;
    expect(bedFirst.metrics.sizes.bed!.width).toBeGreaterThanOrEqual(passFirst.metrics.sizes.bed!.width);
    expect(passFirst.metrics.passage ?? 0).toBeGreaterThanOrEqual(bedFirst.metrics.passage ?? 0);
  });

  it('가진 가구는 크기를 바꾸지 않는다', () => {
    const res = recommend({
      room: emptyRoom, priority: 'bed',
      items: [{ id: 'bed', kind: 'bed', owned: true, sizes: [{ width: 110, depth: 200, label: '슈퍼싱글' }] }, { id: 'desk', kind: 'desk', sizes: DESK }],
    });
    for (const o of res.options) {
      const bed = o.layout.furniture.find(f => f.id === 'bed')!;
      expect([bed.width, bed.depth]).toEqual([110, 200]);
      expect(bed.owned).toBe(true);
    }
  });

  it('너무 작은 방이면 이유를 말한다', () => {
    const tiny: Room = { width: 180, depth: 180, doors: [{ id: 'door', wall: 'bottom', offset: 0, length: 80, hinge: 'start', swing: 'in' }] };
    const res = recommend({ room: tiny, items: items(), priority: 'bed' });
    expect(res.options).toHaveLength(0);
    expect(res.failure).toMatch(/들어가지 않아요|놓을 수 있는 벽이 없어요|길이 막혀요/);
  });

  it('다른 배치도 보기: 잠근 가구는 그대로 두고, 지금과 다른 자리를 낸다', () => {
    const locked = original.furniture.filter(f => f.id !== 'desk').map(f => ({ ...f, locked: true }));
    const desk = original.furniture.find(f => f.id === 'desk')!;
    const res = recommend({
      room, fixed: locked, priority: 'desk', avoid: original,
      items: [{ id: 'desk', kind: 'desk', owned: true, sizes: [{ width: desk.width, depth: desk.depth }] }],
    });
    expect(res.options.length).toBeGreaterThan(0);
    for (const o of res.options) {
      for (const f of locked) expect(o.layout.furniture.find(x => x.id === f.id)).toMatchObject({ x: f.x, y: f.y, rotation: f.rotation });
      const d = o.layout.furniture.find(x => x.id === 'desk')!;
      expect(d.x === desk.x && d.y === desk.y && d.rotation === desk.rotation).toBe(false);
      // 새로 생긴 불편이 없다(원래 있던 불편은 남을 수 있음)
      const before = new Set(evaluate(room, original).issues.map(i => i.key));
      const fresh = evaluate(room, o.layout).issues.filter(i => i.severity === 'conflict' && !before.has(i.key));
      expect(fresh.filter(i => i.ids.includes('desk'))).toEqual([]);
    }
  });

  it('고른 안은 한 번에 적용되고, 되돌리기 한 번으로 돌아온다', () => {
    const locked = original.furniture.map(f => (f.id === 'desk' ? f : { ...f, locked: true }));
    const s = new LayoutSession(room, { furniture: locked });
    const desk = locked.find(f => f.id === 'desk')!;
    const res = recommend({
      room, fixed: locked.filter(f => f.locked), priority: 'desk', avoid: s.working,
      items: [{ id: 'desk', kind: 'desk', owned: true, sizes: [{ width: desk.width, depth: desk.depth }] }],
    });
    expect(s.apply({ type: 'arrange', layout: res.options[0]!.layout }).ok).toBe(true);
    expect(s.working.furniture.find(f => f.id === 'desk')).not.toMatchObject({ x: desk.x, y: desk.y, rotation: desk.rotation });
    expect(s.undo()).toBe(true);
    expect(s.working.furniture.find(f => f.id === 'desk')).toMatchObject({ x: desk.x, y: desk.y, rotation: desk.rotation });
    // 잠근 가구를 옮기는 안은 받지 않는다
    const moved = { furniture: s.working.furniture.map(f => (f.id === 'bed' ? { ...f, x: f.x - 10 } : f)) };
    expect(s.apply({ type: 'arrange', layout: moved })).toMatchObject({ ok: false, reason: 'locked' });
  });

  it('옮길 가구가 없으면 잠금을 풀라고 한다', () => {
    const res = recommend({ room, fixed: original.furniture, items: [], priority: 'bed' });
    expect(res.failure).toBe('다시 놓을 가구가 없어요. 옮겨도 되는 가구의 잠금을 풀어 주세요');
  });
});

describe('구매 규격 안내', () => {
  const r: Room = { width: 300, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 200, length: 80, hinge: 'start', swing: 'out' }] };
  const wardrobe: Furniture = { id: 'w', kind: 'wardrobe', width: 80, depth: 60, x: 0, y: 0, rotation: 0, doorType: 'hinged' };
  const desk: Furniture = { id: 'd', kind: 'desk', width: 100, depth: 60, x: 110, y: 0, rotation: 0, owned: true };
  const choices: SizeChoice[] = [
    { width: 60, depth: 60, doorType: 'hinged', label: '여닫이 60' }, { width: 80, depth: 60, doorType: 'hinged', label: '여닫이 80' },
    { width: 100, depth: 60, doorType: 'hinged', label: '여닫이 100' }, { width: 120, depth: 60, doorType: 'hinged', label: '여닫이 120' },
    { width: 120, depth: 60, doorType: 'sliding', label: '슬라이딩 120' },
  ];

  it('확인한 규격 중 가장 큰 것과, 그보다 큰 규격이 막힌 이유를 말한다', () => {
    const g = trySizes(r, { furniture: [wardrobe, desk] }, 'w', choices);
    expect(g.best?.label).toBe('여닫이 100');
    expect(g.sentence).toBe('확인한 규격 중에는 여닫이 100이 가장 커요 — 여닫이 120은 책상과 겹쳐요');
    expect(g.trials.find(t => t.choice.label === '여닫이 60')?.ok).toBe(true);
    // 벽에 붙은 왼쪽 끝을 고정하고 늘린다
    expect(g.trials.find(t => t.choice.label === '여닫이 100')?.furniture.x).toBe(0);
    expect(g.scope).toMatch(/지금 놓은 자리/);
  });

  it('다른 종류(슬라이딩)로 풀리면 함께 알려준다', () => {
    // 의자 빼는 자리와 여닫이 문이 겹치는 자리: 오른쪽 벽에 붙인 옷장 앞에 책상 의자 자리가 걸친다
    const w2: Furniture = { id: 'w', kind: 'wardrobe', width: 60, depth: 60, x: 0, y: 0, rotation: 0, doorType: 'hinged' };
    const d2: Furniture = { id: 'd', kind: 'desk', width: 100, depth: 60, x: 0, y: 140, rotation: 270, owned: true };
    const g = trySizes(r, { furniture: [w2, d2] }, 'w', [
      { width: 60, depth: 60, doorType: 'hinged', label: '여닫이 60' }, { width: 100, depth: 60, doorType: 'hinged', label: '여닫이 100' },
      { width: 120, depth: 60, doorType: 'sliding', label: '슬라이딩 120' },
    ]);
    expect(g.trials.length).toBe(3);
    if (g.trials.find(t => t.choice.label === '슬라이딩 120')?.ok && !g.trials.find(t => t.choice.label === '여닫이 100')?.ok) {
      expect(g.extras).toContain('슬라이딩이면 120cm도 확인됐어요');
    }
  });

  it('책상 규격 문장의 조사', () => {
    const d: Furniture = { id: 'd', kind: 'desk', width: 100, depth: 60, x: 0, y: 0, rotation: 0 };
    const wall: Furniture = { id: 'x', kind: 'wardrobe', width: 80, depth: 60, x: 125, y: 0, rotation: 0, doorType: 'sliding' };
    const g = trySizes(r, { furniture: [d, wall] }, 'd', [
      { width: 100, depth: 60, label: '100cm' }, { width: 120, depth: 60, label: '120cm' }, { width: 140, depth: 70, label: '140cm' },
    ]);
    expect(g.sentence.startsWith('확인한 규격 중에는 120cm가 가장 커요')).toBe(true);
    expect(g.sentence).toContain('140cm는 ');
  });
});

describe('실측 안내 그림과 좁은 곳', () => {
  it('문짝이 닿을지 애매한 곳에 치수선을 긋는다', () => {
    const r: Room = { width: 300, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 0, length: 80, hinge: 'start', swing: 'out' }] };
    const w: Furniture = { id: 'w', kind: 'wardrobe', width: 100, depth: 60, x: 100, y: 0, rotation: 0 };
    const bed: Furniture = { id: 'b', kind: 'bed', width: 100, depth: 200, x: 0, y: 113, rotation: 90 };
    const layout = { furniture: [w, bed] };
    const unsure = evaluate(r, layout).issues.find(i => i.key === 'action:wardrobeDoor:w:b')!;
    const fig = issueFigure(r, layout, unsure);
    expect(fig.gapLine?.label).toBe('3cm');
    expect(fig.shapes.filter(Boolean).length).toBe(2);
    expect(fig.overlapping).toBe(false);
    expect(fig.dims.map(d => d.label)).toEqual(expect.arrayContaining(['폭 100cm', '깊이 60cm', '문짝 폭 50cm', '길이 200cm']));
    expect(fig.tips).toContain('침대는 매트리스가 아니라 프레임 바깥쪽 끝에서 끝까지 재 주세요');
    expect(fig.tips[0]).toMatch(/^가장 도움이 되는 한 곳: /);
  });

  it('깊이 치수선은 옆 가구와 겹치지 않는 쪽에 긋는다', () => {
    const r: Room = { width: 300, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 0, length: 80, hinge: 'start', swing: 'out' }] };
    const a: Furniture = { id: 'a', kind: 'wardrobe', doorType: 'sliding', width: 100, depth: 60, x: 0, y: 0, rotation: 0 };
    const b: Furniture = { id: 'b', kind: 'desk', width: 120, depth: 60, x: 103, y: 0, rotation: 0 };
    const bed: Furniture = { id: 'c', kind: 'bed', width: 100, depth: 200, x: 100, y: 132, rotation: 90 };
    const layout = { furniture: [a, b, bed] };
    const chair = evaluate(r, layout).issues.find(i => i.key === 'action:chair:b:c')!;
    expect(chair.verdict).toBe('uncertain');
    const deskDepth = issueFigure(r, layout, chair).dims.find(d => d.label === '깊이 60cm' && d.from.x > 100)!;
    // 책상 왼쪽은 옷장이 붙어 있으니 오른쪽 옆면에 긋는다
    expect(deskDepth.offset.x).toBeGreaterThan(0);
    expect(deskDepth.from.x).toBeCloseTo(223);
  });

  it('잰 크기가 더 작으면 빠듯했던 쪽에 여유가 생기게, 더 크면 빈 쪽으로 늘린다', () => {
    const r: Room = { width: 300, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 0, length: 80, hinge: 'start', swing: 'out' }] };
    const a: Furniture = { id: 'a', kind: 'wardrobe', doorType: 'sliding', width: 100, depth: 60, x: 0, y: 0, rotation: 0 };
    const b: Furniture = { id: 'b', kind: 'desk', width: 120, depth: 60, x: 103, y: 0, rotation: 0 };
    const layout = { furniture: [a, b] };
    const smaller = resizeForMeasure(r, layout, 'b', 114, 60)!;
    expect(smaller.x).toBe(109);
    expect(evaluate(r, { furniture: [a, smaller] }).issues.filter(i => i.verdict === 'uncertain')).toEqual([]);
    const bigger = resizeForMeasure(r, layout, 'b', 126, 60)!;
    expect(bigger.x).toBe(103);
    // 양쪽 다 막히면 못 넣는다
    const wall: Furniture = { id: 'c', kind: 'wardrobe', doorType: 'sliding', width: 77, depth: 60, x: 223, y: 0, rotation: 0 };
    expect(resizeForMeasure(r, { furniture: [a, b, wall] }, 'b', 130, 60)).toBeNull();
  });

  it('좁은 길의 가장 좁은 곳을 알려준다', () => {
    const r: Room = { width: 300, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 110, length: 80, hinge: 'start', swing: 'out' }] };
    const target: Furniture = { id: 't', kind: 'desk', width: 120, depth: 60, x: 90, y: 0, rotation: 0 };
    const l: Furniture = { id: 'l', kind: 'wardrobe', doorType: 'sliding', width: 125, depth: 150, x: 0, y: 150, rotation: 0 };
    const rr: Furniture = { id: 'r', kind: 'wardrobe', doorType: 'sliding', width: 150, depth: 125, x: 175, y: 150, rotation: 270 };
    const p = analyzePassage(r, { furniture: [target, l, rr] }, c, { detail: true }).perFurniture.find(x => x.id === 't')!;
    expect(p.width!).toBeLessThan(60);
    const nw = p.narrow!;
    expect(nw.at.x).toBeGreaterThan(125);
    expect(nw.at.x).toBeLessThan(175);
    expect(nw.at.y).toBeGreaterThan(150);
    expect(nw.width).toBe(50);
    expect(Math.min(nw.from.x, nw.to.x)).toBeCloseTo(125);
    expect(Math.max(nw.from.x, nw.to.x)).toBeCloseTo(175);
    expect(p.path!.length).toBeGreaterThan(5);
    // 판정만 할 때는 길을 구하지 않는다
    expect(analyzePassage(r, { furniture: [target, l, rr] }, c).perFurniture[0]!.path).toBeUndefined();
  });
});
