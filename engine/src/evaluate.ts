import {
  CLEARANCE_KIND, actionWords, actionsOf, chairOf, doorWall, parseActionId, type Action,
} from './actions.js';
import { DEFAULT_CRITERIA, type Criteria } from './criteria.js';
import { largestFreeRect } from './freeFloor.js';
import { doorFrontRect, fixtureRect, footprint, furnitureName, furnitureHeight, reachesWindow, toWorld, wallPoint } from './furniture.js';
import { EPS, polygonBounds, rectToPolygon, rectsOverlap, signedGap, wallGap } from './geometry.js';
import { withJosa } from './korean.js';
import { analyzePassage } from './passage.js';
import type {
  ActionKind, Check, Clearance, Evaluation, Fixture, Furniture, Issue, IssueType, Layout, PlacementCheck,
  Polygon, Rect, Room, ShapeRef, Verdict, Wall,
} from './types.js';
import { bestAsk, gapRange, measureLabels, paramsFor, posSourceOf, type GapRange } from './uncertainty.js';

/** 창 앞 이 깊이(cm) 안에 높은 가구가 있으면 창을 가린다고 본다. */
const WINDOW_DEPTH = 30;

export { fixtureRect };

/**
 * 놓을 수 없는 배치인지(즉시 거절할 문제). 방 밖으로 나가거나 다른 가구·고정 요소와 몸체가 겹치면 안 된다.
 * 동작 공간 겹침은 여기서 막지 않고 evaluate()가 불편으로 알려 준다.
 */
export function checkPlacement(room: Room, layout: Layout, f: Furniture): PlacementCheck {
  const fp = footprint(f);
  const problems: PlacementCheck['problems'] = [];
  if (fp.x < -EPS || fp.y < -EPS || fp.x + fp.w > room.width + EPS || fp.y + fp.h > room.depth + EPS) {
    problems.push({ problem: 'outsideRoom' });
  }
  for (const o of layout.furniture) {
    if (o.id !== f.id && rectsOverlap(fp, footprint(o))) problems.push({ problem: 'overlapsFurniture', otherId: o.id });
  }
  for (const fx of room.fixtures ?? []) {
    if (rectsOverlap(fp, fixtureRect(fx))) problems.push({ problem: 'overlapsFixture', otherId: fx.id });
  }
  return { ok: problems.length === 0, problems };
}

/** 배치 안의 모든 동작 공간(움직이는 동안 지나가는 영역). 화면에 그릴 때도 쓴다. */
export function allClearances(room: Room, layout: Layout, c: Criteria = DEFAULT_CRITERIA): Clearance[] {
  return actionsOf(room, layout, c).map(a => ({ kind: CLEARANCE_KIND[a.kind], ownerId: a.ownerId, action: a.id, polygon: a.sweep }));
}

// ───────────────────────── 장애물과 간격 ─────────────────────────

function bodyShape(room: Room, layout: Layout, id: string): Polygon | null {
  const f = layout.furniture.find(o => o.id === id);
  if (f) return rectToPolygon(footprint(f));
  const fx = room.fixtures?.find(o => o.id === id);
  return fx ? rectToPolygon(fixtureRect(fx)) : null;
}

/** 의자를 책상 밑에서 꺼내기만 할 때(의자 앞뒤 길이만큼) 지나가는 영역. */
function chairMinSweep(f: Furniture, c: Criteria): Polygon {
  const ch = chairOf(f, c);
  const u0 = (f.width - ch.width) / 2, u1 = u0 + ch.width, D = f.depth;
  return [toWorld(f, u0, D), toWorld(f, u1, D), toWorld(f, u1, D + ch.depth), toWorld(f, u0, D + ch.depth)];
}

/** 판정에 쓴 도형을 다시 만든다(벽이면 null). */
export function shapeOf(room: Room, layout: Layout, ref: ShapeRef, c: Criteria = DEFAULT_CRITERIA): Polygon | null {
  return resolve(room, layout, ref, c);
}

function resolve(room: Room, layout: Layout, ref: ShapeRef, c: Criteria): Polygon | null {
  if (ref.t === 'body') return bodyShape(room, layout, ref.id);
  if (ref.t === 'wall') return null;
  if (ref.t === 'jamb') {
    const d = room.doors.find(o => o.id === ref.id);
    return d ? [wallPoint(room, d.wall, ref.end === 'start' ? d.offset : d.offset + d.length, 0)] : null;
  }
  const { ownerId } = parseActionId(ref.id);
  if (ref.part === 'min') {
    const f = layout.furniture.find(o => o.id === ownerId);
    return f ? chairMinSweep(f, c) : null;
  }
  const a = actionsOf(room, layout, c, new Set([ownerId])).find(x => x.id === ref.id);
  return a ? a[ref.part] : null;
}

