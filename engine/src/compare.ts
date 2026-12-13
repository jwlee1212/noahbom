import { DEFAULT_CRITERIA, type Criteria } from './criteria.js';
import { evaluate } from './evaluate.js';
import { footprint, furnitureName } from './furniture.js';
import { withJosa } from './korean.js';
import { m2, spaceMetrics, type SpaceMetrics } from './metrics.js';
import type { Evaluation, Furniture, Issue, Layout, Rect, Room } from './types.js';

export interface FurnitureChange {
  id: string;
  name: string;
  change: 'added' | 'removed' | 'changed';
  /** 바닥 영역 가운데가 움직인 거리(cm, 반올림). */
  moved: number;
  rotated: boolean;
}

export interface Comparison {
  changes: FurnitureChange[];
  /** 전에는 있었는데 없어진 불편. */
  resolved: Issue[];
  /** 전에는 없었는데 새로 생긴 불편. */
  introduced: Issue[];
  /** 그대로 남은 불편(바뀐 뒤 기준). */
  remaining: Issue[];
  before: Evaluation;
  after: Evaluation;
  /** 넓이 지표(9-2). 같은 격자·반지름·상태로 쟀다. */
  metrics: { before: SpaceMetrics; after: SpaceMetrics };
  /** 화면에 그대로 쓸 요약 문장(해요체). 넓이 지표는 가장 크게 달라진 한 줄만 넣는다. */
  summary: string[];
}

/** 넓이 지표에서 가장 크게 달라진 한 줄(5% 미만이면 없음). */
export function metricHeadline(b: SpaceMetrics, a: SpaceMetrics): string | null {
  const lines: { score: number; text: string }[] = [];
  const rel = (x: number, y: number) => Math.abs(y - x) / Math.max(x, y, 1);
  const word = (x: number, y: number) => (y > x ? '넓어졌어요' : '좁아졌어요');
  if (!b.centerRect && a.centerRect) lines.push({ score: 1, text: `방 가운데가 비었어요 (${size(a.centerRect)}cm)` });
  else if (b.centerRect && !a.centerRect) lines.push({ score: 1, text: '방 가운데에 가구가 놓였어요' });
  else if (b.centerRect && a.centerRect) {
    const x = b.centerRect.w * b.centerRect.h, y = a.centerRect.w * a.centerRect.h;
    lines.push({ score: rel(x, y), text: `가운데 빈 곳이 ${word(x, y)} (${size(b.centerRect)} → ${size(a.centerRect)}cm)` });
  }
  lines.push({ score: rel(b.largestRegion, a.largestRegion), text: `이어진 빈 바닥이 ${word(b.largestRegion, a.largestRegion)} (${m2(b.largestRegion)} → ${m2(a.largestRegion)})` });
  if (b.accessibleArea !== null && a.accessibleArea !== null) {
    lines.push({ score: rel(b.accessibleArea, a.accessibleArea), text: `들어가 설 수 있는 곳이 ${word(b.accessibleArea, a.accessibleArea)} (${m2(b.accessibleArea)} → ${m2(a.accessibleArea)})` });
  }
  const top = lines.filter(l => l.score >= FLOOR_CHANGE).sort((p, q) => q.score - p.score)[0];
  return top?.text ?? null;
}

/** 이 거리(cm) 이하로 움직인 것은 안 움직인 것으로 본다. */
const MOVE_EPS = 0.5;
/** 빈 바닥 넓이가 이 비율 이상 달라져야 요약에 쓴다. */
const FLOOR_CHANGE = 0.05;

function center(f: Furniture): { x: number; y: number } {
  const r = footprint(f);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

function size(r: Rect): string {
  return `${Math.round(r.w)}×${Math.round(r.h)}`;
}

export function diffFurniture(before: Layout, after: Layout): FurnitureChange[] {
  const out: FurnitureChange[] = [];
  const prev = new Map(before.furniture.map(f => [f.id, f]));
  const next = new Map(after.furniture.map(f => [f.id, f]));
  for (const f of after.furniture) {
    const p = prev.get(f.id);
    if (!p) {
      out.push({ id: f.id, name: furnitureName(f), change: 'added', moved: 0, rotated: false });
      continue;
    }
    const a = center(p), b = center(f);
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const moved = d > MOVE_EPS ? Math.round(d) : 0;
    const rotated = p.rotation !== f.rotation;
    if (moved || rotated) out.push({ id: f.id, name: furnitureName(f), change: 'changed', moved, rotated });
  }
  for (const p of before.furniture) {
    if (!next.has(p.id)) out.push({ id: p.id, name: furnitureName(p), change: 'removed', moved: 0, rotated: false });
  }
  return out;
}

function changeSentence(c: FurnitureChange): string {
  const obj = withJosa(c.name, '을/를');
  if (c.change === 'added') return `${obj} 새로 놓았어요`;
  if (c.change === 'removed') return `${obj} 뺐어요`;
  if (c.rotated && c.moved) return `${obj} 돌려서 옮겼어요`;
  if (c.rotated) return `${obj} 돌렸어요`;
  return `${obj} ${c.moved}cm 옮겼어요`;
}

export function compareLayouts(room: Room, before: Layout, after: Layout, c: Criteria = DEFAULT_CRITERIA): Comparison {
  const eb = evaluate(room, before, c);
  const ea = evaluate(room, after, c);
  const beforeKeys = new Set(eb.issues.map(i => i.key));
  const afterKeys = new Set(ea.issues.map(i => i.key));
  const resolved = eb.issues.filter(i => !afterKeys.has(i.key));
  const introduced = ea.issues.filter(i => !beforeKeys.has(i.key));
  const remaining = ea.issues.filter(i => beforeKeys.has(i.key));
  const changes = diffFurniture(before, after);

  const summary: string[] = changes.map(changeSentence);

  // 같은 격자·반지름·상태로 두 배치를 잰다(9-2).
  const mb = spaceMetrics(room, before, c), ma = spaceMetrics(room, after, c);
  const areaB = eb.freeFloor.w * eb.freeFloor.h, areaA = ea.freeFloor.w * ea.freeFloor.h;
  if (areaA > areaB * (1 + FLOOR_CHANGE)) {
    summary.push(`가장 넓게 펼 곳이 넓어졌어요 (${size(eb.freeFloor)} → ${size(ea.freeFloor)}cm)`);
  } else if (areaA < areaB * (1 - FLOOR_CHANGE)) {
    summary.push(`가장 넓게 펼 곳이 좁아졌어요 (${size(eb.freeFloor)} → ${size(ea.freeFloor)}cm)`);
  }
  const headline = metricHeadline(mb, ma);
  if (headline) summary.push(headline);

  const pb = eb.passageWidth, pa = ea.passageWidth;
  if (pb === null && pa !== null) summary.push('막혔던 길이 열렸어요');
  else if (pb !== null && pa === null) summary.push('지나갈 길이 막혔어요');
  else if (pb !== null && pa !== null && pa > pb) summary.push('지나가는 길이 넓어졌어요');
  else if (pb !== null && pa !== null && pa < pb) summary.push('지나가는 길이 좁아졌어요');

  if (resolved.length) summary.push(`불편 ${resolved.length}곳이 풀렸어요`);
  if (introduced.length) summary.push(`새로 생긴 불편이 ${introduced.length}곳 있어요`);
  if (!changes.length) summary.push('바뀐 가구가 없어요');

  return { changes, resolved, introduced, remaining, before: eb, after: ea, metrics: { before: mb, after: ma }, summary };
}
