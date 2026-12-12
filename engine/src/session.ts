import { compareLayouts, type Comparison } from './compare.js';
import { DEFAULT_CRITERIA, type Criteria } from './criteria.js';
import { checkPlacement, evaluate } from './evaluate.js';
import { footprint } from './furniture.js';
import { clampToRoom } from './snap.js';
import type { Evaluation, Furniture, Layout, PlacementCheck, Room, Rotation } from './types.js';

export type LayoutOp =
  /** 위치(와 회전)를 한 번에 바꾼다. 끌어다 놓기 한 번 = 되돌리기 한 단계. */
  | { type: 'place'; id: string; x: number; y: number; rotation?: Rotation }
  /** 바닥 영역 가운데를 기준으로 돌리고 방 안으로 당긴다. */
  | { type: 'rotate'; id: string; rotation: Rotation }
  | { type: 'add'; furniture: Furniture }
  | { type: 'remove'; id: string }
  /** 크기를 바꾼다(실측값 입력, 규격 바꾸기). 왼쪽 위 모서리는 그대로. */
  | { type: 'resize'; id: string; width: number; depth: number }
  | { type: 'setLock'; id: string; locked: boolean }
  /** 가진 가구인지(구매 규격 안내는 새로 살 가구에만). */
  | { type: 'setOwned'; id: string; owned: boolean }
  /** 추천 안을 고르면 가구 자리·크기를 한 번에 바꾼다(되돌리기 한 단계). 잠근 가구는 그대로여야 한다. */
  | { type: 'arrange'; layout: Layout };

export type ApplyResult =
  | { ok: true }
  | { ok: false; reason: 'notFound' | 'locked' | 'duplicateId' | 'invalidPlacement'; placement?: PlacementCheck };

export interface SavedLayout {
  name: string;
  layout: Layout;
  savedAt: number;
}

export interface SessionSnapshot {
  room: Room;
  original: Layout;
  working: Layout;
  saves: SavedLayout[];
}

const HISTORY_LIMIT = 100;

function clone(l: Layout): Layout {
  return { furniture: l.furniture.map(f => ({ ...f })) };
}

function freeze(l: Layout): Layout {
  return Object.freeze({ furniture: Object.freeze(l.furniture.map(f => Object.freeze({ ...f }))) as Furniture[] });
}

/**
 * 원래 방(읽기 전용)과 바꿔본 방(되돌리기/다시 하기), 이름 붙인 저장본을 관리한다.
 * 기존 가구를 자동으로 옮기는 일은 하지 않는다. 모든 변경은 사용자의 조작(op) 하나씩이다.
 */
export class LayoutSession {
  readonly room: Room;
  readonly criteria: Criteria;
  readonly original: Layout;
  private _working: Layout;
  private past: Layout[] = [];
  private future: Layout[] = [];
  private saves = new Map<string, SavedLayout>();

  constructor(room: Room, original: Layout, options: { criteria?: Criteria; startFrom?: 'original' | 'empty' } = {}) {
    this.room = room;
    this.criteria = options.criteria ?? DEFAULT_CRITERIA;
    this.original = freeze(original);
    this._working = options.startFrom === 'empty' ? { furniture: [] } : clone(original);
  }

