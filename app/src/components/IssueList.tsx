import { useState } from 'react';
import type { Check, Issue } from '@noahbom/engine';
import { MarkIcon, VERDICT_LABEL } from '../verdict';

interface Props {
  issues: Issue[];
  checks: Check[];
  /** 문장 앞에 붙일 말(가구 놓기 단계: ‘지금 방에서도 ’). */
  prefix?: string;
  readOnly?: boolean;
  onSelect: (i: Issue) => void;
  /** 확인 필요 → 한 곳 재기. */
  onMeasure?: (i: Issue) => void;
  /** 조건부·필수 동작 불가 → 조금 옮겨 보기(기획서 9-1). */
  onSolve?: (i: Issue) => void;
}

function cm(n: number): string {
  const r = Math.round(n * 10) / 10;
  return `${Number.isInteger(r) ? r : r.toFixed(1)}cm`;
}

/** 불편 목록(기획서 8-1): 판정마다 모양·색·이름이 다르고, ‘자세히’에 근거 수치를 보여 준다. */
export function IssueList({ issues, checks, prefix = '', readOnly, onSelect, onMeasure, onSolve }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const [allChecks, setAllChecks] = useState(false);
  return (
    <>
      <ul className="issues">
        {issues.map(i => {
          const hasDetail = !!i.detail || i.gap !== undefined;
          const solvable = !readOnly && onSolve && (i.verdict === 'conditional' || (i.verdict === 'blocked' && i.type === 'clearance'));
          const measurable = !readOnly && onMeasure && i.verdict === 'uncertain' && (!!i.ask || !!i.measure?.length);
          return (
            <li key={i.key} className={`v-${i.verdict} ${i.severity}`}>
              <button type="button" onClick={() => onSelect(i)}>
                <MarkIcon mark={i.verdict} />
                <span>
                  <span className="v-label">{VERDICT_LABEL[i.verdict]}</span>
                  {prefix}{i.message}
                  {i.verdict === 'uncertain' && i.ask && <small>재 볼 곳: {i.ask.label}</small>}
                </span>
              </button>
              {(hasDetail || solvable || measurable) && (
                <div className="issue-more">
                  {measurable && (
                    <button className="link" type="button" onClick={() => onMeasure!(i)}>
                      {i.ask ? `${i.ask.label} 재기` : '재는 위치 보기'}
                    </button>
                  )}
                  {solvable && (
                    <button className="link" type="button" onClick={() => onSolve!(i)}>
                      {i.verdict === 'conditional' ? '둘 다 쓰고 싶어요' : '쓸 수 있게 옮겨 보기'}
                    </button>
                  )}
                  {hasDetail && (
                    <button className="link" type="button" aria-expanded={open === i.key} onClick={() => setOpen(o => (o === i.key ? null : i.key))}>
                      {open === i.key ? '접기' : '자세히'}
                    </button>
                  )}
                </div>
              )}
              {open === i.key && (
                <div className="issue-detail">
                  {i.detail && <div>{i.detail}</div>}
                  {i.gap !== undefined && (
                    <div>
                      가른 간격 <b>{i.gap < 0 ? `${cm(-i.gap)} 겹침` : cm(i.gap)}</b>
                      {i.gapRange && <> · 값의 오차를 넣으면 <b>{cm(i.gapRange[0])} ~ {cm(i.gapRange[1])}</b></>}
                    </div>
                  )}
                  {i.measure && i.measure.length > 0 && <div>관여한 값: {i.measure.join(' · ')}</div>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {checks.length > 0 && (
        <div className="checks-box">
          <span className="label">확인했어요</span>
          <ul className="checks">
            {(allChecks ? checks : checks.slice(0, 3)).map(c => (
              <li key={c.key}><MarkIcon mark="ok" size={15} /><span>{c.message}</span></li>
            ))}
          </ul>
          {checks.length > 3 && (
            <button className="link" type="button" onClick={() => setAllChecks(v => !v)}>{allChecks ? '접기' : `${checks.length - 3}곳 더 보기`}</button>
          )}
        </div>
      )}
    </>
  );
}
