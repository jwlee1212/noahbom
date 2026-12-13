import { describe, expect, it } from 'vitest';
import { compareLayouts, m2, spaceMetrics, unionArea, type Furniture, type Room } from '../src/index.js';

/** 기획서 9-2: 가구 위치만 바꾸면 전체 빈 바닥은 같아도, 흩어진 자리가 한곳에 모일 수 있다. */
describe('넓이 지표 (9-2)', () => {
  const room: Room = { width: 300, depth: 200, doors: [{ id: 'door', wall: 'bottom', offset: 210, length: 80, hinge: 'end', swing: 'out' }] };
  const bedAt = (x: number): Furniture => ({ id: 'bed', kind: 'bed', width: 100, depth: 200, x, y: 0, rotation: 0, owned: true });
  const middle = { furniture: [bedAt(100)] };
  const side = { furniture: [bedAt(0)] };

  it('겹친 사각형 합집합 넓이는 정확하게 잰다', () => {
    expect(unionArea([{ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }])).toBe(175);
    expect(unionArea([{ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 10, h: 10 }])).toBe(100);
  });

  it('전체 빈 바닥은 같아도 이어진 덩어리와 가운데는 달라진다', () => {
    const a = spaceMetrics(room, middle), b = spaceMetrics(room, side);
    expect(a.freeArea).toBe(40000);
    expect(b.freeArea).toBe(40000);
    expect(a.largestRegion).toBe(20000);
    expect(b.largestRegion).toBe(40000);
    // 침대가 가운데를 덮으면 ‘중앙에 가구 있음’
    expect(a.centerRect).toBeNull();
    expect(b.centerRect).toEqual({ x: 100, y: 0, w: 200, h: 200 });
    expect(a.cell).toBe(5);
    expect(a.radius).toBe(30);
  });

  /** 방문 구간에는 벽이 없어 문간에서는 중심이 벽선에 더 가까이 설 수 있다(문 폭 × 반지름 이내). */
  const doorway = 80 * 30;

  it('들어가 설 수 있는 곳은 방문과 이어진 쪽만 센다', () => {
    const a = spaceMetrics(room, middle), b = spaceMetrics(room, side);
    // 가운데 침대: 문이 있는 오른쪽 100×200 칸만. 중심은 벽·침대에서 30cm 떨어진 40×140(+문간)
    expect(a.accessibleArea!).toBeGreaterThanOrEqual(40 * 140);
    expect(a.accessibleArea!).toBeLessThanOrEqual(40 * 140 + doorway);
    // 한쪽 침대: 200×200 빈 곳에서 중심은 140×140(+문간)
    expect(b.accessibleArea!).toBeGreaterThanOrEqual(140 * 140);
    expect(b.accessibleArea!).toBeLessThanOrEqual(140 * 140 + doorway);
    // 몸이 닿는 바닥은 그 중심 영역을 반지름만큼 넓힌 빈 바닥(격자 근사)
    expect(b.reachableFloor!).toBeGreaterThan(b.accessibleArea!);
    expect(b.reachableFloor!).toBeLessThanOrEqual(b.freeArea);
    expect(spaceMetrics({ ...room, doors: [] }, side).accessibleArea).toBeNull();
  });

  it('사람이 지나갈 수 없는 틈 너머는 비어 있어도 들어갈 수 없다', () => {
    const r: Room = { width: 300, depth: 300, doors: [{ id: 'door', wall: 'bottom', offset: 200, length: 80, hinge: 'end', swing: 'out' }] };
    const across = (width: number): Furniture => ({ id: 'w', kind: 'wardrobe', width, depth: 60, x: 0, y: 120, rotation: 0, doorType: 'sliding', owned: true });
    // 오른쪽에 50cm 틈: 반지름 30cm인 사람은 못 지나가 아래쪽 띠(중심 240×60)만 들어간다.
    const narrow = spaceMetrics(r, { furniture: [across(250)] });
    expect(narrow.accessibleArea!).toBeGreaterThanOrEqual(240 * 60);
    expect(narrow.accessibleArea!).toBeLessThanOrEqual(240 * 60 + doorway);
    expect(narrow.freeArea).toBe(300 * 300 - 250 * 60);
    // 110cm 틈이면 위쪽 띠(중심 240×60)까지 이어진다.
    const wide = spaceMetrics(r, { furniture: [across(190)] });
    expect(wide.accessibleArea!).toBeGreaterThan(2 * 240 * 60);
  });

  it('비교 요약에는 가장 크게 달라진 넓이 한 줄만 넣는다', () => {
    const cmp = compareLayouts(room, middle, side);
    expect(cmp.metrics.before.largestRegion).toBe(20000);
    expect(cmp.summary).toContain('방 가운데가 비었어요 (200×200cm)');
    expect(cmp.summary.filter(s => /가운데|이어진 빈 바닥|들어가 설 수/.test(s))).toHaveLength(1);
    expect(m2(cmp.metrics.after.freeArea)).toBe('4.0㎡');
  });
});
