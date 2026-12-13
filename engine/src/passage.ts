import { chairOf, leafAt, roomDoorSwing } from './actions.js';
import type { Criteria } from './criteria.js';
import { accessStrips, doorFrontRect, fixtureRect, footprint, furnitureName, wallPoint } from './furniture.js';
import { EPS, polygonBounds, signedGap } from './geometry.js';
import { chairAt, doorOpening, type MotionState } from './motion.js';
import type { Layout, Point, Polygon, Rect, Room, ShapeRef, Wall } from './types.js';

/**
 * 통로(기획서 8-3). 사람을 반지름 r인 원판으로 보고 “사람 중심이 갈 수 있는 곳”(구성 공간)에서 길을 찾는다.
 *
 * 1. 상태 고정: 방문은 실제로 열 수 있는 각도까지 열고, 의자는 지금 자리(기본은 넣음)에 둔다. 지나간 문 궤적은 막지 않는다.
 * 2. 폭 반영: 중심에서 장애물(가구 본체·고정물·열린 문짝·의자)과 벽 조각까지 최단거리로 검사한다.
 * 3. 진입: 방문 구간은 벽에서 빼고 양쪽 문설주는 그대로 둔다. 사람 중심이 문 선을 지나야 들어온다.
 * 4. 목적지: 가구의 쓰는 쪽(침대 옆·발치, 책상 의자 쪽, 옷장 앞) 서는 자리. 뒤편에 닿은 것은 세지 않는다.
 * 5. 탐색: 격자 노드만이 아니라 이웃을 잇는 선분 전체가 장애물에서 r 이상 떨어졌는지 본다(하한, 찾은 길은 실제로 지나갈 수 있다).
 *    마주 보는 두 장애물 틈의 가운데에 격자선을 더해 59·60·61cm 같은 경계를 격자 운에 맡기지 않는다.
 * 6. 경계 재검사: 하한이 r을 넘지 못하면 칸마다 “그 안 어디에서도 이보다 여유롭지 않다”는 상한을 구해 막힘을 증명한다.
 *    둘 다 결론을 못 내면 격자를 절반으로 줄이고 대각선을 더해 다시 본다. 그래도 걸치면 ‘확인 필요’다.
 */

export type PassageStatus = 'ok' | 'tight' | 'blocked' | 'uncertain';

/** 길에서 가장 좁은 곳. */
export interface NarrowSpot {
  at: Point;
  /** 좁은 곳 양쪽 장애물 위의 점. 치수선을 그릴 때 쓴다. */
  from: Point;
  to: Point;
  /** 양 끝 사이 거리(cm, 반올림). */
  width: number;
}

export interface PassageTarget {
  id: string;
  /** 문에서 이 가구 앞까지 병목이 가장 넓은 길의 폭(cm, 내림). 방문 자체의 폭은 빼고 잰다. 길이 없으면 null. */
  width: number | null;
  /** 반지름 r인 사람이 지나갈 수 있는지(명목값). 오차는 evaluate가 더한다. */
  status: PassageStatus;
  /** 사람 중심이 이 가구 앞까지 갈 때 확보되는 여유 반지름의 [하한, 상한](cm). 상한은 판정에 필요할 때만 구한다. */
  radius: [number, number];
  /** 여유 반지름 추정값(병목 틈의 절반을 격자 오차 안에서 쓴다). 오차 범위와 견줄 때 쓴다. */
  estimate: number;
  /** 병목을 만든 두 도형과 이름(간격을 잴 곳). */
  pair?: [ShapeRef, ShapeRef];
  names?: [string, string];
  /** 병목 두 도형 사이 거리(cm). */
  pairGap?: number;
  /** 병목이 방문 앞(문설주·문짝 포함)이면 그 문 id. */
  atDoor?: string;
  /** detail일 때만: 문 → 가구 앞까지 찾은 길. */
  path?: Point[];
  /** detail일 때만: 그 길에서 가장 좁은 곳. */
  narrow?: NarrowSpot;
}

export interface PassageResult {
  /** 모든 가구 앞까지의 폭 중 가장 좁은 것(cm). 막힌 곳이 있으면 null. */
  width: number | null;
  /** 방문이 없으면 입구 경로는 검사하지 않는다. */
  checked: boolean;
  perFurniture: PassageTarget[];
  /** 실제로 쓴 격자 간격(cm). 경계를 다시 보면 두 개. */
  grids: number[];
}

export interface PassageOptions {
  /** 길과 가장 좁은 곳까지 구한다(화면 표시용). */
  detail?: boolean;
  /** 의자·문 상태. 기본은 의자 넣음, 방문은 열 수 있는 만큼. */
  state?: MotionState;
  /** false면 경계 재검사(격자 세분화)를 하지 않고, 결론이 안 난 곳은 바로 ‘확인 필요’로 둔다(추천 탐색용). */
  refine?: boolean;
}

/** 이보다 넓은 통로는 같은 값으로 본다. */
const WIDTH_CAP = 200;
const CAP = WIDTH_CAP / 2;
/** 사람 몸 가장자리에서 가구까지 이만큼 안이면 가구 앞에 섰다고 본다(cm). */
const REACH = 10;

const WALLS: Wall[] = ['top', 'right', 'bottom', 'left'];

// ───────────────────────── 장애물 ─────────────────────────

