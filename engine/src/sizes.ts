import { DEFAULT_CRITERIA, type Criteria } from './criteria.js';
import { checkPlacement, evaluate } from './evaluate.js';
import { footprint, furnitureName } from './furniture.js';
import { withJosa } from './korean.js';
import type { SizeChoice } from './recommend.js';
import type { Furniture, Issue, Layout, MeasureAsk, ProductCandidate, Room, Verdict } from './types.js';

/**
 * 구매 규격 안내(기획서 6-7): 사용자가 놓은 그 자리·방향에서, 가구가 붙은 모서리 쪽 끝을 고정하고
 * 시판 규격을 한 단계씩 바꿔 본다. 다른 가구는 그대로 둔다.
 * 결과 문장은 시험한 규격·위치·조건 안에서만 말한다.
 */

export interface SizeTrial {
  choice: SizeChoice;
  /** 놓을 수 있는지(충돌·필수 동작 불가가 없다). 조건부·여유 부족·확인 필요여도 true. */
  ok: boolean;
  /** 이 크기 때문에 생기는 불편 중 가장 무거운 판정(기획서 8-1). 없으면 'ok'. */
  verdict: Verdict | 'ok';
  /** 한 줄: “의자를 넣어야 옷장 문이 열려요”, “의자를 빼도 옷장 문이 열려요”, “…한 곳만 재 주세요”. */
  note: string;
  /** 막힌 이유(처음 깨진 제약, 해요체 문장). */
  reason?: string;
  /** 그 이유가 된 불편 key(실측 안내용). */
  issueKey?: string;
  /** 확인 필요일 때 재 볼 곳. */
  ask?: MeasureAsk;
  /** 시험한 가구(자리 포함). */
  furniture: Furniture;
}

const ORDER: Verdict[] = ['collision', 'blocked', 'conditional', 'tight', 'uncertain'];
const OK_NOTE = '이 자리에서 쓸 수 있어요';
const heavierFirst = (a: Issue, b: Issue) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict);

export interface SizeGuide {
  trials: SizeTrial[];
  /** 확인한 규격 중 가장 큰 것. 없으면 없음. */
  best?: SizeChoice;
  /** "확인한 규격 중에는 100cm가 가장 커요 — 120cm는 책상 의자를 빼면 옷장과 닿아요" */
  sentence: string;
  /** "슬라이딩이면 120cm도 확인됐어요" 같은 다른 선택지. */
  extras: string[];
  /** 결과를 가른 치수(실측 안내). */
  measure: string[];
  /** 시험 범위를 밝히는 문장. */
  scope: string;
}

export function sizeChoiceLabel(f: Pick<Furniture, 'kind'>, s: SizeChoice): string {
  if (s.label) return s.label;
  return `${s.width}cm`;
}

/** 등이 붙은 벽 방향으로 폭을 바꿀 때 어느 끝을 고정할지. 벽·다른 가구에 닿은 쪽을 고정한다. */
function anchorLow(room: Room, layout: Layout, f: Furniture, c: Criteria): boolean {
  const fp = footprint(f);
  const horiz = f.rotation === 0 || f.rotation === 180;
  const lo = horiz ? fp.x : fp.y;
  const hi = horiz ? fp.x + fp.w : fp.y + fp.h;
  const L = horiz ? room.width : room.depth;
  const touchesLow = lo <= c.wallContact || layout.furniture.some(o => {
    if (o.id === f.id) return false;
    const r = footprint(o);
    const band = horiz ? r.y < fp.y + fp.h && fp.y < r.y + r.h : r.x < fp.x + fp.w && fp.x < r.x + r.w;
    const end = horiz ? r.x + r.w : r.y + r.h;
    return band && Math.abs(end - lo) <= c.wallContact;
  });
  const touchesHigh = L - hi <= c.wallContact || layout.furniture.some(o => {
    if (o.id === f.id) return false;
    const r = footprint(o);
    const band = horiz ? r.y < fp.y + fp.h && fp.y < r.y + r.h : r.x < fp.x + fp.w && fp.x < r.x + r.w;
    const start = horiz ? r.x : r.y;
    return band && Math.abs(start - hi) <= c.wallContact;
  });
  return touchesLow || !touchesHigh;
}

