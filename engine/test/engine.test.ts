import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CRITERIA, LayoutSession, analyzePassage, checkPlacement, evaluate, footprint, furnitureClearances,
  largestFreeRect, snapToWalls, toWorld, withJosa, type Furniture, type Rotation,
} from '../src/index.js';
import { polygonBounds, polygonsOverlap, rectToPolygon } from '../src/geometry.js';
import { emptyRoom, original, room } from './fixtures.js';

const c = DEFAULT_CRITERIA;

describe('도형', () => {
  it('맞닿기만 하면 겹침이 아니다', () => {
    const a = rectToPolygon({ x: 0, y: 0, w: 10, h: 10 });
    expect(polygonsOverlap(a, rectToPolygon({ x: 10, y: 0, w: 10, h: 10 }))).toBe(false);
    expect(polygonsOverlap(a, rectToPolygon({ x: 9, y: 0, w: 10, h: 10 }))).toBe(true);
  });
});

describe('가구 회전과 동작 공간', () => {
  const desk = (rotation: Rotation): Furniture => ({ id: 'd', kind: 'desk', width: 120, depth: 60, x: 100, y: 100, rotation });

  it('회전하면 바닥 영역의 가로세로가 바뀐다', () => {
    expect(footprint(desk(0))).toEqual({ x: 100, y: 100, w: 120, h: 60 });
    expect(footprint(desk(90))).toEqual({ x: 100, y: 100, w: 60, h: 120 });
  });

  it('가구 기준 좌표의 네 모서리는 항상 바닥 영역 안에 있다', () => {
    for (const r of [0, 90, 180, 270] as Rotation[]) {
      const f = desk(r);
      const b = polygonBounds([toWorld(f, 0, 0), toWorld(f, 120, 0), toWorld(f, 120, 60), toWorld(f, 0, 60)]);
      expect(b).toEqual(footprint(f));
    }
  });

  it('의자 빼는 자리는 앞면 쪽에 붙는다', () => {
    const expected: Record<Rotation, { x: number; y: number; w: number; h: number }> = {
      0: { x: 130, y: 160, w: 60, h: 70 }, // 앞이 아래
      90: { x: 30, y: 130, w: 70, h: 60 }, // 앞이 왼쪽
      180: { x: 130, y: 30, w: 60, h: 70 }, // 앞이 위
      270: { x: 160, y: 130, w: 70, h: 60 }, // 앞이 오른쪽
    };
    for (const r of [0, 90, 180, 270] as Rotation[]) {
      const [chair] = furnitureClearances(desk(r), c);
      const b = polygonBounds(chair!.polygon);
      const e = expected[r];
      expect(b.x).toBeCloseTo(e.x); expect(b.y).toBeCloseTo(e.y);
      expect(b.w).toBeCloseTo(e.w); expect(b.h).toBeCloseTo(e.h);
    }
  });

  it('좁은 여닫이 옷장은 문짝 1개, 넓으면 2개, 슬라이딩은 앞 공간', () => {
    const w = (width: number, doorType?: 'sliding'): Furniture =>
      ({ id: 'w', kind: 'wardrobe', width, depth: 60, x: 0, y: 0, rotation: 0, ...(doorType ? { doorType } : {}) });
    expect(furnitureClearances(w(60), c).length).toBe(1);
    expect(furnitureClearances(w(100), c).length).toBe(2);
    const [front] = furnitureClearances(w(100, 'sliding'), c);
    expect(front!.kind).toBe('wardrobeFront');
    expect(polygonBounds(front!.polygon)).toEqual({ x: 0, y: 60, w: 100, h: 50 });
  });

  it('여닫이 문은 앞쪽으로 문짝 폭만큼 열린다', () => {
    const f: Furniture = { id: 'w', kind: 'wardrobe', width: 80, depth: 60, x: 0, y: 0, rotation: 0 };
    const b = polygonBounds(furnitureClearances(f, c).flatMap(cl => cl.polygon));
    expect(b.x).toBeCloseTo(0); expect(b.y).toBeCloseTo(60);
    expect(b.w).toBeCloseTo(80); expect(b.h).toBeCloseTo(40);
  });
});

