import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CRITERIA, LayoutSession, actionsOf, analyzePassage, chairPull, compareCandidates, doorOpening, evaluate, issueFigure, leafLayout,
  minimalMoves, trySizes, type Criteria, type Furniture, type ProductCandidate, type Room,
} from '../src/index.js';

/** 실측 오차가 없는 합성 도면(기획서 8-3, 9-1 계산 예). */
const exact: Criteria = {
  ...DEFAULT_CRITERIA,
  sizeTolerance: { measured: 0, typed: 0, product: 0, scan: 0, spec: 0 },
  posTolerance: { measured: 0, scan: 0, eyeball: 0, planned: 0 },
};

/** 9-1: 320×400 방, 왼쪽 벽에 폭 120·깊이 60 두 짝 옷장(위쪽 경첩 (60, 80)), 위 벽 x=74에 폭 120 책상. */
const room91: Room = { width: 320, depth: 400, doors: [{ id: 'door', wall: 'bottom', offset: 200, length: 80, hinge: 'start', swing: 'out' }] };
const wardrobe91: Furniture = { id: 'wardrobe', kind: 'wardrobe', width: 120, depth: 60, x: 0, y: 80, rotation: 270 };
const desk91 = (x: number): Furniture => ({ id: 'desk', kind: 'desk', width: 120, depth: 60, x, y: 0, rotation: 0 });
const PAIR = 'pair:chair:desk|wardrobeDoor:wardrobe';

