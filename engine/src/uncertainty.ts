import type { Criteria } from './criteria.js';
import { footprint, furnitureName } from './furniture.js';
import type { Furniture, Layout, MeasureAsk, PosSource, Room, SizeSource } from './types.js';

/**
 * 값의 오차가 판정을 바꾸는지(기획서 7-3).
 * 간격 = 가용 길이 − 필요한 길이. 관여한 값을 하나씩 오차 반폭만큼 바꿔 보고(앞뒤 차분),
 * 바뀐 양을 더해 가능한 간격 범위를 만든다. 벽에 붙은 축은 벽이 기준이라 위치 오차를 두 번 세지 않는다.
 */
export type Param =
  | { kind: 'fw' | 'fh' | 'fx' | 'fy'; id: string }
  | { kind: 'rw' | 'rh' }
  | { kind: 'doff' | 'dlen'; id: string };

export interface Contribution {
  param: Param;
  /** 간격이 줄어드는 쪽으로 바뀌는 양(cm). */
  down: number;
  /** 늘어나는 쪽(cm). */
  up: number;
  tol: number;
  source: SizeSource | PosSource;
}

export interface GapRange {
  /** 명목 간격(cm). */
  g: number;
  lo: number;
  hi: number;
  parts: Contribution[];
}

export type GapFn = (room: Room, layout: Layout) => number;

function touchesX(room: Room, f: Furniture, c: Criteria): { left: boolean; right: boolean } {
  const fp = footprint(f);
  return { left: fp.x <= c.wallContact, right: room.width - (fp.x + fp.w) <= c.wallContact };
}

function touchesY(room: Room, f: Furniture, c: Criteria): { top: boolean; bottom: boolean } {
  const fp = footprint(f);
  return { top: fp.y <= c.wallContact, bottom: room.depth - (fp.y + fp.h) <= c.wallContact };
}

function side(f: Furniture): boolean {
  return f.rotation === 90 || f.rotation === 270;
}

export function sizeSourceOf(f: Furniture, field: 'width' | 'depth', c: Criteria): SizeSource {
  return f.src?.[field] ?? c.defaultSizeSource;
}

export function posSourceOf(f: Furniture, c: Criteria): PosSource {
  return f.src?.pos ?? c.defaultPosSource;
}

function tolOf(room: Room, layout: Layout, p: Param, c: Criteria): { tol: number; source: SizeSource | PosSource } {
  if (p.kind === 'rw' || p.kind === 'rh') {
    const s = room.src?.size ?? c.defaultSizeSource;
    return { tol: c.sizeTolerance[s], source: s };
  }
  if (p.kind === 'doff' || p.kind === 'dlen') {
    const s = room.src?.openings ?? c.defaultPosSource;
    if (p.kind === 'doff') return { tol: c.posTolerance[s], source: s };
    const size: SizeSource = s === 'scan' ? 'scan' : s === 'measured' ? 'measured' : c.defaultSizeSource;
    return { tol: c.sizeTolerance[size], source: s };
  }
  const pid = (p as { id: string }).id;
  const f = layout.furniture.find(o => o.id === pid);
  if (!f) return { tol: 0, source: 'planned' };
  if (p.kind === 'fw' || p.kind === 'fh') {
    const field = (p.kind === 'fw') !== side(f) ? 'width' : 'depth';
    const s = sizeSourceOf(f, field, c);
    return { tol: c.sizeTolerance[s], source: s };
  }
  const s = posSourceOf(f, c);
  // 벽에 붙은 축은 벽이 기준이다(방 크기 오차가 대신 옮긴다).
  if (p.kind === 'fx') {
    const t = touchesX(room, f, c);
    if (t.left || t.right) return { tol: 0, source: s };
  } else {
    const t = touchesY(room, f, c);
    if (t.top || t.bottom) return { tol: 0, source: s };
  }
  return { tol: c.posTolerance[s], source: s };
}

function resizeFootprint(room: Room, f: Furniture, axis: 'x' | 'y', d: number, c: Criteria): Furniture {
  const fp = footprint(f);
  const g = { ...f };
  const widthAxis = side(f) ? 'y' : 'x';
  if (axis === widthAxis) g.width = Math.max(1, f.width + d);
  else g.depth = Math.max(1, f.depth + d);
  if (axis === 'x') {
    const t = touchesX(room, f, c);
    g.x = t.left ? fp.x : t.right ? fp.x - d : fp.x - d / 2;
  } else {
    const t = touchesY(room, f, c);
    g.y = t.top ? fp.y : t.bottom ? fp.y - d : fp.y - d / 2;
  }
  return g;
}

/** 값 하나를 d만큼 바꾼 방과 배치. 가구는 벽을 뚫고 들어가지 않는다. */
export function perturb(room: Room, layout: Layout, p: Param, d: number, c: Criteria): { room: Room; layout: Layout } {
  const map = (fn: (f: Furniture) => Furniture): Layout => ({ furniture: layout.furniture.map(fn) });
  switch (p.kind) {
    case 'fw': case 'fh':
      return { room, layout: map(f => (f.id === p.id ? resizeFootprint(room, f, p.kind === 'fw' ? 'x' : 'y', d, c) : f)) };
    case 'fx': case 'fy':
      return {
        room,
        layout: map(f => {
          if (f.id !== p.id) return f;
          const fp = footprint(f);
          if (p.kind === 'fx') return { ...f, x: Math.min(Math.max(0, f.x + d), Math.max(0, room.width - fp.w)) };
          return { ...f, y: Math.min(Math.max(0, f.y + d), Math.max(0, room.depth - fp.h)) };
        }),
      };
    case 'rw': case 'rh': {
      const horiz = p.kind === 'rw';
      const r2: Room = horiz ? { ...room, width: room.width + d } : { ...room, depth: room.depth + d };
      return {
        room: r2,
        layout: map(f => {
          if (horiz) {
            const t = touchesX(room, f, c);
            return t.right && !t.left ? { ...f, x: f.x + d } : f;
          }
          const t = touchesY(room, f, c);
          return t.bottom && !t.top ? { ...f, y: f.y + d } : f;
        }),
      };
    }
    case 'doff': case 'dlen': {
      const doors = room.doors.map(dr => {
        if (dr.id !== p.id) return dr;
        if (p.kind === 'doff') return { ...dr, offset: Math.max(0, dr.offset + d) };
        // 경첩 쪽 끝을 고정하고 폭을 바꾼다.
        const length = Math.max(1, dr.length + d);
        return dr.hinge === 'start' ? { ...dr, length } : { ...dr, length, offset: Math.max(0, dr.offset - d) };
      });
      return { room: { ...room, doors }, layout };
    }
  }
}

