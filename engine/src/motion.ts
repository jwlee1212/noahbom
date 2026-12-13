import { actionsOf, actionWords, chairOf, doorWall, leafAt, parseActionId, sweepTo, type Action } from './actions.js';
import { DEFAULT_CRITERIA, type Criteria } from './criteria.js';
import { fixtureRect, footprint, furnitureName, toWorld } from './furniture.js';
import { EPS, closestPoints, rectToPolygon, signedGap, wallGap } from './geometry.js';
import { withJosa } from './korean.js';
import type { Furniture, Layout, Point, Polygon, Room } from './types.js';

/**
 * 눌러 보기(기획서 4-3 ③, 5): 지금 상태(의자 넣음/뺌, 열린 문)에서 문을 열거나 의자를 빼면 어디까지 가는지.
 * 걸리는 첫 지점과 상대를 돌려준다. 편집기의 문 누르기와 1인칭 문 각도가 같은 함수를 쓴다.
 */
export interface MotionState {
  /** 의자를 빼 둔 책상 id. */
  chairsOut?: Iterable<string>;
  /** 열어 둔 문짝(동작 id → 각도°). */
  doorsOpen?: ReadonlyMap<string, number> | Record<string, number>;
}

export interface MotionHit {
  /** 상대 가구·방문 id. 벽이면 null. */
  id: string | null;
  /** 상대 이름(‘뺀 의자’, ‘침대’, ‘벽’, ‘열린 방문’). */
  name: string;
  kind: 'body' | 'chairIn' | 'chairOut' | 'door' | 'wall';
  /** 닿는 곳(방 좌표). */
  at: Point;
}

export interface DoorOpening {
  action: string;
  /** 열 수 있는 각도(°, 0~90). */
  angle: number;
  /** 90°까지 못 열면 처음 닿는 것. */
  hit?: MotionHit;
  /** 화면 문장. 예: “의자를 넣으면 열려요. 빼 두면 여기서 걸려요.” */
  message: string;
}

export interface ChairPull {
  action: string;
  /** 책상 앞면에서 의자 뒤 끝까지 뺄 수 있는 길이(cm). */
  reach: number;
  /** 다 빼려는 길이(cm). */
  target: number;
  hit?: MotionHit;
  message: string;
}

interface Obs {
  poly: Polygon | null;
  id: string | null;
  name: string;
  kind: MotionHit['kind'];
  wallSkip?: 'top' | 'right' | 'bottom' | 'left';
}

function openMap(s: MotionState): Map<string, number> {
  const d = s.doorsOpen;
  if (!d) return new Map();
  return d instanceof Map ? new Map(d) : new Map(Object.entries(d));
}

/** 의자를 e(책상 앞면에서 의자 뒤 끝까지)만큼 뺐을 때 책상 밖에 나온 부분. */
export function chairAt(f: Furniture, e: number, c: Criteria): Polygon | null {
  const ch = chairOf(f, c);
  const u0 = (f.width - ch.width) / 2, u1 = u0 + ch.width, D = f.depth;
  const v0 = Math.max(D, D + e - ch.depth), v1 = D + e;
  if (v1 - v0 <= EPS) return null;
  return [toWorld(f, u0, v0), toWorld(f, u1, v0), toWorld(f, u1, v1), toWorld(f, u0, v1)];
}

function obstacles(room: Room, layout: Layout, c: Criteria, s: MotionState, skipOwner: string, skipAction: string): Obs[] {
  const out: Obs[] = [];
  const desks = layout.furniture.filter(f => f.kind === 'desk').length;
  for (const f of layout.furniture) {
    if (f.id === skipOwner) continue;
    out.push({ poly: rectToPolygon(footprint(f)), id: f.id, name: furnitureName(f), kind: 'body' });
  }
  for (const fx of room.fixtures ?? []) out.push({ poly: rectToPolygon(fixtureRect(fx)), id: fx.id, name: fx.name, kind: 'body' });
  const out2 = new Set(s.chairsOut ?? []);
  for (const f of layout.furniture) {
    if (f.kind !== 'desk' || f.id === skipOwner) continue;
    const ch = chairOf(f, c);
    const isOut = out2.has(f.id);
    const poly = chairAt(f, isOut ? ch.outReach : ch.inReach, c);
    const label = desks > 1 ? `${furnitureName(f)} 의자` : '의자';
    if (poly) out.push({ poly, id: f.id, name: isOut ? `뺀 ${label}` : `넣어 둔 ${label}`, kind: isOut ? 'chairOut' : 'chairIn' });
  }
  const open = openMap(s);
  const acts = actionsOf(room, layout, c);
  for (const a of acts) {
    if (a.id === skipAction || !a.swing) continue;
    const deg = open.get(a.id);
    if (!deg) continue;
    const words = actionWords(a, room, layout);
    out.push({ poly: leafAt(a.swing, deg), id: a.ownerId, name: `열린 ${words.subject}`, kind: 'door' });
  }
  const own = parseActionId(skipAction);
  const skip = own.kind === 'roomDoor' ? doorWall(room, own.ownerId) : undefined;
  out.push({ poly: null, id: null, name: '벽', kind: 'wall', ...(skip ? { wallSkip: skip } : {}) });
  return out;
}

function penetrates(room: Room, shape: Polygon, o: Obs): boolean {
  if (!o.poly) return wallGap(shape, { x: 0, y: 0, w: room.width, h: room.depth }, o.wallSkip) < -EPS;
  return signedGap(shape, o.poly) < -EPS;
}