describe('동작 모델 (8-1)', () => {
  it('9-1 계산 예의 도형: 의자 넣음 y=76까지, 뺌 x=104~164·y=80~130, 위쪽 문짝 끝은 (120, 80)', () => {
    const acts = actionsOf(room91, { furniture: [wardrobe91, desk91(74)] }, exact);
    const chair = acts.find(a => a.id === 'chair:desk')!;
    const xs = (p: { x: number }[]) => p.map(v => v.x), ys = (p: { y: number }[]) => p.map(v => v.y);
    expect(Math.min(...xs(chair.end!))).toBeCloseTo(104); expect(Math.max(...xs(chair.end!))).toBeCloseTo(164);
    expect(Math.min(...ys(chair.end!))).toBeCloseTo(80); expect(Math.max(...ys(chair.end!))).toBeCloseTo(130);
    expect(Math.max(...ys(chair.start!))).toBeCloseTo(76);
    const upper = acts.find(a => a.kind === 'wardrobeDoor' && Math.abs(a.swing!.hinge.y - 80) < 1e-6)!;
    expect(upper.swing!.hinge).toEqual({ x: 60, y: 80 });
    expect(upper.end![1]!.x).toBeCloseTo(120); expect(upper.end![1]!.y).toBeCloseTo(80);
  });

  it('의자를 뺀 채로는 문이 걸리고 넣으면 지나간다 → 조건부 사용', () => {
    const ev = evaluate(room91, { furniture: [wardrobe91, desk91(74)] }, exact);
    const pair = ev.issues.find(i => i.key === PAIR)!;
    expect(pair.verdict).toBe('conditional');
    expect(pair.severity).toBe('warning');
    expect(pair.message).toBe('의자를 넣어야 옷장 문이 열려요');
    expect(pair.requires).toEqual({ action: 'chair:desk', state: 'in' });
    // 반대 순서(문을 연 채 의자 빼기)도 막힌다는 근거를 자세히 보기에 남긴다
    expect(pair.detail).toContain('열린 옷장 문을 둔 채로는 의자를 뺄 수 없어요');
    // 넣어 둔 의자에는 문이 닿지 않는다(4cm)
    expect(ev.issues.some(i => i.key.startsWith('action:wardrobeDoor:wardrobe'))).toBe(false);
    expect(ev.issues.some(i => i.verdict === 'blocked' || i.verdict === 'collision')).toBe(false);
  });

  it('오른쪽 16cm는 딱 닿아 확인 필요, 17·18cm는 통과(오차 없는 도면)', () => {
    const at = (d: number) => evaluate(room91, { furniture: [wardrobe91, desk91(74 + d)] }, exact).issues.find(i => i.key === PAIR);
    expect(at(14)?.verdict).toBe('conditional');
    expect(at(16)?.verdict).toBe('uncertain');
    expect(at(17)).toBeUndefined();
    expect(at(18)).toBeUndefined();
  });

  it('값의 오차를 넣으면 18cm도 확인 필요이고, 옷장 깊이를 재면 풀린다', () => {
    const s = new LayoutSession(room91, { furniture: [wardrobe91, desk91(74)] });
    expect(s.apply({ type: 'place', id: 'desk', x: 92, y: 0 }).ok).toBe(true);
    expect(s.working.furniture.find(f => f.id === 'desk')!.src?.pos).toBe('planned');
    const pair = s.evaluate().issues.find(i => i.key === PAIR)!;
    expect(pair.verdict).toBe('uncertain');
    expect(pair.gap).toBe(2);
    expect(pair.gapRange![0]).toBeLessThan(0);
    expect(pair.ask).toMatchObject({ id: 'wardrobe', field: 'depth', label: '옷장 깊이' });
    // 옷장 폭·깊이를 줄자로 쟀다
    const w = s.working.furniture.find(f => f.id === 'wardrobe')!;
    expect(s.apply({ type: 'resize', id: 'wardrobe', width: w.width, depth: w.depth, source: 'measured' }).ok).toBe(true);
    expect(s.evaluate().issues.find(i => i.key === PAIR)).toBeUndefined();
  });

  it('잰 값은 원래 방·저장본에도 실측으로 남아 다시 묻지 않는다', () => {
    const s = new LayoutSession(room91, { furniture: [wardrobe91, desk91(74)] });
    s.apply({ type: 'place', id: 'desk', x: 92, y: 0 });
    s.save('안 1');
    // 실제 옷장은 깊이가 58이었다(벽에 댄 채 앞면만 물러난다)
    expect(s.recordMeasurement('wardrobe', { width: 120, depth: 58, measured: ['depth'] }).ok).toBe(true);
    for (const l of [s.working, s.original, s.listSaves()[0]!.layout]) {
      const w = l.furniture.find(f => f.id === 'wardrobe')!;
      expect(w.depth).toBe(58);
      expect(w.x).toBe(0);
      expect(w.src?.depth).toBe('measured');
      expect(w.src?.width).toBeUndefined();
    }
    // 원래 방과 비교해도 옷장 크기가 바뀐 것으로 나오지 않는다
    expect(s.compare().changes.some(c => c.id === 'wardrobe')).toBe(false);
    const again = s.evaluate().issues.find(i => i.key === PAIR);
    expect(again?.ask?.field === 'depth' && again.ask.id === 'wardrobe').toBeFalsy();
    // 되돌리기 기록에도 들어가 되돌려도 옛 크기로 돌아가지 않는다
    expect(s.undo()).toBe(true);
    expect(s.working.furniture.find(f => f.id === 'wardrobe')!.depth).toBe(58);
  });

  it('두 곳 사이를 잰 자리는 원래 방에도 실측으로 남고, 옮겨 본 가구는 잴 수 없다', () => {
    const s = new LayoutSession(room91, { furniture: [wardrobe91, desk91(74)] });
    expect(s.recordPosition('wardrobe', 0, 85).ok).toBe(true);
    for (const l of [s.working, s.original]) {
      const w = l.furniture.find(f => f.id === 'wardrobe')!;
      expect(w.y).toBe(85);
      expect(w.src?.pos).toBe('measured');
    }
    expect(s.compare().changes).toEqual([]);
    s.apply({ type: 'place', id: 'desk', x: 100, y: 0 });
    expect(s.recordPosition('desk', 90, 0).ok).toBe(false);
  });

  it('다른 동작을 정리해도 안 되면 필수 동작 불가', () => {
    const r: Room = { width: 300, depth: 300, doors: [{ id: 'door', wall: 'top', offset: 0, length: 80, hinge: 'start', swing: 'in' }] };
    // 방문 회전 영역 안에 책상 모서리
    const desk: Furniture = { id: 'desk', kind: 'desk', width: 100, depth: 50, x: 60, y: 30, rotation: 180 };
    const hit = evaluate(r, { furniture: [desk] }, exact).issues.find(i => i.key === 'action:roomDoor:door:desk')!;
    expect(hit.verdict).toBe('blocked');
    expect(hit.severity).toBe('conflict');
    expect(hit.message).toBe('의자를 넣어도 방문이 책상에 걸려요');
  });

  it('궤적만 겹치고 끝 상태가 서로 걸리지 않으면 알리지 않고 정상으로 남긴다', () => {
    const r: Room = { width: 220, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 60, length: 80, hinge: 'start', swing: 'out' }] };
    const a: Furniture = { id: 'a', kind: 'wardrobe', width: 60, depth: 60, x: 0, y: 0, rotation: 270 };
    const b: Furniture = { id: 'b', kind: 'wardrobe', name: '옷장 2', width: 60, depth: 60, x: 160, y: 0, rotation: 90 };
    const ev = evaluate(r, { furniture: [a, b] });
    expect(ev.issues.filter(i => i.type === 'clearance')).toEqual([]);
    expect(ev.checks.map(ch => ch.message)).toContain('옷장 문을 열어도 옷장 2 문이 열려요');
  });

  it('가구와 딱 닿는 문은 여유가 있다고 하지 않는다', () => {
    const r: Room = { width: 300, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 200, length: 80, hinge: 'start', swing: 'out' }] };
    const w: Furniture = { id: 'w', kind: 'wardrobe', width: 60, depth: 60, x: 0, y: 0, rotation: 0 };
    const bed: Furniture = { id: 'b', kind: 'bed', width: 100, depth: 200, x: 0, y: 120, rotation: 90 };
    const touch = evaluate(r, { furniture: [w, bed] }, exact).issues.find(i => i.key === 'action:wardrobeDoor:w:b');
    expect(touch?.verdict).toBe('uncertain');
    const clear = evaluate(r, { furniture: [w, { ...bed, y: 121 }] }, exact).issues.find(i => i.key === 'action:wardrobeDoor:w:b');
    expect(clear).toBeUndefined();
  });

  it('의자: 다 못 빼면 여유 부족, 책상 밑에서 꺼내지도 못하면 필수 동작 불가', () => {
    const r: Room = { width: 300, depth: 300, doors: [{ id: 'door', wall: 'right', offset: 200, length: 80, hinge: 'start', swing: 'out' }] };
    const desk: Furniture = { id: 'desk', kind: 'desk', width: 120, depth: 60, x: 0, y: 0, rotation: 0 };
    const bed = (y: number): Furniture => ({ id: 'b', kind: 'bed', width: 100, depth: 200, x: 0, y, rotation: 90 });
    const at = (y: number) => evaluate(r, { furniture: [desk, bed(y)] }, exact).issues.find(i => i.key === 'action:chair:desk:b');
    expect(at(131)).toBeUndefined(); // 71cm
    expect(at(120)?.verdict).toBe('tight'); // 60cm: 꺼내지만 다 빼지는 못함
    expect(at(120)?.message).toBe('의자를 다 빼기엔 침대까지 자리가 조금 모자라요');
    expect(at(100)?.verdict).toBe('blocked'); // 40cm
    expect(at(100)?.message).toBe('의자를 꺼낼 자리가 없어요. 침대에 막혀요');
  });

  it('바꿔본 방에서 양옆이 막힌 자리에 놓으면, 치수 오차가 걸릴 때 들어갈지 보류한다', () => {
    const r: Room = { width: 300, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 200, length: 80, hinge: 'start', swing: 'out' }] };
    const w: Furniture = { id: 'w', kind: 'wardrobe', doorType: 'sliding', width: 178, depth: 60, x: 0, y: 0, rotation: 0 };
    const s = new LayoutSession(r, { furniture: [w] });
    // 남은 122cm에 120cm 책상
    expect(s.apply({ type: 'add', furniture: { id: 'd', kind: 'desk', width: 120, depth: 60, x: 179, y: 0, rotation: 0 } }).ok).toBe(true);
    const fit = s.evaluate().issues.find(i => i.key === 'fit:d:x')!;
    expect(fit.verdict).toBe('uncertain');
    expect(fit.message).toBe('책상이 이 자리에 들어갈지 애매해요. 한 곳만 재 주세요');
    expect(fit.ask).toBeDefined();
    const fig = issueFigure(r, s.working, fit);
    expect(fig.gapLine?.label).toBe('122cm');
    // 넉넉하면 묻지 않는다
    expect(s.apply({ type: 'resize', id: 'd', width: 100, depth: 60 }).ok).toBe(true);
    expect(s.evaluate().issues.find(i => i.key === 'fit:d:x')).toBeUndefined();
  });

  it('본체가 겹친 원래 방(스캔 초안)은 물리적 충돌로 알린다', () => {
    const r: Room = { width: 300, depth: 300, doors: [] };
    const a: Furniture = { id: 'a', kind: 'bed', width: 100, depth: 200, x: 0, y: 0, rotation: 0 };
    const b: Furniture = { id: 'b', kind: 'desk', width: 120, depth: 60, x: 90, y: 0, rotation: 0 };
    const col = evaluate(r, { furniture: [a, b] }).issues.find(i => i.verdict === 'collision')!;
    expect(col.message).toBe('침대와 책상이 겹쳐요');
    expect(col.severity).toBe('conflict');
  });
});