interface Ob {
  x1: number; y1: number; x2: number; y2: number;
  /** 축 정렬 상자가 아니면 볼록 다각형(선분 포함). */
  poly: Polygon | null;
  ref: ShapeRef;
  id: string | null;
  name: string;
  /** 이 벽 조각이 문설주인 방문들(비트). 문 폭을 빼고 잴 때 문 앞에서는 보지 않는다. */
  jamb: number;
  /** 벽 조각 끝 중 방문과 맞닿은 끝(문설주). */
  ends?: { at: Point; door: string; end: 'start' | 'end' }[];
}

function buildObstacles(room: Room, layout: Layout, c: Criteria, state: MotionState): Ob[] {
  const obs: Ob[] = [];
  const box = (r: Rect, ref: ShapeRef, id: string | null, name: string): void => {
    obs.push({ x1: r.x, y1: r.y, x2: r.x + r.w, y2: r.y + r.h, poly: null, ref, id, name, jamb: 0 });
  };
  for (const f of layout.furniture) box(footprint(f), { t: 'body', id: f.id }, f.id, furnitureName(f));
  for (const fx of room.fixtures ?? []) box(fixtureRect(fx), { t: 'body', id: fx.id }, fx.id, fx.name);
  const out = new Set(state.chairsOut ?? []);
  const desks = layout.furniture.filter(f => f.kind === 'desk');
  for (const f of desks) {
    const ch = chairOf(f, c);
    const isOut = out.has(f.id);
    const p = chairAt(f, isOut ? ch.outReach : ch.inReach, c);
    if (p) box(polygonBounds(p), { t: 'action', id: `chair:${f.id}`, part: isOut ? 'end' : 'start' }, f.id, desks.length > 1 ? `${furnitureName(f)} 의자` : '의자');
  }
  for (const d of room.doors) {
    const sw = roomDoorSwing(room, d);
    if (!sw) continue;
    const { angle } = doorOpening(room, layout, `roomDoor:${d.id}`, state, c);
    const leaf = leafAt(sw, angle);
    const b = polygonBounds(leaf);
    const axis = b.w < 1e-9 || b.h < 1e-9;
    obs.push({ x1: b.x, y1: b.y, x2: b.x + b.w, y2: b.y + b.h, poly: axis ? null : leaf, ref: { t: 'action', id: `roomDoor:${d.id}`, part: 'end' }, id: d.id, name: '방문 문짝', jamb: 0 });
  }
  for (const wall of WALLS) {
    const len = wall === 'top' || wall === 'bottom' ? room.width : room.depth;
    const ds = room.doors.map((d, k) => ({ d, k })).filter(x => x.d.wall === wall).sort((a, b) => a.d.offset - b.d.offset);
    const piece = (s0: number, s1: number, before: { d: Room['doors'][number]; k: number } | null, after: { d: Room['doors'][number]; k: number } | null): void => {
      const a = wallPoint(room, wall, s0, 0), b = wallPoint(room, wall, s1, 0);
      const ends: NonNullable<Ob['ends']> = [];
      let jamb = 0;
      if (before) { jamb |= 1 << before.k; ends.push({ at: a, door: before.d.id, end: 'end' }); }
      if (after) { jamb |= 1 << after.k; ends.push({ at: b, door: after.d.id, end: 'start' }); }
      obs.push({
        x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y), poly: null,
        ref: { t: 'wall', side: wall }, id: null, name: '벽', jamb, ends,
      });
    };
    let s = 0;
    let prev: { d: Room['doors'][number]; k: number } | null = null;
    for (const x of ds) {
      if (x.d.offset > s + 1e-9) piece(s, x.d.offset, prev, x);
      s = Math.max(s, x.d.offset + x.d.length);
      prev = x;
    }
    if (s < len - 1e-9) piece(s, len, prev, null);
  }
  return obs;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function segPt(ax: number, ay: number, bx: number, by: number, px: number, py: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / l2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ax + t * dx - px, qy = ay + t * dy - py;
  return Math.sqrt(qx * qx + qy * qy);
}

function insideConvex(p: Polygon, px: number, py: number): boolean {
  let sign = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!, b = p[(i + 1) % p.length]!;
    const cr = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
    if (Math.abs(cr) < 1e-12) continue;
    const s = cr > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

function ptDist(o: Ob, px: number, py: number): number {
  if (!o.poly) {
    const dx = Math.max(o.x1 - px, 0, px - o.x2), dy = Math.max(o.y1 - py, 0, py - o.y2);
    return Math.sqrt(dx * dx + dy * dy);
  }
  const p = o.poly;
  if (p.length >= 3 && insideConvex(p, px, py)) return 0;
  let best = Infinity;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!, b = p[(i + 1) % p.length]!;
    const d = segPt(a.x, a.y, b.x, b.y, px, py);
    if (d < best) best = d;
  }
  return best;
}

function closestOn(o: Ob, px: number, py: number): Point {
  if (!o.poly) return { x: clamp(px, o.x1, o.x2), y: clamp(py, o.y1, o.y2) };
  const p = o.poly;
  if (p.length >= 3 && insideConvex(p, px, py)) return { x: px, y: py };
  let best = Infinity;
  let out: Point = p[0]!;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!, b = p[(i + 1) % p.length]!;
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : clamp(((px - a.x) * dx + (py - a.y) * dy) / l2, 0, 1);
    const q = { x: a.x + t * dx, y: a.y + t * dy };
    const d = Math.hypot(q.x - px, q.y - py);
    if (d < best) { best = d; out = q; }
  }
  return out;
}