/** 같은 자리(등 선과 고정한 끝)를 지키며 크기만 바꾼 가구. */
/** 등(벽 쪽)은 그대로 두고, 폭은 low면 낮은 좌표 끝을, 아니면 높은 좌표 끝을 고정해 크기를 바꾼다. */
function anchoredResize(f: Furniture, W2: number, D2: number, low: boolean): Furniture {
  const W = f.width, D = f.depth;
  let x = f.x, y = f.y;
  switch (f.rotation) {
    case 0: x = low ? f.x : f.x + W - W2; y = f.y; break;
    case 180: x = low ? f.x : f.x + W - W2; y = f.y + D - D2; break;
    case 90: y = low ? f.y : f.y + W - W2; x = f.x + D - D2; break;
    case 270: y = low ? f.y : f.y + W - W2; x = f.x; break;
  }
  return { ...f, width: W2, depth: D2, x, y };
}

export function resizeAnchored(room: Room, layout: Layout, f: Furniture, s: SizeChoice, c: Criteria = DEFAULT_CRITERIA): Furniture {
  const out = anchoredResize(f, s.width, s.depth, anchorLow(room, layout, f, c));
  if (f.kind === 'wardrobe') {
    out.doorType = s.doorType ?? f.doorType ?? 'hinged';
    if (s.leaves) out.leaves = s.leaves; else delete out.leaves;
  }
  return out;
}

/**
 * 실측 안내에서 잰 크기를 넣을 때의 새 가구. 등은 벽에 댄 채로, 폭은 양 끝 중 어느 쪽을 고정할지
 * 두 가지를 다 놓아 보고 판정이 더 나은 쪽(부딪힘 → 빠듯함 순으로 적은 쪽)을 고른다.
 * 실제 가구가 더 작으면 빠듯했던 쪽에 여유가 생기고, 더 크면 비어 있는 쪽으로 늘어난다.
 * 어느 쪽으로도 들어가지 않으면 null.
 */
export function resizeForMeasure(room: Room, layout: Layout, id: string, width: number, depth: number, c: Criteria = DEFAULT_CRITERIA): Furniture | null {
  const f = layout.furniture.find(o => o.id === id);
  if (!f) return null;
  const order = anchorLow(room, layout, f, c) ? [true, false] : [false, true];
  let best: { f: Furniture; score: number } | null = null;
  for (const low of order) {
    const g = anchoredResize(f, width, depth, low);
    const next: Layout = { furniture: layout.furniture.map(o => (o.id === id ? g : o)) };
    if (!checkPlacement(room, next, g).ok) continue;
    const issues = evaluate(room, next, c).issues;
    // 같은 판정이면 이웃과 더 떨어지는 쪽(빠듯했던 쪽에 여유가 생기는 쪽)을 고른다.
    const fp = footprint(g);
    const near = Math.min(20, ...layout.furniture.filter(o => o.id !== id).map(o => rectGap(fp, footprint(o))));
    const score = issues.filter(i => i.severity === 'conflict').length * 100 + issues.filter(i => i.severity === 'warning').length - near / 100;
    if (!best || score < best.score) best = { f: g, score };
  }
  return best?.f ?? null;
}

function rectGap(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): number {
  const dx = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), 0);
  const dy = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h), 0);
  return Math.hypot(dx, dy);
}

function placementReason(room: Room, layout: Layout, f: Furniture): string {
  const p = checkPlacement(room, layout, f);
  const first = p.problems[0];
  if (!first) return '';
  if (first.problem === 'outsideRoom') return '벽 밖으로 나가요';
  if (first.problem === 'overlapsFurniture') {
    const o = layout.furniture.find(x => x.id === first.otherId);
    return `${withJosa(o ? furnitureName(o) : '다른 가구', '과/와')} 겹쳐요`;
  }
  const fx = room.fixtures?.find(x => x.id === first.otherId);
  return `${withJosa(fx?.name ?? '붙박이', '과/와')} 겹쳐요`;
}

/**
 * 가구 id의 규격을 choices로 하나씩 바꿔 시험한다. 가진 가구(owned)는 크기가 정해져 있으므로 쓰지 않는다.
 */