describe('문짝 구성', () => {
  const w = (width: number, extra: Partial<Furniture> = {}): Furniture => ({ id: 'w', kind: 'wardrobe', width, depth: 60, x: 0, y: 0, rotation: 0, ...extra });
  it('한 짝은 경첩 쪽을, 세·네 짝은 바깥쪽 경첩 쌍을 쓴다', () => {
    expect(leafLayout(w(60), DEFAULT_CRITERIA)).toEqual([{ u0: 0, u1: 60, hingeU: 0 }]);
    expect(leafLayout(w(60, { hinge: 'right' }), DEFAULT_CRITERIA)[0]!.hingeU).toBe(60);
    expect(leafLayout(w(120, { leaves: 3 }), DEFAULT_CRITERIA).map(l => l.hingeU)).toEqual([0, 40, 120]);
    expect(leafLayout(w(160, { leaves: 4 }), DEFAULT_CRITERIA).map(l => l.hingeU)).toEqual([0, 80, 80, 160]);
  });
  it('문짝이 많으면 문 여는 자리가 얕아진다', () => {
    const depthOf = (f: Furniture) => Math.max(...actionsOf({ width: 400, depth: 400, doors: [] }, { furniture: [f] }, DEFAULT_CRITERIA).flatMap(a => a.sweep.map(p => p.y)));
    expect(depthOf(w(120))).toBeCloseTo(120, 0); // 두 짝: 60 + 60
    expect(depthOf(w(120, { leaves: 3 }))).toBeCloseTo(100, 0); // 세 짝: 60 + 40
  });
});

