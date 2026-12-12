import { DEFAULT_CRITERIA, type Criteria } from './criteria.js';
import { checkPlacement, evaluate } from './evaluate.js';
import { footprint, furnitureName } from './furniture.js';
import { withJosa } from './korean.js';
import type { SizeChoice } from './recommend.js';
import type { Furniture, Layout, Room } from './types.js';

/**
 * 구매 규격 안내(기획서 6-7): 사용자가 놓은 그 자리·방향에서, 가구가 붙은 모서리 쪽 끝을 고정하고
 * 시판 규격을 한 단계씩 바꿔 본다. 다른 가구는 그대로 둔다.
 * 결과 문장은 시험한 규격·위치·조건 안에서만 말한다.
 */

export interface SizeTrial {
  choice: SizeChoice;
  ok: boolean;
  /** 막힌 이유(처음 깨진 제약, 해요체 문장). */
  reason?: string;
  /** 그 이유가 된 불편 key(실측 안내용). */
  issueKey?: string;
  /** 시험한 가구(자리 포함). */
  furniture: Furniture;
}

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
  if (f.kind === 'wardrobe') out.doorType = s.doorType ?? f.doorType ?? 'hinged';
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
    const score = issues.filter(i => i.severity === 'conflict').length * 100 + issues.filter(i => i.severity === 'warning').length;
    if (!best || score < best.score) best = { f: g, score };
  }
  return best?.f ?? null;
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
  const base = evaluate(room, layout, c);
  const baseKeys = new Set(base.issues.map(i => i.key));
  const sorted = [...choices].sort((a, b) => a.width - b.width || a.depth - b.depth);

  const trials: SizeTrial[] = sorted.map(choice => {
    const g = resizeAnchored(room, layout, f, choice, c);
    const next: Layout = { furniture: layout.furniture.map(o => (o.id === id ? g : o)) };
    const pr = placementReason(room, next, g);
    if (pr) return { choice, ok: false, reason: pr, furniture: g };
    const ev = evaluate(room, next, c);
    const fresh = ev.issues.find(i => i.severity === 'conflict' && !baseKeys.has(i.key) && i.ids.includes(id))
      ?? ev.issues.find(i => i.severity === 'conflict' && !baseKeys.has(i.key));
    if (fresh) return { choice, ok: false, reason: fresh.message, issueKey: fresh.key, furniture: g };
    return { choice, ok: true, furniture: g };
  });

  const label = (s: SizeChoice) => sizeChoiceLabel(f, s);
  const sameType = (s: SizeChoice) => f.kind !== 'wardrobe' || (s.doorType ?? 'hinged') === (f.doorType ?? 'hinged');
  const okSame = trials.filter(t => t.ok && sameType(t.choice));
  const best = okSame[okSame.length - 1]?.choice;
  const firstFailAbove = trials.find(t => !t.ok && sameType(t.choice) && (!best || t.choice.width * t.choice.depth > best.width * best.depth));

  let sentence: string;
  if (best) {
    sentence = `확인한 규격 중에는 ${withJosa(label(best), '이/가')} 가장 커요`;
    if (firstFailAbove?.reason) sentence += ` — ${withJosa(label(firstFailAbove.choice), '은/는')} ${firstFailAbove.reason}`;
  } else {
    const smallest = trials.find(t => sameType(t.choice));
    sentence = smallest?.reason
      ? `확인한 규격은 모두 이 자리에 맞지 않아요 — ${label(smallest.choice)}도 ${smallest.reason}`
      : '확인한 규격은 모두 이 자리에 맞지 않아요';
  }

  const extras: string[] = [];
  if (f.kind === 'wardrobe') {
    const other = trials.filter(t => t.ok && !sameType(t.choice));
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
