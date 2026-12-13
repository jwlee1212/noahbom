import type { Point, Polygon, Rect } from './types.js';

/** 이 값(cm)보다 얕게 겹치는 것은 맞닿은 것으로 본다. */
export const EPS = 0.01;

export function rectToPolygon(r: Rect): Polygon {
  return [
    { x: r.x, y: r.y },
    { x: r.x + r.w, y: r.y },
    { x: r.x + r.w, y: r.y + r.h },
    { x: r.x, y: r.y + r.h },
  ];
}

/**
 * 중심 center, 반지름 r, 각도 from→to(라디안, 화면 좌표: 0 = +x, π/2 = +y)인 부채꼴.
 * 90° 이하의 부채꼴은 볼록이므로 SAT로 겹침을 판정할 수 있다.
 * outer이면 호 위 꼭짓점을 조금 바깥으로 밀어 다각형이 실제 부채꼴을 감싸게 한다(기획서 8-2: 호 중간이 스치는 경우를 놓치지 않게).
 */
export function sectorPolygon(center: Point, r: number, from: number, to: number, segments: number, outer = false): Polygon {
  const pts: Polygon = [{ ...center }];
  const n = Math.max(1, segments);
  const R = outer && n > 1 ? r / Math.cos(Math.abs(to - from) / n / 2) : r;
  for (let i = 0; i <= n; i++) {
    const a = from + ((to - from) * i) / n;
    // 양 끝(닫힌 문짝·열린 문짝 선분)은 실제 길이로 둔다.
    const rr = i === 0 || i === n ? r : R;
    pts.push({ x: center.x + rr * Math.cos(a), y: center.y + rr * Math.sin(a) });
  }
  return pts;
}

export function polygonBounds(p: Polygon): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const v of p) {
    x0 = Math.min(x0, v.x); y0 = Math.min(y0, v.y);
    x1 = Math.max(x1, v.x); y1 = Math.max(y1, v.y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function project(p: Polygon, ax: number, ay: number): [number, number] {
  let min = Infinity, max = -Infinity;
  for (const v of p) {
    const d = v.x * ax + v.y * ay;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return [min, max];
}

/** 두 볼록 다각형이 EPS보다 깊게 겹치는지(분리축 정리). 변끼리 맞닿기만 하면 false. */
export function polygonsOverlap(a: Polygon, b: Polygon): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!, q = poly[(i + 1) % poly.length]!;
      let ax = -(q.y - p.y), ay = q.x - p.x;
      const len = Math.hypot(ax, ay);
      if (len < 1e-9) continue;
      ax /= len; ay /= len;
      const [amin, amax] = project(a, ax, ay);
      const [bmin, bmax] = project(b, ax, ay);
      if (amax - bmin <= EPS || bmax - amin <= EPS) return false;
    }
  }
  return true;
}

export function pointSegmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** 두 볼록 다각형 사이의 최소 거리. 겹치면 0. */
export function polygonDistance(a: Polygon, b: Polygon): number {
  if (polygonsOverlap(a, b)) return 0;
  let best = Infinity;
  for (const [s, t] of [[a, b], [b, a]] as const) {
    for (const v of s) {
      for (let i = 0; i < t.length; i++) {
        best = Math.min(best, pointSegmentDistance(v, t[i]!, t[(i + 1) % t.length]!));
      }
    }
  }
  return best;
}

/**
 * 두 볼록 다각형 사이의 부호 있는 간격. 떨어져 있으면 최소 거리(양수), 겹치면 떼어 내는 데 필요한 최소 이동 거리(음수).
 * 선분(꼭짓점 두 개)도 볼록 다각형으로 다룬다.
 */
export function signedGap(a: Polygon, b: Polygon): number {
  let depth = Infinity;
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!, q = poly[(i + 1) % poly.length]!;
      let ax = -(q.y - p.y), ay = q.x - p.x;
      const len = Math.hypot(ax, ay);
      if (len < 1e-9) continue;
      ax /= len; ay /= len;
      const [amin, amax] = project(a, ax, ay);
      const [bmin, bmax] = project(b, ax, ay);
      const d = Math.min(amax - bmin, bmax - amin);
      if (d <= 0) return polygonDistanceRaw(a, b);
      if (d < depth) depth = d;
    }
  }
  return -depth;
}

function polygonDistanceRaw(a: Polygon, b: Polygon): number {
  let best = Infinity;
  for (const [s, t] of [[a, b], [b, a]] as const) {
    for (const v of s) {
      for (let i = 0; i < t.length; i++) {
        best = Math.min(best, pointSegmentDistance(v, t[i]!, t[(i + 1) % t.length]!));
      }
    }
  }
  return best;
}

/** 다각형과 방 벽 사이 부호 있는 간격(안쪽이면 양수, 벽을 뚫고 나가면 음수). skip 벽은 보지 않는다. */
export function wallGap(p: Polygon, r: Rect, skip?: 'top' | 'right' | 'bottom' | 'left'): number {
  let best = Infinity;
  for (const v of p) {
    if (skip !== 'left') best = Math.min(best, v.x - r.x);
    if (skip !== 'top') best = Math.min(best, v.y - r.y);
    if (skip !== 'right') best = Math.min(best, r.x + r.w - v.x);
    if (skip !== 'bottom') best = Math.min(best, r.y + r.h - v.y);
  }
  return best;
}

/** 다각형이 사각형 밖으로 EPS보다 많이 나가는지. */
export function polygonOutsideRect(p: Polygon, r: Rect): boolean {
  return p.some(v => v.x < r.x - EPS || v.y < r.y - EPS || v.x > r.x + r.w + EPS || v.y > r.y + r.h + EPS);
}

/** 다각형과 사각형 경계(벽) 사이 최소 거리. 다각형이 사각형 안에 있다고 가정. */
export function polygonWallDistance(p: Polygon, r: Rect): number {
  let best = Infinity;
  for (const v of p) {
    best = Math.min(best, v.x - r.x, v.y - r.y, r.x + r.w - v.x, r.y + r.h - v.y);
  }
  return best;
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;
}

/** 점과 사각형 사이 거리(점이 안에 있으면 0). */
export function pointRectDistance(p: Point, r: Rect): number {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w));
  const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.h));
  return Math.hypot(dx, dy);
}

export function pointInRect(p: Point, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

function closestOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** 겹치지 않는 두 볼록 다각형에서 가장 가까운 두 점 [a 위의 점, b 위의 점]. 치수선을 그릴 때 쓴다. */
export function closestPoints(a: Polygon, b: Polygon): [Point, Point] {
  let best = Infinity;
  let pair: [Point, Point] = [a[0]!, b[0]!];
  for (const v of a) {
    for (let i = 0; i < b.length; i++) {
      const q = closestOnSegment(v, b[i]!, b[(i + 1) % b.length]!);
      const d = Math.hypot(v.x - q.x, v.y - q.y);
      if (d < best) { best = d; pair = [v, q]; }
    }
  }
  for (const v of b) {
    for (let i = 0; i < a.length; i++) {
      const q = closestOnSegment(v, a[i]!, a[(i + 1) % a.length]!);
      const d = Math.hypot(v.x - q.x, v.y - q.y);
      if (d < best) { best = d; pair = [q, v]; }
    }
  }
  return pair;
}