/** 관여한 가구·방문의 값들. */
export function paramsFor(room: Room, owners: Iterable<string>): Param[] {
  const out: Param[] = [{ kind: 'rw' }, { kind: 'rh' }];
  for (const id of new Set(owners)) {
    if (room.doors.some(d => d.id === id)) out.push({ kind: 'doff', id }, { kind: 'dlen', id });
    else if (!(room.fixtures ?? []).some(fx => fx.id === id)) {
      out.push({ kind: 'fw', id }, { kind: 'fh', id }, { kind: 'fx', id }, { kind: 'fy', id });
    }
  }
  return out;
}

export function gapRange(room: Room, layout: Layout, fn: GapFn, params: Param[], c: Criteria): GapRange {
  const g = fn(room, layout);
  let lo = g, hi = g;
  const parts: Contribution[] = [];
  for (const p of params) {
    const { tol, source } = tolOf(room, layout, p, c);
    if (tol <= 0) continue;
    let down = 0, up = 0;
    for (const s of [tol, -tol]) {
      const q = perturb(room, layout, p, s, c);
      const v = fn(q.room, q.layout);
      if (!Number.isFinite(v)) continue;
      down = Math.max(down, g - v);
      up = Math.max(up, v - g);
    }
    if (down > 1e-6 || up > 1e-6) {
      lo -= down; hi += up;
      parts.push({ param: p, down, up, tol, source });
    }
  }
  return { g, lo, hi, parts };
}

function bedWord(f: Furniture, field: 'width' | 'depth'): string {
  if (field === 'width') return '폭';
  return f.kind === 'bed' ? '길이' : '깊이';
}

/**
 * 다시 재면 범위가 가장 많이 줄어드는 값 하나(이미 잰 값은 다시 묻지 않는다).
 * gapLabel은 위치 오차가 가장 클 때 재 달라고 할 두 곳 사이 거리 문장.
 */
export function bestAsk(room: Room, layout: Layout, r: GapRange, gapLabel: string, c: Criteria): MeasureAsk | undefined {
  let best: MeasureAsk | undefined;
  for (const part of r.parts) {
    if (part.source === 'measured') continue;
    const p = part.param;
    const measuredTol = p.kind === 'fw' || p.kind === 'fh' || p.kind === 'rw' || p.kind === 'rh' || p.kind === 'dlen'
      ? c.sizeTolerance.measured : c.posTolerance.measured;
    const gain = part.down * (1 - Math.min(1, measuredTol / part.tol));
    if (gain <= 1e-6 || (best && gain <= best.gain)) continue;
    let ask: MeasureAsk;
    if (p.kind === 'rw' || p.kind === 'rh') {
      ask = { id: 'room', field: p.kind === 'rw' ? 'roomWidth' : 'roomDepth', label: p.kind === 'rw' ? '방 가로 길이' : '방 세로 길이', gain };
    } else if (p.kind === 'doff' || p.kind === 'dlen') {
      ask = { id: p.id, field: 'door', label: p.kind === 'dlen' ? '방문 폭' : '방문 위치(벽 끝부터 문틀까지)', gain };
    } else {
      const pid = (p as { id: string }).id;
      const f = layout.furniture.find(o => o.id === pid)!;
      if (p.kind === 'fw' || p.kind === 'fh') {
        const field = (p.kind === 'fw') !== side(f) ? 'width' : 'depth';
        ask = { id: f.id, field, label: `${furnitureName(f)} ${bedWord(f, field)}`, gain };
      } else {
        ask = { id: f.id, field: 'gap', label: gapLabel, gain };
      }
    }
    best = ask;
  }
  if (best) best.gain = Math.round(best.gain * 10) / 10;
  return best;
}

/** 범위에 크게 관여한 값들의 이름(많이 관여한 순, 최대 3개). */
export function measureLabels(layout: Layout, r: GapRange, gapLabel: string): string[] {
  const out: string[] = [];
  for (const part of [...r.parts].sort((a, b) => b.down - a.down)) {
    if (part.down <= 1e-6) continue;
    const p = part.param;
    let label: string;
    if (p.kind === 'rw') label = '방 가로 길이';
    else if (p.kind === 'rh') label = '방 세로 길이';
    else if (p.kind === 'doff') label = '방문 위치';
    else if (p.kind === 'dlen') label = '방문 폭';
    else {
      const pid = (p as { id: string }).id;
      const f = layout.furniture.find(o => o.id === pid);
      if (!f) continue;
      if (p.kind === 'fw' || p.kind === 'fh') {
        const field = (p.kind === 'fw') !== side(f) ? 'width' : 'depth';
        label = `${furnitureName(f)} ${bedWord(f, field)}`;
      } else label = gapLabel;
    }
    if (!out.includes(label)) out.push(label);
    if (out.length >= 3) break;
  }
  return out;
}