function segHitsBox(ax: number, ay: number, bx: number, by: number, o: Ob): boolean {
  if (Math.max(ax, bx) < o.x1 || Math.min(ax, bx) > o.x2 || Math.max(ay, by) < o.y1 || Math.min(ay, by) > o.y2) return false;
  const nx = -(by - ay), ny = bx - ax;
  const s = ax * nx + ay * ny;
  const c1 = o.x1 * nx + o.y1 * ny, c2 = o.x2 * nx + o.y1 * ny, c3 = o.x1 * nx + o.y2 * ny, c4 = o.x2 * nx + o.y2 * ny;
  return Math.min(c1, c2, c3, c4) <= s && s <= Math.max(c1, c2, c3, c4);
}

/** 선분(격자 이웃을 잇는 길)과 장애물 사이 최단거리. */
function segDist(o: Ob, ax: number, ay: number, bx: number, by: number): number {
  if (!o.poly) {
    if (ay === by) {
      const xa = Math.min(ax, bx), xb = Math.max(ax, bx);
      const dx = Math.max(o.x1 - xb, 0, xa - o.x2), dy = Math.max(o.y1 - ay, 0, ay - o.y2);
      return Math.sqrt(dx * dx + dy * dy);
    }
    if (ax === bx) {
      const ya = Math.min(ay, by), yb = Math.max(ay, by);
      const dx = Math.max(o.x1 - ax, 0, ax - o.x2), dy = Math.max(o.y1 - yb, 0, ya - o.y2);
      return Math.sqrt(dx * dx + dy * dy);
    }
    if (segHitsBox(ax, ay, bx, by, o)) return 0;
    return Math.min(
      ptDist(o, ax, ay), ptDist(o, bx, by),
      segPt(ax, ay, bx, by, o.x1, o.y1), segPt(ax, ay, bx, by, o.x2, o.y1),
      segPt(ax, ay, bx, by, o.x1, o.y2), segPt(ax, ay, bx, by, o.x2, o.y2),
    );
  }
  return Math.max(0, signedGap([{ x: ax, y: ay }, { x: bx, y: by }], o.poly));
}

function bboxGap(x1: number, y1: number, x2: number, y2: number, o: Ob): number {
  const dx = Math.max(o.x1 - x2, 0, x1 - o.x2), dy = Math.max(o.y1 - y2, 0, y1 - o.y2);
  return Math.sqrt(dx * dx + dy * dy);
}

// ───────────────────────── 격자 ─────────────────────────

/** 마주 보는 두 상자 틈의 가운데(사람이 가장 여유롭게 지나는 선)를 격자선으로 쓴다. */
function criticalLines(obs: Ob[], maxGap: number): { xs: number[]; ys: number[] } {
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i < obs.length; i++) {
    const A = obs[i]!;
    if (A.poly) continue;
    for (let j = i + 1; j < obs.length; j++) {
      const B = obs[j]!;
      if (B.poly) continue;
      const gx = Math.max(B.x1 - A.x2, A.x1 - B.x2);
      const gy = Math.max(B.y1 - A.y2, A.y1 - B.y2);
      const mx = B.x1 - A.x2 >= A.x1 - B.x2 ? (A.x2 + B.x1) / 2 : (B.x2 + A.x1) / 2;
      const my = B.y1 - A.y2 >= A.y1 - B.y2 ? (A.y2 + B.y1) / 2 : (B.y2 + A.y1) / 2;
      if (gx > EPS && gy <= EPS) { if (gx <= maxGap) xs.push(mx); }
      else if (gy > EPS && gx <= EPS) { if (gy <= maxGap) ys.push(my); }
      else if (gx > EPS && gy > EPS && Math.hypot(gx, gy) <= maxGap) { xs.push(mx); ys.push(my); }
    }
  }
  return { xs, ys };
}

function lines(len: number, h: number, extra: number[]): number[] {
  const n = Math.max(1, Math.round(len / h));
  const all: number[] = [];
  for (let i = 0; i <= n; i++) all.push((len * i) / n);
  for (const v of extra) if (v > 1e-6 && v < len - 1e-6) all.push(v);
  all.sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of all) if (!out.length || v - out[out.length - 1]! > 1e-6) out.push(v);
  return out;
}

interface Grid {
  h: number;
  diag: boolean;
  xs: number[];
  ys: number[];
  nx: number;
  ny: number;
  /** 노드에서 가장 가까운 장애물까지 거리(문설주 포함 / 문 앞에서 문설주 뺌)와 그 장애물. */
  cF: Float64Array;
  cM: Float64Array;
  aF: Int32Array;
  aM: Int32Array;
  /** 노드마다 가까운 장애물 셋(상한 계산용). */
  near: Int32Array;
  zone: Int32Array;
  /** 노드에서 나가는 네 이웃 선분(E, S, SE, SW)의 최단거리와 그 장애물. 없으면 -1. */
  eF: Float64Array;
  eM: Float64Array;
  eAF: Int32Array;
  eAM: Int32Array;
}

const DIR = [[1, 0], [0, 1], [1, 1], [-1, 1]] as const;

/**
 * metric=false면 문설주를 뺀 값은 구하지 않는다. floor보다 여유가 작은 노드에서 나가는 선분은 계산하지 않고 막힌 것으로 둔다
 * (재검사는 r 이상인 길만 찾으면 되고, 막힌 것으로 두면 하한이 낮아질 뿐 틀리지 않는다).
 */