describe('놓을 수 있는지', () => {
  it('방 밖, 몸체 겹침은 거절한다', () => {
    const out = { ...original.furniture[1]!, x: 280 };
    expect(checkPlacement(room, original, out).problems).toContainEqual({ problem: 'outsideRoom' });
    const onBed = { ...original.furniture[1]!, x: 200, y: 180 };
    expect(checkPlacement(room, original, onBed).problems).toContainEqual({ problem: 'overlapsFurniture', otherId: 'bed' });
  });

  it('세션은 거절된 조작을 반영하지 않는다', () => {
    const s = new LayoutSession(room, original);
    const r = s.apply({ type: 'place', id: 'desk', x: 200, y: 180 });
    expect(r.ok).toBe(false);
    expect(s.canUndo).toBe(false);
    expect(s.working).toEqual(original);
  });
});

describe('판정', () => {
  it('옷장 문이 벽에 걸린다', () => {
    const r = emptyRoom(200, 200);
    // 앞면이 위를 보는데 위쪽 벽까지 30cm뿐
    const w: Furniture = { id: 'w', kind: 'wardrobe', width: 80, depth: 60, x: 50, y: 30, rotation: 180 };
    const ev = evaluate(r, { furniture: [w] });
    const hit = ev.issues.find(i => i.key === 'action:wardrobeDoor:w:wall');
    expect(hit?.message).toBe('옷장 문이 벽에 걸려 끝까지 안 열려요');
    expect(hit?.verdict).toBe('blocked');
  });

  it('오차 범위에 걸리면 확인 필요로 보류하고, 가장 도움이 되는 실측 하나를 고른다', () => {
    const r = emptyRoom(300, 300);
    // 여닫이 옷장(문짝 50cm 두 개) 앞에서 침대까지 53cm: 문짝 끝까지 3cm
    const w: Furniture = { id: 'w', kind: 'wardrobe', width: 100, depth: 60, x: 100, y: 0, rotation: 0 };
    const bed: Furniture = { id: 'b', kind: 'bed', width: 100, depth: 200, x: 0, y: 113, rotation: 90 };
    const unsure = evaluate(r, { furniture: [w, bed] }).issues.find(i => i.key === 'action:wardrobeDoor:w:b');
    expect(unsure?.verdict).toBe('uncertain');
    expect(unsure?.severity).toBe('warning');
    expect(unsure?.message).toBe('옷장 문이 침대에 닿을지 애매해요. 한 곳만 재 주세요');
    expect(unsure?.gap).toBe(3);
    expect(unsure!.gapRange![0]).toBeLessThan(0);
    expect(unsure!.gapRange![1]).toBeGreaterThan(3);
    expect(unsure?.measure?.length).toBeGreaterThan(0);
    expect(unsure?.ask).toBeDefined();
    // 둘 다 줄자로 잰 값이고 6cm 남으면 범위 전체가 0 위라 통과한다
    const measured = { width: 'measured', depth: 'measured', pos: 'measured' } as const;
    const sure = evaluate(r, { furniture: [{ ...w, src: measured }, { ...bed, y: 116, src: measured }] });
    expect(sure.issues.find(i => i.key === 'action:wardrobeDoor:w:b')).toBeUndefined();
  });

  it('높은 가구가 창을 가리면 경고, 못 쓰는 벽에 등을 대면 충돌', () => {
    const r = { ...emptyRoom(300, 300), windows: [{ wall: 'top' as const, offset: 100, length: 100 }], blockedWalls: [{ wall: 'left' as const, offset: 100, length: 50 }] };
    const w: Furniture = { id: 'w', kind: 'wardrobe', width: 80, depth: 60, x: 120, y: 0, rotation: 0 };
    const d: Furniture = { id: 'd', kind: 'desk', width: 120, depth: 60, x: 0, y: 80, rotation: 270 };
    const ev = evaluate(r, { furniture: [w, d] });
    expect(ev.issues.find(i => i.type === 'window')?.message).toBe('옷장이 창문을 가려요');
    expect(ev.issues.find(i => i.type === 'blockedWall')?.message).toBe('책상이 못 쓰는 벽 구간에 붙어 있어요');
  });

  it('방문이 안으로 열리면 문 회전 영역에 놓인 가구와 부딪힌다', () => {
    const r = { width: 300, depth: 300, doors: [{ id: 'door', wall: 'bottom' as const, offset: 0, length: 80, hinge: 'start' as const, swing: 'in' as const }] };
    const bed: Furniture = { id: 'bed', kind: 'bed', width: 100, depth: 200, x: 40, y: 100, rotation: 0 };
    const hit = evaluate(r, { furniture: [bed] }).issues.find(i => i.key === 'action:roomDoor:door:bed');
    expect(hit?.message).toBe('방문이 침대에 걸려 끝까지 안 열려요');
    expect(hit?.verdict).toBe('blocked');
  });
});

