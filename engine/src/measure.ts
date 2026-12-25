import { leafLayout } from './actions.js';
import { DEFAULT_CRITERIA, type Criteria } from './criteria.js';
import { shapeOf } from './evaluate.js';
import { footprint, hasFurnitureDoors, furnitureName, toWorld } from './furniture.js';
import { EPS, closestPoints, pointRectDistance, signedGap, wallGap } from './geometry.js';
import type { Issue, Layout, Point, Polygon, Room, ShapeRef } from './types.js';

/**
 * 실측 안내(기획서 6-9) 그림 재료. 빠듯한 판정에 쓰인 간격과, 다시 재 볼 가구 치수를 치수선으로 돌려준다.
 */
export interface DimLine {
  from: Point;
  to: Point;
  label: string;
  /** 치수선을 바깥으로 띄울 방향(단위 벡터). */
  offset: Point;
}

export interface IssueFigure {
  /** 강조할 가구·고정 요소 id. */
  ids: string[];
  /** 결론을 가른 두 도형(문짝이 지나가는 자리, 뺀 의자 등). 벽이면 null. */
  shapes: (Polygon | null)[];
  /** 두 도형이 겹치는지(겹친 곳에 빗금). */
  overlapping: boolean;
  /** 빠듯한 간격(가장 가까운 두 점). */
  gapLine?: DimLine;
  /** 다시 재 볼 가구 치수. */
  dims: DimLine[];
  /** 재는 요령. */
  tips: string[];
}

function norm(p: Point): Point {
  const l = Math.hypot(p.x, p.y) || 1;
  return { x: p.x / l, y: p.y / l };
}

/** 다각형에서 벽까지 가장 가까운 점과 그 벽 위의 점. */
function nearestToWall(p: Polygon, room: Room, skip?: string, only?: string): [Point, Point] | null {
  let best = Infinity;
  let pair: [Point, Point] | null = null;
  const use = (w: string) => w !== skip && (!only || only === w);
  for (const v of p) {
    const cand: [number, Point][] = [];
    if (use('left')) cand.push([v.x, { x: 0, y: v.y }]);
    if (use('top')) cand.push([v.y, { x: v.x, y: 0 }]);
    if (use('right')) cand.push([room.width - v.x, { x: room.width, y: v.y }]);
    if (use('bottom')) cand.push([room.depth - v.y, { x: v.x, y: room.depth }]);
    for (const [d, w] of cand) if (d < best) { best = d; pair = [v, w]; }
  }
  return pair;
}

function involvedKinds(issue: Issue): Set<string> {
  return new Set((issue.actions ?? []).map(a => a.split(':')[0]!));
}

