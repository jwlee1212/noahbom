import type { Criteria } from './criteria.js';
import { accessStrips, doorFrontRect, footprint, wallPoint } from './furniture.js';
import type { Layout, Point, Rect, Room, Wall } from './types.js';

/** 길에서 가장 좁은 곳. */
export interface NarrowSpot {
  /** 그 자리(칸 중심). */
  at: Point;
  /** 그 자리를 지나는 가장 짧은 폭의 양 끝. 치수선을 그릴 때 쓴다. */
  from: Point;
  to: Point;
  /** 양 끝 사이 거리(cm, 반올림). */
  width: number;
}

export interface PassageResult {
  /** 문에서 모든 가구 앞까지 갈 수 있는 가장 넓은 통로 폭(5cm 단위). 막힌 가구가 있으면 null. */
  width: number | null;
  perFurniture: {
    id: string;
    width: number | null;
    /** detail일 때만: 문 앞 → 가구 앞까지 가장 넓은 길(칸 중심들). */
    path?: Point[];
    /** detail일 때만: 그 길에서 가장 좁은 곳. */
    narrow?: NarrowSpot;
  }[];
}

export interface PassageOptions {
  /** 길과 가장 좁은 곳까지 구한다(화면 표시용). 판정만 할 때는 끈다. */
  detail?: boolean;
}

/** 이보다 넓은 통로는 같은 값으로 본다. */
const WIDTH_CAP = 200;

const WALLS: Wall[] = ['top', 'right', 'bottom', 'left'];

interface WallSeg {
  a: Point;
  b: Point;
  wall: Wall;
  from: number;
  to: number;
}

/** 벽 선분(문 구간은 뚫려 있음). */
function wallSegments(room: Room): WallSeg[] {
  const segs: WallSeg[] = [];
  for (const wall of WALLS) {
    const len = wall === 'top' || wall === 'bottom' ? room.width : room.depth;
    const openings = room.doors.filter(d => d.wall === wall).sort((a, b) => a.offset - b.offset);
    let s = 0;
    const push = (from: number, to: number) => segs.push({ a: wallPoint(room, wall, from, 0), b: wallPoint(room, wall, to, 0), wall, from, to });
    for (const d of openings) {
      if (d.offset > s) push(s, d.offset);
      s = Math.max(s, d.offset + d.length);
    }
    if (s < len) push(s, len);
  }
  return segs;
}

/** 우선순위가 큰 것부터 꺼내는 힙(배열 두 개로, 할당 없이). */
class MaxHeap {
  private p = new Float64Array(256);
  private v = new Int32Array(256);
  size = 0;
  push(priority: number, item: number): void {
    if (this.size === this.p.length) {
      const p = new Float64Array(this.size * 2); p.set(this.p); this.p = p;
      const v = new Int32Array(this.size * 2); v.set(this.v); this.v = v;
    }
    const P = this.p, V = this.v;
    let i = this.size++;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (P[up]! >= priority) break;
      P[i] = P[up]!; V[i] = V[up]!;
      i = up;
    }
    P[i] = priority; V[i] = item;
  }
  /** 가장 큰 것의 우선순위. pop() 전에 읽는다. */
  topPriority(): number { return this.p[0]!; }
  pop(): number {
    const P = this.p, V = this.v;
    const top = V[0]!;
    const n = --this.size;
    if (n > 0) {
      const lp = P[n]!, lv = V[n]!;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const m = r < n && P[r]! > P[l]! ? r : l;
        if (P[m]! <= lp) break;
        P[i] = P[m]!; V[i] = V[m]!;
        i = m;
      }
      P[i] = lp; V[i] = lv;
    }
    return top;
  }
}