export function trySizes(room: Room, layout: Layout, id: string, choices: SizeChoice[], c: Criteria = DEFAULT_CRITERIA): SizeGuide {
  const f = layout.furniture.find(o => o.id === id);
  if (!f) throw new Error(`가구가 없어요: ${id}`);
  // 이 가구가 없어도 있는 불편은 크기와 상관없다. 그 밖의 것은 이 크기 때문에 생긴다.
  const base = evaluate(room, { furniture: layout.furniture.filter(o => o.id !== id) }, c);
  const baseKeys = new Set(base.issues.map(i => i.key));
  const sorted = [...choices].sort((a, b) => a.width - b.width || a.depth - b.depth);

  const trials: SizeTrial[] = sorted.map(choice => {
    const g = resizeAnchored(room, layout, f, choice, c);
    const next: Layout = { furniture: layout.furniture.map(o => (o.id === id ? g : o)) };
    const pr = placementReason(room, next, g);
    if (pr) return { choice, ok: false, verdict: 'collision', note: pr, reason: pr, furniture: g };
    const ev = evaluate(room, next, c);
    const fresh = ev.issues.filter(i => !baseKeys.has(i.key)).sort(heavierFirst);
    // 가장 무거운 판정 중에서는 이 가구가 든 문제를 먼저 말한다.
    const worst = fresh.find(i => i.verdict === fresh[0]?.verdict && i.ids.includes(id)) ?? fresh[0];
    if (worst && (worst.verdict === 'collision' || worst.verdict === 'blocked')) {
      return { choice, ok: false, verdict: worst.verdict, note: worst.message, reason: worst.message, issueKey: worst.key, furniture: g };
    }
    if (worst) {
      return { choice, ok: true, verdict: worst.verdict, note: worst.message, issueKey: worst.key, ...(worst.ask ? { ask: worst.ask } : {}), furniture: g };
    }
    // 가까이에서 함께 열어 보고 통과한 조합이 있으면 그 문장(“의자를 빼도 옷장 문이 열려요”).
    const check = ev.checks.find(k => k.ids.includes(id));
    return { choice, ok: true, verdict: 'ok', note: check?.message ?? OK_NOTE, furniture: g };
  });

  const label = (s: SizeChoice) => sizeChoiceLabel(f, s);
  const sameType = (s: SizeChoice) => f.kind !== 'wardrobe' || (s.doorType ?? 'hinged') === (f.doorType ?? 'hinged');
  const same = trials.filter(t => sameType(t.choice));
  // 조건 없이 쓸 수 있는(새 불편이 없는) 것 중 가장 큰 규격. 폭 순으로 중간에 멈추지 않는다(9-3: 짝 수가 바뀌면 큰 쪽이 나을 수 있다).
  const okSame = same.filter(t => t.verdict === 'ok');
  const best = okSame[okSame.length - 1]?.choice;
  const firstFailAbove = same.find(t => t.verdict !== 'ok' && (!best || t.choice.width * t.choice.depth > best.width * best.depth));

  let sentence: string;
  if (best && firstFailAbove && firstFailAbove.ok) {
    // 더 큰 규격은 놓을 수는 있지만 조건이 붙는다(조건부·여유 부족·확인 필요).
    sentence = `확인한 규격 중 조건 없이 쓸 수 있는 가장 큰 건 ${withJosa(label(best), '이에요/예요')} — ${withJosa(label(firstFailAbove.choice), '은/는')} ${firstFailAbove.note}`;
  } else if (best) {
    sentence = `확인한 규격 중에는 ${withJosa(label(best), '이/가')} 가장 커요`;
    if (firstFailAbove?.reason) sentence += ` — ${withJosa(label(firstFailAbove.choice), '은/는')} ${firstFailAbove.reason}`;
  } else {
    const usable = same.find(t => t.ok);
    const smallest = same[0];
    sentence = usable
      ? `확인한 규격은 모두 조건이 붙어요 — ${withJosa(label(usable.choice), '은/는')} ${usable.note}`
      : smallest?.reason
        ? `확인한 규격은 모두 이 자리에 맞지 않아요 — ${label(smallest.choice)}도 ${smallest.reason}`
        : '확인한 규격은 모두 이 자리에 맞지 않아요';
  }

  const extras: string[] = [];
  if (f.kind === 'wardrobe') {
    const other = trials.filter(t => t.verdict === 'ok' && !sameType(t.choice));
    const bestOther = other[other.length - 1];
    if (bestOther && (!best || bestOther.choice.width > best.width)) {
      const typeWord = (bestOther.choice.doorType ?? 'hinged') === 'sliding' ? '슬라이딩' : '여닫이';
      const w = `${bestOther.choice.width}cm`;
      extras.push(`${typeWord}${typeWord === '슬라이딩' ? '이면' : '면'} ${w}도 확인됐어요`);
    }
  }

  const measure: string[] = [];
  const name = furnitureName(f);
  if (firstFailAbove || !best) {
    const wallWord = f.rotation === 0 || f.rotation === 180 ? '가로' : '세로';
    measure.push(`${name} 자리에서 쓸 수 있는 벽 ${wallWord} 길이`);
    if (firstFailAbove?.issueKey?.startsWith('clearance')) measure.push(`${name} 앞에서 다른 가구까지 거리`);
  }

  return {
    trials, sentence, extras, measure,
    ...(best ? { best } : {}),
    scope: '지금 놓은 자리와 방향에서, 다른 가구는 그대로 두고 시험했어요',
  };
}

