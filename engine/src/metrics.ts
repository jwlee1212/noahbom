import { chairOf, leafAt, roomDoorSwing } from './actions.js';
import { DEFAULT_CRITERIA, type Criteria } from './criteria.js';
import { largestFreeRect } from './freeFloor.js';
import { fixtureRect, footprint, wallPoint } from './furniture.js';
import { EPS, pointRectDistance, polygonBounds } from './geometry.js';
import { chairAt, doorOpening } from './motion.js';
import type { Layout, Point, Rect, Room, Wall } from './types.js';

/**
 * 같은 방인데 왜 더 넓어 보일까(기획서 9-2). 두 배치를 비교할 때는 같은 격자·사람 반지름·문/의자 상태로 잰다.
 * 상태는 통로(8-3)와 같다: 의자는 넣어 두고, 방문은 실제로 열 수 있는 만큼 연다.
 */
export interface SpaceMetrics {
  /** 방 바닥 넓이(cm²). */
  roomArea: number;
  /** 방 넓이에서 가구 본체·고정물 바닥 외곽의 합집합을 뺀 넓이(cm², 정확값). 의자·동작 여유는 따로 둔다. */
  freeArea: number;
  /** 빈칸 중 변으로 이어진 가장 큰 덩어리(cm²). 칸에 조금이라도 걸치면 찬 칸으로 보는 보수적 근삿값. */
  largestRegion: number;
  /** 가장 넓게 펼 곳: 어디든 가장 큰 빈 직사각형. 구석일 수 있다. */
  largestRect: Rect;
  /** 방 가운데를 품는 가장 큰 빈 직사각형. 가운데에 가구가 있으면 null. */
  centerRect: Rect | null;
  /** 방문과 이어진, 사람(반지름 radius) 중심이 설 수 있는 곳의 넓이(cm²). 방문이 없으면 null. */
  accessibleArea: number | null;
  /** 그 사람이 몸으로 닿는 바닥(중심이 설 수 있는 곳을 반지름만큼 넓힌 곳 중 빈 바닥) 넓이(cm²). 방문이 없으면 null. */
  reachableFloor: number | null;
  /** 계산 격자(cm). */
  cell: number;
  /** 사람 반지름(cm). */
  radius: number;
}

export interface MetricsOptions {
  /** 격자 한 칸(cm). 기본은 판정 격자의 절반. 비교하는 두 배치는 같은 값을 써야 한다. */
  cell?: number;
}

