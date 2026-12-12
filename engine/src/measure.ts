import { DEFAULT_CRITERIA, type Criteria } from './criteria.js';
import { allClearances, fixtureRect } from './evaluate.js';
import { footprint, furnitureName, toWorld } from './furniture.js';
import { closestPoints, pointRectDistance, rectToPolygon } from './geometry.js';
import type { Issue, Layout, Point, Polygon, Room } from './types.js';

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
  /** 빠듯한 간격(가장 가까운 두 점). */
  gapLine?: DimLine;
  /** 다시 재 볼 가구 치수. */
  dims: DimLine[];
  /** 재는 요령. */
  tips: string[];
}

function bodyPolygon(room: Room, layout: Layout, id: string): Polygon | null {
  const f = layout.furniture.find(o => o.id === id);
  if (f) return rectToPolygon(footprint(f));
  const fx = room.fixtures?.find(o => o.id === id);
  return fx ? rectToPolygon(fixtureRect(fx)) : null;
}

function norm(p: Point): Point {
  const l = Math.hypot(p.x, p.y) || 1;
  return { x: p.x / l, y: p.y / l };
}

export function issueFigure(room: Room, layout: Layout, issue: Issue, c: Criteria = DEFAULT_CRITERIA): IssueFigure {
  const fig: IssueFigure = { ids: [...issue.ids], dims: [], tips: [] };
  const parts = issue.key.split(':');
  let a: Polygon | null = null;
  let b: Polygon | null = null;
  let clearanceKind: string | null = null;
  if (parts[0] === 'tight' && parts.length === 4) {
    const [, kind, owner, other] = parts as [string, string, string, string];
    clearanceKind = kind;
    a = allClearances(room, layout, c).find(cl => cl.kind === kind && cl.ownerId === owner)?.polygon ?? null;
    b = bodyPolygon(room, layout, other);
  } else if (parts[0] === 'tight' && parts.length === 2) {
    const [x, y] = parts[1]!.split('|') as [string, string];
    a = bodyPolygon(room, layout, x);
    b = bodyPolygon(room, layout, y);
  }
  if (a && b) {
    const [p, q] = closestPoints(a, b);
    const gap = Math.hypot(p.x - q.x, p.y - q.y);
    const dir = norm({ x: -(q.y - p.y), y: q.x - p.x });
    fig.gapLine = { from: p, to: q, label: gap < 1 ? '1cm 미만' : `${Math.round(gap)}cm`, offset: dir };
    fig.tips.push('두 곳 사이는 가장 가까운 지점끼리 재 주세요');
  }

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
    if (f.kind === 'wardrobe' && f.doorType !== 'sliding' && clearanceKind === 'wardrobeDoor') {
      const leaves = W <= c.singleLeafMaxWidth ? 1 : 2;
      const r = Math.round(W / leaves);
      fig.dims.push({ from: toWorld(f, 0, D), to: toWorld(f, W / leaves, D), label: `문짝 폭 ${r}cm`, offset: norm({ x: side1.x - back0.x, y: side1.y - back0.y }) });
      fig.tips.push(`${furnitureName(f)} 문짝 폭은 문 한 짝의 가로 길이예요`);
    }
    if (f.kind === 'bed') fig.tips.push('침대는 매트리스가 아니라 프레임 바깥쪽 끝에서 끝까지 재 주세요');
    if (f.kind === 'desk') fig.tips.push('책상 깊이는 상판 앞 끝에서 뒤 끝까지 재 주세요');
  }
  if (issue.ids.some(id => room.doors.some(d => d.id === id))) fig.tips.push('방문 폭은 문짝 가로 길이를 재 주세요');
  fig.tips = [...new Set(fig.tips)];
  return fig;
}
