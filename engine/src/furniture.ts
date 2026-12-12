import type { Criteria } from './criteria.js';
import { sectorPolygon } from './geometry.js';
import type { Clearance, Furniture, Point, Polygon, Rect, Room, RoomDoor, Wall, WallSpan } from './types.js';

export const KIND_NAMES = { bed: '침대', desk: '책상', wardrobe: '옷장' } as const;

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

/** 가구의 동작 공간(의자 빼는 자리, 옷장 문 회전 영역, 슬라이딩 옷장 앞). 침대는 없다. */
export function furnitureClearances(f: Furniture, c: Criteria): Clearance[] {
  const W = f.width, D = f.depth;
  if (f.kind === 'desk') {
    const cw = Math.min(c.chairWidth, W);
    const u0 = (W - cw) / 2;
    return [{ kind: 'chair', ownerId: f.id, polygon: localRect(f, u0, D, u0 + cw, D + c.chairDepth) }];
  }
  if (f.kind === 'wardrobe') {
    if (f.doorType === 'sliding') {
      return [{ kind: 'wardrobeFront', ownerId: f.id, polygon: localRect(f, 0, D, W, D + c.slidingFrontDepth) }];
    }
    const leaves = W <= c.singleLeafMaxWidth ? 1 : 2;
    const r = W / leaves;
    // 왼쪽 문짝: 경첩 (0, D), 닫힌 방향 +u → 열린 방향 +v
    const left = sectorPolygon({ x: 0, y: D }, r, 0, Math.PI / 2, c.arcSegments);
    const out: Clearance[] = [{ kind: 'wardrobeDoor', ownerId: f.id, polygon: left.map(p => toWorld(f, p.x, p.y)) }];
    if (leaves === 2) {
      // 오른쪽 문짝: 경첩 (W, D), 열린 방향 +v ← 닫힌 방향 -u
      const right = sectorPolygon({ x: W, y: D }, r, Math.PI / 2, Math.PI, c.arcSegments);
      out.push({ kind: 'wardrobeDoor', ownerId: f.id, polygon: right.map(p => toWorld(f, p.x, p.y)) });
    }
    return out;
  }
  return [];
}

/**
 * 통로 검사에서 "가구 앞에 닿았다"고 볼 영역. 깊이 depth만큼의 띠.
 * 책상·옷장은 앞면, 침대는 양옆과 발치 중 아무 곳이나.
 */
export function accessStrips(f: Furniture, depth: number): Rect[] {
  const W = f.width, D = f.depth;
  if (f.kind === 'bed') {
    return [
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

/** 방문이 방 안으로 열릴 때 쓰는 회전 영역. 바깥으로 열리면 없다. */
export function doorClearance(room: Room, door: RoomDoor, c: Criteria): Clearance | null {
  if (door.swing === 'out') return null;
  const { along, inward } = wallFrame(room, door.wall);
  const hingeS = door.hinge === 'start' ? door.offset : door.offset + door.length;
  const hinge = wallPoint(room, door.wall, hingeS, 0);
  const toward = door.hinge === 'start' ? along : { x: -along.x, y: -along.y };
  const r = door.length;
  const pts: Polygon = [{ ...hinge }];
  for (let i = 0; i <= c.arcSegments; i++) {
    const t = (Math.PI / 2) * (i / c.arcSegments);
    pts.push({
      x: hinge.x + r * (Math.cos(t) * toward.x + Math.sin(t) * inward.x),
      y: hinge.y + r * (Math.cos(t) * toward.y + Math.sin(t) * inward.y),
    });
  }
  return { kind: 'roomDoor', ownerId: door.id, polygon: pts };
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
