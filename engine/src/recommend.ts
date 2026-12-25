import { DEFAULT_CRITERIA, type Criteria } from './criteria.js';
import { evaluate, fixtureRect } from './evaluate.js';
import { doorClearance, furnitureClearances } from './actions.js';
import { KIND_NAMES, reachesWindow, backContact, doorFrontRect, footprint, spanOverlapLength } from './furniture.js';
import { EPS, polygonBounds, polygonOutsideRect, polygonsOverlap, rectToPolygon, rectsOverlap } from './geometry.js';
import { withJosa } from './korean.js';
import type { Furniture, FurnitureKind, FurnitureSources, Issue, Layout, Polygon, Rect, Room, Rotation, Wall } from './types.js';

/**
 * 추천(기획서 6-4, 6-5). 빈방에서 시작할 때와 '다른 배치도 보기'에서만 쓴다.
 *
 * 1. 가구마다 등을 벽에 붙인 자리를 격자로 만든다(회전은 벽이 정한다). 가장 작은 규격으로 시작한다.
 * 2. 두 자리씩 함께 놓일 수 있는지 미리 표로 만들어 두고(몸체·동작 공간 겹침), 큰 가구부터 백트래킹으로 조합한다.
 * 3. 다 놓은 배치는 빈 바닥·규격을 키울 여유로 가볍게 점수를 매겨, 벽 조합마다 몇 개씩 남긴다.
 * 4. 남은 배치를 통로까지 포함한 전체 판정으로 점수를 내고, 좋은 것들은 규격을 한 단계씩 키워 본다.
 * 5. 1등과, 1등과 가구 하나 이상이 다른 벽에 있거나 규격이 다른 안 중 최고를 고르고, 차이를 문장으로 설명한다.
 */

export type Priority = 'bed' | 'desk' | 'passage';

export const PRIORITY_LABEL: Record<Priority, string> = { bed: '넓은 침대', desk: '큰 책상', passage: '여유 있는 통로' };

export interface SizeChoice {
  width: number;
  depth: number;
  doorType?: 'hinged' | 'sliding';
  /** 여닫이 문짝 수(제품 후보). 없으면 폭으로 정한다. */
  leaves?: number;
  /** 화면에 쓸 규격 이름(예: 퀸, 120cm, 여닫이 100). */
  label?: string;
}

export interface RecommendItem {
  id: string;
  kind: FurnitureKind;
  tone?: Furniture['tone'];
  height?: number;
  name?: string;
  /** 가진 가구(크기 고정). */
  owned?: boolean;
  /** 고를 수 있는 크기. 가진 가구는 하나. */
  sizes: SizeChoice[];
  /** 크기 값의 출처(가진 가구를 잰 값 등). 자리는 추천이 정하므로 계획(planned)이다. */
  src?: FurnitureSources;
}

export interface RecommendInput {
  room: Room;
  /** 움직이지 않는 가구(잠금). */
  fixed?: Furniture[];
  /** 놓을 가구. */
  items: RecommendItem[];
  priority: Priority;
  criteria?: Criteria;
  /** 이 배치와 거의 같은 안은 내놓지 않는다('다른 배치도 보기'). */
  avoid?: Layout;
  /** 계산 시간 한도(ms). 넘으면 그때까지 찾은 것으로 고른다. */
  timeLimitMs?: number;
  onProgress?: (fraction: number) => void;
  now?: () => number;
}

export interface OptionMetrics {
  passage: number | null;
  freeFloor: Rect;
  sizes: Record<string, SizeChoice>;
  walls: Record<string, Wall>;
  windowBlocked: number;
  warnings: number;
  deskByWindow: boolean;
  /** 침대 가운데에서 가장 가까운 방문 앞까지 거리(cm). */
  bedDoorDistance: number | null;
}

export interface RecommendOption {
  layout: Layout;
  score: number;
  metrics: OptionMetrics;
  /** 이 안을 짧게: ["퀸 침대 · 120cm 책상", "통로 80cm · 빈 바닥 120×200cm"]. */
  highlights: string[];
}

export interface RecommendResult {
  options: RecommendOption[];
  /** 두 안이 왜 다른지(0 = A안, 1 = B안). */
  reasons: { option: 0 | 1; text: string }[];
  /** 끝까지 살펴본 배치 수. */
  explored: number;
  /** 시간 안에 모든 조합을 살펴봤는지. */
  complete: boolean;
  /** 안이 없을 때 이유. */
  failure?: string;
}

const BACK: Record<Wall, Rotation> = { top: 0, right: 90, bottom: 180, left: 270 };
const WALLS: Wall[] = ['top', 'right', 'bottom', 'left'];
const WALL_INDEX: Record<Wall, number> = { top: 0, right: 1, bottom: 2, left: 3 };