  /** 바꿔본 방의 사본. */
  get working(): Layout {
    return clone(this._working);
  }

  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }

  private commit(next: Layout): void {
    this.past.push(this._working);
    if (this.past.length > HISTORY_LIMIT) this.past.shift();
    this.future = [];
    this._working = next;
  }

  /** 옮기기 전에 미리 확인(끌고 있는 동안 빨간 테두리 등). */
  preview(op: LayoutOp): { result: ApplyResult; layout?: Layout } {
    const next = clone(this._working);
    const find = (id: string) => next.furniture.find(f => f.id === id);

    switch (op.type) {
      case 'add': {
        if (next.furniture.some(f => f.id === op.furniture.id)) return { result: { ok: false, reason: 'duplicateId' } };
        const f = { ...op.furniture };
        next.furniture.push(f);
        return this.checked(next, f);
      }
      case 'remove': {
        const f = find(op.id);
        if (!f) return { result: { ok: false, reason: 'notFound' } };
        if (f.locked) return { result: { ok: false, reason: 'locked' } };
        next.furniture = next.furniture.filter(o => o.id !== op.id);
        return { result: { ok: true }, layout: next };
      }
      case 'setLock': {
        const f = find(op.id);
        if (!f) return { result: { ok: false, reason: 'notFound' } };
        f.locked = op.locked;
        return { result: { ok: true }, layout: next };
      }
      case 'setOwned': {
        const f = find(op.id);
        if (!f) return { result: { ok: false, reason: 'notFound' } };
        f.owned = op.owned;
        return { result: { ok: true }, layout: next };
      }
      case 'place': {
        const f = find(op.id);
        if (!f) return { result: { ok: false, reason: 'notFound' } };
        if (f.locked) return { result: { ok: false, reason: 'locked' } };
        f.x = op.x; f.y = op.y;
        if (op.rotation !== undefined) f.rotation = op.rotation;
        return this.checked(next, f);
      }
      case 'resize': {
        const f = find(op.id);
        if (!f) return { result: { ok: false, reason: 'notFound' } };
        if (f.locked) return { result: { ok: false, reason: 'locked' } };
        f.width = op.width; f.depth = op.depth;
        return this.checked(next, f);
      }
      case 'arrange': {
        const incoming = new Map(op.layout.furniture.map(f => [f.id, f]));
        if (incoming.size !== next.furniture.length || next.furniture.some(f => !incoming.has(f.id))) {
          return { result: { ok: false, reason: 'notFound' } };
        }
        const arranged = next.furniture.map(f => {
          const g = incoming.get(f.id)!;
          return { ...f, x: g.x, y: g.y, rotation: g.rotation, width: g.width, depth: g.depth, ...(g.doorType ? { doorType: g.doorType } : {}) };
        });
        for (const f of next.furniture) {
          const g = incoming.get(f.id)!;
          if (f.locked && (g.x !== f.x || g.y !== f.y || g.rotation !== f.rotation || g.width !== f.width || g.depth !== f.depth)) {
            return { result: { ok: false, reason: 'locked' } };
          }
        }
        const out: Layout = { furniture: arranged };
        for (const f of arranged) {
          const placement = checkPlacement(this.room, out, f);
          if (!placement.ok) return { result: { ok: false, reason: 'invalidPlacement', placement } };
        }
        return { result: { ok: true }, layout: out };
      }
      case 'rotate': {
        const f = find(op.id);
        if (!f) return { result: { ok: false, reason: 'notFound' } };
        if (f.locked) return { result: { ok: false, reason: 'locked' } };
        const before = footprint(f);
        const cx = before.x + before.w / 2, cy = before.y + before.h / 2;
        f.rotation = op.rotation;
        const after = footprint(f);
        f.x = cx - after.w / 2; f.y = cy - after.h / 2;
        const p = clampToRoom(this.room, f);
        f.x = p.x; f.y = p.y;
        return this.checked(next, f);
      }
    }
  }

  private checked(next: Layout, f: Furniture): { result: ApplyResult; layout?: Layout } {
    const placement = checkPlacement(this.room, next, f);
    if (!placement.ok) return { result: { ok: false, reason: 'invalidPlacement', placement } };
    return { result: { ok: true }, layout: next };
  }

  apply(op: LayoutOp): ApplyResult {
    const { result, layout } = this.preview(op);
    if (result.ok && layout) this.commit(layout);
    return result;
  }

  undo(): boolean {
    const prev = this.past.pop();
    if (!prev) return false;
    this.future.push(this._working);
    this._working = prev;
    return true;
  }

  redo(): boolean {
    const next = this.future.pop();
    if (!next) return false;
    this.past.push(this._working);
    this._working = next;
    return true;
  }

  /** 바꿔본 방을 원래 방으로 되돌린다(이것도 되돌리기 가능). */
  resetToOriginal(): void {
    this.commit(clone(this.original));
  }

  /** 같은 이름이 있으면 덮어쓴다. */
  save(name: string, now: number = Date.now()): SavedLayout {
    const saved: SavedLayout = { name, layout: freeze(this._working), savedAt: now };
    this.saves.set(name, saved);
    return saved;
  }

  load(name: string): boolean {
    const s = this.saves.get(name);
    if (!s) return false;
    this.commit(clone(s.layout));
    return true;
  }

  deleteSave(name: string): boolean {
    return this.saves.delete(name);
  }

  listSaves(): SavedLayout[] {
    return [...this.saves.values()].sort((a, b) => a.savedAt - b.savedAt);
  }

  evaluate(which: 'original' | 'working' = 'working'): Evaluation {
    return evaluate(this.room, which === 'original' ? this.original : this._working, this.criteria);
  }

  /** 원래 방(또는 저장본)과 바꿔본 방을 비교한다. */
  compare(against: 'original' | string = 'original'): Comparison {
    const base = against === 'original' ? this.original : this.saves.get(against)?.layout;
    if (!base) throw new Error(`저장본이 없어요: ${against}`);
    return compareLayouts(this.room, base, this._working, this.criteria);
  }

  snapshot(): SessionSnapshot {
    return { room: this.room, original: clone(this.original), working: clone(this._working), saves: this.listSaves().map(s => ({ ...s, layout: clone(s.layout) })) };
  }

  static fromSnapshot(s: SessionSnapshot, criteria?: Criteria): LayoutSession {
    const session = new LayoutSession(s.room, s.original, criteria ? { criteria } : {});
    session._working = clone(s.working);
    for (const sv of s.saves) session.saves.set(sv.name, { ...sv, layout: freeze(sv.layout) });
    return session;
  }
}
