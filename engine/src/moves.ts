import { DEFAULT_CRITERIA, type Criteria } from './criteria.js';
import { checkPlacement, evaluate } from './evaluate.js';
import { backContact, footprint, furnitureName } from './furniture.js';
import { withJosa } from './korean.js';
import type { Evaluation, Furniture, Issue, Layout, Room, Verdict } from './types.js';

/**
 * 최소 이동 해결책(기획서 9-1). 방을 다시 짜기 전에, 문제에 나온 가구 하나를 벽을 따라 조금 밀어 본다.
 * 한 번에 한 가구만, 고른 벽·방향은 그대로 두고 옮긴다. 회전·두 가구 동시 이동·운반 과정은 보지 않는다.
 */

export type MoveDirection = 'left' | 'right' | 'up' | 'down';

const DIR_WORD: Record<MoveDirection, string> = { left: '왼쪽', right: '오른쪽', up: '위쪽', down: '아래쪽' };

export interface MoveCandidate {
  id: string;
  direction: MoveDirection;
  /** 옮긴 거리(cm). */
  distance: number;
  dx: number;
  dy: number;
  /** 카드 문장. 예: “책상을 오른쪽으로 18cm”. */
  label: string;
  /** 적용했을 때의 배치(저장본은 바뀌지 않는다). */
  layout: Layout;
  evaluation: Evaluation;
  /** 함께 풀리는 문제 key. 고른 문제가 맨 앞. */
  resolved: string[];
  /** 새로 생기는 불편(확인 필요 포함). */
  added: Issue[];
  /** 원래 붙어 있던 벽을 지켰는지. */
  keepsWall: boolean;
}

export interface MoveTrial {
  id: string;
  /** 출발점(원래 자리). */
  origin: { x: number; y: number };
  axes: ('x' | 'y')[];
  /** 간격·범위(cm). 경계 앞뒤는 fine 간격으로 더 본다. */
  step: number;
  fine: number;
  range: number;
  /** 실제로 판정한 후보 수. */
  checks: number;
}

export interface MoveSearch {
  issueKey: string;
  candidates: MoveCandidate[];
  /** 제품을 바꿀 수 있을 때만: 여닫이 옷장을 슬라이딩으로 바꾸면 풀리는지. */
  swaps: { id: string; label: string; layout: Layout; added: Issue[] }[];
  tried: MoveTrial[];
  /** 후보가 없을 때 쓰는 문장. 해 보지 않은 것을 한 것처럼 말하지 않는다. */
  message?: string;
}

export interface MoveOptions {
  /** 한 방향 최대 거리(cm). 기본 60. */
  range?: number;
  /** 기본 간격 2cm, 경계 앞뒤 1cm. */
  step?: number;
  fine?: number;
  /** 제품 교체(슬라이딩 문) 안도 따로 본다. */
  allowSwap?: boolean;
  /** 카드 최대 개수. */
  max?: number;
}

const HEAVY: Verdict[] = ['collision', 'blocked'];

interface Tested {
  ok: boolean;
  cand?: MoveCandidate;
}

function directionOf(axis: 'x' | 'y', d: number): MoveDirection {
  return axis === 'x' ? (d > 0 ? 'right' : 'left') : d > 0 ? 'down' : 'up';
}

/** 순위: 새 불편 수, 새 확인 필요 수, 함께 풀린 문제 수(많을수록), 벽 유지, 거리. */
function rank(a: MoveCandidate, b: MoveCandidate): number {
  const firm = (m: MoveCandidate) => m.added.filter(i => i.verdict !== 'uncertain').length;
  const unsure = (m: MoveCandidate) => m.added.filter(i => i.verdict === 'uncertain').length;
  return firm(a) - firm(b) || unsure(a) - unsure(b) || b.resolved.length - a.resolved.length
    || Number(b.keepsWall) - Number(a.keepsWall) || a.distance - b.distance;
}