describe('통로', () => {
  it('문 앞을 막으면 길이 없다', () => {
    const r = emptyRoom(300, 300);
    const desk: Furniture = { id: 'd', kind: 'desk', width: 120, depth: 60, x: 150, y: 0, rotation: 0 };
    const blocker: Furniture = { id: 'b', kind: 'bed', width: 100, depth: 200, x: 0, y: 200, rotation: 90 };
    const res = analyzePassage(r, { furniture: [desk, blocker] }, c);
    expect(res.width).toBeNull();
    expect(res.perFurniture.find(p => p.id === 'd')?.status).toBe('blocked');
    // 문 앞이 막히면 가구마다 따로 말하지 않고 방문 하나로 알린다
    const door = evaluate(r, { furniture: [desk, blocker] }).issues.find(i => i.key === 'passage:door:door');
    expect(door?.verdict).toBe('blocked');
    expect(door?.message).toBe('방문 앞을 침대가 막아 들어올 수 없어요');
    expect(door?.ids).toContain('d');
  });

  it('두 가구 사이 50cm 틈은 좁다고, 70cm 틈은 괜찮다고 본다', () => {
    const r: typeof room = { width: 300, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 110, length: 80, hinge: 'start', swing: 'out' }] };
    const target: Furniture = { id: 't', kind: 'desk', width: 120, depth: 60, x: 90, y: 0, rotation: 0 };
    const make = (gap: number): Furniture[] => {
      const left = (300 - gap) / 2;
      return [
        target,
        { id: 'l', kind: 'wardrobe', doorType: 'sliding', width: 150, depth: left, x: 0, y: 150, rotation: 0 },
        { id: 'r', kind: 'wardrobe', doorType: 'sliding', width: 150, depth: left, x: left + gap, y: 150, rotation: 270 },
      ].map(f => f.kind === 'wardrobe' ? { ...f, width: f.rotation === 0 ? left : 150, depth: f.rotation === 0 ? 150 : left } : f) as Furniture[];
    };
    const narrow = analyzePassage(r, { furniture: make(50) }, c).perFurniture.find(p => p.id === 't')!;
    const wide = analyzePassage(r, { furniture: make(70) }, c).perFurniture.find(p => p.id === 't')!;
    expect(narrow.width).not.toBeNull();
    expect(narrow.width!).toBeLessThan(60);
    expect(narrow.width!).toBeGreaterThanOrEqual(45);
    expect(wide.width!).toBeGreaterThanOrEqual(65);
  });
});

describe('빈 바닥', () => {
  it('빈 방은 방 전체', () => {
    expect(largestFreeRect(emptyRoom(300, 250), [], 10)).toEqual({ x: 0, y: 0, w: 300, h: 250 });
  });
  it('가구를 피한 가장 큰 직사각형', () => {
    const r = largestFreeRect(emptyRoom(300, 300), [{ x: 0, y: 0, w: 300, h: 100 }, { x: 0, y: 100, w: 100, h: 200 }], 10);
    expect(r).toEqual({ x: 100, y: 100, w: 200, h: 200 });
  });
});