/** 창 앞 이 깊이 안에 높은 가구가 있으면 창을 가린다(evaluate와 같은 값). */
const WINDOW_DEPTH = 30;
/** 방문 앞 이 깊이는 비워 둔다(드나드는 자리). */
const DOOR_KEEP = 30;
/** 벽 조합마다 남길 배치 수. */
const PER_SIGNATURE = 4;
/** 전체 판정까지 할 배치 수. */
const TAKE = 160;
/** 규격을 하나씩 키워 볼 상위 배치 수. */
const GROW_TOP = 12;
/** 격자 간격을 정할 때 자리 조합 수 상한. */
const COMBO_BUDGET = 400_000;
/** '다른 배치도 보기'에서 이만큼(cm) 안쪽으로만 움직인 안은 같은 안으로 본다. */
const AVOID_NEAR = 30;

interface Shape {
  poly: Polygon;
  box: Rect;
}

interface Cand {
  f: Furniture;
  item: number;
  size: number;
  wall: Wall;
  s: number;
  body: Rect;
  bodyPoly: Polygon;
  cls: Shape[];
  windowBlocked: boolean;
  byWindow: boolean;
  /** 거친 격자에서 차지하는 줄(r0부터)의 비트 마스크. */
  r0: number;
  masks: Int32Array;
}

interface Coarse {
  cols: number;
  rows: number;
  cw: number;
  ch: number;
}

interface Ctx {
  room: Room;
  c: Criteria;
  g: Coarse;
  bodies: { rect: Rect; poly: Polygon }[];
  clearances: Shape[];
  keepClear: Rect[];
  windowStrips: Rect[];
}

function shape(poly: Polygon): Shape {
  return { poly, box: polygonBounds(poly) };
}

function boxesTouch(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;
}

function wallLen(room: Room, w: Wall): number {
  return w === 'top' || w === 'bottom' ? room.width : room.depth;
}

function sizeLabel(kind: FurnitureKind, s: SizeChoice): string {
  return `${s.label ?? `${s.width}cm`} ${KIND_NAMES[kind]}`;
}