function buildGrid(room: Room, obs: Ob[], zones: Rect[], h: number, diag: boolean, crit: { xs: number[]; ys: number[] }, metric = true, floor = 0): Grid {
  const xs = lines(room.width, h, crit.xs), ys = lines(room.depth, h, crit.ys);
  const nx = xs.length, ny = ys.length, n = nx * ny;
  const cF = new Float64Array(n), cM = new Float64Array(n), aF = new Int32Array(n), aM = new Int32Array(n);
  const near = new Int32Array(n * 3).fill(-1);
  const zone = new Int32Array(n);
  const O = obs.length;
  for (let j = 0; j < ny; j++) {
    const py = ys[j]!;
    for (let i = 0; i < nx; i++) {
      const px = xs[i]!;
      const k = j * nx + i;
      let z = 0;
      zones.forEach((r, d) => { if (px >= r.x - 1e-9 && px <= r.x + r.w + 1e-9 && py >= r.y - 1e-9 && py <= r.y + r.h + 1e-9) z |= 1 << d; });
      zone[k] = z;
      let dF = Infinity, dM = Infinity, iF = -1, iM = -1;
      let n0 = -1, n1 = -1, n2 = -1, d0 = Infinity, d1 = Infinity, d2 = Infinity;
      for (let o = 0; o < O; o++) {
        const ob = obs[o]!;
        const d = ptDist(ob, px, py);
        if (d < dF) { dF = d; iF = o; }
        if (metric && (z & ob.jamb) === 0 && d < dM) { dM = d; iM = o; }
        if (d < d2) {
          if (d < d0) { n2 = n1; d2 = d1; n1 = n0; d1 = d0; n0 = o; d0 = d; }
          else if (d < d1) { n2 = n1; d2 = d1; n1 = o; d1 = d; }
          else { n2 = o; d2 = d; }
        }
      }
      cF[k] = dF; aF[k] = iF;
      if (metric) { cM[k] = dM; aM[k] = iM; } else { cM[k] = dF; aM[k] = iF; }
      near[k * 3] = n0; near[k * 3 + 1] = n1; near[k * 3 + 2] = n2;
    }
  }
  const eF = new Float64Array(n * 4).fill(-1), eAF = new Int32Array(n * 4).fill(-1);
  const eM = metric ? new Float64Array(n * 4).fill(-1) : eF, eAM = metric ? new Int32Array(n * 4).fill(-1) : eAF;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      for (let d = 0; d < (diag ? 4 : 2); d++) {
        const i2 = i + DIR[d]![0], j2 = j + DIR[d]![1];
        if (i2 < 0 || i2 >= nx || j2 >= ny) continue;
        const m = j2 * nx + i2;
        const e = k * 4 + d;
        let bF = Math.min(cF[k]!, cF[m]!), bM = Math.min(cM[k]!, cM[m]!);
        let oF = cF[k]! <= cF[m]! ? aF[k]! : aF[m]!, oM = cM[k]! <= cM[m]! ? aM[k]! : aM[m]!;
        if (bM <= floor) { eF[e] = 0; eM[e] = 0; eAF[e] = oF; eAM[e] = oM; continue; }
        const ax = xs[i]!, ay = ys[j]!, bx = xs[i2]!, by = ys[j2]!;
        const x1 = Math.min(ax, bx), x2 = Math.max(ax, bx), y1 = Math.min(ay, by), y2 = Math.max(ay, by);
        const zm = zone[k]! | zone[m]!;
        for (let o = 0; o < O; o++) {
          const ob = obs[o]!;
          const g = bboxGap(x1, y1, x2, y2, ob);
          if (g >= bM) continue;
          const skipM = !metric || (zm & ob.jamb) !== 0;
          if (g >= bF && skipM) continue;
          const dd = segDist(ob, ax, ay, bx, by);
          if (dd < bF) { bF = dd; oF = o; }
          if (!skipM && dd < bM) { bM = dd; oM = o; }
        }
        if (bF <= floor) bF = 0;
        eF[e] = bF; eAF[e] = oF;
        if (metric) { eM[e] = bM; eAM[e] = oM; }
      }
    }
  }
  return { h, diag, xs, ys, nx, ny, cF, cM, aF, aM, near, zone, eF, eM, eAF, eAM };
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

interface Search {
  best: Float64Array;
  /** 병목: 선분 번호(≥0) 또는 출발 노드(-2-노드). */
  bott: Int32Array;
  parent: Int32Array | null;
}

/** 출발점들에서 각 노드까지 “가장 좁은 곳이 가장 넓은 길”(최대-최소 경로). 선분 전체의 여유로 잰다. */
function widest(g: Grid, sources: [number, number][], metric: boolean, withParent: boolean, floor = 0): Search {
  const { nx, ny } = g;
  const n = nx * ny;
  const E = metric ? g.eM : g.eF;
  const best = new Float64Array(n).fill(-1);
  const bott = new Int32Array(n).fill(-1);
  const parent = withParent ? new Int32Array(n).fill(-1) : null;
  const heap = new MaxHeap();
  for (const [k, v] of sources) {
    if (v > best[k]!) { best[k] = v; bott[k] = -2 - k; heap.push(v, k); }
  }
  let v = 0, k = 0;
  const go = (m: number, e: number): void => {
    const ve = E[e]!;
    if (!(ve > 0)) return;
    const nv = ve < v ? ve : v;
    if (nv > best[m]!) {
      best[m] = nv;
      bott[m] = ve < v ? e : bott[k]!;
      if (parent) parent[m] = k;
      heap.push(nv, m);
    }
  };
  while (heap.size) {
    v = heap.topPriority();
    if (v <= floor) break;
    k = heap.pop();
    if (v < best[k]!) continue;
    const i = k % nx, j = (k - i) / nx;
    if (i < nx - 1) go(k + 1, k * 4);
    if (j < ny - 1) go(k + nx, k * 4 + 1);
    if (i > 0) go(k - 1, (k - 1) * 4);
    if (j > 0) go(k - nx, (k - nx) * 4 + 1);
    if (g.diag) {
      if (i < nx - 1 && j < ny - 1) go(k + nx + 1, k * 4 + 2);
      if (i > 0 && j < ny - 1) go(k + nx - 1, k * 4 + 3);
      if (i > 0 && j > 0) go(k - nx - 1, (k - nx - 1) * 4 + 2);
      if (i < nx - 1 && j > 0) go(k - nx + 1, (k - nx + 1) * 4 + 3);
    }
  }
  return { best, bott, parent };
}

