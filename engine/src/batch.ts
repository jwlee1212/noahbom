import { allClearances, checkPlacement } from './evaluate.js';
import { doorFrontRect, fixtureRect, footprint } from './furniture.js';
import { polygonBounds, rectsOverlap } from './geometry.js';
import type { Furniture, Layout, Room } from './types.js';

/** 임시 배치. 큰 가구부터 벽과 기존 물체 가장자리에 맞추고, 방문과 동작 공간은 최대한 비운다. */
export function stageFurniture(room: Room, existing: Layout, items: Furniture[]) {
  const layout = { furniture: [...existing.furniture] };
  const placed: Furniture[] = [], missing: Furniture[] = [];
  const entry = room.doors.map(d => doorFrontRect(room, d, 0, 50));
  const obstacles = [...(room.fixtures ?? []).map(fixtureRect), ...existing.furniture.map(footprint)];
  const ordered = [...items].sort((a,b) => b.width*b.depth - a.width*a.depth);
  for (const item of ordered) {
    const keep = [...entry, ...allClearances(room, layout).map(c => polygonBounds(c.polygon))];
    let best: Furniture | undefined;
    let score = Infinity;
    for (const rotation of [0, 90, 180, 270] as const) {
      const { w, h } = footprint({ ...item, rotation });
      const right = room.width-w, bottom = room.depth-h;
      if (right < 0 || bottom < 0) continue;
      const xs = new Set([0, right]), ys = new Set([0, bottom]);
      for (const b of [...obstacles, ...keep]) {
        xs.add(Math.floor(b.x-w)); xs.add(Math.ceil(b.x+b.w));
        ys.add(Math.floor(b.y-h)); ys.add(Math.ceil(b.y+b.h));
      }
      for (const x of xs) for (const y of ys) {
        if (x<0 || y<0 || x>right || y>bottom) continue;
        const fromBack = rotation === 0 ? y : rotation === 90 ? right-x : rotation === 180 ? bottom-y : x;
        if (fromBack >= score) continue;
        const body = { x, y, w, h };
        if (obstacles.some(b => rectsOverlap(body,b))) continue;
        const front = rotation === 0 ? bottom-y : rotation === 90 ? x : rotation === 180 ? y : right-x;
        const penalty = fromBack + (front < 40 ? 1500 : 0)
          + (keep.some(b => rectsOverlap(body,b)) ? 3000 : 0);
        if (penalty >= score) continue;
        const candidate = { ...item, x, y, rotation };
        if (!checkPlacement(room, layout, candidate).ok) continue;
        best = candidate; score = penalty;
      }
      if (score === 0) break;
    }
    if (!best) { missing.push(item); continue; }
    placed.push(best);
    layout.furniture.push(best);
    obstacles.push(footprint(best));
  }
  return { placed, missing, layout };
}