function ownerOf(ref: ShapeRef): string | null {
  if (ref.t === 'body' || ref.t === 'jamb') return ref.id;
  if (ref.t === 'action') return parseActionId(ref.id).ownerId;
  return null;
}

/** 다각형에서 벽 하나까지 거리(안쪽이면 양수). */
function sideGap(p: Polygon, room: Room, side: Wall): number {
  let best = Infinity;
  for (const v of p) {
    const d = side === 'left' ? v.x : side === 'top' ? v.y : side === 'right' ? room.width - v.x : room.depth - v.y;
    if (d < best) best = d;
  }
  return best;
}

const OPPOSITE: Record<Wall, Wall> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

function gapBetween(room: Room, layout: Layout, a: ShapeRef, b: ShapeRef, c: Criteria): number {
  if (a.t === 'wall' && b.t === 'wall') {
    if (!a.side || !b.side) return Infinity;
    if (OPPOSITE[a.side] !== b.side) return 0;
    return a.side === 'left' || a.side === 'right' ? room.width : room.depth;
  }
  if (a.t === 'wall') return gapBetween(room, layout, b, a, c);
  const pa = resolve(room, layout, a, c);
  if (!pa) return Infinity;
  if (b.t === 'wall') return b.side ? sideGap(pa, room, b.side) : wallGap(pa, { x: 0, y: 0, w: room.width, h: room.depth }, b.skip);
  const pb = resolve(room, layout, b, c);
  if (!pb) return Infinity;
  return signedGap(pa, pb);
}

interface Slot {
  lo: { id: string | null; edge: number };
  hi: { id: string | null; edge: number };
  size: number;
  /** 양옆 남는 길이의 합(cm). */
  slack: number;
}

/** 가구가 한 축에서 양옆(벽·다른 본체) 사이 어디에 끼어 있는지. keep이면 같은 이웃으로 다시 잰다. */
function slotOf(room: Room, layout: Layout, id: string, axis: 'x' | 'y', keep?: Slot): Slot | null {
  const f = layout.furniture.find(o => o.id === id);
  if (!f) return null;
  const fp = footprint(f);
  const X = axis === 'x';
  const a0 = X ? fp.x : fp.y, a1 = X ? fp.x + fp.w : fp.y + fp.h;
  const b0 = X ? fp.y : fp.x, b1 = X ? fp.y + fp.h : fp.x + fp.w;
  const L = X ? room.width : room.depth;
  const others = [
    ...layout.furniture.filter(o => o.id !== id).map(o => ({ id: o.id, r: footprint(o) })),
    ...(room.fixtures ?? []).map(fx => ({ id: fx.id, r: fixtureRect(fx) })),
  ];
  const span = (r: Rect) => (X ? [r.x, r.x + r.w] : [r.y, r.y + r.h]) as [number, number];
  if (keep) {
    const edgeOf = (nid: string | null, side: 'lo' | 'hi'): number => {
      if (!nid) return side === 'lo' ? 0 : L;
      const o = others.find(x => x.id === nid);
      if (!o) return side === 'lo' ? 0 : L;
      const [s0, s1] = span(o.r);
      return side === 'lo' ? s1 : s0;
    };
    const lo = { id: keep.lo.id, edge: edgeOf(keep.lo.id, 'lo') }, hi = { id: keep.hi.id, edge: edgeOf(keep.hi.id, 'hi') };
    return { lo, hi, size: a1 - a0, slack: hi.edge - lo.edge - (a1 - a0) };
  }
  let lo: Slot['lo'] = { id: null, edge: 0 }, hi: Slot['hi'] = { id: null, edge: L };
  for (const o of others) {
    const [p0, p1] = X ? [o.r.y, o.r.y + o.r.h] : [o.r.x, o.r.x + o.r.w];
    if (!(p0 < b1 - EPS && p1 > b0 + EPS)) continue;
    const [s0, s1] = span(o.r);
    if (s1 <= a0 + EPS && s1 > lo.edge) lo = { id: o.id, edge: s1 };
    if (s0 >= a1 - EPS && s0 < hi.edge) hi = { id: o.id, edge: s0 };
  }
  return { lo, hi, size: a1 - a0, slack: hi.edge - lo.edge - (a1 - a0) };
}

type Outcome = 'pass' | 'fail' | 'unsure';

/**
 * 간격 범위로 결론을 낸다. 가능한 범위 전체에서 떨어져 있으면 통과, 전체에서 겹치면 실패, 걸치면 확인 필요.
 * 가구와 딱 닿는 것은 여유가 있다고 하지 않는다(기획서 8-2). 벽에 나란히 붙는 것은 괜찮다.
 */
function classify(r: GapRange, wall: boolean): Outcome {
  if (wall ? r.lo >= -EPS : r.lo > EPS) return 'pass';
  if (r.hi < -EPS) return 'fail';
  return 'unsure';
}