export function minimalMoves(room: Room, layout: Layout, issueKey: string, c: Criteria = DEFAULT_CRITERIA, opts: MoveOptions = {}): MoveSearch {
  const range = opts.range ?? 60, step = opts.step ?? 2, fine = opts.fine ?? 1;
  const base = evaluate(room, layout, c);
  const target = base.issues.find(i => i.key === issueKey);
  const out: MoveSearch = { issueKey, candidates: [], swaps: [], tried: [] };
  if (!target) return out;
  const before = new Set(base.issues.map(i => i.key));
  const movable = layout.furniture.filter(f => target.ids.includes(f.id) && !f.locked);
  if (!movable.length) {
    out.message = '이 문제에 나온 가구가 모두 잠겨 있어요. 잠금을 풀면 옮겨 볼 수 있어요';
    return out;
  }

  const test = (f: Furniture, axis: 'x' | 'y', d: number, keepsWall: boolean): Tested => {
    const moved: Furniture = { ...f, [axis]: f[axis] + d };
    const next: Layout = { furniture: layout.furniture.map(o => (o.id === f.id ? moved : o)) };
    if (!checkPlacement(room, next, moved).ok) return { ok: false };
    const ev = evaluate(room, next, c);
    const keys = new Set(ev.issues.map(i => i.key));
    if (keys.has(issueKey)) return { ok: false };
    const added = ev.issues.filter(i => !before.has(i.key));
    // 새 물리 충돌·새 필수 동작 불가는 먼저 버린다.
    if (added.some(i => HEAVY.includes(i.verdict))) return { ok: false };
    const resolved = [issueKey, ...base.issues.filter(i => i.key !== issueKey && !keys.has(i.key)).map(i => i.key)];
    const direction = directionOf(axis, d);
    const distance = Math.abs(d);
    return {
      ok: true,
      cand: {
        id: f.id, direction, distance, dx: axis === 'x' ? d : 0, dy: axis === 'y' ? d : 0,
        label: `${withJosa(furnitureName(f), '을/를')} ${DIR_WORD[direction]}으로 ${distance}cm`,
        layout: next, evaluation: ev, resolved, added, keepsWall,
      },
    };
  };

  const best = new Map<string, MoveCandidate>();
  for (const f of movable) {
    const back = backContact(room, f, c.wallContact);
    // 벽에 붙은 가구는 그 벽을 따라서만, 아니면 상하좌우로 넓힌다.
    const axes: ('x' | 'y')[] = back ? [back.wall === 'top' || back.wall === 'bottom' ? 'x' : 'y'] : ['x', 'y'];
    const trial: MoveTrial = { id: f.id, origin: { x: f.x, y: f.y }, axes, step, fine, range, checks: 0 };
    for (const axis of axes) {
      for (const sign of [1, -1]) {
        let prevOk = false;
        let prevD = 0;
        for (let d = step; d <= range + 1e-9; d += step) {
          trial.checks++;
          const t = test(f, axis, sign * d, true);
          if (t.ok && !prevOk) {
            // 경계 앞뒤는 1cm 단위로 더 본다.
            for (let e = prevD + fine; e < d - 1e-9; e += fine) {
              trial.checks++;
              const u = test(f, axis, sign * e, true);
              if (u.ok) { keep(u.cand!); break; }
            }
          }
          if (t.ok) keep(t.cand!);
          prevOk = t.ok;
          prevD = d;
        }
      }
    }
    out.tried.push(trial);
  }

  function keep(m: MoveCandidate): void {
    const k = `${m.id}:${m.direction}`;
    const prev = best.get(k);
    if (!prev || rank(m, prev) < 0) best.set(k, m);
  }

  out.candidates = [...best.values()].sort(rank).slice(0, opts.max ?? 3);

  if (opts.allowSwap) {
    for (const f of movable) {
      if (f.kind !== 'wardrobe' || (f.doorType ?? 'hinged') !== 'hinged') continue;
      const swapped: Furniture = { ...f, doorType: 'sliding' };
      const next: Layout = { furniture: layout.furniture.map(o => (o.id === f.id ? swapped : o)) };
      const ev = evaluate(room, next, c);
      if (ev.issues.some(i => i.key === issueKey)) continue;
      const added = ev.issues.filter(i => !before.has(i.key));
      if (added.some(i => HEAVY.includes(i.verdict))) continue;
      out.swaps.push({ id: f.id, label: `${withJosa(furnitureName(f), '을/를')} 슬라이딩 문으로 바꾸면 풀려요`, layout: next, added });
    }
  }

  if (!out.candidates.length) {
    const names = movable.map(f => furnitureName(f));
    const who = names.length === 1 ? `${names[0]}만` : `${names.map((n, i) => (i < names.length - 1 ? withJosa(n, '과/와') : n)).join(' ')}을 하나씩`;
    const how = out.tried.every(t => t.axes.length === 1) ? '양옆으로' : '상하좌우로';
    out.message = `${who} ${how} ${range}cm까지 옮겨 봤지만 찾지 못했어요`;
  }
  return out;
}

/** 원래 자리(점선)와 옮긴 자리. 카드를 눌렀을 때 그린다. */
export function moveGhost(layout: Layout, m: MoveCandidate): { id: string; from: ReturnType<typeof footprint>; to: ReturnType<typeof footprint> } | null {
  const f = layout.furniture.find(o => o.id === m.id);
  const g = m.layout.furniture.find(o => o.id === m.id);
  return f && g ? { id: m.id, from: footprint(f), to: footprint(g) } : null;
}