function hitPoint(room: Room, shape: Polygon, o: Obs): Point {
  if (o.poly) {
    const [p, q] = closestPoints(shape, o.poly);
    return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  }
  // 벽: 가장 바깥 꼭짓점
  let best = shape[0]!, d = Infinity;
  for (const v of shape) {
    const g = Math.min(v.x, v.y, room.width - v.x, room.depth - v.y);
    if (g < d) { d = g; best = v; }
  }
  return best;
}

function findAction(room: Room, layout: Layout, id: string, c: Criteria): Action | undefined {
  const { ownerId } = parseActionId(id);
  return actionsOf(room, layout, c, new Set([ownerId])).find(a => a.id === id);
}

/** 문짝 하나를 지금 상태에서 어디까지 열 수 있는지. */
export function doorOpening(room: Room, layout: Layout, actionId: string, state: MotionState = {}, c: Criteria = DEFAULT_CRITERIA): DoorOpening {
  const a = findAction(room, layout, actionId, c);
  if (!a?.swing) return { action: actionId, angle: 0, message: '열 수 있는 문이 아니에요' };
  const swing = a.swing;
  const obs = obstacles(room, layout, c, state, a.ownerId, a.id);
  const blocked = (deg: number) => obs.find(o => penetrates(room, sweepTo(swing, deg, c), o));
  const words = actionWords(a, room, layout);
  if (!blocked(90)) return { action: a.id, angle: 90, message: `${withJosa(words.subject, '이/가')} 끝까지 열려요` };
  let lo = 0, hi = 90;
  while (hi - lo > 0.25) {
    const mid = (lo + hi) / 2;
    if (blocked(mid)) hi = mid; else lo = mid;
  }
  const o = blocked(Math.min(90, hi + 0.25)) ?? blocked(90)!;
  const leaf = leafAt(swing, lo);
  const hit: MotionHit = { id: o.id, name: o.name, kind: o.kind, at: hitPoint(room, leaf, o) };
  let message: string;
  if (o.kind === 'chairOut') {
    // 의자만 넣으면 끝까지 열리는지 다시 본다.
    const rest = [...(state.chairsOut ?? [])].filter(id => id !== o.id);
    const again = doorOpening(room, layout, actionId, { ...state, chairsOut: rest }, c);
    message = again.angle >= 90 ? '의자를 넣으면 열려요. 빼 두면 여기서 걸려요' : `${o.name}에 걸려요. 의자를 넣어도 끝까지는 안 열려요`;
  } else if (o.kind === 'door') {
    message = `${o.name}에 걸려요. 그 문을 닫으면 더 열려요`;
  } else {
    message = `${o.kind === 'wall' ? '벽' : o.name}에 걸려 ${Math.round(lo)}°까지만 열려요`;
  }
  return { action: a.id, angle: Math.round(lo * 10) / 10, hit, message };
}

/** 의자를 지금 상태에서 어디까지 뺄 수 있는지. */
export function chairPull(room: Room, layout: Layout, deskId: string, state: MotionState = {}, c: Criteria = DEFAULT_CRITERIA): ChairPull {
  const f = layout.furniture.find(o => o.id === deskId && o.kind === 'desk');
  const id = `chair:${deskId}`;
  if (!f) return { action: id, reach: 0, target: 0, message: '의자가 있는 책상이 아니에요' };
  const ch = chairOf(f, c);
  const obs = obstacles(room, layout, c, state, deskId, id);
  const u0 = (f.width - ch.width) / 2, u1 = u0 + ch.width;
  const sweep = (e: number): Polygon | null => (e <= EPS ? null : [
    toWorld(f, u0, f.depth), toWorld(f, u1, f.depth), toWorld(f, u1, f.depth + e), toWorld(f, u0, f.depth + e),
  ]);
  const blocked = (e: number) => { const s = sweep(e); return s ? obs.find(o => penetrates(room, s, o)) : undefined; };
  if (!blocked(ch.outReach)) return { action: id, reach: ch.outReach, target: ch.outReach, message: '의자를 끝까지 뺄 수 있어요' };
  let lo = ch.inReach, hi = ch.outReach;
  if (blocked(lo)) {
    const o = blocked(lo)!;
    return { action: id, reach: lo, target: ch.outReach, hit: { id: o.id, name: o.name, kind: o.kind, at: hitPoint(room, chairAt(f, lo, c)!, o) }, message: `${o.kind === 'wall' ? '벽' : o.name}에 막혀 의자를 뺄 수 없어요` };
  }
  while (hi - lo > 0.5) {
    const mid = (lo + hi) / 2;
    if (blocked(mid)) hi = mid; else lo = mid;
  }
  const o = blocked(hi)!;
  const at = hitPoint(room, chairAt(f, lo, c)!, o);
  const name = o.kind === 'wall' ? '벽' : o.name;
  const message = o.kind === 'door'
    ? `${o.name}에 걸려요. 문을 닫으면 더 빠져요`
    : lo < ch.depth ? `${name}에 막혀 의자를 꺼내기 어려워요` : `${name}에 닿아 ${Math.round(lo)}cm까지만 빠져요`;
  return { action: id, reach: Math.round(lo), target: ch.outReach, hit: { id: o.id, name: o.name, kind: o.kind, at }, message };
}