describe('눌러 보기 (4-3 ③)', () => {
  const layout = { furniture: [wardrobe91, desk91(74)] };
  const upper = 'wardrobeDoor:wardrobe:1';

  it('의자를 빼 두면 위쪽 문짝이 의자에 닿는 곳에서 멈추고, 넣으면 끝까지 열린다', () => {
    const out = doorOpening(room91, layout, upper, { chairsOut: ['desk'] }, exact);
    // 문짝 끝(반지름 60)이 x=104에 닿는 각도: 90° − acos(44/60) ≈ 47.2°
    expect(out.angle).toBeGreaterThan(46.5);
    expect(out.angle).toBeLessThan(47.6);
    expect(out.hit?.kind).toBe('chairOut');
    expect(out.hit?.at.x).toBeCloseTo(104, 0);
    expect(out.message).toBe('의자를 넣으면 열려요. 빼 두면 여기서 걸려요');
    const tucked = doorOpening(room91, layout, upper, {}, exact);
    expect(tucked.angle).toBe(90);
    expect(tucked.hit).toBeUndefined();
  });

  it('문을 열어 두면 의자가 문짝에 닿는 곳까지만 빠진다', () => {
    const pull = chairPull(room91, layout, 'desk', { doorsOpen: { [upper]: 90 } }, exact);
    // 열린 문짝은 y=80 선(x=60~120). 의자 뒤 끝이 y=80에 닿기까지 책상 앞면(y=60)에서 20cm
    expect(pull.reach).toBe(20);
    expect(pull.hit?.kind).toBe('door');
    expect(chairPull(room91, layout, 'desk', {}, exact).reach).toBe(70);
  });

  it('침대가 앞에 있으면 침대에 닿는 데까지만 뺀다', () => {
    const r: Room = { width: 300, depth: 300, doors: [] };
    const desk: Furniture = { id: 'desk', kind: 'desk', width: 120, depth: 60, x: 0, y: 0, rotation: 0 };
    const bed: Furniture = { id: 'b', kind: 'bed', width: 100, depth: 200, x: 0, y: 120, rotation: 90 };
    const pull = chairPull(r, { furniture: [desk, bed] }, 'desk', {}, exact);
    expect(pull.reach).toBe(60);
    expect(pull.message).toBe('침대에 닿아 60cm까지만 빠져요');
  });
});