function edgeEnds(g: Grid, e: number): [number, number] {
  const k = e >> 2, d = e & 3;
  const i = k % g.nx, j = (k - i) / g.nx;
  return [k, (j + DIR[d]![1]) * g.nx + i + DIR[d]![0]];
}

function nodePoint(g: Grid, k: number): Point {
  const i = k % g.nx;
  return { x: g.xs[i]!, y: g.ys[(k - i) / g.nx]! };
}

/** 문 선 위(문설주 사이)의 노드: 사람 중심이 여기를 지나야 방에 들어온다. */
function doorLineSources(g: Grid, room: Room): [number, number][] {
  const out: [number, number][] = [];
  for (const d of room.doors) {
    const a = d.offset + 1e-9, b = d.offset + d.length - 1e-9;
    if (d.wall === 'top' || d.wall === 'bottom') {
      const j = d.wall === 'top' ? 0 : g.ny - 1;
      for (let i = 0; i < g.nx; i++) if (g.xs[i]! > a && g.xs[i]! < b) out.push([j * g.nx + i, g.cF[j * g.nx + i]!]);
    } else {
      const i = d.wall === 'left' ? 0 : g.nx - 1;
      for (let j = 0; j < g.ny; j++) if (g.ys[j]! > a && g.ys[j]! < b) out.push([j * g.nx + i, g.cF[j * g.nx + i]!]);
    }
  }
  return out;
}

function lowerIndex(a: number[], v: number): number {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m]! < v) lo = m + 1; else hi = m; }
  return lo;
}

function upperIndex(a: number[], v: number): number {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m]! <= v) lo = m + 1; else hi = m; }
  return lo - 1;
}

interface Dest {
  id: string;
  targets: number[];
  strips: Rect[];
}

/**
 * 가구 앞에 선 사람 중 가장 여유로운 값(하한).
 * verdict: 가구에서 r+REACH 안에 선 자리만 본다(그 자리에 r인 사람이 설 수 있어야 한다).
 * metric: 여유가 ρ인 사람이 가구에 ρ+REACH 안까지 다가가면 도착으로 본다(폭을 잴 때).
 */
function lowerFor(g: Grid, s: Search, dest: Dest, obs: Ob[], r: number, metric: boolean): { v: number; q: number } {
  let v = -1, q = -1;
  for (const strip of dest.strips) {
    const i0 = lowerIndex(g.xs, strip.x - 1e-9), i1 = upperIndex(g.xs, strip.x + strip.w + 1e-9);
    const j0 = lowerIndex(g.ys, strip.y - 1e-9), j1 = upperIndex(g.ys, strip.y + strip.h + 1e-9);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * g.nx + i;
        const b = s.best[k]!;
        if (b <= v) continue;
        let dT = Infinity;
        for (const t of dest.targets) dT = Math.min(dT, ptDist(obs[t]!, g.xs[i]!, g.ys[j]!));
        if (metric ? b >= dT - REACH : dT <= r + REACH) { v = b; q = k; }
      }
    }
  }
  return { v, q };
}

// ───────────────────────── 상한(막힘 증명) ─────────────────────────

interface Upper {
  /** 칸 안 어디에서도 여유가 이보다 크지 않다. */
  U: Float64Array;
  uA: Int32Array;
  uB: Int32Array;
  /** 문 선에서 출발해 이 칸까지 오는 칸 사슬 중 가장 여유로운 값(상한). */
  chain: Float64Array;
  /** 그 사슬에서 값을 정한 칸. 문 선이 정했으면 lineLimited. */
  bott: Int32Array;
  lineLimited: Uint8Array;
  lineA: Int32Array;
  lineB: Int32Array;
}

/**
 * 장애물까지 거리는 볼록 함수라 칸 안 최대값은 꼭짓점에 있다. 그러므로
 * 칸 안의 여유 ≤ min( max꼭짓점 dᵢ, max꼭짓점 (dᵢ+dⱼ)/2 ). 마주 보는 두 벽 사이에서는 (dᵢ+dⱼ)/2가 틈의 절반과 같다.
 */