/** 제품 후보 비교(기획서 9-3·15): 사용자가 넣은 후보 최대 세 개를 같은 자리에서 시험한다. */
export interface CandidateComparison {
  trials: SizeTrial[];
  /** “시험한 두 후보 중 조건 없이 쓸 수 있는 건 여닫이 100cm예요” */
  sentence: string;
  /** 시험 범위. 시험하지 않은 규격·반입·조립 여유는 말하지 않는다. */
  scope: string;
}

const COUNT_WORD = ['', '한', '두', '세'];

export function compareCandidates(room: Room, layout: Layout, id: string, candidates: ProductCandidate[], c: Criteria = DEFAULT_CRITERIA): CandidateComparison {
  const f = layout.furniture.find(o => o.id === id);
  if (!f) throw new Error(`가구가 없어요: ${id}`);
  const list = candidates.slice(0, 3);
  const choices: SizeChoice[] = list.map(p => ({
    width: p.width, depth: p.depth, label: p.label,
    ...(f.kind === 'wardrobe' ? { doorType: p.doorType ?? 'hinged' } : {}),
    ...(f.kind === 'wardrobe' && (p.doorType ?? 'hinged') === 'hinged' && p.leaves ? { leaves: p.leaves } : {}),
  }));
  const g = trySizes(room, layout, id, choices, c);
  // 넣은 순서대로 보여 준다. 조건 없이 통과한 문장에는 ‘입력한 치수에서는’을 붙인다.
  const trials = choices.map(ch => g.trials.find(t => t.choice === ch)!).map(t =>
    t.verdict !== 'ok' ? t
      : { ...t, note: t.note === OK_NOTE ? '입력한 치수로는 이 자리에서 쓸 수 있어요' : `입력한 치수에서는 ${t.note}` });
  const n = trials.length;
  const clean = trials.filter(t => t.verdict === 'ok').map(t => t.choice.label ?? `${t.choice.width}cm`);
  const unsure = trials.filter(t => t.verdict === 'uncertain').length;
  const head = n === 1 ? '시험한 후보는' : `시험한 ${COUNT_WORD[n]} 후보 중`;
  let sentence: string;
  if (!n) sentence = '비교할 후보를 넣어 주세요';
  else if (clean.length === n && n > 1) sentence = `시험한 ${COUNT_WORD[n]} 후보 모두 이 자리에서 조건 없이 쓸 수 있어요`;
  else if (clean.length) sentence = n === 1 ? `${head} 이 자리에서 조건 없이 쓸 수 있어요` : `${head} 조건 없이 쓸 수 있는 건 ${withJosa(clean.join('·'), '이에요/예요')}`;
  else if (unsure) sentence = `${head} 조건 없이 쓸 수 있다고 아직 말할 수 없어요. 한 곳만 재 주면 정할 수 있어요`;
  else {
    const placeable = trials.some(t => t.ok);
    sentence = n === 1
      ? `${head} ${placeable ? '조건이 붙어요' : '이 자리에 맞지 않아요'}`
      : placeable ? `${head} 조건 없이 쓸 수 있는 건 없어요` : `시험한 ${COUNT_WORD[n]} 후보 모두 이 자리에 맞지 않아요`;
  }
  return { trials, sentence, scope: '지금 놓은 자리와 방향에서 다른 가구는 그대로 두고, 입력한 바깥 치수와 문 구성으로만 시험했어요. 반입·조립 여유는 보지 않았어요' };
}
