import type { Issue, Verdict } from '@noahbom/engine';

/**
 * 여섯 판정(기획서 8-1)을 화면에 그리는 약속. 색만으로 가르지 않도록 판정마다 모양이 다른 표시를 쓴다.
 * 충돌 ×(빨강) · 필수 동작 불가 잠금(진홍) · 조건부 ⇄(주황) · 여유 부족 !(노랑) · 정상 ✓(초록) · 확인 필요 ?(파랑)
 */
export type Mark = Verdict | 'ok';

export const VERDICT_ORDER: Verdict[] = ['collision', 'blocked', 'conditional', 'tight', 'uncertain'];

export const VERDICT_LABEL: Record<Mark, string> = {
  collision: '충돌',
  blocked: '쓸 수 없어요',
  conditional: '조건부',
  tight: '여유 부족',
  uncertain: '확인 필요',
  ok: '괜찮아요',
};

/** 앞일수록 무겁다. */
export function heavier(a: Verdict, b: Verdict): Verdict {
  return VERDICT_ORDER.indexOf(a) <= VERDICT_ORDER.indexOf(b) ? a : b;
}

/** id마다 가장 무거운 판정. */
export function worstById(issues: Issue[]): Map<string, Verdict> {
  const m = new Map<string, Verdict>();
  for (const i of issues) for (const id of i.ids) {
    const cur = m.get(id);
    m.set(id, cur ? heavier(cur, i.verdict) : i.verdict);
  }
  return m;
}

/** 동작 id마다 가장 무거운 판정(동작 공간 칠하기). */
export function worstByAction(issues: Issue[]): Map<string, Verdict> {
  const m = new Map<string, Verdict>();
  for (const i of issues) for (const a of i.actions ?? []) {
    const cur = m.get(a);
    m.set(a, cur ? heavier(cur, i.verdict) : i.verdict);
  }
  return m;
}

export function countByVerdict(issues: Issue[]): Record<Verdict, number> {
  const out: Record<Verdict, number> = { collision: 0, blocked: 0, conditional: 0, tight: 0, uncertain: 0 };
  for (const i of issues) out[i.verdict]++;
  return out;
}

/** 무거운 순서로 정렬(같은 판정은 원래 순서). */
export function sortIssues(issues: Issue[]): Issue[] {
  return issues.map((i, k) => ({ i, k }))
    .sort((a, b) => VERDICT_ORDER.indexOf(a.i.verdict) - VERDICT_ORDER.indexOf(b.i.verdict) || a.k - b.k)
    .map(x => x.i);
}

/** 판정 표시 모양(지름 16, 가운데 0,0). SVG 안에서 쓴다. */
export function MarkGlyph({ mark, r = 8 }: { mark: Mark; r?: number }) {
  const s = r / 8;
  return (
    <g className={`mark mark-${mark}`}>
      <circle r={r} className="mark-bg" />
      <g transform={`scale(${s})`} className="mark-fg">
        {mark === 'collision' && <path d="M-3 -3L3 3M3 -3L-3 3" />}
        {mark === 'blocked' && (
          <g>
            <rect x="-3.6" y="-0.6" width="7.2" height="5" rx="1" className="fill" />
            <path d="M-2 -0.6V-2.2a2 2 0 0 1 4 0V-0.6" />
          </g>
        )}
        {mark === 'conditional' && <path d="M-4 -1.6H3M1 -3.6L3 -1.6L1 0.4M4 1.6H-3M-1 -0.4L-3 1.6L-1 3.6" />}
        {mark === 'tight' && <g><path d="M0 -4V1" /><circle cy="3.4" r="0.9" className="fill" /></g>}
        {mark === 'ok' && <path d="M-3.4 0.2L-1 2.6L3.6 -2.4" />}
        {mark === 'uncertain' && <g><path d="M-2.4 -1.8a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.5v.3" /><circle cy="3.8" r="0.9" className="fill" /></g>}
      </g>
    </g>
  );
}

/** 목록·문장 옆 표시(HTML). */
export function MarkIcon({ mark, size = 18 }: { mark: Mark; size?: number }) {
  return (
    <svg className="mark-icon" width={size} height={size} viewBox="-9 -9 18 18" aria-hidden>
      <MarkGlyph mark={mark} />
    </svg>
  );
}