describe('통로 (8-3)', () => {
  const desk = (x: number): Furniture => ({ id: 't', kind: 'wardrobe', doorType: 'sliding', width: 120, depth: 60, x, y: 0, rotation: 0 });
  const statusOf = (r: Room, fs: Furniture[], id = 't') => analyzePassage(r, { furniture: fs }, exact).perFurniture.find(p => p.id === id)!;

  it('반지름 30cm인 사람: 곧은 틈 59는 부족, 60은 경계, 61은 통과', () => {
    const at = (w: number) => {
      const r: Room = {
        width: 300, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 110, length: 80, hinge: 'start', swing: 'out' }],
        fixtures: [
          { id: 'L', name: '벽장', x: 0, y: 120, width: (300 - w) / 2, depth: 80 },
          { id: 'R', name: '기둥', x: (300 + w) / 2, y: 120, width: (300 - w) / 2, depth: 80 },
        ],
      };
      return { p: statusOf(r, [desk(90)]), ev: evaluate(r, { furniture: [desk(90)] }, exact) };
    };
    expect(at(59).p.status).toBe('tight');
    expect(at(59).ev.issues.find(i => i.key === 'passage:t')?.message).toBe('옷장 앞까지 지나갈 길이 좁아요');
    expect(at(60).p.status).toBe('uncertain');
    expect(at(60).ev.issues.find(i => i.key === 'passage:t')?.verdict).toBe('uncertain');
    expect(at(61).p.status).toBe('ok');
    expect(at(61).ev.issues.some(i => i.type === 'passage')).toBe(false);
    expect(at(61).p.width).toBe(61);
    // 59: 가장 좁은 곳이 두 고정물 사이 59cm
    expect(at(59).p.pairGap).toBe(59);
  });

  it('꺾인 길도 같은 기준: 59 부족, 60 경계, 61 통과', () => {
    const at = (w: number) => {
      const r: Room = {
        width: 300, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 20, length: 80, hinge: 'start', swing: 'out' }],
        fixtures: [
          { id: 'top', name: '선반', x: 0, y: 0, width: 180, depth: 60 },
          { id: 'left', name: '벽장', x: 0, y: 60, width: 30, depth: 240 },
          { id: 'in', name: '붙박이', x: 30 + w, y: 60 + w, width: 270 - w, depth: 240 - w },
        ],
      };
      return statusOf(r, [desk(180)]);
    };
    expect(at(59).status).toBe('tight');
    expect(at(60).status).toBe('uncertain');
    expect(at(61).status).toBe('ok');
  });

  it('문설주: 문 폭 59는 부족, 60은 경계, 61은 통과. 문 폭이 원인이면 방문으로 알린다', () => {
    const room = (w: number): Room => ({ width: 300, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 100, length: w, hinge: 'start', swing: 'out' }] });
    expect(statusOf(room(59), [desk(90)]).status).toBe('tight');
    expect(statusOf(room(59), [desk(90)]).atDoor).toBe('door');
    expect(statusOf(room(60), [desk(90)]).status).toBe('uncertain');
    expect(statusOf(room(61), [desk(90)]).status).toBe('ok');
    const door = evaluate(room(59), { furniture: [desk(90)] }, exact).issues.find(i => i.key === 'passage:door:door');
    expect(door?.verdict).toBe('tight');
    expect(door?.message).toBe('방문 폭이 좁아 드나들기 빠듯해요');
    // 통로 폭(비교용)은 방문 폭을 빼고 잰다
    expect(analyzePassage(room(59), { furniture: [desk(90)] }, exact).perFurniture[0]!.width).toBeGreaterThan(100);
  });

  it('가구 뒤편에 닿았다고 도착으로 세지 않는다', () => {
    const r: Room = {
      width: 300, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 110, length: 80, hinge: 'start', swing: 'out' }],
      fixtures: [{ id: 'a', name: '벽장', x: 0, y: 0, width: 90, depth: 160 }, { id: 'b', name: '벽장 2', x: 210, y: 0, width: 90, depth: 160 }],
    };
    // 앞면이 위(막힌 쪽)를 보는 책상: 뒤로는 갈 수 있지만 앞은 갇혀 있다
    const d: Furniture = { id: 'd', kind: 'desk', width: 120, depth: 60, x: 90, y: 100, rotation: 180 };
    expect(statusOf(r, [d], 'd').status).toBe('blocked');
    expect(evaluate(r, { furniture: [d] }, exact).issues.find(i => i.key === 'passage:d')?.message).toBe('문에서 책상 앞까지 가는 길이 막혀요');
  });

  it('열 수 있는 만큼 연 방문 문짝은 장애물이다(지나간 궤적은 막지 않는다)', () => {
    // 문짝을 90° 열면 x=100 선(y 220~300)에 선다. 붙박이는 문이 도는 자리 밖(경첩에서 83cm)이지만
    // 문짝과 58cm 틈을 만들어, 문짝을 연 채로는 위로 갈 수 없다.
    const r = (swing: 'in' | 'out'): Room => ({
      width: 300, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 100, length: 80, hinge: 'start', swing }],
      fixtures: [{ id: 'b', name: '붙박이', x: 158, y: 180, width: 142, depth: 60 }],
    });
    const t: Furniture = { id: 't', kind: 'wardrobe', doorType: 'sliding', width: 120, depth: 60, x: 150, y: 0, rotation: 0 };
    expect(doorOpening(r('in'), { furniture: [t] }, 'roomDoor:door', {}, exact).angle).toBe(90);
    const inward = statusOf(r('in'), [t]);
    expect(inward.status).toBe('tight');
    expect(inward.pairGap).toBe(58);
    expect(inward.names).toEqual(expect.arrayContaining(['방문 문짝', '붙박이']));
    // 바깥으로 열리면 문짝이 방 안에 없어 왼쪽으로 돌아간다
    expect(statusOf(r('out'), [t]).status).toBe('ok');
  });

  it('방문이 없으면 입구 경로는 검사하지 않는다', () => {
    const r: Room = { width: 300, depth: 300, doors: [] };
    const ev = evaluate(r, { furniture: [desk(90)] });
    expect(ev.passageChecked).toBe(false);
    expect(ev.passageWidth).toBeNull();
    expect(ev.issues.some(i => i.type === 'passage')).toBe(false);
  });
});