function upperField(g: Grid, obs: Ob[], room: Room): Upper {
  const cx = g.nx - 1, cy = g.ny - 1, cn = cx * cy;
  const U = new Float64Array(cn), uA = new Int32Array(cn).fill(-1), uB = new Int32Array(cn).fill(-1);
  const cand: number[] = [];
  const vals: number[] = [];
  const boundOver = (pts: Point[], out: { u: number; a: number; b: number }): void => {
    out.u = Infinity; out.a = -1; out.b = -1;
    const P = pts.length;
    vals.length = 0;
    for (const o of cand) for (const p of pts) vals.push(ptDist(obs[o]!, p.x, p.y));
    for (let a = 0; a < cand.length; a++) {
      let m = 0;
      for (let t = 0; t < P; t++) m = Math.max(m, vals[a * P + t]!);
      if (m < out.u) { out.u = m; out.a = cand[a]!; out.b = -1; }
      for (let b = a + 1; b < cand.length; b++) {
        let s = 0;
        for (let t = 0; t < P; t++) s = Math.max(s, (vals[a * P + t]! + vals[b * P + t]!) / 2);
        if (s < out.u) { out.u = s; out.a = cand[a]!; out.b = cand[b]!; }
      }
    }
  };
  const tmp = { u: 0, a: -1, b: -1 };
  const collect = (ks: number[]): void => {
    cand.length = 0;
    for (const k of ks) for (let t = 0; t < 3; t++) {
      const o = g.near[k * 3 + t]!;
      if (o >= 0 && !cand.includes(o)) cand.push(o);
    }
  };
  for (let j = 0; j < cy; j++) {
    for (let i = 0; i < cx; i++) {
      const k = j * g.nx + i;
      const ks = [k, k + 1, k + g.nx, k + g.nx + 1];
      collect(ks);
      boundOver(ks.map(q => nodePoint(g, q)), tmp);
      const c = j * cx + i;
      U[c] = tmp.u; uA[c] = tmp.a; uB[c] = tmp.b;
    }
  }
  // 문 선 조각: 사람 중심이 문설주 사이를 지나는 곳
  const lineU = new Float64Array(cn).fill(-1), lineA = new Int32Array(cn).fill(-1), lineB = new Int32Array(cn).fill(-1);
  for (const d of room.doors) {
    const a = d.offset, b = d.offset + d.length;
    const horiz = d.wall === 'top' || d.wall === 'bottom';
    const lineAt = d.wall === 'top' ? 0 : d.wall === 'bottom' ? room.depth : d.wall === 'left' ? 0 : room.width;
    const along = horiz ? g.xs : g.ys;
    for (let t = 0; t + 1 < along.length; t++) {
      const s0 = Math.max(along[t]!, a), s1 = Math.min(along[t + 1]!, b);
      if (s1 - s0 <= 1e-9) continue;
      const i = horiz ? t : d.wall === 'left' ? 0 : cx - 1;
      const j = horiz ? (d.wall === 'top' ? 0 : cy - 1) : t;
      const c = j * cx + i;
      const k = j * g.nx + i;
      collect([k, k + 1, k + g.nx, k + g.nx + 1]);
      const pts = horiz ? [{ x: s0, y: lineAt }, { x: s1, y: lineAt }] : [{ x: lineAt, y: s0 }, { x: lineAt, y: s1 }];
      boundOver(pts, tmp);
      if (tmp.u > lineU[c]!) { lineU[c] = tmp.u; lineA[c] = tmp.a; lineB[c] = tmp.b; }
    }
  }
  const chain = new Float64Array(cn).fill(-1), bott = new Int32Array(cn).fill(-1), lineLimited = new Uint8Array(cn);
  const heap = new MaxHeap();
  for (let c = 0; c < cn; c++) {
    if (lineU[c]! < 0) continue;
    const v = Math.min(lineU[c]!, U[c]!);
    if (v > chain[c]!) { chain[c] = v; bott[c] = c; lineLimited[c] = lineU[c]! < U[c]! ? 1 : 0; heap.push(v, c); }
  }
  while (heap.size) {
    const v = heap.topPriority();
    const c = heap.pop();
    if (v < chain[c]!) continue;
    const i = c % cx, j = (c - i) / cx;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const i2 = i + di, j2 = j + dj;
      if (i2 < 0 || j2 < 0 || i2 >= cx || j2 >= cy) continue;
      const m = j2 * cx + i2;
      const u = U[m]!;
      const nv = u < v ? u : v;
      if (nv > chain[m]!) { chain[m] = nv; bott[m] = u < v ? m : bott[c]!; heap.push(nv, m); }
    }
  }
  return { U, uA, uB, chain, bott, lineLimited, lineA, lineB };
}

/** 가구 앞 서는 자리를 품을 수 있는 칸들 중 가장 여유로운 사슬(상한). */
function upperFor(g: Grid, up: Upper, dest: Dest, obs: Ob[], r: number): { v: number; cell: number } {
  const cx = g.nx - 1;
  let v = -Infinity, cell = -1;
  for (const strip of dest.strips) {
    const sx1 = strip.x, sx2 = strip.x + strip.w, sy1 = strip.y, sy2 = strip.y + strip.h;
    const i0 = Math.max(0, upperIndex(g.xs, sx1)), i1 = Math.min(cx - 1, lowerIndex(g.xs, sx2) - 1);
    const j0 = Math.max(0, upperIndex(g.ys, sy1)), j1 = Math.min(g.ny - 2, lowerIndex(g.ys, sy2) - 1);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const c = j * cx + i;
        const ch = up.chain[c]!;
        if (ch <= v) continue;
        const x1 = g.xs[i]!, x2 = g.xs[i + 1]!, y1 = g.ys[j]!, y2 = g.ys[j + 1]!;
        if (x2 < sx1 || x1 > sx2 || y2 < sy1 || y1 > sy2) continue;
        let dT = Infinity;
        for (const t of dest.targets) dT = Math.min(dT, bboxGap(x1, y1, x2, y2, obs[t]!));
        if (dT <= r + REACH) { v = ch; cell = c; }
      }
    }
  }
  return { v, cell };
}

// ───────────────────────── 병목 두 도형 ─────────────────────────

interface Pinch {
  at: Point;
  a: number;
  b: number;
  pa: Point;
  pb: Point | null;
}

