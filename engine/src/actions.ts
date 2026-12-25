import type { Criteria } from './criteria.js';
import { hasFurnitureDoors, furnitureName, toWorld, wallFrame, wallPoint } from './furniture.js';
import { sectorPolygon } from './geometry.js';
import type { ActionKind, ChairSpec, Clearance, ClearanceKind, Furniture, Layout, Point, Polygon, Room, RoomDoor, Wall } from './types.js';

/**
 * 생활 동작 모델(기획서 8-1). 물건마다 본체와 따로
 * 시작 상태(start) · 움직이는 동안 지나가는 영역(sweep) · 끝 상태(end)를 둔다.
 * 시작은 문 닫힘·의자 넣음이다.
 */
export interface Swing {
  /** 경첩(방 좌표). */
  hinge: Point;
  /** 문짝 길이(cm). */
  r: number;
  /** 닫힌 문짝이 가리키는 방향(라디안, 화면 좌표: 0 = +x, π/2 = +y). */
  closed: number;
  /** 여는 쪽. +1이면 각도가 커지는 쪽. */
  dir: 1 | -1;
}

export interface Action {
  /** `${kind}:${ownerId}` 또는 문짝이 여럿이면 `${kind}:${ownerId}:${leaf}`. */
  id: string;
  kind: ActionKind;
  ownerId: string;
  /** 문짝 번호(앞에서 봐서 왼쪽부터 0). */
  leaf?: number;
  /** 시작 상태에서 본체 밖으로 나와 있는 부분(넣어 둔 의자). */
  start: Polygon | null;
  /** 시작 → 끝까지 지나가는 영역. */
  sweep: Polygon;
  /** 끝 상태가 차지하는 곳(뺀 의자, 90° 열린 문짝 선분). 슬라이딩 앞 띠는 사람이 잠깐 서는 곳이라 없다. */
  end: Polygon | null;
  /** 문짝 회전. */
  swing?: Swing;
  /** 의자: 책상 앞면에서 이만큼(cm) 빠지면 다 뺀 것. */
  reach?: number;
}

export function actionId(kind: ActionKind, ownerId: string, leaf?: number): string {
  return leaf === undefined ? `${kind}:${ownerId}` : `${kind}:${ownerId}:${leaf}`;
}

/** 'kind:owner[:leaf]' 를 나눈다. */
export function parseActionId(id: string): { kind: ActionKind; ownerId: string; leaf?: number } {
  const parts = id.split(':');
  const kind = parts[0] as ActionKind;
  const last = parts[parts.length - 1]!;
  if (parts.length >= 3 && /^\d+$/.test(last)) return { kind, ownerId: parts.slice(1, -1).join(':'), leaf: Number(last) };
  return { kind, ownerId: parts.slice(1).join(':') };
}

function localRect(f: Furniture, u0: number, v0: number, u1: number, v1: number): Polygon {
  return [toWorld(f, u0, v0), toWorld(f, u1, v0), toWorld(f, u1, v1), toWorld(f, u0, v1)];
}

/** 가구 기준 방향 벡터(u, v)를 방 좌표로. */
function dirWorld(f: Furniture, du: number, dv: number): Point {
  const o = toWorld(f, 0, 0), p = toWorld(f, du, dv);
  return { x: p.x - o.x, y: p.y - o.y };
}

export interface ResolvedChair {
  width: number;
  inReach: number;
  outReach: number;
  depth: number;
}

export function chairOf(f: Furniture, c: Criteria): ResolvedChair {
  const s: ChairSpec = f.chair ?? {};
  const width = Math.min(s.width ?? c.chairWidth, f.width);
  const outReach = s.outReach ?? c.chairOutReach;
  const depth = Math.min(s.depth ?? c.chairDepth, outReach);
  const inReach = Math.min(s.inReach ?? c.chairInReach, depth);
  return { width, inReach, outReach, depth };
}

/** 여닫이 옷장 문짝 수. */
export function leafCount(f: Furniture, c: Criteria): number {
  if (f.leaves && f.leaves >= 1) return Math.min(4, Math.round(f.leaves));
  return f.width <= c.singleLeafMaxWidth ? 1 : 2;
}

/**
 * 문짝마다 [시작 u, 끝 u, 경첩 u]. 앞에서 보아 바깥쪽 경첩이 기본이다.
 * 1짝: 경첩 hinge 쪽 · 2짝: 양쪽 바깥 · 3짝: 왼쪽 한 짝 + 오른쪽 두 짝 · 4짝: 두 쌍.
 * (앞에서 보면 u가 커질수록 오른쪽이다. 등 쪽에서 보면 반대.)
 */