describe('구매 후보 비교 (9-3)', () => {
  const w100: Furniture = { ...wardrobe91, width: 100 };
  const cands: ProductCandidate[] = [
    { label: '여닫이 100', width: 100, depth: 60 },
    { label: '여닫이 120', width: 120, depth: 60, leaves: 2 },
    { label: '3짝 120', width: 120, depth: 60, leaves: 3 },
  ];

  it('후보마다 판정 문장을 붙이고, 문짝이 여러 짝이면 큰 옷장이 통과할 수도 있다', () => {
    const r = compareCandidates(room91, { furniture: [w100, desk91(74)] }, 'wardrobe', cands, exact);
    expect(r.trials.map(t => t.verdict)).toEqual(['conditional', 'conditional', 'ok']);
    expect(r.trials[0]!.note).toBe('의자를 넣어야 옷장 문이 열려요');
    expect(r.trials[2]!.note).toBe('입력한 치수로는 이 자리에서 쓸 수 있어요');
    expect(r.trials[2]!.furniture.leaves).toBe(3);
    // 고정한 모서리(왼쪽 벽·위쪽 끝)는 그대로
    expect(r.trials.every(t => t.furniture.x === 0 && t.furniture.y === 80)).toBe(true);
    expect(r.sentence).toBe('시험한 세 후보 중 조건 없이 쓸 수 있는 건 3짝 120이에요');
    expect(r.scope).toMatch(/입력한 바깥 치수/);
  });

  it('오차 때문에 갈리면 확답하지 않고 잴 곳을 준다', () => {
    const r = compareCandidates(room91, { furniture: [w100, desk91(74)] }, 'wardrobe', cands);
    const first = r.trials[0]!;
    expect(first.verdict).toBe('uncertain');
    expect(first.ask).toBeDefined();
    expect(r.sentence).toBe('시험한 세 후보 중 조건 없이 쓸 수 있다고 아직 말할 수 없어요. 한 곳만 재 주면 정할 수 있어요');
  });

  it('규격 안내는 조건이 붙는 큰 규격을 ‘가장 크다’고 하지 않는다', () => {
    const g = trySizes(room91, { furniture: [w100, desk91(74)] }, 'wardrobe', [
      { width: 80, depth: 60, doorType: 'hinged', label: '여닫이 80' },
      { width: 100, depth: 60, doorType: 'hinged', label: '여닫이 100' },
      { width: 120, depth: 60, doorType: 'hinged', label: '여닫이 120' },
    ], exact);
    expect(g.trials.map(t => [t.ok, t.verdict])).toEqual([[true, 'ok'], [true, 'conditional'], [true, 'conditional']]);
    expect(g.best?.label).toBe('여닫이 80');
    expect(g.sentence).toBe('확인한 규격 중 조건 없이 쓸 수 있는 가장 큰 건 여닫이 80이에요 — 여닫이 100은 의자를 넣어야 옷장 문이 열려요');
  });

  it('후보 하나만 시험하면 그 후보의 조건만 말한다', () => {
    const one = compareCandidates(room91, { furniture: [w100, desk91(74)] }, 'wardrobe', [cands[1]!], exact);
    expect(one.sentence).toBe('시험한 후보는 조건이 붙어요');
    const big = compareCandidates(room91, { furniture: [w100, desk91(74)] }, 'wardrobe', [{ label: '거대', width: 400, depth: 60 }], exact);
    expect(big.trials[0]!.ok).toBe(false);
    expect(big.sentence).toBe('시험한 후보는 이 자리에 맞지 않아요');
  });

  it('후보는 세 개까지 가구에 저장되고 되돌릴 수 있다', () => {
    const s = new LayoutSession(room91, { furniture: [w100, desk91(74)] });
    expect(s.apply({ type: 'setCandidates', id: 'wardrobe', candidates: [...cands, { label: '넷째', width: 90, depth: 60 }] }).ok).toBe(true);
    expect(s.working.furniture.find(f => f.id === 'wardrobe')!.candidates?.map(c => c.label)).toEqual(['여닫이 100', '여닫이 120', '3짝 120']);
    s.undo();
    expect(s.working.furniture.find(f => f.id === 'wardrobe')!.candidates).toBeUndefined();
  });
});

