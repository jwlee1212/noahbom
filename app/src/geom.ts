import { checkPlacement, footprint, type Furniture, type Layout, type Point, type Rect, type Room, type Wall, type WallSpan } from '@noahbom/engine';

/** 벽 두께(그림용, cm). */
export const WALL = 12;

/** 가구 기준 좌표(u: 폭, v: 등→앞)를 방 좌표로 바꾸는 SVG 행렬. */
export function furnitureMatrix(f: Furniture): string {
  const { x, y, width: W, depth: D } = f;
  switch (f.rotation) {
    case 0: return `matrix(1 0 0 1 ${x} ${y})`;
    case 90: return `matrix(0 1 -1 0 ${x + D} ${y})`;
    case 180: return `matrix(-1 0 0 -1 ${x + W} ${y + D})`;
    case 270: return `matrix(0 -1 1 0 ${x} ${y + W})`;
  }
}

export function wallLength(room: Room, wall: Wall): number {
  return wall === 'top' || wall === 'bottom' ? room.width : room.depth;
}

/** 벽 위 구간이 차지하는 벽 띠 사각형. */
export function spanBand(room: Room, s: WallSpan, t = WALL): Rect {
  switch (s.wall) {
    case 'top': return { x: s.offset, y: -t, w: s.length, h: t };
    case 'bottom': return { x: s.offset, y: room.depth, w: s.length, h: t };
    case 'left': return { x: -t, y: s.offset, w: t, h: s.length };
    case 'right': return { x: room.width, y: s.offset, w: t, h: s.length };
  }
}

/** 벽 안쪽 띠(못 쓰는 벽 표시용). */
export function spanInner(room: Room, s: WallSpan, t: number): Rect {
  switch (s.wall) {
    case 'top': return { x: s.offset, y: 0, w: s.length, h: t };
    case 'bottom': return { x: s.offset, y: room.depth - t, w: s.length, h: t };
    case 'left': return { x: 0, y: s.offset, w: t, h: s.length };
    case 'right': return { x: room.width - t, y: s.offset, w: t, h: s.length };
  }
}

/** 클릭한 점에서 가장 가까운 벽과 벽 위 위치. 너무 멀면 null. */
export function nearestWall(room: Room, p: Point, tol = 30): { wall: Wall; s: number } | null {
  const c: { wall: Wall; d: number; s: number }[] = [
    { wall: 'top', d: Math.abs(p.y), s: p.x },
    { wall: 'bottom', d: Math.abs(p.y - room.depth), s: p.x },
    { wall: 'left', d: Math.abs(p.x), s: p.y },
    { wall: 'right', d: Math.abs(p.x - room.width), s: p.y },
  ];
  const best = c.filter(o => o.s >= -WALL && o.s <= wallLength(room, o.wall) + WALL).sort((a, b) => a.d - b.d)[0];
  return best && best.d <= tol ? { wall: best.wall, s: best.s } : null;
}

export function clampOffset(room: Room, wall: Wall, offset: number, length: number): number {
  return Math.round(Math.min(Math.max(offset, 0), Math.max(0, wallLength(room, wall) - length)));
}

/** 새 가구를 놓을 빈자리. 방 가운데에 가까운 곳부터 찾는다. */
export function findSpot(room: Room, layout: Layout, f: Furniture): Point | null {
  const fp = footprint(f);
  const cands: Point[] = [];
  for (let y = 0; y <= room.depth - fp.h; y += 10) {
    for (let x = 0; x <= room.width - fp.w; x += 10) cands.push({ x, y });
  }
  const cx = room.width / 2 - fp.w / 2, cy = room.depth / 2 - fp.h / 2;
  cands.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
  for (const p of cands) {
    const cand = { ...f, x: p.x, y: p.y };
    if (checkPlacement(room, { furniture: [...layout.furniture, cand] }, cand).ok) return p;
  }
  return null;
}

export function roomViewBox(room: Room): string {
  const outDoor = Math.max(0, ...room.doors.filter(d => d.swing === 'out').map(d => d.length));
  const pad = Math.max(WALL + 14, outDoor + 8);
  return `${-pad} ${-pad} ${room.width + pad * 2} ${room.depth + pad * 2}`;
}

export function svgPoint(svg: SVGSVGElement, clientX: number, clientY: number): Point {
  const m = svg.getScreenCTM();
  if (!m) return { x: 0, y: 0 };
  const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
  return { x: p.x, y: p.y };
}