export function leafLayout(f: Furniture, c: Criteria): { u0: number; u1: number; hingeU: number }[] {
  const W = f.width;
  const n = leafCount(f, c);
  const w = W / n;
  // 가구 기준 u는 등면을 따라 왼쪽→오른쪽(위에서 볼 때, 앞면이 아래를 보는 회전 0 기준). 앞에서 보면 좌우가 같다.
  if (n === 1) return [{ u0: 0, u1: W, hingeU: f.hinge === 'right' ? W : 0 }];
  if (n === 2) return [{ u0: 0, u1: w, hingeU: 0 }, { u0: w, u1: W, hingeU: W }];
  if (n === 3) return [{ u0: 0, u1: w, hingeU: 0 }, { u0: w, u1: 2 * w, hingeU: w }, { u0: 2 * w, u1: W, hingeU: W }];
  return [
    { u0: 0, u1: w, hingeU: 0 }, { u0: w, u1: 2 * w, hingeU: 2 * w },
    { u0: 2 * w, u1: 3 * w, hingeU: 2 * w }, { u0: 3 * w, u1: W, hingeU: W },
  ];
}

/** 문짝이 열린 각도(도)일 때 문짝 선분. */
export function leafAt(s: Swing, deg: number): Polygon {
  const a = s.closed + s.dir * (deg * Math.PI) / 180;
  return [{ ...s.hinge }, { x: s.hinge.x + s.r * Math.cos(a), y: s.hinge.y + s.r * Math.sin(a) }];
}

/** 닫힘부터 deg(도)까지 문짝이 지나가는 부채꼴. */
export function sweepTo(s: Swing, deg: number, c: Criteria): Polygon {
  const to = s.closed + s.dir * (deg * Math.PI) / 180;
  const n = Math.max(1, Math.ceil((c.arcSegments * deg) / 90));
  return sectorPolygon(s.hinge, s.r, s.closed, to, n, true);
}

function angleOf(p: Point): number {
  return Math.atan2(p.y, p.x);
}

function furnitureActions(f: Furniture, c: Criteria): Action[] {
  const W = f.width, D = f.depth;
  if (f.kind === 'desk') {
    const ch = chairOf(f, c);
    const u0 = (W - ch.width) / 2, u1 = u0 + ch.width;
    return [{
      id: actionId('chair', f.id), kind: 'chair', ownerId: f.id,
      start: ch.inReach > 0 ? localRect(f, u0, D, u1, D + ch.inReach) : null,
      sweep: localRect(f, u0, D, u1, D + ch.outReach),
      end: localRect(f, u0, D + ch.outReach - ch.depth, u1, D + ch.outReach),
      reach: ch.outReach,
    }];
  }
  if (hasFurnitureDoors(f)) {
    if (f.doorType === 'sliding') {
      return [{
        id: actionId('slidingFront', f.id), kind: 'slidingFront', ownerId: f.id,
        start: null, sweep: localRect(f, 0, D, W, D + c.slidingFrontDepth), end: null,
      }];
    }
    const front = dirWorld(f, 0, 1);
    return leafLayout(f, c).map((l, leaf) => {
      const r = l.u1 - l.u0;
      const hinge = toWorld(f, l.hingeU, D);
      // 닫힌 문짝은 경첩에서 문짝 반대쪽 끝을 가리킨다.
      const otherU = l.hingeU === l.u0 ? l.u1 : l.u0;
      const closedDir = dirWorld(f, otherU - l.hingeU, 0);
      const closed = angleOf(closedDir);
      // 앞쪽(+v)으로 여는 회전 방향: closed에서 +90° 돌렸을 때 앞을 보면 +1.
      const plus = { x: Math.cos(closed + Math.PI / 2), y: Math.sin(closed + Math.PI / 2) };
      const dir: 1 | -1 = plus.x * front.x + plus.y * front.y > 0 ? 1 : -1;
      const swing: Swing = { hinge, r, closed, dir };
      return {
        id: actionId('wardrobeDoor', f.id, leaf), kind: 'wardrobeDoor', ownerId: f.id, leaf,
        start: null, sweep: sweepTo(swing, 90, c), end: leafAt(swing, 90), swing,
      } satisfies Action;
    });
  }
  return [];
}

/** 방문 회전(안으로 열릴 때만). */
export function roomDoorSwing(room: Room, door: RoomDoor): Swing | null {
  if (door.swing === 'out') return null;
  const { along, inward } = wallFrame(room, door.wall);
  const hingeS = door.hinge === 'start' ? door.offset : door.offset + door.length;
  const hinge = wallPoint(room, door.wall, hingeS, 0);
  const toward = door.hinge === 'start' ? along : { x: -along.x, y: -along.y };
  const closed = angleOf(toward);
  const plus = { x: Math.cos(closed + Math.PI / 2), y: Math.sin(closed + Math.PI / 2) };
  const dir: 1 | -1 = plus.x * inward.x + plus.y * inward.y > 0 ? 1 : -1;
  return { hinge, r: door.length, closed, dir };
}