/** p에서 장애물 A의 반대편(90° 넘게 떨어진 쪽)에 있는 가장 가까운 장애물. */
function opposite(obs: Ob[], p: Point, A: number): Pinch {
  const pa = closestOn(obs[A]!, p.x, p.y);
  const ux = pa.x - p.x, uy = pa.y - p.y;
  const ul = Math.hypot(ux, uy);
  let b = -1, pb: Point | null = null, best = Infinity;
  if (ul > 1e-9) {
    obs.forEach((o, t) => {
      if (t === A) return;
      const q = closestOn(o, p.x, p.y);
      const vx = q.x - p.x, vy = q.y - p.y;
      const d = Math.hypot(vx, vy);
      if (d >= best || (vx * ux + vy * uy) / (d * ul + 1e-12) > -1e-6) return;
      best = d; b = t; pb = q;
    });
  }
  return { at: p, a: A, b, pa, pb };
}

function pinchFromSearch(g: Grid, s: Search, q: number, obs: Ob[], metric: boolean): Pinch | null {
  const bt = s.bott[q]!;
  if (bt === -1) return null;
  let A: number, p: Point;
  if (bt <= -2) {
    const k = -2 - bt;
    A = (metric ? g.aM : g.aF)[k]!;
    p = nodePoint(g, k);
  } else {
    A = (metric ? g.eAM : g.eAF)[bt]!;
    const [k, m] = edgeEnds(g, bt);
    const a = nodePoint(g, k), b = nodePoint(g, m);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const t0 = closestOn(obs[A]!, mid.x, mid.y);
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : clamp(((t0.x - a.x) * dx + (t0.y - a.y) * dy) / l2, 0, 1);
    p = { x: a.x + t * dx, y: a.y + t * dy };
  }
  if (A < 0) return null;
  return opposite(obs, p, A);
}

function pinchFromUpper(g: Grid, up: Upper, cell: number, obs: Ob[]): Pinch | null {
  const bc = up.bott[cell]!;
  if (bc < 0) return null;
  const line = up.lineLimited[bc] === 1;
  const A = line ? up.lineA[bc]! : up.uA[bc]!, B = line ? up.lineB[bc]! : up.uB[bc]!;
  if (A < 0) return null;
  const cx = g.nx - 1;
  const i = bc % cx, j = (bc - i) / cx;
  const at = { x: (g.xs[i]! + g.xs[i + 1]!) / 2, y: (g.ys[j]! + g.ys[j + 1]!) / 2 };
  if (B < 0) return opposite(obs, at, A);
  const pa = closestOn(obs[A]!, at.x, at.y), pb = closestOn(obs[B]!, at.x, at.y);
  return { at: { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 }, a: A, b: B, pa, pb };
}

function refOf(o: Ob, at: Point): { ref: ShapeRef; name: string; door?: string } {
  for (const e of o.ends ?? []) {
    if (Math.hypot(e.at.x - at.x, e.at.y - at.y) < 0.5) return { ref: { t: 'jamb', id: e.door, end: e.end }, name: '문틀', door: e.door };
  }
  const door = o.ref.t === 'action' && o.ref.id.startsWith('roomDoor:') ? o.id ?? undefined : undefined;
  return { ref: o.ref, name: o.name, ...(door ? { door } : {}) };
}

// ───────────────────────── 판정 ─────────────────────────