describe('최소 이동 해결책 (9-1)', () => {
  it('오차 없는 도면: 책상을 오른쪽으로 2cm 간격에서는 18cm, 1cm로 좁히면 17cm', () => {
    const layout = { furniture: [wardrobe91, desk91(74)] };
    const res = minimalMoves(room91, layout, PAIR, exact);
    const first = res.candidates[0]!;
    expect(first.label).toBe('책상을 오른쪽으로 17cm');
    expect(first.distance).toBe(17);
    expect(first.resolved[0]).toBe(PAIR);
    expect(first.added).toEqual([]);
    // 적용 전에는 원래 배치가 그대로다
    expect(layout.furniture.find(f => f.id === 'desk')!.x).toBe(74);
    // 출발점·간격·범위·검사 수를 남긴다
    const desk = res.tried.find(t => t.id === 'desk')!;
    expect(desk).toMatchObject({ origin: { x: 74, y: 0 }, axes: ['x'], step: 2, fine: 1, range: 60 });
    expect(desk.checks).toBeGreaterThanOrEqual(60);
    // 1cm로 좁히지 않으면 18cm
    expect(minimalMoves(room91, layout, PAIR, exact, { fine: 2 }).candidates[0]!.distance).toBe(18);
  });

  it('값의 오차를 넣으면 17·18cm는 확인 필요라 후보가 아니다', () => {
    const s = new LayoutSession(room91, { furniture: [wardrobe91, desk91(74)] });
    const res = minimalMoves(room91, s.working, PAIR);
    const desk = res.candidates.find(m => m.id === 'desk' && m.direction === 'right')!;
    expect(desk.distance).toBeGreaterThan(18);
    // 고른 문제는 확인 필요로 남지 않는다
    expect(desk.evaluation.issues.some(i => i.key === PAIR)).toBe(false);
  });

  it('후보가 없으면 해 본 만큼만 말한다', () => {
    const r: Room = { width: 200, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 100, length: 80, hinge: 'start', swing: 'out' }] };
    // 폭 200 방, 위 벽 책상 앞에 침대: 옆으로 밀어도 의자 앞 침대는 그대로
    const desk: Furniture = { id: 'desk', kind: 'desk', width: 120, depth: 60, x: 40, y: 0, rotation: 0 };
    const bed: Furniture = { id: 'bed', kind: 'bed', width: 100, depth: 200, x: 0, y: 100, rotation: 90, locked: true };
    const ev = evaluate(r, { furniture: [desk, bed] }, exact);
    const key = ev.issues.find(i => i.key.startsWith('action:chair:desk'))!.key;
    const res = minimalMoves(r, { furniture: [desk, bed] }, key, exact);
    expect(res.candidates).toEqual([]);
    expect(res.message).toBe('책상만 양옆으로 60cm까지 옮겨 봤지만 찾지 못했어요');
  });

  it('제품을 바꿀 수 있으면 슬라이딩 옷장 안을 따로 보여준다', () => {
    const res = minimalMoves(room91, { furniture: [wardrobe91, desk91(74)] }, PAIR, exact, { allowSwap: true });
    expect(res.swaps.map(s => s.label)).toEqual(['옷장을 슬라이딩 문으로 바꾸면 풀려요']);
  });
});