describe('세션', () => {
  it('되돌리기/다시 하기/원래 방으로', () => {
    const s = new LayoutSession(room, original);
    s.apply({ type: 'place', id: 'desk', x: 260, y: 30 });
    s.apply({ type: 'place', id: 'desk', x: 260, y: 20 });
    expect(s.working.furniture[1]!.y).toBe(20);
    s.undo();
    expect(s.working.furniture[1]!.y).toBe(30);
    s.redo();
    expect(s.working.furniture[1]!.y).toBe(20);
    s.resetToOriginal();
    expect(s.working).toEqual(original);
    s.undo();
    expect(s.working.furniture[1]!.y).toBe(20);
  });

  it('원래 방은 고칠 수 없다', () => {
    const s = new LayoutSession(room, original);
    expect(() => { (s.original.furniture[0] as Furniture).x = 99; }).toThrow();
    const w = s.working;
    w.furniture[0]!.x = 99; // 사본이라 세션에 영향 없음
    expect(s.working.furniture[0]!.x).toBe(0);
  });

  it('가구를 새로 놓아도 다른 가구는 움직이지 않는다', () => {
    const s = new LayoutSession(room, original);
    const before = s.working.furniture;
    expect(s.apply({ type: 'add', furniture: { id: 'w2', kind: 'wardrobe', width: 60, depth: 50, x: 200, y: 0, rotation: 0 } }).ok).toBe(true);
    expect(s.working.furniture.slice(0, 3)).toEqual(before);
    expect(s.apply({ type: 'add', furniture: { id: 'w3', kind: 'wardrobe', width: 60, depth: 50, x: 150, y: 220, rotation: 0 } })).toMatchObject({ ok: false, reason: 'invalidPlacement' });
  });

  it('잠근 가구는 옮기거나 뺄 수 없다', () => {
    const s = new LayoutSession(room, original);
    s.apply({ type: 'setLock', id: 'bed', locked: true });
    expect(s.apply({ type: 'place', id: 'bed', x: 100, y: 200 })).toEqual({ ok: false, reason: 'locked' });
    expect(s.apply({ type: 'remove', id: 'bed' })).toEqual({ ok: false, reason: 'locked' });
    s.apply({ type: 'setLock', id: 'bed', locked: false });
    expect(s.apply({ type: 'remove', id: 'bed' }).ok).toBe(true);
  });

  it('크기를 바꾸고, 겹치면 거절한다', () => {
    const s = new LayoutSession(room, original);
    expect(s.apply({ type: 'resize', id: 'desk', width: 100, depth: 50 }).ok).toBe(true);
    expect(s.working.furniture[1]).toMatchObject({ width: 100, depth: 50 });
    expect(s.apply({ type: 'resize', id: 'desk', width: 200, depth: 60 })).toMatchObject({ ok: false, reason: 'invalidPlacement' });
  });

  it('돌리면 가운데를 기준으로 돌고 방 안에 머문다', () => {
    const s = new LayoutSession(emptyRoom(300, 300), { furniture: [{ id: 'd', kind: 'desk', width: 120, depth: 60, x: 0, y: 0, rotation: 0 }] });
    expect(s.apply({ type: 'rotate', id: 'd', rotation: 90 }).ok).toBe(true);
    const fp = footprint(s.working.furniture[0]!);
    expect(fp).toEqual({ x: 30, y: 0, w: 60, h: 120 });
  });

  it('빈 방에서 시작할 수 있고, 저장본을 불러오며 스냅샷으로 복원된다', () => {
    const s = new LayoutSession(room, original, { startFrom: 'empty' });
    expect(s.working.furniture).toEqual([]);
    s.apply({ type: 'add', furniture: { ...original.furniture[2]! } });
    s.save('침대만', 1);
    s.resetToOriginal();
    expect(s.load('침대만')).toBe(true);
    expect(s.working.furniture.map(f => f.id)).toEqual(['bed']);
    const restored = LayoutSession.fromSnapshot(JSON.parse(JSON.stringify(s.snapshot())));
    expect(restored.working).toEqual(s.working);
    expect(restored.listSaves().map(x => x.name)).toEqual(['침대만']);
  });
});

describe('스냅·조사', () => {
  it('벽 가까이 놓으면 벽에 붙인다', () => {
    const f: Furniture = { id: 'd', kind: 'desk', width: 120, depth: 60, x: 7, y: 235, rotation: 0 };
    expect(snapToWalls(emptyRoom(300, 300), f)).toEqual({ x: 0, y: 240 });
  });
  it('받침에 따라 조사를 고른다', () => {
    expect(withJosa('책상', '을/를')).toBe('책상을');
    expect(withJosa('침대', '을/를')).toBe('침대를');
    expect(withJosa('옷장', '과/와')).toBe('옷장과');
    expect(withJosa('자리', '이/가')).toBe('자리가');
    expect(withJosa('책상', '으로/로')).toBe('책상으로');
    expect(withJosa('거실', '으로/로')).toBe('거실로');
  });
});