/** 점에서 방향(dx, dy)으로 가다가 방 벽에 닿는 거리. 문 구간으로 나가면 벽이 없는 것으로 본다. */
function boundaryDistance(px: number, py: number, dx: number, dy: number, room: Room): number {
  let t = Infinity;
  let wall: Wall | null = null;
  if (dx > 1e-12) { const v = (room.width - px) / dx; if (v < t) { t = v; wall = 'right'; } }
  else if (dx < -1e-12) { const v = -px / dx; if (v < t) { t = v; wall = 'left'; } }
  if (dy > 1e-12) { const v = (room.depth - py) / dy; if (v < t) { t = v; wall = 'bottom'; } }
  else if (dy < -1e-12) { const v = -py / dy; if (v < t) { t = v; wall = 'top'; } }
  if (!wall) return Infinity;
  const off = wall === 'top' || wall === 'bottom' ? px + dx * t : py + dy * t;
  return room.doors.some(d => d.wall === wall && off > d.offset && off < d.offset + d.length) ? Infinity : t;
}

/** 점에서 방향(dx, dy)으로 가다가 처음 만나는 장애물(사각형 또는 방 벽)까지 거리. */
function rayDistance(px: number, py: number, dx: number, dy: number, room: Room, rects: Rect[]): number {
  let t = boundaryDistance(px, py, dx, dy, room);
  for (const r of rects) {
    let tmin = 0, tmax = t;
    if (Math.abs(dx) < 1e-12) {
      if (px < r.x || px > r.x + r.w) continue;
    } else {
      let t1 = (r.x - px) / dx, t2 = (r.x + r.w - px) / dx;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    }
    if (Math.abs(dy) < 1e-12) {
      if (py < r.y || py > r.y + r.h) continue;
    } else {
      let t1 = (r.y - py) / dy, t2 = (r.y + r.h - py) / dy;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    }
    if (tmin <= tmax && tmin < t) t = tmin;
  }
  return t;
}

/** 여러 방향으로 잰 폭 중 가장 짧은 것(그 자리를 지나는 가장 좁은 폭). */
const CHORD_DIRS: [number, number][] = Array.from({ length: 8 }, (_, i) => {
  const a = (i * Math.PI) / 8;
  return [Math.cos(a), Math.sin(a)];
});

function narrowestChord(p: Point, room: Room, rects: Rect[]): NarrowSpot {
  let best: NarrowSpot = { at: p, from: p, to: p, width: Infinity };
  for (const [dx, dy] of CHORD_DIRS) {
    const a = rayDistance(p.x, p.y, dx, dy, room, rects);
    const b = rayDistance(p.x, p.y, -dx, -dy, room, rects);
    if (Number.isFinite(a + b) && a + b < best.width) {
      best = {
        at: p,
        from: { x: p.x - dx * b, y: p.y - dy * b },
        to: { x: p.x + dx * a, y: p.y + dy * a },
        width: a + b,
      };
    }
  }
  return { ...best, width: Number.isFinite(best.width) ? Math.round(best.width) : Infinity };
}

/**
 * 통로 판정. 격자(gridCell/2) 각 칸 중심에서 가장 가까운 장애물(가구 본체·고정 요소·벽)까지 거리를 구하고,
 * 문 앞에서 각 가구 앞까지 가는 길 중 "가장 좁은 곳이 가장 넓은 길"을 찾는다(최대-최소 경로).
 * 사람은 가구 앞면에 맞닿을 때까지 다가갈 수 있으므로, 목적지 가구 자신은 마지막 자리에서 폭을 좁히지 않는다.
 * 격자 때문에 폭은 최대 한 칸(5cm)만큼 넉넉하게 나올 수 있다.
 */