function clip(r: Rect, room: Room): Rect {
  const x0 = Math.max(0, r.x), y0 = Math.max(0, r.y);
  const x1 = Math.min(room.width, r.x + r.w), y1 = Math.min(room.depth, r.y + r.h);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

/** 축 정렬 사각형 합집합의 넓이(좌표 압축, 정확값). */
export function unionArea(rs: Rect[]): number {
  const list = rs.filter(r => r.w > EPS && r.h > EPS);
  const xs = [...new Set(list.flatMap(r => [r.x, r.x + r.w]))].sort((a, b) => a - b);
  let area = 0;
  for (let i = 0; i + 1 < xs.length; i++) {
    const x0 = xs[i]!, x1 = xs[i + 1]!, mid = (x0 + x1) / 2;
    const ivs = list.filter(r => r.x < mid && r.x + r.w > mid).map(r => [r.y, r.y + r.h] as const).sort((a, b) => a[0] - b[0]);
    let cov = 0, s = 0, e = -Infinity;
    for (const [a, b] of ivs) {
      if (a > e) { if (e > s) cov += e - s; s = a; e = b; } else if (b > e) e = b;
    }
    if (e > s) cov += e - s;
    area += cov * (x1 - x0);
  }
  return area;
}

function segDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = dx * dx + dy * dy;
  const t = L < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

const WALLS: Wall[] = ['top', 'right', 'bottom', 'left'];

/** 벽에서 방문 구간을 뺀 조각들(선분). 문설주는 그대로 남는다. */
function wallPieces(room: Room): [Point, Point][] {
  const out: [Point, Point][] = [];
  for (const wall of WALLS) {
    const len = wall === 'top' || wall === 'bottom' ? room.width : room.depth;
    const ds = room.doors.filter(d => d.wall === wall).sort((a, b) => a.offset - b.offset);
    let s = 0;
    for (const d of ds) {
      if (d.offset > s + EPS) out.push([wallPoint(room, wall, s, 0), wallPoint(room, wall, d.offset, 0)]);
      s = Math.max(s, d.offset + d.length);
    }
    if (s < len - EPS) out.push([wallPoint(room, wall, s, 0), wallPoint(room, wall, len, 0)]);
  }
  return out;
}

export function spaceMetrics(room: Room, layout: Layout, c: Criteria = DEFAULT_CRITERIA, opts: MetricsOptions = {}): SpaceMetrics {
  const cell = opts.cell ?? c.gridCell / 2;
  const radius = c.passageWidth / 2;
  const roomArea = room.width * room.depth;
  const bodies = [...layout.furniture.map(footprint), ...(room.fixtures ?? []).map(fixtureRect)];
  const inside = bodies.map(r => clip(r, room)).filter(r => r.w > EPS && r.h > EPS);
  const freeArea = roomArea - unionArea(inside);

  // 격자: 칸에 조금이라도 걸치면 찬 칸(보수적).
  const cols = Math.max(1, Math.round(room.width / cell));
  const rows = Math.max(1, Math.round(room.depth / cell));
  const cw = room.width / cols, ch = room.depth / rows;
  const N = cols * rows;
  const full = new Uint8Array(N);
  for (const r of inside) {
    const i0 = Math.max(0, Math.floor((r.x + EPS) / cw)), i1 = Math.min(cols - 1, Math.ceil((r.x + r.w - EPS) / cw) - 1);
    const j0 = Math.max(0, Math.floor((r.y + EPS) / ch)), j1 = Math.min(rows - 1, Math.ceil((r.y + r.h - EPS) / ch) - 1);
    for (let j = j0; j <= j1; j++) full.fill(1, j * cols + i0, j * cols + i1 + 1);
  }

  // 변으로 이어진 가장 큰 빈 덩어리
  const seen = new Uint8Array(N);
  const queue = new Int32Array(N);
  let largestCells = 0;
  for (let k = 0; k < N; k++) {
    if (full[k] || seen[k]) continue;
    let head = 0, tail = 0, n = 0;
    queue[tail++] = k; seen[k] = 1;
    while (head < tail) {
      const q = queue[head++]!;
      n++;
      const i = q % cols, j = (q - i) / cols;
      const nb = [i > 0 ? q - 1 : -1, i < cols - 1 ? q + 1 : -1, j > 0 ? q - cols : -1, j < rows - 1 ? q + cols : -1];
      for (const t of nb) if (t >= 0 && !full[t] && !seen[t]) { seen[t] = 1; queue[tail++] = t; }
    }
    if (n > largestCells) largestCells = n;
  }

  // 방 가운데를 품는 가장 큰 빈 직사각형: 위·아래 행 쌍마다 열이 비었는지 누적해 가운데 열에서 좌우로 넓힌다.
  const pre = new Int32Array((rows + 1) * cols);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) pre[(j + 1) * cols + i] = pre[j * cols + i]! + full[j * cols + i]!;
  const colFull = (i: number, top: number, bottom: number) => pre[(bottom + 1) * cols + i]! - pre[top * cols + i]! > 0;
  const ci = Math.min(cols - 1, Math.floor(room.width / 2 / cw));
  const cj = Math.min(rows - 1, Math.floor(room.depth / 2 / ch));
  let centerRect: Rect | null = null;
  let centerArea = 0;
  if (!full[cj * cols + ci]) {
    for (let top = cj; top >= 0 && !colFull(ci, top, cj); top--) {
      for (let bottom = cj; bottom < rows && !colFull(ci, top, bottom); bottom++) {
        let l = ci, r = ci;
        while (l > 0 && !colFull(l - 1, top, bottom)) l--;
        while (r < cols - 1 && !colFull(r + 1, top, bottom)) r++;
        const area = (r - l + 1) * cw * (bottom - top + 1) * ch;
        if (area > centerArea + 1e-9) {
          centerArea = area;
          centerRect = { x: l * cw, y: top * ch, w: (r - l + 1) * cw, h: (bottom - top + 1) * ch };
        }
      }
    }
  }

  // 들어가 설 수 있는 곳: 방문과 이어진 사람 중심 영역(통로와 같은 상태).
  let accessibleArea: number | null = null;
  let reachableFloor: number | null = null;
  if (room.doors.length) {
    const boxes: Rect[] = [...bodies];
    for (const f of layout.furniture) {
      if (f.kind !== 'desk') continue;
      const p = chairAt(f, chairOf(f, c).inReach, c);
      if (p) boxes.push(polygonBounds(p));
    }
    const segs: [Point, Point][] = wallPieces(room);
    for (const d of room.doors) {
      const sw = roomDoorSwing(room, d);
      if (!sw) continue;
      const { angle } = doorOpening(room, layout, `roomDoor:${d.id}`, {}, c);
      const leaf = leafAt(sw, angle);
      segs.push([leaf[0]!, leaf[1]!]);
    }
    const valid = new Uint8Array(N);
    const at = (k: number): Point => { const i = k % cols, j = (k - i) / cols; return { x: (i + 0.5) * cw, y: (j + 0.5) * ch }; };
    for (let k = 0; k < N; k++) {
      const p = at(k);
      let ok = true;
      for (const b of boxes) if (pointRectDistance(p, b) < radius - EPS) { ok = false; break; }
      if (ok) for (const [a, b] of segs) if (segDist(p, a, b) < radius - EPS) { ok = false; break; }
      valid[k] = ok ? 1 : 0;
    }
    // 문 선에서 시작해 변으로 이어진 중심 영역
    const thresholds = room.doors.map(d => [wallPoint(room, d.wall, d.offset, 0), wallPoint(room, d.wall, d.offset + d.length, 0)] as const);
    const reach = new Uint8Array(N);
    let head = 0, tail = 0;
    for (let k = 0; k < N; k++) {
      if (!valid[k]) continue;
      const p = at(k);
      if (thresholds.some(([a, b]) => segDist(p, a, b) <= radius + Math.max(cw, ch) + EPS)) { reach[k] = 1; queue[tail++] = k; }
    }
    while (head < tail) {
      const q = queue[head++]!;
      const i = q % cols, j = (q - i) / cols;
      const nb = [i > 0 ? q - 1 : -1, i < cols - 1 ? q + 1 : -1, j > 0 ? q - cols : -1, j < rows - 1 ? q + cols : -1];
      for (const t of nb) if (t >= 0 && valid[t] && !reach[t]) { reach[t] = 1; queue[tail++] = t; }
    }
    accessibleArea = tail * cw * ch;
    // 몸이 닿는 바닥: 중심 칸에서 반지름 안에 들어오는 빈 칸
    const touched = new Uint8Array(N);
    const ri = Math.ceil(radius / cw), rj = Math.ceil(radius / ch);
    for (let n = 0; n < tail; n++) {
      const q = queue[n]!;
      const i = q % cols, j = (q - i) / cols;
      for (let dj = -rj; dj <= rj; dj++) {
        const jj = j + dj;
        if (jj < 0 || jj >= rows) continue;
        for (let di = -ri; di <= ri; di++) {
          const ii = i + di;
          if (ii < 0 || ii >= cols || Math.hypot(di * cw, dj * ch) > radius + EPS) continue;
          touched[jj * cols + ii] = 1;
        }
      }
    }
    let t = 0;
    for (let k = 0; k < N; k++) if (touched[k] && !full[k]) t++;
    reachableFloor = t * cw * ch;
  }

  return {
    roomArea, freeArea,
    largestRegion: largestCells * cw * ch,
    largestRect: largestFreeRect(room, inside, cell),
    centerRect, accessibleArea, reachableFloor, cell, radius,
  };
}

/** ㎡ 표시(소수 한 자리). */
export function m2(cm2: number): string {
  return `${(cm2 / 10000).toFixed(1)}㎡`;
}
