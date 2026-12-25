import { compareLayouts, type Comparison } from './compare.js';
import { DEFAULT_CRITERIA, type Criteria } from './criteria.js';
import { checkPlacement, evaluate } from './evaluate.js';
import { footprint } from './furniture.js';
import { resizeAnchored } from './sizes.js';
import { clampToRoom } from './snap.js';
import type { Evaluation, Furniture, Layout, PlacementCheck, PosSource, ProductCandidate, Room, Rotation, SizeSource } from './types.js';

export type LayoutOp =
  /** 위치(와 회전)를 한 번에 바꾼다. 끌어다 놓기 한 번 = 되돌리기 한 단계. */
  | { type: 'place'; id: string; x: number; y: number; rotation?: Rotation; source?: PosSource }
  /** 바닥 영역 가운데를 기준으로 돌리고 방 안으로 당긴다. */
  | { type: 'rotate'; id: string; rotation: Rotation }
  | { type: 'add'; furniture: Furniture }
  | { type: 'addMany'; furniture: Furniture[] }
  | { type: 'customize'; id: string; name: string; height: number; hinged: boolean }
  | { type: 'remove'; id: string }
  /**
   * 크기를 바꾼다(실측값 입력, 규격 바꾸기). 왼쪽 위 모서리는 그대로(x·y를 주면 그 자리로). source를 주면 값의 출처로 남긴다.
   * source가 'measured'면 measured에 적은 칸(기본 둘 다)은 값이 같아도 ‘실측’으로 남긴다.
   */
  | { type: 'resize'; id: string; width: number; depth: number; x?: number; y?: number; source?: SizeSource; measured?: ('width' | 'depth')[] }
  | { type: 'setTone'; id: string; tone: Furniture['tone'] }
  | { type: 'setLock'; id: string; locked: boolean }
  /** 가진 가구인지(구매 규격 안내는 새로 살 가구에만). */
  | { type: 'setOwned'; id: string; owned: boolean }
  /** 새로 살 가구의 제품 후보(최대 3개). 자리·크기는 그대로. */
  | { type: 'setCandidates'; id: string; candidates: ProductCandidate[] }
  /** 추천 안을 고르면 가구 자리·크기를 한 번에 바꾼다(되돌리기 한 단계). 잠근 가구는 그대로여야 한다. */
  | { type: 'arrange'; layout: Layout; source?: SizeSource };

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
  private _room: Room;
  get room(): Room { return this._room; }

  /** 벽 정보는 원래 방·작업본·저장본에 공통이며 가구 편집 기록은 유지한다. */
  updateWalls({ doors, windows, outlets, blockedWalls, fixtures, interior }: Room): void {
    this._room = { ...this.room, doors, windows, outlets, blockedWalls, fixtures, interior };
  }
  readonly criteria: Criteria;
  readonly original: Layout;
  private _working: Layout;
  private past: Layout[] = [];
  private future: Layout[] = [];
  private saves = new Map<string, SavedLayout>();
  /** 옮기거나 새로 놓은 가구 위치의 출처. 바꿔본 방에서는 계획이라 오차가 없고(planned), 방을 처음 그릴 때는 눈대중(eyeball)이다. */
  readonly positionSource: PosSource;

  constructor(room: Room, original: Layout, options: { criteria?: Criteria; startFrom?: 'original' | 'empty'; positionSource?: PosSource } = {}) {
    this._room = room;
    this.criteria = options.criteria ?? DEFAULT_CRITERIA;
    this.original = freeze(original);
    this._working = options.startFrom === 'empty' ? { furniture: [] } : clone(original);
    this.positionSource = options.positionSource ?? 'planned';
  }

  /** 옮긴 가구 위치의 출처를 남긴다. 원래 자리로 돌아오면 원래 출처로 되돌린다. source를 주면(잰 자리) 그 값을 쓴다. */
  private markPos(f: Furniture, source?: PosSource): void {
    const o = this.original.furniture.find(x => x.id === f.id);
    const src = { ...(f.src ?? {}) };
    if (source) {
      src.pos = source;
    } else if (o && o.x === f.x && o.y === f.y && o.rotation === f.rotation) {
      if (o.src?.pos) src.pos = o.src.pos; else delete src.pos;
    } else {
      src.pos = this.positionSource;
    }
    if (Object.keys(src).length) f.src = src; else delete f.src;
  }

  private markSize(f: Furniture, before: { width: number; depth: number }, source: SizeSource | undefined, force: ('width' | 'depth')[] = []): void {
    if (!source) return;
    const src = { ...(f.src ?? {}) };
    if (f.width !== before.width || force.includes('width')) src.width = source;
    if (f.depth !== before.depth || force.includes('depth')) src.depth = source;
    f.src = src;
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
      case 'add':
      case 'addMany': {
        for (const item of op.type === 'add' ? [op.furniture] : op.furniture) {
          if (find(item.id)) return { result: { ok: false, reason: 'duplicateId' } };
          const f = { ...item, src: { ...item.src, pos: item.src?.pos ?? this.positionSource } };
          const placement = checkPlacement(this.room, next, f);
          if (!placement.ok) return { result: { ok: false, reason: 'invalidPlacement', placement } };
          next.furniture.push(f);
        }
        return { result: { ok: true }, layout: next };
      }
      case 'customize': {
        const f = find(op.id);
        if (!f || f.kind !== 'custom') return { result: { ok: false, reason: 'notFound' } };
        if (f.locked) return { result: { ok: false, reason: 'locked' } };
        f.name = op.name.trim().slice(0, 24) || '직접 만든 가구';
        f.height = op.height;
        if (op.hinged) f.doorType = 'hinged'; else delete f.doorType;
        return { result: { ok: true }, layout: next };
      }
      case 'remove': {
        const f = find(op.id);
        if (!f) return { result: { ok: false, reason: 'notFound' } };
        if (f.locked) return { result: { ok: false, reason: 'locked' } };
        next.furniture = next.furniture.filter(o => o.id !== op.id);
        return { result: { ok: true }, layout: next };
      }
      case 'setTone': {
        const f = find(op.id);
        if (!f) return { result: { ok: false, reason: 'notFound' } };
        if (op.tone) f.tone = op.tone; else delete f.tone;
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
      case 'setCandidates': {
        const f = find(op.id);
        if (!f) return { result: { ok: false, reason: 'notFound' } };
        const list = op.candidates.slice(0, 3).map(c => ({ ...c }));
        if (list.length) f.candidates = list; else delete f.candidates;
        return { result: { ok: true }, layout: next };
      }
      case 'place': {
        const f = find(op.id);
        if (!f) return { result: { ok: false, reason: 'notFound' } };
        if (f.locked) return { result: { ok: false, reason: 'locked' } };
        f.x = op.x; f.y = op.y;
        if (op.rotation !== undefined) f.rotation = op.rotation;
        this.markPos(f, op.source);
        return this.checked(next, f);
      }
      case 'resize': {
        const f = find(op.id);
        if (!f) return { result: { ok: false, reason: 'notFound' } };
        if (f.locked) return { result: { ok: false, reason: 'locked' } };
        const before = { width: f.width, depth: f.depth };
        f.width = op.width; f.depth = op.depth;
        if (op.x !== undefined) f.x = op.x;
        if (op.y !== undefined) f.y = op.y;
        this.markSize(f, before, op.source, op.source === 'measured' ? (op.measured ?? ['width', 'depth']) : []);
        return this.checked(next, f);
      }
      case 'arrange': {
        const incoming = new Map(op.layout.furniture.map(f => [f.id, f]));
        if (incoming.size !== next.furniture.length || next.furniture.some(f => !incoming.has(f.id))) {
          return { result: { ok: false, reason: 'notFound' } };
        }
        const arranged = next.furniture.map(f => {
          const g = incoming.get(f.id)!;
          const out: Furniture = {
            ...f, x: g.x, y: g.y, rotation: g.rotation, width: g.width, depth: g.depth,
            ...(g.doorType ? { doorType: g.doorType } : {}),
            ...(g.leaves ? { leaves: g.leaves } : {}), ...(g.hinge ? { hinge: g.hinge } : {}),
          };
          // 옷장 문짝 수는 고른 규격을 따른다(제품 후보에서 정한 짝 수가 다음 규격에 남지 않게).
          if (f.kind === 'wardrobe' && !g.leaves) delete out.leaves;
          if (g.src) out.src = { ...(f.src ?? {}), ...g.src };
          if (g.x !== f.x || g.y !== f.y || g.rotation !== f.rotation) this.markPos(out);
          this.markSize(out, { width: f.width, depth: f.depth }, op.source);
          return out;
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
        this.markPos(f);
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

  /**
   * 잰 크기 기록(기획서 7-3). 잰 값은 그 가구의 사실이라 바꿔본 방뿐 아니라 원래 방·저장본·되돌리기 기록에도
   * 함께 고치고, 고친 칸의 출처를 ‘실측’으로 남겨 같은 치수를 다시 묻지 않는다. 되돌리기 한 단계가 아니다(다시 재서 고친다).
   * 바꿔본 방에서는 at(실측 안내가 고른 자리, resizeForMeasure)을 쓰고, 다른 기록은 등을 댄 벽 쪽을 고정해 크기만 바꾼다.
   */
  recordMeasurement(id: string, m: { width: number; depth: number; measured: ('width' | 'depth')[] }, at?: Furniture): ApplyResult {
    const cur = this._working.furniture.find(f => f.id === id);
    if (!cur) return { ok: false, reason: 'notFound' };
    if (cur.locked) return { ok: false, reason: 'locked' };
    const mark = (g: Furniture): Furniture => {
      const src = { ...(g.src ?? {}) };
      for (const k of m.measured) src[k] = 'measured';
      return { ...g, src };
    };
    const target = mark({ ...cur, width: m.width, depth: m.depth, ...(at ? { x: at.x, y: at.y } : {}) });
    const next: Layout = { furniture: this._working.furniture.map(f => (f.id === id ? target : { ...f })) };
    const placement = checkPlacement(this.room, next, target);
    if (!placement.ok) return { ok: false, reason: 'invalidPlacement', placement };
    const fix = (l: Layout): Layout => ({
      furniture: l.furniture.map(f => (f.id === id ? mark(resizeAnchored(this.room, l, f, { width: m.width, depth: m.depth }, this.criteria)) : f)),
    });
    this._working = next;
    (this as { original: Layout }).original = freeze(fix(this.original));
    for (const [k, sv] of this.saves) this.saves.set(k, { ...sv, layout: freeze(fix(sv.layout)) });
    this.past = this.past.map(fix);
    this.future = this.future.map(fix);
    return { ok: true };
  }

  /**
   * 잰 자리 기록. 두 곳 사이를 줄자로 쟀다면 그 가구는 실제 방(원래 자리)에 있다. 원래 방과, 같은 자리에 둔
   * 저장본·되돌리기 기록을 함께 고치고 위치 출처를 ‘실측’으로 남긴다. 옮겨 본 자리(계획)는 잴 수 없어 거절한다.
   */
  recordPosition(id: string, x: number, y: number): ApplyResult {
    const cur = this._working.furniture.find(f => f.id === id);
    if (!cur) return { ok: false, reason: 'notFound' };
    if (cur.locked) return { ok: false, reason: 'locked' };
    const o = this.original.furniture.find(f => f.id === id);
    const same = (f: Furniture) => f.x === cur.x && f.y === cur.y && f.rotation === cur.rotation;
    if (!o || !same(o)) return { ok: false, reason: 'invalidPlacement' };
    const move = (f: Furniture): Furniture => ({ ...f, x, y, src: { ...(f.src ?? {}), pos: 'measured' } });
    const next: Layout = { furniture: this._working.furniture.map(f => (f.id === id ? move(f) : { ...f })) };
    const placement = checkPlacement(this.room, next, next.furniture.find(f => f.id === id)!);
    if (!placement.ok) return { ok: false, reason: 'invalidPlacement', placement };
    const fix = (l: Layout): Layout => ({ furniture: l.furniture.map(f => (f.id === id && same(f) ? move(f) : f)) });
    this._working = next;
    (this as { original: Layout }).original = freeze(fix(this.original));
    for (const [k, sv] of this.saves) this.saves.set(k, { ...sv, layout: freeze(fix(sv.layout)) });
    this.past = this.past.map(fix);
    this.future = this.future.map(fix);
    return { ok: true };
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

  static fromSnapshot(s: SessionSnapshot, criteria?: Criteria, positionSource?: PosSource): LayoutSession {
    const session = new LayoutSession(s.room, s.original, { ...(criteria ? { criteria } : {}), ...(positionSource ? { positionSource } : {}) });
    session._working = clone(s.working);
    for (const sv of s.saves) session.saves.set(sv.name, { ...sv, layout: freeze(sv.layout) });
    return session;
  }
}