interface Test {
  range: GapRange;
  outcome: Outcome;
}

function round(v: number): number {
  return Math.round(v);
}

function cm(v: number): string {
  const r = Math.round(Math.abs(v));
  return r < 1 ? '1cm 미만' : `${r}cm`;
}

function rangeText(r: GapRange): string {
  const lo = Math.round(r.lo), hi = Math.round(r.hi);
  return lo === hi ? `${lo}cm` : `${lo}~${hi}cm`;
}

// ───────────────────────── 평가 ─────────────────────────

const VERDICT_ORDER: Verdict[] = ['collision', 'blocked', 'conditional', 'tight', 'uncertain'];
const TYPE_ORDER: IssueType[] = ['collision', 'clearance', 'passage', 'blockedWall', 'outlet', 'window', 'tight'];
const KIND_ORDER: ActionKind[] = ['chair', 'slidingFront', 'wardrobeDoor', 'roomDoor'];

function severityOf(v: Verdict): 'conflict' | 'warning' {
  return v === 'collision' || v === 'blocked' ? 'conflict' : 'warning';
}

export interface EvaluateOptions {
  /** 오차 범위를 따진다(기본 켬). 끄면 명목값으로만 판정한다. */
  uncertainty?: boolean;
  /** 빠르게: 통로 경계 재검사(격자 세분화)를 건너뛰고 결론이 안 난 곳은 ‘확인 필요’로 둔다. 추천 탐색에서 쓴다. */
  quick?: boolean;
}

interface Obstacle {
  ref: ShapeRef;
  /** 관련 가구·방문 id(없으면 벽). */
  id: string | null;
  name: string;
  poly: Polygon | null;
  box: Rect | null;
  /** 넣어 둔 의자. */
  tuckedChairOf?: string;
  isDesk?: boolean;
}

function boxGap(a: Rect, b: Rect): number {
  const dx = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), 0);
  const dy = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h), 0);
  return Math.hypot(dx, dy);
}

/**
 * 배치 하나를 판정한다(기획서 8-1).
 * 시작 상태(문 닫힘·의자 넣음)에서 동작을 하나씩 해 보고, 두 동작의 순서를 바꿔 본다.
 * 한 동작의 끝 상태를 둔 채 다른 동작이 지나가는 영역과 겹칠 때만 조건부로 알리고, 궤적끼리만 겹치면 알리지 않는다.
 */