function sortedSizes(sizes: SizeChoice[]): SizeChoice[] {
  return [...sizes].sort((a, b) => a.width * a.depth - b.width * b.depth || a.width - b.width
    || (a.doorType === 'sliding' ? 1 : 0) - (b.doorType === 'sliding' ? 1 : 0));
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

// ── 거친 격자(빈 바닥 어림) ──────────────────────────────────────────

function coarseFor(room: Room): Coarse {
  const cf = Math.max(20, room.width / 31);
  const cols = Math.min(31, Math.max(1, Math.ceil(room.width / cf - 1e-9)));
  const rows = Math.max(1, Math.ceil(room.depth / cf - 1e-9));
  return { cols, rows, cw: room.width / cols, ch: room.depth / rows };
}

function rectMask(g: Coarse, r: Rect): { r0: number; masks: Int32Array } {
  const i0 = Math.max(0, Math.floor((r.x + EPS) / g.cw)), i1 = Math.min(g.cols - 1, Math.ceil((r.x + r.w - EPS) / g.cw) - 1);
  const j0 = Math.max(0, Math.floor((r.y + EPS) / g.ch)), j1 = Math.min(g.rows - 1, Math.ceil((r.y + r.h - EPS) / g.ch) - 1);
  if (i1 < i0 || j1 < j0) return { r0: 0, masks: new Int32Array(0) };
  let m = 0;
  for (let i = i0; i <= i1; i++) m |= 1 << i;
  return { r0: j0, masks: new Int32Array(j1 - j0 + 1).fill(m) };
}

/** 줄마다 찬 칸을 비트로 적은 격자에서 가장 큰 빈 직사각형 넓이(cm²). */
function freeArea(g: Coarse, occ: Int32Array, heights: Int32Array, stack: Int32Array): number {
  heights.fill(0);
  let best = 0;
  for (let j = 0; j < g.rows; j++) {
    const row = occ[j]!;
    for (let i = 0; i < g.cols; i++) heights[i] = (row >> i) & 1 ? 0 : heights[i]! + 1;
    let sp = 0;
    for (let i = 0; i <= g.cols; i++) {
      const h = i === g.cols ? 0 : heights[i]!;
      while (sp && heights[stack[sp - 1]!]! >= h) {
        const height = heights[stack[--sp]!]!;
        const left = sp ? stack[sp - 1]! + 1 : 0;
        const a = (i - left) * height;
        if (a > best) best = a;
      }
      stack[sp++] = i;
    }
  }
  return best * g.cw * g.ch;
}

// ── 자리 후보 ────────────────────────────────────────────────────────

/** 벽 w에 등을 대고 벽 위 s 위치에 놓은 가구. */
function place(room: Room, item: RecommendItem, size: SizeChoice, wall: Wall, s: number): Furniture {
  const rotation = BACK[wall];
  const side = rotation === 90 || rotation === 270;
  const w = side ? size.depth : size.width;
  const h = side ? size.width : size.depth;
  let x = 0, y = 0;
  if (wall === 'top') { x = s; y = 0; }
  else if (wall === 'bottom') { x = s; y = room.depth - h; }
  else if (wall === 'left') { x = 0; y = s; }
  else { x = room.width - w; y = s; }
  const f: Furniture = { id: item.id, kind: item.kind, width: size.width, depth: size.depth, x, y, rotation };
  if (item.name) f.name = item.name;
  if (item.tone) f.tone = item.tone;
  if (item.height != null) f.height = item.height;
  if (item.kind === 'custom' && size.doorType) f.doorType = size.doorType;
  if (item.kind === 'wardrobe') f.doorType = size.doorType ?? 'hinged';
  if (item.owned) f.owned = true;
  f.src = { ...(item.src ?? {}), pos: 'planned' };
  return f;
}

function deskByWindow(room: Room, f: Furniture, c: Criteria): boolean {
  if (f.kind !== 'desk') return false;
  const back = backContact(room, f, c.wallContact);
  if (!back) return false;
  return (room.windows ?? []).some(w => spanOverlapLength(w, back.wall, back.from, back.to) >= Math.min(40, (back.to - back.from) / 2));
}

function makeCand(ctx: Ctx, items: RecommendItem[], sizes: SizeChoice[][], item: number, size: number, wall: Wall, s: number): Cand | null {
  const it = items[item]!;
  const sz = sizes[item]![size]!;
  const L = wallLen(ctx.room, wall);
  const perp = wall === 'top' || wall === 'bottom' ? ctx.room.depth : ctx.room.width;
  if (s < -EPS || s + sz.width > L + EPS || sz.depth > perp + EPS) return null;
  const f = place(ctx.room, it, sz, wall, s);
  const body = footprint(f);
  const bodyPoly = rectToPolygon(body);
  const roomRect: Rect = { x: 0, y: 0, w: ctx.room.width, h: ctx.room.depth };

  for (const b of ctx.bodies) if (rectsOverlap(body, b.rect)) return null;
  for (const k of ctx.keepClear) if (rectsOverlap(body, k)) return null;
  for (const cl of ctx.clearances) if (boxesTouch(body, cl.box) && polygonsOverlap(bodyPoly, cl.poly)) return null;
  const cls = furnitureClearances(f, ctx.c).map(cl => shape(cl.polygon));
  for (const cl of cls) {
    if (polygonOutsideRect(cl.poly, roomRect)) return null;
    for (const b of ctx.bodies) if (boxesTouch(cl.box, b.rect) && polygonsOverlap(cl.poly, b.poly)) return null;
    for (const o of ctx.clearances) if (boxesTouch(cl.box, o.box) && polygonsOverlap(cl.poly, o.poly)) return null;
  }
  const windowBlocked = ctx.windowStrips.some((w, i) => reachesWindow(f, ctx.room.windows![i]!, ctx.c.tallKinds) && rectsOverlap(body, w));
  const { r0, masks } = rectMask(ctx.g, body);
  return { f, item, size, wall, s, body, bodyPoly, cls, windowBlocked, byWindow: deskByWindow(ctx.room, f, ctx.c), r0, masks };
}

function pairOk(a: Cand, b: Cand): boolean {
  if (rectsOverlap(a.body, b.body)) return false;
  for (const cl of a.cls) if (boxesTouch(cl.box, b.body) && polygonsOverlap(cl.poly, b.bodyPoly)) return false;
  for (const cl of b.cls) if (boxesTouch(cl.box, a.body) && polygonsOverlap(cl.poly, a.bodyPoly)) return false;
  for (const x of a.cls) for (const y of b.cls) if (boxesTouch(x.box, y.box) && polygonsOverlap(x.poly, y.poly)) return false;
  return true;
}

/** 벽 위 자리: 양 끝(모서리), 가운데, 그리고 step 간격. */
function positions(L: number, len: number, step: number): number[] {
  if (len > L + EPS) return [];
  const end = Math.round((L - len) * 10) / 10;
  const out = new Set<number>([0, end, Math.round(end / 2)]);
  for (let s = step; s < end; s += step) out.add(s);
  return [...out].filter(v => v >= 0 && v <= end + EPS).sort((a, b) => a - b);
}

/** 벽을 따라 양옆으로 비어 있는 길이(몸체만 본다). 규격을 키울 여유를 가늠한다. */
function slackAlongWall(room: Room, c: Cand, others: readonly Rect[], skip: Rect): number {
  const L = wallLen(room, c.wall);
  const horiz = c.wall === 'top' || c.wall === 'bottom';
  const lo = horiz ? c.body.x : c.body.y;
  const hi = horiz ? c.body.x + c.body.w : c.body.y + c.body.h;
  let before = lo, after = L - hi;
  for (const r of others) {
    if (r === skip) continue;
    const band = horiz
      ? r.y < c.body.y + c.body.h - EPS && c.body.y < r.y + r.h - EPS
      : r.x < c.body.x + c.body.w - EPS && c.body.x < r.x + r.w - EPS;
    if (!band) continue;
    const rlo = horiz ? r.x : r.y, rhi = horiz ? r.x + r.w : r.y + r.h;
    if (rhi <= lo + EPS) before = Math.min(before, lo - rhi);
    else if (rlo >= hi - EPS) after = Math.min(after, rlo - hi);
  }
  return Math.max(0, before) + Math.max(0, after);
}

function nearestDoorDistance(room: Room, p: { x: number; y: number }, c: Criteria): number | null {
  let best: number | null = null;
  for (const d of room.doors) {
    const r = doorFrontRect(room, d, 0, c.gridCell);
    const dist = Math.hypot(r.x + r.w / 2 - p.x, r.y + r.h / 2 - p.y);
    if (best === null || dist < best) best = dist;
  }
  return best;
}

interface Weights { passage: number; bed: number; desk: number; wardrobe: number; floor: number }

function weightsFor(p: Priority): Weights {
  // '여유 있는 통로'는 지나갈 길과 빈 바닥을 크게 보고, 가구를 키우는 쪽은 작게 본다.
  if (p === 'passage') return { passage: 2, bed: 0.25, desk: 0.25, wardrobe: 0.15, floor: 3 };
  const w: Weights = { passage: 1, bed: 1, desk: 1, wardrobe: 0.5, floor: 1 };
  w[p] *= 2;
  return w;
}

function kindWeight(w: Weights, kind: FurnitureKind): number {
  return kind === 'bed' ? w.bed : kind === 'desk' ? w.desk : w.wardrobe;
}

/** 서로 마주 보고 중심선이 가까운 소파와 TV장을 우선한다. */
function viewingScore(layout: Layout): number {
  const tvs = layout.furniture.filter(f => f.kind === 'tvstand');
  if (!tvs.length) return 0;
  let best = 0;
  for (const sofa of layout.furniture) {
    if (sofa.kind !== 'sofa') continue;
    const a = footprint(sofa);
    for (const tv of tvs) {
      if (Math.abs(sofa.rotation - tv.rotation) !== 180) continue;
      const b = footprint(tv);
      const inFront = [b.y >= a.y+a.h, b.x+b.w <= a.x, b.y+b.h <= a.y, b.x >= a.x+a.w][sofa.rotation/90];
      if (!inFront) continue;
      const offset = sofa.rotation % 180 === 0
        ? Math.abs(a.x+a.w/2 - b.x-b.w/2)
        : Math.abs(a.y+a.h/2 - b.y-b.h/2);
      best = Math.max(best, 1 - offset / ((sofa.width+tv.width)/2));
    }
  }
  return best;
}

interface Scored {
  opt: RecommendOption;
  cands: Cand[];
}

/** 추천 두 안을 찾는다. 계산이 길 수 있어 앱에서는 Web Worker에서 부른다. */
export function recommend(input: RecommendInput): RecommendResult {
  const c = input.criteria ?? DEFAULT_CRITERIA;
  const room = input.room;
  const fixed = input.fixed ?? [];
  const now = input.now ?? (() => Date.now());
  const started = now();
  const limit = input.timeLimitMs ?? 6000;
  const items = input.items;
  const fail = (failure: string, explored = 0, complete = true): RecommendResult =>
    ({ options: [], reasons: [], explored, complete, failure });

  if (!items.length) return fail('다시 놓을 가구가 없어요. 옮겨도 되는 가구의 잠금을 풀어 주세요');
  const sizes = items.map(it => sortedSizes(it.sizes));
  if (sizes.some(s => !s.length)) return fail('크기를 모르는 가구가 있어요');

  const g = coarseFor(room);
  const ctx: Ctx = {
    room, c, g,
    bodies: [
      ...fixed.map(f => footprint(f)),
      ...(room.fixtures ?? []).map(fx => fixtureRect(fx)),
    ].map(rect => ({ rect, poly: rectToPolygon(rect) })),
    clearances: [
      ...fixed.flatMap(f => furnitureClearances(f, c)).map(cl => shape(cl.polygon)),
      ...room.doors.map(d => doorClearance(room, d, c)).filter((x): x is NonNullable<typeof x> => !!x).map(cl => shape(cl.polygon)),
    ],
    keepClear: [
      ...room.doors.map(d => doorFrontRect(room, d, 0, DOOR_KEEP)),
      ...(room.blockedWalls ?? []).map(bw => doorFrontRect(room, bw, 0, c.wallContact + 2 * EPS)),
    ],
    windowStrips: (room.windows ?? []).map(w => doorFrontRect(room, w, 0, WINDOW_DEPTH)),
  };

  // 큰 가구부터 놓는다.
  const order = items.map((_, i) => i).sort((a, b) => {
    const sa = sizes[a]![0]!, sb = sizes[b]![0]!;
    return sb.width * sb.depth - sa.width * sa.depth;
  });
  const N = order.length;

  const build = (step: number): Cand[][] => order.map(i => {
    const out: Cand[] = [];
    for (const w of WALLS) {
      for (const s of positions(wallLen(room, w), sizes[i]![0]!.width, step)) {
        const cand = makeCand(ctx, items, sizes, i, 0, w, s);
        if (cand) out.push(cand);
      }
    }
    return out;
  });

  // 격자 간격: 조합이 너무 많으면 넓힌다(기획서 6-4 대응책). 빠진 자리는 마지막에 조금씩 옮겨 보며 메운다.
  let lists: Cand[][] = [];
  for (const step of [10, 20, 30, 40, 50, 60, 80, 100]) {
    lists = build(step);
    const combos = lists.reduce((acc, l) => acc * Math.max(1, l.length), 1);
    if (combos <= COMBO_BUDGET) break;
  }
  const emptyAt = lists.findIndex(l => l.length === 0);
  if (emptyAt >= 0) {
    const i = order[emptyAt]!;
    return fail(`${withJosa(sizeLabel(items[i]!.kind, sizes[i]![0]!), '을/를')} 놓을 수 있는 벽이 없어요. 더 작은 규격으로 해 보세요`);
  }

  // 두 자리씩 함께 놓일 수 있는지 표로(백트래킹 중에는 표만 본다).
  const compat: Uint8Array[][] = lists.map(() => []);
  for (let a = 0; a < N; a++) {
    for (let b = a + 1; b < N; b++) {
      const la = lists[a]!, lb = lists[b]!;
      const m = new Uint8Array(la.length * lb.length);
      for (let x = 0; x < la.length; x++) for (let y = 0; y < lb.length; y++) m[x * lb.length + y] = pairOk(la[x]!, lb[y]!) ? 1 : 0;
      compat[a]![b] = m;
    }
  }

  const w = weightsFor(input.priority);
  const roomArea = room.width * room.depth;
  const fixedRects = ctx.bodies.map(b => b.rect);
  const baseOcc = new Int32Array(g.rows);
  for (const r of fixedRects) {
    const { r0, masks } = rectMask(g, r);
    for (let k = 0; k < masks.length; k++) baseOcc[r0 + k]! |= masks[k]!;
  }
  const avoidMap = new Map((input.avoid?.furniture ?? []).map(f => [f.id, f]));
  const nearAvoid = (fs: Furniture[]): boolean => avoidMap.size > 0 && fs.every(f => {
    const o = avoidMap.get(f.id);
    return !!o && o.rotation === f.rotation && Math.abs(o.x - f.x) <= AVOID_NEAR && Math.abs(o.y - f.y) <= AVOID_NEAR;
  });

  // ── 백트래킹 ──
  const pool = new Map<number, { cheap: number; idx: Int32Array }[]>();
  const idx = new Int32Array(N);
  const occ = new Int32Array(g.rows);
  const heights = new Int32Array(g.cols);
  const stack = new Int32Array(g.cols + 1);
  const chosen: Cand[] = new Array<Cand>(N);
  const rectsNow: Rect[] = [...fixedRects, ...new Array<Rect>(N)];
  let explored = 0;
  let complete = true;

  const leaf = (): void => {
    explored++;
    if (avoidMap.size && nearAvoid(chosen.map(x => x.f))) return;
    occ.set(baseOcc);
    for (let d = 0; d < N; d++) {
      const x = chosen[d]!;
      for (let k = 0; k < x.masks.length; k++) occ[x.r0 + k]! |= x.masks[k]!;
    }
    let cheap = w.floor * freeArea(g, occ, heights, stack) / roomArea;
    let sig = 0;
    for (let d = 0; d < N; d++) {
      const x = chosen[d]!;
      sig = sig * 4 + WALL_INDEX[x.wall];
      if (x.windowBlocked) cheap -= 0.3;
      if (x.byWindow) cheap += 0.15;
      const sz = sizes[x.item]!;
      if (sz.length > 1) {
        const minW = sz[0]!.width, maxW = sz[sz.length - 1]!.width;
        if (maxW > minW) {
          const potential = Math.min(maxW, sz[x.size]!.width + slackAlongWall(room, x, rectsNow, x.body));
          cheap += kindWeight(w, items[x.item]!.kind) * (potential - minW) / (maxW - minW);
        }
      }
    }
    let list = pool.get(sig);
    if (!list) { list = []; pool.set(sig, list); }
    if (list.length >= PER_SIGNATURE && list[list.length - 1]!.cheap >= cheap) return;
    let p = list.length;
    while (p > 0 && list[p - 1]!.cheap < cheap) p--;
    list.splice(p, 0, { cheap, idx: idx.slice() });
    if (list.length > PER_SIGNATURE) list.pop();
  };

  const dfs = (d: number): boolean => {
    if (d === N) {
      leaf();
      return !((explored & 4095) === 0 && now() - started > limit);
    }
    const list = lists[d]!;
    const L = list.length;
    for (let y = 0; y < L; y++) {
      let ok = true;
      for (let a = 0; a < d; a++) {
        if (!compat[a]![d]![idx[a]! * L + y]) { ok = false; break; }
      }
      if (!ok) continue;
      idx[d] = y;
      chosen[d] = list[y]!;
      rectsNow[fixedRects.length + d] = list[y]!.body;
      if (!dfs(d + 1)) return false;
    }
    return true;
  };

  const top = lists[0]!;
  for (let y = 0; y < top.length; y++) {
    idx[0] = y;
    chosen[0] = top[y]!;
    rectsNow[fixedRects.length] = top[y]!.body;
    const go = dfs(1);
    input.onProgress?.(((y + 1) / top.length) * 0.7);
    if (!go || (y < top.length - 1 && now() - started > limit)) { complete = false; break; }
  }

  if (!pool.size) {
    return fail('이 방에는 고른 가구가 다 들어가지 않아요. 가구를 하나 빼거나 작은 규격으로 해 보세요', explored, complete);
  }

  // 벽 조합마다 고르게: 각 조합의 1등들, 다음 2등들… 순서로 TAKE개.
  const bySig = [...pool.values()].sort((a, b) => b[0]!.cheap - a[0]!.cheap);
  const picked: Int32Array[] = [];
  for (let rank = 0; rank < PER_SIGNATURE && picked.length < TAKE; rank++) {
    for (const l of bySig) {
      if (l[rank]) picked.push(l[rank]!.idx);
      if (picked.length >= TAKE) break;
    }
  }

  // ── 전체 판정 ──
  // 본체 충돌·필수 동작 불가·조건부 사용·좁은 통로가 새로 생기는 안은 버린다.
  const hard = (i: Issue) => i.severity === 'conflict' || i.verdict === 'conditional' || (i.type === 'passage' && i.verdict !== 'uncertain');
  const baseline = new Set(evaluate(room, { furniture: fixed }, c, { quick: true }).issues.filter(hard).map(i => i.key));
  const score = (cands: Cand[]): RecommendOption | null => {
    const layout: Layout = { furniture: [...fixed.map(f => ({ ...f })), ...cands.map(x => ({ ...x.f }))] };
    const ev = evaluate(room, layout, c, { quick: true });
    if (ev.issues.some(i => hard(i) && !baseline.has(i.key))) return null;
    const passage = ev.passageWidth;
    let total = w.passage * (passage === null ? 0 : clamp01((passage - c.passageWidth) / 60));
    total += w.floor * (ev.freeFloor.w * ev.freeFloor.h) / roomArea;
    total += 1.5 * viewingScore(layout);
    const metrics: OptionMetrics = {
      passage, freeFloor: ev.freeFloor, sizes: {}, walls: {}, windowBlocked: 0,
      warnings: ev.issues.filter(i => i.verdict === 'uncertain' || (i.verdict === 'tight' && i.type === 'clearance')).length,
      deskByWindow: false, bedDoorDistance: null,
    };
    for (const x of cands) {
      const it = items[x.item]!;
      const sz = sizes[x.item]!;
      metrics.sizes[it.id] = sz[x.size]!;
      metrics.walls[it.id] = x.wall;
      const minW = sz[0]!.width, maxW = sz[sz.length - 1]!.width;
      if (maxW > minW) total += kindWeight(w, it.kind) * (sz[x.size]!.width - minW) / (maxW - minW);
      if (x.byWindow) { metrics.deskByWindow = true; total += 0.15; }
      if (it.kind === 'bed') {
        const d = nearestDoorDistance(room, { x: x.body.x + x.body.w / 2, y: x.body.y + x.body.h / 2 }, c);
        metrics.bedDoorDistance = d;
        if (d !== null) total += 0.15 * clamp01(d / Math.hypot(room.width, room.depth));
      }
    }
    metrics.windowBlocked = ev.issues.filter(i => i.type === 'window').length;
    const coveredOutlets = ev.issues.filter(i => i.type === 'outlet').length;
    total -= 0.3 * (metrics.windowBlocked + coveredOutlets) + 0.05 * metrics.warnings;
    return { layout, score: total, metrics, highlights: [] };
  };

  // 규격 키우기: 같은 벽에서, 벽·다른 가구에 닿은 쪽 끝을 고정하고.
  const tryResize = (cands: Cand[], k: number, sizeIdx: number): Cand | null => {
    const cur = cands[k]!;
    const sz = sizes[cur.item]![sizeIdx]!;
    const L = wallLen(room, cur.wall);
    const curLen = sizes[cur.item]![cur.size]!.width;
    const highTouch = L - (cur.s + curLen) <= c.wallContact && cur.s > c.wallContact;
    const anchors = highTouch
      ? [cur.s + curLen - sz.width, cur.s, cur.s + (curLen - sz.width) / 2]
      : [cur.s, cur.s + curLen - sz.width, cur.s + (curLen - sz.width) / 2];
    for (const s of anchors) {
      const cand = makeCand(ctx, items, sizes, cur.item, sizeIdx, cur.wall, Math.max(0, Math.round(s)));
      if (cand && cands.every((o, j) => j === k || pairOk(o, cand))) return cand;
    }
    return null;
  };

  const growOrder = (cands: Cand[]): number[] => cands.map((_, k) => k).sort((a, b) => {
    const ka = items[cands[a]!.item]!.kind, kb = items[cands[b]!.item]!.kind;
    const pa = ka === input.priority ? 0 : 1, pb = kb === input.priority ? 0 : 1;
    return pa - pb || kindWeight(w, kb) - kindWeight(w, ka);
  });

  /** 판정 없이 들어가는 만큼 키운다. */
  const growQuick = (cands: Cand[]): Cand[] => {
    const out = [...cands];
    for (const k of growOrder(out)) {
      if (items[out[k]!.item]!.owned) continue;
      const sz = sizes[out[k]!.item]!;
      for (let si = sz.length - 1; si > out[k]!.size; si--) {
        const next = tryResize(out, k, si);
        if (next) { out[k] = next; break; }
      }
    }
    return out;
  };

  const key = (cands: Cand[]) => cands.map(x => `${x.f.id}:${x.wall}:${x.s}:${x.size}`).join('|');
  const seen = new Map<string, Scored | null>();
  const scoreOnce = (cands: Cand[]): Scored | null => {
    const k = key(cands);
    if (seen.has(k)) return seen.get(k)!;
    const o = score(cands);
    const r = o ? { opt: o, cands } : null;
    seen.set(k, r);
    return r;
  };

  /** 한 가구씩, 점수가 오르는 가장 큰 규격으로. */
  const growCareful = (start: Scored): Scored => {
    let cur = start;
    for (const k of growOrder(cur.cands)) {
      if (items[cur.cands[k]!.item]!.owned) continue;
      const sz = sizes[cur.cands[k]!.item]!;
      for (let si = sz.length - 1; si > cur.cands[k]!.size; si--) {
        const next = tryResize(cur.cands, k, si);
        if (!next) continue;
        const cands = [...cur.cands];
        cands[k] = next;
        const r = scoreOnce(cands);
        if (r && r.opt.score > cur.opt.score + 1e-6) { cur = r; break; }
      }
    }
    return cur;
  };

  const scored: Scored[] = [];
  picked.forEach((ix, i) => {
    const base = Array.from(ix, (y, d) => lists[d]![y]!);
    for (const variant of [base, growQuick(base)]) {
      const r = scoreOnce(variant);
      if (r && !scored.includes(r)) scored.push(r);
    }
    if ((i & 15) === 0) input.onProgress?.(0.7 + 0.2 * (i / picked.length));
  });
  if (!scored.length) {
    return fail('가구는 들어가지만 지나갈 길이 막혀요. 가구를 하나 빼거나 작은 규격으로 해 보세요', explored, complete);
  }
  scored.sort((a, b) => b.opt.score - a.opt.score);
  for (const s of scored.slice(0, GROW_TOP)) {
    const grown = growCareful(s);
    if (grown !== s && !scored.includes(grown)) scored.push(grown);
  }
  scored.sort((a, b) => b.opt.score - a.opt.score);

  // 가까운 자리로 조금씩 옮겨 점수가 오르면 받아들인다.
  const refine = (start: Scored): Scored => {
    let cur = start;
    for (let pass = 0; pass < 2; pass++) {
      let improved = false;
      for (let k = 0; k < cur.cands.length; k++) {
        for (const dlt of [-20, 20, -10, 10, -5, 5]) {
          const x = cur.cands[k]!;
          const moved = makeCand(ctx, items, sizes, x.item, x.size, x.wall, x.s + dlt);
          if (!moved || !cur.cands.every((o, j) => j === k || pairOk(o, moved))) continue;
          const next = [...cur.cands];
          next[k] = moved;
          if (avoidMap.size && nearAvoid(next.map(n => n.f))) continue;
          const r = scoreOnce(next);
          if (r && r.opt.score > cur.opt.score + 1e-6) { cur = r; improved = true; }
        }
      }
      if (!improved) break;
    }
    return cur;
  };

  const differs = (x: Cand[], y: Cand[]) => x.some(cx => {
    const cy = y.find(o => o.item === cx.item);
    return !cy || cy.wall !== cx.wall || cy.size !== cx.size;
  });
  // B안은 되도록 '눈에 띄게' 다른 안: 놓는 벽이 다르거나 침대·책상 규격이 다르다(옷장 규격만 다른 건 뒤로).
  const meaningful = (x: Cand[], y: Cand[]) => x.some(cx => {
    const cy = y.find(o => o.item === cx.item);
    if (!cy || cy.wall !== cx.wall) return true;
    return cy.size !== cx.size && items[cx.item]!.kind !== 'wardrobe';
  });
  const a = refine(scored[0]!);
  const bRaw = scored.find(s => meaningful(s.cands, a.cands)) ?? scored.find(s => differs(s.cands, a.cands));
  const b = bRaw ? refine(bRaw) : null;
  const options = b && differs(b.cands, a.cands) ? [a.opt, b.opt] : [a.opt];
  if (options.length === 2 && options[1]!.score > options[0]!.score) options.reverse();
  for (const o of options) o.highlights = highlights(o, items, input.priority);
  input.onProgress?.(1);
  return { options, reasons: options.length === 2 ? reasonsFor(options[0]!, options[1]!, items) : [], explored, complete };
}

function sizeWord(s: SizeChoice): string {
  return s.label ?? `${s.width}cm`;
}

function highlights(o: RecommendOption, items: RecommendItem[], priority: Priority): string[] {
  const kinds: FurnitureKind[] = priority === 'desk' ? ['desk', 'bed', 'wardrobe'] : ['bed', 'desk', 'wardrobe'];
  for (const { kind } of items) if (!kinds.includes(kind)) kinds.push(kind);
  const parts: string[] = [];
  for (const k of kinds) {
    for (const it of items.filter(i => i.kind === k)) {
      const s = o.metrics.sizes[it.id];
      if (s) parts.push(sizeLabel(it.kind, s));
    }
  }
  const extra: string[] = [];
  if (viewingScore(o.layout) > .5) extra.push('소파와 TV장이 마주 봐요');
  if (o.metrics.passage !== null) extra.push(o.metrics.passage >= 100 ? '통로 넉넉해요' : `통로 ${o.metrics.passage}cm`);
  extra.push(`빈 바닥 ${Math.round(o.metrics.freeFloor.w)}×${Math.round(o.metrics.freeFloor.h)}cm`);
  return [parts.join(' · '), extra.join(' · ')].filter(Boolean);
}

const WALL_WORD: Record<Wall, string> = { top: '위쪽', right: '오른쪽', bottom: '아래쪽', left: '왼쪽' };

function reasonsFor(a: RecommendOption, b: RecommendOption, items: RecommendItem[]): { option: 0 | 1; text: string }[] {
  const out: { option: 0 | 1; text: string; weight: number }[] = [];
  const name = (i: 0 | 1) => (i === 0 ? 'A안' : 'B안');

  for (const it of items) {
    const sa = a.metrics.sizes[it.id], sb = b.metrics.sizes[it.id];
    if (!sa || !sb) continue;
    if (sa.width !== sb.width || sa.depth !== sb.depth) {
      const big: 0 | 1 = sa.width * sa.depth > sb.width * sb.depth ? 0 : 1;
      const [sBig, sSmall] = big === 0 ? [sa, sb] : [sb, sa];
      out.push({ option: big, weight: 3, text: `${name(big)}은 ${withJosa(KIND_NAMES[it.kind], '이/가')} 더 커요 (${sizeWord(sBig)} · ${sizeWord(sSmall)})` });
    } else if (it.kind === 'wardrobe' && (sa.doorType ?? 'hinged') !== (sb.doorType ?? 'hinged')) {
      const sl: 0 | 1 = sa.doorType === 'sliding' ? 0 : 1;
      out.push({ option: sl, weight: 2, text: `${name(sl)}은 옷장이 슬라이딩이라 앞 공간을 덜 써요` });
    }
  }
  const pa = a.metrics.passage ?? 0, pb = b.metrics.passage ?? 0;
  // 둘 다 100cm를 넘으면 사람이 느끼는 차이가 작아 이유로 쓰지 않는다.
  if (Math.abs(pa - pb) >= 10 && Math.min(pa, pb) < 100) {
    const wide: 0 | 1 = pa > pb ? 0 : 1;
    const fmt = (v: number) => (v >= 100 ? '100cm 넘게' : `${v}cm`);
    out.push({ option: wide, weight: 2.5, text: `${name(wide)}은 지나가는 길이 더 넉넉해요 (${fmt(wide === 0 ? pa : pb)} · ${fmt(wide === 0 ? pb : pa)})` });
  }
  const fa = a.metrics.freeFloor.w * a.metrics.freeFloor.h, fb = b.metrics.freeFloor.w * b.metrics.freeFloor.h;
  if (Math.max(fa, fb) > Math.min(fa, fb) * 1.1) {
    const big: 0 | 1 = fa > fb ? 0 : 1;
    const dim = (o: RecommendOption) => `${Math.round(o.metrics.freeFloor.w)}×${Math.round(o.metrics.freeFloor.h)}`;
    out.push({ option: big, weight: 2.2, text: `${name(big)}은 방 가운데 빈 바닥이 더 넓어요 (${dim(big === 0 ? a : b)} · ${dim(big === 0 ? b : a)}cm)` });
  }
  if (a.metrics.deskByWindow !== b.metrics.deskByWindow) {
    const win: 0 | 1 = a.metrics.deskByWindow ? 0 : 1;
    out.push({ option: win, weight: 1.5, text: `${name(win)}은 책상이 창가에 있어요` });
  }
  if (a.metrics.windowBlocked !== b.metrics.windowBlocked) {
    const clear: 0 | 1 = a.metrics.windowBlocked < b.metrics.windowBlocked ? 0 : 1;
    out.push({ option: clear, weight: 1.4, text: `${name(clear)}은 옷장이 창문을 가리지 않아요` });
  }
  const da = a.metrics.bedDoorDistance, db = b.metrics.bedDoorDistance;
  if (da !== null && db !== null && Math.abs(da - db) >= 60) {
    const far: 0 | 1 = da > db ? 0 : 1;
    out.push({ option: far, weight: 1.2, text: `${name(far)}은 침대가 방문에서 더 멀어 아늑해요` });
  }
  if (!out.length) {
    const first = items.find(it => a.metrics.walls[it.id] !== b.metrics.walls[it.id]);
    out.push(first
      ? { option: 0, weight: 1, text: `A안은 ${withJosa(KIND_NAMES[first.kind], '을/를')} ${WALL_WORD[a.metrics.walls[first.id]!]} 벽에, B안은 ${WALL_WORD[b.metrics.walls[first.id]!]} 벽에 두어요` }
      : { option: 0, weight: 1, text: '두 안은 가구 자리가 조금씩 달라요' });
  }
  return out.sort((x, y) => y.weight - x.weight).slice(0, 3).map(({ option, text }) => ({ option, text }));
}