export function issueFigure(room: Room, layout: Layout, issue: Issue, c: Criteria = DEFAULT_CRITERIA): IssueFigure {
  const fig: IssueFigure = { ids: [...issue.ids], shapes: [], overlapping: false, dims: [], tips: [] };
  if (issue.between) {
    const [ra, rb] = issue.between as [ShapeRef, ShapeRef];
    const a = shapeOf(room, layout, ra, c);
    const b = rb.t === 'wall' ? null : shapeOf(room, layout, rb, c);
    fig.shapes = [a, b];
    let pair: [Point, Point] | null = null;
    if (issue.fit) {
      // 자리 맞춤: 양옆 이웃 사이(가구가 들어갈 자리의 폭)
      const f = layout.furniture.find(o => o.id === issue.fit!.id);
      if (f) {
        const fp = footprint(f);
        const X = issue.fit.axis === 'x';
        const mid = X ? fp.y + fp.h / 2 : fp.x + fp.w / 2;
        const edge = (ref: ShapeRef, side: 'lo' | 'hi'): number => {
          const poly = ref.t === 'wall' ? null : shapeOf(room, layout, ref, c);
          if (!poly) return side === 'lo' ? 0 : X ? room.width : room.depth;
          const vals = poly.map(v => (X ? v.x : v.y));
          return side === 'lo' ? Math.max(...vals) : Math.min(...vals);
        };
        const lo = edge(ra, 'lo'), hi = edge(rb, 'hi');
        pair = X ? [{ x: lo, y: mid }, { x: hi, y: mid }] : [{ x: mid, y: lo }, { x: mid, y: hi }];
        const w = Math.round(hi - lo);
        fig.gapLine = { from: pair[0], to: pair[1], label: `${w}cm`, offset: X ? { x: 0, y: -1 } : { x: -1, y: 0 } };
        fig.tips.push('가구가 들어갈 자리는 양옆 끝에서 끝까지 재 주세요');
        pair = null;
      }
    } else if (a && b) {
      if (signedGap(a, b) > EPS) pair = closestPoints(a, b);
      else fig.overlapping = true;
    } else if (a && rb.t === 'wall') {
      const near = nearestToWall(a, room, rb.skip, rb.side);
      if (near && Math.hypot(near[0].x - near[1].x, near[0].y - near[1].y) > EPS) pair = near;
      else fig.overlapping = true;
    }
    if (pair) {
      const [p, q] = pair;
      const gap = Math.hypot(p.x - q.x, p.y - q.y);
      const dir = norm({ x: -(q.y - p.y), y: q.x - p.x });
      fig.gapLine = { from: p, to: q, label: gap < 1 ? '1cm 미만' : `${Math.round(gap)}cm`, offset: dir };
      fig.tips.push('두 곳 사이는 가장 가까운 지점끼리 재 주세요');
    }
  }
  const kinds = involvedKinds(issue);

  for (const id of issue.ids) {
    const f = layout.furniture.find(o => o.id === id);
    if (!f) continue;
    const W = f.width, D = f.depth;
    const back0 = toWorld(f, 0, 0), back1 = toWorld(f, W, 0), side1 = toWorld(f, 0, D);
    const outward = norm({ x: back0.x - side1.x, y: back0.y - side1.y });
    const leftward = norm({ x: back0.x - back1.x, y: back0.y - back1.y });
    fig.dims.push({ from: back0, to: back1, label: `폭 ${W}cm`, offset: outward });
    // 깊이 치수는 옆 가구와 겹치지 않는 쪽(더 비어 있는 옆면)에 그린다.
    const side2 = toWorld(f, W, D);
    const others = layout.furniture.filter(o => o.id !== f.id).map(footprint);
    const room0 = { x: 0, y: 0, w: room.width, h: room.depth };
    const roomy = (a: Point, b: Point, dir: Point): number => {
      const at = { x: (a.x + b.x) / 2 + dir.x * 23, y: (a.y + b.y) / 2 + dir.y * 23 };
      const near = others.reduce((m, r) => Math.min(m, pointRectDistance(at, r)), Infinity);
      // 방 밖(벽 속)은 그림이 넓어지니 조금 덜 좋게 본다.
      return Math.min(near, 60) - (pointRectDistance(at, room0) > 0 ? 15 : 0);
    };
    const rightward = { x: -leftward.x, y: -leftward.y };
    const useRight = roomy(back1, side2, rightward) > roomy(back0, side1, leftward) + 1;
    fig.dims.push(useRight
      ? { from: back1, to: side2, label: `${f.kind === 'bed' ? '길이' : '깊이'} ${D}cm`, offset: rightward }
      : { from: back0, to: side1, label: `${f.kind === 'bed' ? '길이' : '깊이'} ${D}cm`, offset: leftward });
    if (hasFurnitureDoors(f) && f.doorType !== 'sliding' && kinds.has('wardrobeDoor')) {
      const leaf = leafLayout(f, c)[0]!;
      const r = Math.round(leaf.u1 - leaf.u0);
      fig.dims.push({ from: toWorld(f, leaf.u0, D), to: toWorld(f, leaf.u1, D), label: `문짝 폭 ${r}cm`, offset: norm({ x: side1.x - back0.x, y: side1.y - back0.y }) });
      fig.tips.push(`${furnitureName(f)} 문짝 폭은 문 한 짝의 가로 길이예요`);
    }
    if (f.kind === 'bed') fig.tips.push('침대는 매트리스가 아니라 프레임 바깥쪽 끝에서 끝까지 재 주세요');
    if (f.kind === 'desk') fig.tips.push('책상 깊이는 상판 앞 끝에서 뒤 끝까지 재 주세요');
    if (f.kind === 'desk' && kinds.has('chair')) fig.tips.push('의자는 앉을 때처럼 뺀 채로, 등받이 뒤 끝까지 재 주세요');
  }
  if (issue.ask) fig.tips.unshift(`가장 도움이 되는 한 곳: ${issue.ask.label}`);
  if (issue.ids.some(id => room.doors.some(d => d.id === id))) fig.tips.push('방문 폭은 문짝 가로 길이를 재 주세요');
  fig.tips = [...new Set(fig.tips)];
  return fig;
}