export function evaluate(room: Room, layout: Layout, c: Criteria = DEFAULT_CRITERIA, opts: EvaluateOptions = {}): Evaluation {
  const useRange = opts.uncertainty !== false;
  const issues = new Map<string, Issue>();
  const checks = new Map<string, Check>();
  const add = (i: Omit<Issue, 'severity'>): void => {
    const prev = issues.get(i.key);
    const issue: Issue = { ...i, severity: severityOf(i.verdict) };
    if (!prev) { issues.set(i.key, issue); return; }
    // 같은 key는 더 무거운 판정을 남기고 관련 동작을 합친다.
    const keep = VERDICT_ORDER.indexOf(issue.verdict) < VERDICT_ORDER.indexOf(prev.verdict) ? issue : prev;
    const actions = [...new Set([...(prev.actions ?? []), ...(issue.actions ?? [])])];
    issues.set(i.key, { ...keep, ...(actions.length ? { actions } : {}) });
  };
  const names = new Map<string, string>();
  for (const f of layout.furniture) names.set(f.id, furnitureName(f));
  for (const fx of room.fixtures ?? []) names.set(fx.id, fx.name);
  for (const d of room.doors) names.set(d.id, '방문');

  const range = (a: ShapeRef, b: ShapeRef): GapRange => {
    const fn = (r: Room, l: Layout) => gapBetween(r, l, a, b, c);
    const g = fn(room, layout);
    if (!useRange || !Number.isFinite(g) || g > c.checkMargin) return { g, lo: g, hi: g, parts: [] };
    const owners = [ownerOf(a), ownerOf(b)].filter((x): x is string => !!x);
    return gapRange(room, layout, fn, paramsFor(room, owners), c);
  };
  const test = (a: ShapeRef, b: ShapeRef): Test => {
    const r = range(a, b);
    return { range: r, outcome: classify(r, b.t === 'wall') };
  };

  // 1) 본체: 방 밖, 본체끼리 겹침(스캔 원본 등에서 생길 수 있다)
  const bodies = [
    ...layout.furniture.map(f => ({ id: f.id, rect: footprint(f), furniture: true })),
    ...(room.fixtures ?? []).map(fx => ({ id: fx.id, rect: fixtureRect(fx), furniture: false })),
  ];
  for (const f of layout.furniture) {
    const fp = footprint(f);
    if (fp.x < -EPS || fp.y < -EPS || fp.x + fp.w > room.width + EPS || fp.y + fp.h > room.depth + EPS) {
      add({ key: `collision:${f.id}:room`, type: 'collision', verdict: 'collision', ids: [f.id], message: `${withJosa(furnitureName(f), '이/가')} 방 밖으로 나가요` });
    }
  }
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i]!, b = bodies[j]!;
      if ((!a.furniture && !b.furniture) || !rectsOverlap(a.rect, b.rect)) continue;
      const ids = [a.id, b.id].sort();
      add({
        key: `collision:${ids.join('|')}`, type: 'collision', verdict: 'collision', ids,
        message: `${withJosa(names.get(a.id) ?? '', '과/와')} ${withJosa(names.get(b.id) ?? '', '이/가')} 겹쳐요`,
      });
    }
  }

  // 1-b) 바꿔본 방에서 옮기거나 새로 놓은 가구가 양옆이 막힌 자리에 들어가는지. 치수 오차가 걸리면 설치 판단을 보류한다.
  if (useRange) {
    for (const f of layout.furniture) {
      if (posSourceOf(f, c) !== 'planned') continue;
      for (const axis of ['x', 'y'] as const) {
        const slot = slotOf(room, layout, f.id, axis);
        if (!slot || slot.slack > c.checkMargin || slot.slack < -EPS) continue;
        const fn = (r: Room, l: Layout) => slotOf(r, l, f.id, axis, slot)?.slack ?? Infinity;
        const owners = [f.id, slot.lo.id, slot.hi.id].filter((x): x is string => !!x);
        const rg = gapRange(room, layout, fn, paramsFor(room, owners), c);
        if (rg.lo >= -EPS) continue;
        const name = furnitureName(f);
        const loName = slot.lo.id ? names.get(slot.lo.id) ?? '' : '벽', hiName = slot.hi.id ? names.get(slot.hi.id) ?? '' : '벽';
        const gapLabel = `${loName}부터 ${hiName}까지`;
        const ask = bestAsk(room, layout, rg, gapLabel, c);
        const measure = measureLabels(layout, rg, gapLabel);
        const ref = (nid: string | null): ShapeRef => (nid ? { t: 'body', id: nid } : { t: 'wall' });
        add({
          key: `fit:${f.id}:${axis}`, type: 'collision', verdict: 'uncertain', ids: [f.id, ...owners.filter(x => x !== f.id)],
          message: `${withJosa(name, '이/가')} 이 자리에 들어갈지 애매해요. 한 곳만 재 주세요`,
          detail: `${gapLabel} ${cm(slot.hi.edge - slot.lo.edge)}에 ${name} ${cm(slot.size)}를 넣으면 ${cm(slot.slack)} 남아요. 값의 오차를 넣으면 ${rangeText(rg)}라 안 들어갈 수도 있어요.`,
          gap: round(rg.g), gapRange: [round(rg.lo), round(rg.hi)], between: [ref(slot.lo.id), ref(slot.hi.id)], fit: { id: f.id, axis },
          ...(ask ? { ask } : {}), ...(measure.length ? { measure } : {}),
        });
      }
    }
  }

  // 2) 동작 하나씩(다른 것은 시작 상태)
  const actions = actionsOf(room, layout, c);
  const obstacles: Obstacle[] = [
    ...bodies.map(b => ({
      ref: { t: 'body', id: b.id } as ShapeRef, id: b.id, name: names.get(b.id) ?? '', poly: rectToPolygon(b.rect), box: b.rect,
      isDesk: layout.furniture.some(f => f.id === b.id && f.kind === 'desk'),
    })),
    ...actions.filter(a => a.start).map(a => ({
      ref: { t: 'action', id: a.id, part: 'start' } as ShapeRef, id: a.ownerId,
      name: layout.furniture.filter(f => f.kind === 'desk').length > 1 ? `${names.get(a.ownerId)} 의자` : '의자',
      poly: a.start, box: polygonBounds(a.start!), tuckedChairOf: a.ownerId,
    })),
  ];
  const blockedAlone = new Set<string>();
  const sweepBox = new Map(actions.map(a => [a.id, polygonBounds(a.sweep)]));

  for (const a of actions) {
    const words = actionWords(a, room, layout);
    const ownName = names.get(a.ownerId) ?? '';
    const own = a.kind === 'roomDoor' ? doorWall(room, a.ownerId) : undefined;
    const near = obstacles.filter(o => o.id !== a.ownerId && boxGap(sweepBox.get(a.id)!, o.box!) <= c.checkMargin);
    const targets: Obstacle[] = [...near, { ref: { t: 'wall', ...(own ? { skip: own } : {}) }, id: null, name: '벽', poly: null, box: null }];
    for (const o of targets) {
      const wall = o.ref.t === 'wall';
      const tag = o.tuckedChairOf ? `chairIn:${o.tuckedChairOf}` : o.id ?? 'wall';
      const key = `action:${a.kind}:${a.ownerId}:${tag}`;
      const ids = [a.ownerId, ...(o.id && o.id !== a.ownerId ? [o.id] : [])];
      const at = wall ? '벽' : o.name;
      const sweepRef: ShapeRef = { t: 'action', id: a.id, part: 'sweep' };
      const full = test(sweepRef, o.ref);
      if (full.outcome === 'pass') continue;
      const gapLabel = a.kind === 'chair' ? `${ownName} 앞면부터 ${at}까지`
        : a.kind === 'slidingFront' ? `${ownName} 앞면부터 ${at}까지`
          : `${words.subject} 경첩부터 ${at}까지`;
      const askOf = (r: GapRange) => (r.parts.length ? bestAsk(room, layout, r, gapLabel, c) : undefined);
      const extra = (r: GapRange) => {
        const ask = askOf(r);
        const measure = measureLabels(layout, r, gapLabel);
        return { gap: round(r.g), gapRange: [round(r.lo), round(r.hi)] as [number, number], ...(ask ? { ask } : {}), ...(measure.length ? { measure } : {}) };
      };

      if (a.kind === 'chair') {
        const ch = chairOf(layout.furniture.find(f => f.id === a.ownerId)!, c);
        const min = test({ t: 'action', id: a.id, part: 'min' }, o.ref);
        let verdict: Verdict, message: string, r = full.range;
        let between: [ShapeRef, ShapeRef] = [sweepRef, o.ref];
        if (min.outcome === 'fail') {
          verdict = 'blocked'; r = min.range; between = [{ t: 'action', id: a.id, part: 'min' }, o.ref];
          message = `${words.subject}를 꺼낼 자리가 없어요. ${wall ? '벽' : o.name}에 막혀요`;
        } else if (min.outcome === 'pass' && full.outcome === 'fail') {
          verdict = 'tight';
          message = `${words.subject}를 다 빼기엔 ${at}까지 자리가 조금 모자라요`;
        } else {
          verdict = 'uncertain'; r = min.outcome === 'unsure' ? min.range : full.range;
          message = `${words.subject}를 다 뺄 수 있을지 애매해요. ${at}까지 한 번 재 주세요`;
        }
        if (verdict === 'blocked') blockedAlone.add(a.id);
        add({
          key, type: 'clearance', verdict, ids, actions: [a.id], message,
          detail: `책상 앞면에서 ${at}까지 ${cm(ch.outReach + full.range.g)}예요. 의자를 책상 밑에서 꺼내려면 ${ch.depth}cm, 앉으려면 ${ch.outReach}cm까지 뺀다고 보고 계산했어요 (가능한 간격 ${rangeText(r)}).`,
          between, ...extra(r),
        });
        continue;
      }

      if (a.kind === 'slidingFront') {
        if (full.range.g >= -EPS) continue; // 작업 여유 가설이라 오차 범위만으로는 알리지 않는다.
        add({
          key, type: 'clearance', verdict: 'tight', ids, actions: [a.id],
          message: `${withJosa(ownName, '은/는')} ${at} 때문에 앞에 설 자리가 좁아요`,
          detail: `슬라이딩 옷장 앞 ${c.slidingFrontDepth}cm 띠에 ${at}이 ${cm(full.range.g)} 들어와요. 문은 열리지만 서서 꺼낼 자리가 줄어요.`,
          between: [sweepRef, o.ref], ...extra(full.range),
        });
        continue;
      }

      // 문(옷장 문짝, 방문)
      const tidyFirst = o.tuckedChairOf || o.isDesk ? '의자를 넣어도 ' : '';
      if (full.outcome === 'fail') {
        blockedAlone.add(a.id);
        const message = o.tuckedChairOf
          ? `의자를 넣어도 ${withJosa(words.subject, '이/가')} 의자에 걸려요`
          : `${tidyFirst}${withJosa(words.subject, '이/가')} ${at}에 걸려${tidyFirst ? '요' : ' 끝까지 안 열려요'}`;
        add({
          key, type: 'clearance', verdict: 'blocked', ids, actions: [a.id], message,
          detail: `문짝을 90°까지 열 때 ${at}과 ${cm(full.range.g)} 겹쳐요${o.tuckedChairOf ? '(의자를 끝까지 넣은 상태)' : ''}. 다른 동작을 정리해도 이 문은 끝까지 열 수 없어요.`,
          between: [sweepRef, o.ref], ...extra(full.range),
        });
      } else {
        add({
          key, type: 'tight', verdict: 'uncertain', ids, actions: [a.id],
          message: o.tuckedChairOf
            ? `의자를 넣어 두어도 ${withJosa(words.subject, '이/가')} 의자에 닿을지 애매해요. 한 곳만 재 주세요`
            : `${withJosa(words.subject, '이/가')} ${at}에 닿을지 애매해요. 한 곳만 재 주세요`,
          detail: `문짝 끝과 ${at} 사이가 ${full.range.g >= 0 ? cm(full.range.g) : `-${cm(full.range.g)}`}인데, 값의 오차를 넣으면 ${rangeText(full.range)}라 닿을 수도 있어요.`,
          between: [sweepRef, o.ref], ...extra(full.range),
        });
      }
    }
  }

  // 3) 두 동작의 순서: 한 동작의 끝 상태를 둔 채 다른 동작
  const ordered = [...actions].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  for (let i = 0; i < ordered.length; i++) {
    for (let j = i + 1; j < ordered.length; j++) {
      const A = ordered[i]!, B = ordered[j]!;
      if (A.ownerId === B.ownerId || blockedAlone.has(A.id) || blockedAlone.has(B.id)) continue;
      if (boxGap(sweepBox.get(A.id)!, sweepBox.get(B.id)!) > c.checkMargin) continue;
      const ab = A.end ? test({ t: 'action', id: A.id, part: 'end' }, { t: 'action', id: B.id, part: 'sweep' }) : null;
      const ba = B.end ? test({ t: 'action', id: B.id, part: 'end' }, { t: 'action', id: A.id, part: 'sweep' }) : null;
      const wa = actionWords(A, room, layout), wb = actionWords(B, room, layout);
      const kindTag = (x: Action) => `${x.kind}:${x.ownerId}`;
      const key = `pair:${[kindTag(A), kindTag(B)].sort().join('|')}`;
      const ids = [A.ownerId, B.ownerId];
      const actionIds = [A.id, B.id];
      const fail = (t: Test | null) => t?.outcome === 'fail';
      const unsure = (t: Test | null) => t?.outcome === 'unsure';
      if (fail(ab) || fail(ba)) {
        // A를 정리해야 B가 되는 쪽을 먼저 말한다.
        const first = fail(ab);
        const [T, U, t] = first ? [wa, wb, ab!] : [wb, wa, ba!];
        const [E, S] = first ? [A, B] : [B, A];
        const both = fail(ab) && fail(ba);
        const tidyA = first ? A : B;
        const message = `${T.tidy} ${U.works}`;
        const other = both ? ` ${withJosa(wb.endName, '을/를')} 둔 채로는 ${wa.works.replace(/수 있어요$/, '수 없어요').replace(/열려요$/, '안 열려요')}.` : '';
        add({
          key, type: 'clearance', verdict: 'conditional', ids, actions: actionIds, message,
          requires: { action: tidyA.id, state: tidyA.kind === 'chair' ? 'in' : 'closed' },
          detail: `${withJosa(T.endName, '과/와')} ${withJosa(U.subject, '이/가')} 지나가는 자리가 ${cm(t.range.g)} 겹쳐요. 따로 하면 둘 다 돼요.${other}`,
          gap: round(t.range.g), gapRange: [round(t.range.lo), round(t.range.hi)],
          between: [{ t: 'action', id: E.id, part: 'end' }, { t: 'action', id: S.id, part: 'sweep' }],
        });
      } else if (unsure(ab) || unsure(ba)) {
        const t = unsure(ab) ? ab! : ba!;
        const [T, U] = unsure(ab) ? [wa, wb] : [wb, wa];
        const [E, S] = unsure(ab) ? [A, B] : [B, A];
        const gapLabel = A.kind === 'chair' && B.kind !== 'chair'
          ? `${wb.subject} 경첩부터 의자 옆까지`
          : `${T.subject}부터 ${U.subject}까지`;
        const ask = bestAsk(room, layout, t.range, gapLabel, c);
        const measure = measureLabels(layout, t.range, gapLabel);
        add({
          key, type: 'tight', verdict: 'uncertain', ids, actions: actionIds,
          message: `${withJosa(T.endName, '과/와')} ${withJosa(U.subject, '이/가')} 닿을지 애매해요. 한 곳만 재 주세요`,
          detail: `${T.endName}에서 ${U.subject}까지 ${t.range.g >= 0 ? cm(t.range.g) : `-${cm(t.range.g)}`}인데, 값의 오차를 넣으면 ${rangeText(t.range)}라 닿을 수도 있어요.`,
          gap: round(t.range.g), gapRange: [round(t.range.lo), round(t.range.hi)],
          between: [{ t: 'action', id: E.id, part: 'end' }, { t: 'action', id: S.id, part: 'sweep' }],
          ...(ask ? { ask } : {}), ...(measure.length ? { measure } : {}),
        });
      } else if (signedGap(A.sweep, B.sweep) < -EPS) {
        checks.set(key, { key, ids, actions: actionIds, message: `${wa.doing} ${wb.works}` });
      }
    }
  }

  // 4) 창문, 콘센트, 비울 곳
  for (const f of layout.furniture) {
    const name = furnitureName(f);
    const fp = footprint(f);
    (room.windows ?? []).forEach((w, i) => {
      if (reachesWindow(f, w, c.tallKinds) && rectsOverlap(fp, doorFrontRect(room, w, 0, WINDOW_DEPTH))) {
        add({ key: `window:${f.id}:${i}`, type: 'window', verdict: 'tight', ids: [f.id],
          message: `${withJosa(name, '이/가')} 창문을 가려요`,
          detail: `창문 ${i+1}의 아래쪽은 바닥에서 ${w.sill ?? 90}cm예요. 창 앞 ${WINDOW_DEPTH}cm 안에 있는 가구의 ${f.height == null ? '예상 ' : ''}높이는 ${Math.round(furnitureHeight(f))}cm예요.` });
      }
    });
    (room.outlets ?? []).forEach((o, i) => {
      if (o.warn === false || furnitureHeight(f) < o.height || !rectsOverlap(fp, doorFrontRect(room, o, 0, 10))) return;
      add({ key: `outlet:${f.id}:${i}`, type: 'outlet', verdict: 'tight', ids: [f.id],
        message: `${withJosa(name, '이/가')} ${i+1}번 콘센트를 가릴 수 있어요`,
        detail: `바닥에서 ${o.height}cm 높이에 있는 콘센트 앞 10cm 안에 가구가 있어요. 가구 ${f.height == null ? '예상 ' : ''}높이는 ${Math.round(furnitureHeight(f))}cm예요. 다리 사이로 플러그를 꽂을 수 있는지 확인해 주세요.` });
    });
    (room.blockedWalls ?? []).forEach((bw, i) => {
      if (rectsOverlap(fp, doorFrontRect(room, bw, 0, c.wallContact + 2 * EPS))) {
        add({
          key: `blockedWall:${f.id}:${i}`, type: 'blockedWall', verdict: 'collision', ids: [f.id],
          message: `${withJosa(name, '이/가')} ${bw.name || '못 쓰는 벽'} 구간에 붙어 있어요`,
        });
      }
    });
  }

  // 5) 통로(기획서 8-3): 반지름 r인 사람이 방문에서 가구 앞 서는 자리까지
  const passage = analyzePassage(room, layout, c, opts.quick ? { refine: false } : {});
  const r = c.passageWidth / 2;
  const doorIssues = new Map<string, { verdict: Verdict; ids: Set<string>; p: (typeof passage.perFurniture)[number]; gr?: GapRange }>();
  for (const p of passage.perFurniture) {
    let verdict: Verdict | 'ok' = p.status;
    let gr: GapRange | undefined;
    // 병목 두 도형 사이 간격의 오차를 사람 여유(반지름)에 더한다: 틈이 Δ 줄면 여유는 Δ/2 준다.
    if (p.pair && p.status !== 'blocked') {
      const [A, B] = p.pair;
      const fn = (rr: Room, ll: Layout) => gapBetween(rr, ll, A, B, c);
      const g = fn(room, layout);
      const near = p.status === 'uncertain' || (p.status === 'ok' ? p.estimate - r < 10 : r - Math.min(p.radius[1], p.estimate) < 10);
      if (useRange && near && Number.isFinite(g)) {
        const owners = [ownerOf(A), ownerOf(B)].filter((x): x is string => !!x);
        gr = gapRange(room, layout, fn, paramsFor(room, owners), c);
        const lo = p.estimate - (g - gr.lo) / 2, hi = Math.min(p.radius[1], p.estimate) + (gr.hi - g) / 2;
        if (p.status === 'ok' && lo <= r + EPS) verdict = 'uncertain';
        if (p.status === 'tight' && hi >= r - EPS) verdict = 'uncertain';
      }
    }
    if (verdict === 'ok') continue;
    const pairIds = (p.pair ?? []).map(ownerOf).filter((x): x is string => !!x && layout.furniture.some(f => f.id === x));
    if (p.atDoor) {
      const prev = doorIssues.get(p.atDoor);
      if (!prev || VERDICT_ORDER.indexOf(verdict) < VERDICT_ORDER.indexOf(prev.verdict)) {
        doorIssues.set(p.atDoor, { verdict, ids: new Set([...(prev?.ids ?? []), p.id, ...pairIds]), p, ...(gr ? { gr } : {}) });
      } else prev.ids.add(p.id);
      continue;
    }
    const name = names.get(p.id) ?? '';
    const between = p.pair && p.names ? `${withJosa(p.names[0], '과/와')} ${p.names[1]} 사이` : '';
    const gapTxt = p.pairGap !== undefined ? `${Math.round(p.pairGap)}cm` : '';
    const base = {
      key: `passage:${p.id}`, type: 'passage' as const, verdict, ids: [...new Set([p.id, ...pairIds])],
      ...(p.pair ? { between: p.pair } : {}),
      ...(p.pairGap !== undefined ? { gap: Math.round(p.pairGap) } : {}),
      ...(gr ? { gapRange: [round(gr.lo), round(gr.hi)] as [number, number], measure: measureLabels(layout, gr, between) } : {}),
    };
    if (verdict === 'blocked') {
      add({ ...base, message: `문에서 ${name} 앞까지 가는 길이 막혀요`, detail: `지름 ${c.passageWidth}cm인 사람이 방문에서 ${name} 앞 서는 자리까지 이어서 지나갈 수 없어요.` });
    } else if (verdict === 'tight') {
      add({
        ...base, message: `${name} 앞까지 지나갈 길이 좁아요`,
        detail: `가장 좁은 곳${between ? `(${between})` : ''}이 ${gapTxt || '좁아'}${gapTxt ? '예요' : '요'}. 지름 ${c.passageWidth}cm인 사람이 지나가기엔 모자라요.`,
      });
    } else {
      const ask = gr ? bestAsk(room, layout, gr, between || `${name} 앞 통로 폭`, c) : undefined;
      add({
        ...base, message: `${name} 앞까지 지나갈 수 있을지 애매해요. 한 곳만 재 주세요`, ...(ask ? { ask } : {}),
        detail: `가장 좁은 곳${between ? `(${between})` : ''}이 ${gr ? rangeText(gr) : gapTxt}라 지름 ${c.passageWidth}cm인 사람이 지나갈지 애매해요.`,
      });
    }
  }
  for (const [doorId, d] of doorIssues) {
    const p = d.p;
    const other = p.names?.find(n => n !== '벽' && n !== '문틀' && n !== '방문 문짝');
    const leaf = p.names?.includes('방문 문짝');
    const between = p.pair && p.names ? `${withJosa(p.names[0], '과/와')} ${p.names[1]} 사이` : '방문 앞';
    const gapTxt = p.pairGap !== undefined ? `${Math.round(p.pairGap)}cm` : '';
    const base = {
      key: `passage:door:${doorId}`, type: 'passage' as const, verdict: d.verdict, ids: [...d.ids],
      ...(p.pair ? { between: p.pair } : {}),
      ...(p.pairGap !== undefined ? { gap: Math.round(p.pairGap) } : {}),
      ...(d.gr ? { gapRange: [round(d.gr.lo), round(d.gr.hi)] as [number, number], measure: measureLabels(layout, d.gr, between) } : {}),
    };
    if (d.verdict === 'blocked') {
      add({
        ...base,
        message: leaf && !other ? '방문이 열리지 않아 드나들 수 없어요' : other ? `방문 앞을 ${withJosa(other, '이/가')} 막아 들어올 수 없어요` : '방문 앞이 막혀 들어올 수 없어요',
        detail: `지름 ${c.passageWidth}cm인 사람이 문틀 사이를 지나 방 안으로 들어올 자리가 없어요.`,
      });
    } else if (d.verdict === 'tight') {
      add({
        ...base,
        message: other ? `방문 앞이 ${other} 때문에 좁아요` : leaf ? '방문이 다 안 열려 드나드는 곳이 좁아요' : '방문 폭이 좁아 드나들기 빠듯해요',
        detail: `가장 좁은 곳(${between})이 ${gapTxt}예요. 지름 ${c.passageWidth}cm인 사람이 지나가기엔 모자라요.`,
      });
    } else {
      const ask = d.gr ? bestAsk(room, layout, d.gr, between, c) : undefined;
      add({
        ...base, message: '방문 앞을 지나갈 수 있을지 애매해요. 한 곳만 재 주세요', ...(ask ? { ask } : {}),
        detail: `가장 좁은 곳(${between})이 ${d.gr ? rangeText(d.gr) : gapTxt}라 지름 ${c.passageWidth}cm인 사람이 지나갈지 애매해요.`,
      });
    }
  }

  const occupied = [...layout.furniture.map(footprint), ...(room.fixtures ?? []).map(fixtureRect)];
  const sorted = [...issues.values()].sort((a, b) =>
    VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict)
    || TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type));
  // 문제가 있는 조합은 정상 목록에서 뺀다.
  const flagged = new Set(sorted.map(i => i.key));
  const okChecks = [...checks.values()].filter(ch => !flagged.has(ch.key));

  return {
    issues: sorted, checks: okChecks, passageWidth: passage.width, passageChecked: passage.checked,
    freeFloor: largestFreeRect(room, occupied, c.gridCell),
  };
}

export function issuesByVerdict(ev: Evaluation): Record<Verdict, Issue[]> {
  const out = { collision: [], blocked: [], conditional: [], tight: [], uncertain: [] } as Record<Verdict, Issue[]>;
  for (const i of ev.issues) out[i.verdict].push(i);
  return out;
}
