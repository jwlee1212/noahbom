import type { Fixture, Furniture, RoomWindow, Point, Polygon, Rect, Room, Wall, WallSpan } from './types.js';

export const KIND_NAMES = {
  bed: '침대', desk: '책상', wardrobe: '옷장', sofa: '소파', table: '낮은 테이블',
  tvstand: 'TV장', bookshelf: '책장', nightstand: '협탁', chair: '의자',
  dresser: '서랍장', hanger: '행거', vanity: '화장대', fridge: '냉장고', washer: '세탁기', purifier: '공기청정기', mirror: '전신거울', dryer: '빨래건조대', cart: '이동식 선반', piano: '전자피아노', dining: '식탁', bench: '벤치', custom: '직접 만든 가구',
} as const;

/** 실제 높이를 모르면 가구 본체의 대표 높이로 가림 가능성을 안내한다. */
export const HEIGHTS: Record<Furniture['kind'], number> = {
  bed: 60, desk: 74, wardrobe: 203, sofa: 80, table: 37, tvstand: 45, bookshelf: 178, nightstand: 49, chair: 88,
  dresser: 90, hanger: 165, vanity: 142, fridge: 175, washer: 85, purifier: 65, mirror: 165, dryer: 115, cart: 85, piano: 78, dining: 75, bench: 45, custom: 80,
};
export function furnitureHeight(f: Furniture): number {
  return f.height ?? (f.kind === 'tvstand' ? 55 + f.width * .46 : HEIGHTS[f.kind]);
}

export function reachesWindow(f: Furniture, win: RoomWindow, tallKinds: readonly string[]): boolean {
  if (win.sill === undefined && f.height === undefined) return tallKinds.includes(f.kind);
  return furnitureHeight(f) > (win.sill ?? 90);
}

export function hasFurnitureDoors(f: Furniture): boolean {
  return f.kind === 'wardrobe' || f.kind === 'fridge' || (f.kind === 'custom' && f.doorType === 'hinged');
}

export function furnitureName(f: Furniture): string {
  return f.name ?? KIND_NAMES[f.kind];
}

/** 회전을 반영한 바닥 영역(본체). */
export function footprint(f: Furniture): Rect {
  const side = f.rotation === 90 || f.rotation === 270;
  return { x: f.x, y: f.y, w: side ? f.depth : f.width, h: side ? f.width : f.depth };
}

/**
 * 가구 기준 좌표(u: 등면을 따라 왼쪽→오른쪽, v: 등에서 앞쪽으로)를 방 좌표로 바꾼다.
 * 회전만 하고 뒤집지 않으므로 볼록 다각형은 볼록으로 남는다.
 */
export function toWorld(f: Furniture, u: number, v: number): Point {
  const W = f.width, D = f.depth;
  switch (f.rotation) {
    case 0: return { x: f.x + u, y: f.y + v };
    case 90: return { x: f.x + D - v, y: f.y + u };
    case 180: return { x: f.x + W - u, y: f.y + D - v };
    case 270: return { x: f.x + v, y: f.y + W - u };
  }
}

function localRect(f: Furniture, u0: number, v0: number, u1: number, v1: number): Polygon {
  return [toWorld(f, u0, v0), toWorld(f, u1, v0), toWorld(f, u1, v1), toWorld(f, u0, v1)];
}

function boundsOf(p: Polygon): Rect {
  const xs = p.map(v => v.x), ys = p.map(v => v.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/**
 * 통로 검사에서 "가구 앞에 닿았다"고 볼 영역. 깊이 depth만큼의 띠.
 * 침대는 양옆과 발치, 낮은 테이블과 협탁은 어느 방향에서나, 나머지는 앞면으로 접근한다.
 */
export function accessStrips(f: Furniture, depth: number): Rect[] {
  const W = f.width, D = f.depth;
  if (f.kind === 'bed' || f.kind === 'table' || f.kind === 'nightstand' || f.kind === 'dining' || f.kind === 'bench' || f.kind === 'purifier') {
    return [
      ...(f.kind === 'bed' ? [] : [boundsOf(localRect(f, 0, -depth, W, 0))]),
      boundsOf(localRect(f, -depth, 0, 0, D)),
      boundsOf(localRect(f, W, 0, W + depth, D)),
      boundsOf(localRect(f, 0, D, W, D + depth)),
    ];
  }
  return [boundsOf(localRect(f, 0, D, W, D + depth))];
}

/** 벽 하나의 기준틀: 시작점, 벽을 따라가는 방향, 방 안쪽 방향. */
export function wallFrame(room: Room, wall: Wall): { origin: Point; along: Point; inward: Point } {
  switch (wall) {
    case 'top': return { origin: { x: 0, y: 0 }, along: { x: 1, y: 0 }, inward: { x: 0, y: 1 } };
    case 'bottom': return { origin: { x: 0, y: room.depth }, along: { x: 1, y: 0 }, inward: { x: 0, y: -1 } };
    case 'left': return { origin: { x: 0, y: 0 }, along: { x: 0, y: 1 }, inward: { x: 1, y: 0 } };
    case 'right': return { origin: { x: room.width, y: 0 }, along: { x: 0, y: 1 }, inward: { x: -1, y: 0 } };
  }
}

/** 벽 위 위치 s, 벽에서 안쪽으로 d만큼 들어간 점. */
export function wallPoint(room: Room, wall: Wall, s: number, d: number): Point {
  const { origin, along, inward } = wallFrame(room, wall);
  return { x: origin.x + along.x * s + inward.x * d, y: origin.y + along.y * s + inward.y * d };
}

/** 문 앞, 벽에서 안쪽으로 d0~d1 사이 띠(통로 출발 영역). */
export function doorFrontRect(room: Room, door: WallSpan, d0: number, d1: number): Rect {
  const a = wallPoint(room, door.wall, door.offset, d0);
  const b = wallPoint(room, door.wall, door.offset + door.length, d1);
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

/** 가구 등면이 벽에 붙어 있으면 그 벽과 벽 위 구간을 돌려준다. */
export function backContact(room: Room, f: Furniture, contact: number): { wall: Wall; from: number; to: number } | null {
  const fp = footprint(f);
  switch (f.rotation) {
    case 0: return fp.y <= contact ? { wall: 'top', from: fp.x, to: fp.x + fp.w } : null;
    case 180: return room.depth - (fp.y + fp.h) <= contact ? { wall: 'bottom', from: fp.x, to: fp.x + fp.w } : null;
    case 90: return room.width - (fp.x + fp.w) <= contact ? { wall: 'right', from: fp.y, to: fp.y + fp.h } : null;
    case 270: return fp.x <= contact ? { wall: 'left', from: fp.y, to: fp.y + fp.h } : null;
  }
}

export function spanOverlapLength(span: WallSpan, wall: Wall, from: number, to: number): number {
  if (span.wall !== wall) return 0;
  return Math.max(0, Math.min(span.offset + span.length, to) - Math.max(span.offset, from));
}

/** 고정 요소(붙박이장·기둥 등)의 바닥 영역. */
export function fixtureRect(fx: Fixture): Rect {
  return { x: fx.x, y: fx.y, w: fx.width, h: fx.depth };
}