export function analyzePassage(room: Room, layout: Layout, c: Criteria, opts: PassageOptions = {}): PassageResult {
  if (!room.doors.length) return { width: null, checked: false, perFurniture: [], grids: [] };
  const r = c.passageWidth / 2;
  const obs = buildObstacles(room, layout, c, opts.state ?? {});
  const dests: Dest[] = layout.furniture.map(f => ({
    id: f.id,
    targets: obs.map((o, t) => (o.id === f.id && (o.ref.t === 'body' || (o.ref.t === 'action' && o.ref.id === `chair:${f.id}`)) ? t : -1)).filter(t => t >= 0),
    strips: accessStrips(f, CAP + REACH),
  }));
  // 문 앞(문 폭의 절반 깊이): 통로 폭을 잴 때 문설주는 보지 않는다. 문 폭은 방이 정한 것이라 배치로 바꿀 수 없다.
  const zones = room.doors.map(d => doorFrontRect(room, d, 0, Math.max(r, d.length / 2)));
  const crit = criticalLines(obs, 2 * r + 2 * REACH);
  // 처음에는 10cm 네 방향 격자, 경계 근처면 5cm·2.5cm로 줄이고 대각선을 더한다(기획서 8-3 ⑤⑥).
  const h = c.gridCell;
  const g = buildGrid(room, obs, zones, h, false, crit);
  const full = widest(g, doorLineSources(g, room), false, !!opts.detail);
  const zoneSources: [number, number][] = [];
  for (let k = 0; k < g.nx * g.ny; k++) if (g.zone[k]) zoneSources.push([k, g.cM[k]!]);
  const met = widest(g, zoneSources, true, false);

  interface Work {
    L: number; q: number; U: number; cell: number; grid: Grid; search: Search; up: Upper | null; upGrid: Grid | null;
    status: PassageStatus | null;
  }
  const work: Work[] = dests.map(d => {
    const lo = lowerFor(g, full, d, obs, r, false);
    return { L: lo.v, q: lo.q, U: Infinity, cell: -1, grid: g, search: full, up: null, upGrid: null, status: null };
  });
  const decide = (w: Work): void => {
    if (w.L > r + EPS) w.status = 'ok';
    else if (w.U <= EPS) w.status = 'blocked';
    else if (w.U < r - EPS) w.status = 'tight';
    else w.status = null;
  };
  const prove = (gr: Grid, w: Work, t: number, cache: { up: Upper | null }): void => {
    if (w.L > r + EPS) return;
    cache.up ??= upperField(gr, obs, room);
    const u = upperFor(gr, cache.up, dests[t]!, obs, r);
    if (u.v < w.U || w.cell < 0) { w.U = Math.min(w.U, u.v); w.cell = u.cell; w.up = cache.up; w.upGrid = gr; }
  };
  const base = { up: null as Upper | null };
  for (const [t, w] of work.entries()) { prove(g, w, t, base); decide(w); }
  const grids = [h];
  // 경계 재검사: 하한·상한 모두 결론을 못 내면 격자를 줄이고 대각선을 더한다.
  for (const hh of opts.refine === false ? [] : [h / 2, h / 4]) {
    const todo = work.map((w, t) => ({ w, t })).filter(({ w }) => !w.status);
    if (!todo.length) break;
    const g2 = buildGrid(room, obs, zones, hh, true, crit, false, r);
    grids.push(hh);
    const full2 = widest(g2, doorLineSources(g2, room), false, !!opts.detail, r);
    const cache = { up: null as Upper | null };
    for (const { w, t } of todo) {
      const lo = lowerFor(g2, full2, dests[t]!, obs, r, false);
      if (lo.v > w.L) { w.L = lo.v; w.q = lo.q; w.grid = g2; w.search = full2; }
      if (!w.status) { prove(g2, w, t, cache); decide(w); }
    }
  }
  for (const w of work) if (!w.status) w.status = 'uncertain';

  const perFurniture: PassageTarget[] = dests.map((d, t) => {
    const w = work[t]!;
    const status = w.status ?? 'uncertain';
    // 폭(표시·비교용): 문설주를 뺀 길에서 병목 양쪽 장애물 사이
    const mt = lowerFor(g, met, d, obs, r, true);
    let width: number | null = null;
    if (mt.v > 0) {
      const pm = pinchFromSearch(g, met, mt.q, obs, true);
      let wv = 2 * mt.v;
      if (pm?.pb) wv = clamp(Math.hypot(pm.pa.x - pm.pb.x, pm.pa.y - pm.pb.y), 2 * mt.v, 2 * mt.v + 2 * Math.SQRT2 * h);
      width = Math.floor(Math.min(wv, WIDTH_CAP) + 1e-6);
    }
    const entry: PassageTarget = { id: d.id, width, status, radius: [Math.max(0, w.L), w.U], estimate: Math.max(0, w.L) };
    // 병목: 통과면 찾은 길에서, 아니면 막힘을 증명한 칸에서
    let pinch: Pinch | null = null;
    if (status !== 'ok' && w.up && w.upGrid && w.cell >= 0) pinch = pinchFromUpper(w.upGrid, w.up, w.cell, obs);
    if (!pinch && w.q >= 0) pinch = pinchFromSearch(w.grid, w.search, w.q, obs, false);
    if (pinch) {
      const inZone = room.doors.find((_, k) => {
        const z = zones[k]!;
        return pinch!.at.x >= z.x - EPS && pinch!.at.x <= z.x + z.w + EPS && pinch!.at.y >= z.y - EPS && pinch!.at.y <= z.y + z.h + EPS;
      })?.id;
      let A = refOf(obs[pinch.a]!, pinch.pa);
      if (pinch.b >= 0 && pinch.pb) {
        let B = refOf(obs[pinch.b]!, pinch.pb);
        let pa = pinch.pa, pb = pinch.pb;
        const isWall = (x: { ref: ShapeRef }) => x.ref.t === 'wall' || x.ref.t === 'jamb';
        if (isWall(A) && !isWall(B)) { [A, B] = [B, A]; [pa, pb] = [pb, pa]; }
        entry.pair = [A.ref, B.ref];
        entry.names = [A.name, B.name];
        entry.pairGap = Math.round(Math.hypot(pa.x - pb.x, pa.y - pb.y) * 10) / 10;
        // 격자 오차(한 칸 대각선)를 넘지 않는 범위에서 병목 두 도형 사이 틈의 절반을 실제 여유로 본다.
        entry.estimate = clamp(entry.pairGap / 2, Math.max(0, w.L), Math.min(w.U, Math.max(0, w.L) + Math.SQRT2 * w.grid.h));
        const door = A.door ?? B.door ?? inZone;
        if (door) entry.atDoor = door;
        if (opts.detail) entry.narrow = { at: pinch.at, from: pa, to: pb, width: Math.round(Math.hypot(pa.x - pb.x, pa.y - pb.y)) };
      } else {
        // 한 도형이 길을 통째로 막았다(문 앞을 가구가 덮는 등).
        entry.names = [A.name, A.name];
        const door = A.door ?? inZone;
        if (door) entry.atDoor = door;
      }
    }
    if (opts.detail && w.search.parent && w.q >= 0 && w.search.best[w.q]! > 0) {
      const path: Point[] = [];
      const n = w.grid.nx * w.grid.ny;
      for (let k = w.q, guard = 0; k >= 0 && guard < n; k = w.search.parent[k]!, guard++) path.push(nodePoint(w.grid, k));
      entry.path = path.reverse();
    }
    return entry;
  });

  let width: number | null;
  if (!perFurniture.length) {
    const v = Math.max(0, ...zoneSources.map(([, v]) => v));
    width = v > 0 ? Math.floor(Math.min(2 * v, WIDTH_CAP)) : null;
  } else if (perFurniture.some(p => p.width === null || p.status === 'blocked')) {
    width = null;
  } else {
    width = Math.min(...perFurniture.map(p => p.width as number));
  }
  return { width, checked: true, perFurniture, grids };
}
