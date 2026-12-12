import { footprint } from './furniture.js';
import type { Furniture, Point, Room } from './types.js';

/** 바닥 영역이 방 안에 들어오도록 위치를 당긴다. */
export function clampToRoom(room: Room, f: Furniture): Point {
  const fp = footprint(f);
  return {
    x: Math.min(Math.max(f.x, 0), Math.max(0, room.width - fp.w)),
    y: Math.min(Math.max(f.y, 0), Math.max(0, room.depth - fp.h)),
  };
}

/** 벽에서 threshold(cm) 안이면 벽에 붙이고, 방 안으로 당긴 위치를 돌려준다. */
export function snapToWalls(room: Room, f: Furniture, threshold = 10): Point {
  const { x, y } = clampToRoom(room, f);
  const fp = footprint(f);
  let sx = x, sy = y;
  if (x <= threshold) sx = 0;
  else if (room.width - (x + fp.w) <= threshold) sx = room.width - fp.w;
  if (y <= threshold) sy = 0;
  else if (room.depth - (y + fp.h) <= threshold) sy = room.depth - fp.h;
  return { x: sx, y: sy };
}