export function analyzePassage(room: Room, layout: Layout, c: Criteria, opts: PassageOptions = {}): PassageResult {
  const cell = c.gridCell / 2;
  const cols = Math.max(1, Math.round(room.width / cell));
  const rows = Math.max(1, Math.round(room.depth / cell));
  const cw = room.width / cols, ch = room.depth / rows;
  const n = cols * rows;
  const center = (k: number): Point => ({ x: ((k % cols) + 0.5) * cw, y: (Math.floor(k / cols) + 0.5) * ch });

  const segs = wallSegments(room);
  const S = segs.length;
  const sax = new Float64Array(S), say = new Float64Array(S), sdx = new Float64Array(S), sdy = new Float64Array(S);
  segs.forEach(({ a, b }, i) => { sax[i] = a.x; say[i] = a.y; sdx[i] = b.x - a.x; sdy[i] = b.y - a.y; });

  // 문을 지나는 자리에서는 문틀(문 양옆 벽)까지 거리를 재지 않는다. 문 폭은 방이 정한 것이라 가구 배치로 바꿀 수 없다.
  const doorways = room.doors.map(d => ({
    rect: doorFrontRect(room, d, 0, d.length / 2),
    skip: segs.map((sg, i) => (sg.wall === d.wall && (Math.abs(sg.to - d.offset) < 1e-6 || Math.abs(sg.from - (d.offset + d.length)) < 1e-6) ? i : -1)).filter(i => i >= 0),
  }));
  const skipSeg = new Uint8Array(S);

  const obstacles: { id: string; rect: Rect }[] = [
    ...layout.furniture.map(f => ({ id: f.id, rect: footprint(f) })),
    ...(room.fixtures ?? []).map(fx => ({ id: fx.id, rect: { x: fx.x, y: fx.y, w: fx.width, h: fx.depth } })),
  ];
  const O = obstacles.length;
  const ox1 = new Float64Array(O), oy1 = new Float64Array(O), ox2 = new Float64Array(O), oy2 = new Float64Array(O);
  obstacles.forEach((o, i) => { ox1[i] = o.rect.x; oy1[i] = o.rect.y; ox2[i] = o.rect.x + o.rect.w; oy2[i] = o.rect.y + o.rect.h; });

  const base = new Float64Array(n);
  for (let j = 0; j < rows; j++) {
    const py = (j + 0.5) * ch;
    for (let i = 0; i < cols; i++) {
      const px = (i + 0.5) * cw;
      let d2 = Infinity;
      let skipping = false;
      for (const dw of doorways) {
        const r = dw.rect;
        if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
          for (const k of dw.skip) skipSeg[k] = 1;
          skipping = true;
        }
      }
      for (let s = 0; s < S; s++) {
        if (skipping && skipSeg[s]) continue;
        const dx = sdx[s]!, dy = sdy[s]!;
        const len2 = dx * dx + dy * dy;
        let t = len2 === 0 ? 0 : ((px - sax[s]!) * dx + (py - say[s]!) * dy) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = sax[s]! + t * dx - px, qy = say[s]! + t * dy - py;
        const q = qx * qx + qy * qy;
        if (q < d2) d2 = q;
      }
      for (let o = 0; o < O; o++) {
        const ex = Math.max(ox1[o]! - px, 0, px - ox2[o]!);
        const ey = Math.max(oy1[o]! - py, 0, py - oy2[o]!);
        const q = ex * ex + ey * ey;
        if (q < d2) d2 = q;
      }
      if (skipping) skipSeg.fill(0);
      base[j * cols + i] = Math.sqrt(d2);
    }
  }

  /** 사각형 r 안에 중심이 있는 칸들을 돈다. */
  const eachCellIn = (r: Rect, fn: (k: number, px: number, py: number) => void): void => {
    const i0 = Math.max(0, Math.ceil(r.x / cw - 0.5)), i1 = Math.min(cols - 1, Math.floor((r.x + r.w) / cw - 0.5));
    const j0 = Math.max(0, Math.ceil(r.y / ch - 0.5)), j1 = Math.min(rows - 1, Math.floor((r.y + r.h) / ch - 0.5));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * cols + i, (i + 0.5) * cw, (j + 0.5) * ch);
  };

  const starts: number[] = [];
  for (const door of room.doors) {
    eachCellIn(doorFrontRect(room, door, 0, c.gridCell), k => { if (base[k]! > 0) starts.push(k); });
  }

  const toWidth = (half: number): number => Math.floor(Math.min(2 * half + cell, WIDTH_CAP) / 5) * 5;

  // 문 앞에서 출발해 각 칸까지 "가장 좁은 곳이 가장 넓은 길"의 반폭(최대-최소 경로, 한 번만 계산)
  const best = new Float64Array(n).fill(-1);
  const parent = opts.detail ? new Int32Array(n).fill(-1) : null;
  const heap = new MaxHeap();
  for (const k of starts) {
    const v = base[k]!;
    if (v > best[k]!) { best[k] = v; heap.push(v, k); }
  }
  const relax = (m: number, v: number, from: number): void => {
    const b = base[m]!;
    const nv = v < b ? v : b;
    if (nv > 0 && nv > best[m]!) { best[m] = nv; if (parent) parent[m] = from; heap.push(nv, m); }
  };
  while (heap.size) {
    const v = heap.topPriority();
    const k = heap.pop();
    if (v < best[k]!) continue;
    const i = k % cols;
    if (i > 0) relax(k - 1, v, k);
    if (i < cols - 1) relax(k + 1, v, k);
    if (k >= cols) relax(k - cols, v, k);
    if (k + cols < n) relax(k + cols, v, k);
  }

  // 가구 앞에 닿았다 = 반폭 h인 사람이 그 칸까지 올 수 있고(best ≥ h), 그 자리에서 가구 앞면에 닿는다(가구까지 거리 ≤ h + 한 칸).
  // 따라서 앞 영역의 각 칸에서 가능한 반폭은 best[p]이고, 조건은 best[p] ≥ 가구까지 거리 − 한 칸.
  const perFurniture: PassageResult['perFurniture'] = [];
  for (const f of layout.furniture) {
    const fp = footprint(f);
    let half = -1;
    let reach = -1;
    for (const strip of accessStrips(f, WIDTH_CAP / 2 + cell)) {
      eachCellIn(strip, (k, px, py) => {
        const b = best[k]!;
        if (b <= half) return;
        const ex = Math.max(fp.x - px, 0, px - (fp.x + fp.w));
        const ey = Math.max(fp.y - py, 0, py - (fp.y + fp.h));
        if (b >= Math.hypot(ex, ey) - cell) { half = b; reach = k; }
      });
    }
    if (half <= 0 || reach < 0) {
      perFurniture.push({ id: f.id, width: null });
      continue;
    }
    const entry: PassageResult['perFurniture'][number] = { id: f.id, width: toWidth(half) };
    if (parent) {
      // 길을 거슬러 올라가며, 길의 폭을 정한 칸들(반폭이 가장 작은 칸들) 중 양쪽이 막힌 곳을 찾는다.
      const path: Point[] = [];
      const tight: number[] = [];
      for (let k = reach, guard = 0; k >= 0 && guard < n; k = parent[k]!, guard++) {
        path.push(center(k));
        if (base[k]! <= half + cell) tight.push(k);
      }
      path.reverse();
      entry.path = path;
      const rects = obstacles.map(o => o.rect);
      let narrow: NarrowSpot | undefined;
      for (const k of tight) {
        const spot = narrowestChord(center(k), room, rects);
        if (Number.isFinite(spot.width) && (!narrow || spot.width < narrow.width)) narrow = spot;
      }
      if (narrow) entry.narrow = narrow;
    }
    perFurniture.push(entry);
  }

  let width: number | null;
  if (!perFurniture.length) {
    const v = Math.max(0, ...starts.map(k => base[k]!));
    width = v > 0 ? toWidth(v) : null;
  } else if (perFurniture.some(p => p.width === null)) {
    width = null;
  } else {
    width = Math.min(...perFurniture.map(p => p.width as number));
  }
  return { width, perFurniture };
}