function doorActions(room: Room, door: RoomDoor, c: Criteria): Action[] {
  const swing = roomDoorSwing(room, door);
  if (!swing) return [];
  return [{
    id: actionId('roomDoor', door.id), kind: 'roomDoor', ownerId: door.id,
    start: null, sweep: sweepTo(swing, 90, c), end: leafAt(swing, 90), swing,
  }];
}

export const CLEARANCE_KIND: Record<ActionKind, ClearanceKind> = {
  chair: 'chair', wardrobeDoor: 'wardrobeDoor', slidingFront: 'wardrobeFront', roomDoor: 'roomDoor',
};

/** 가구의 동작 공간(의자 빼는 동안 지나가는 자리, 옷장 문짝 회전 영역, 슬라이딩 옷장 앞). 침대는 없다. */
export function furnitureClearances(f: Furniture, c: Criteria): Clearance[] {
  return furnitureActions(f, c).map(a => ({ kind: CLEARANCE_KIND[a.kind], ownerId: a.ownerId, action: a.id, polygon: a.sweep }));
}

/** 방문이 방 안으로 열릴 때 쓰는 회전 영역. 바깥으로 열리면 없다. */
export function doorClearance(room: Room, door: RoomDoor, c: Criteria): Clearance | null {
  const a = doorActions(room, door, c)[0];
  return a ? { kind: 'roomDoor', ownerId: door.id, action: a.id, polygon: a.sweep } : null;
}

/** 배치 안의 모든 동작. owners를 주면 그 가구·방문 것만. */
export function actionsOf(room: Room, layout: Layout, c: Criteria, owners?: ReadonlySet<string>): Action[] {
  const out: Action[] = [];
  for (const f of layout.furniture) if (!owners || owners.has(f.id)) out.push(...furnitureActions(f, c));
  for (const d of room.doors) if (!owners || owners.has(d.id)) out.push(...doorActions(room, d, c));
  return out;
}

/** 방문이 달린 벽(방문 회전 영역은 이 벽에 맞닿아 있어 벽 검사에서 뺀다). */
export function doorWall(room: Room, id: string): Wall | undefined {
  return room.doors.find(d => d.id === id)?.wall;
}

/** 화면 문장에 쓰는 동작 이름들. */
export interface ActionWords {
  /** 동작 주체. 예: '의자', '책상 2 의자', '옷장 문', '방문'. */
  subject: string;
  /** 정리한 상태로 두라는 말(…야). 예: '의자를 넣어야', '옷장 문을 닫아야'. */
  tidy: string;
  /** 동작이 된다는 말. 예: '의자를 뺄 수 있어요', '옷장 문이 열려요'. */
  works: string;
  /** 동작을 해도 된다는 말(…도). 예: '의자를 빼도', '옷장 문을 열어도'. */
  doing: string;
  /** 끝 상태 이름. 예: '뺀 의자', '열린 옷장 문'. */
  endName: string;
}

export function actionWords(a: Action, room: Room, layout: Layout): ActionWords {
  const desks = layout.furniture.filter(f => f.kind === 'desk').length;
  const owner = layout.furniture.find(f => f.id === a.ownerId);
  const name = owner ? furnitureName(owner) : '방문';
  switch (a.kind) {
    case 'chair': {
      const chair = desks > 1 ? `${name} 의자` : '의자';
      return { subject: chair, tidy: `${chair}를 넣어야`, works: `${chair}를 뺄 수 있어요`, doing: `${chair}를 빼도`, endName: `뺀 ${chair}` };
    }
    case 'wardrobeDoor':
      return { subject: `${name} 문`, tidy: `${name} 문을 닫아야`, works: `${name} 문이 열려요`, doing: `${name} 문을 열어도`, endName: `열린 ${name} 문` };
    case 'slidingFront':
      return { subject: `${name} 앞`, tidy: `${name} 앞을 비워야`, works: `${name} 앞에 설 수 있어요`, doing: `${name} 앞에 서도`, endName: `${name} 앞` };
    case 'roomDoor': {
      const many = room.doors.filter(d => d.swing !== 'out').length > 1;
      const door = many ? `방문(${room.doors.findIndex(d => d.id === a.ownerId) + 1})` : '방문';
      return { subject: door, tidy: `${door}을 닫아야`, works: `${door}이 열려요`, doing: `${door}을 열어도`, endName: `열린 ${door}` };
    }
  }
}
