import { useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import {
  compareCandidates, trySizes, type Furniture, type Layout, type ProductCandidate, type Room, type SizeChoice, type SizeTrial,
} from '@noahbom/engine';
import { PRESETS } from '../presets';
import { MarkIcon, VERDICT_LABEL } from '../verdict';
import { NumberField } from './NumberField';

const MAX_CANDIDATES = 3;

/** 새 후보의 기본값: 지금 놓은 크기에서 시작한다. */
function blank(f: Furniture, n: number): ProductCandidate {
  return {
    label: `후보 ${n}`, width: f.width, depth: f.depth,
    ...(f.kind === 'wardrobe' ? { doorType: f.doorType ?? 'hinged' } : {}),
  };
}

/**
 * 구매 규격 안내(기획서 6-7·9-3). 새로 살 가구(내 가구 아님)에만 보여 준다.
 * 위: 시판 규격을 같은 자리에서 한 단계씩. 아래: 사용자가 넣은 제품 후보 최대 세 개를 같은 자리에서 비교.
 */
export function SizeGuide({ room, layout, f, criteria, onApply, onMeasure, onCandidates, onWhere }: {
  room: Room;
  layout: Layout;
  f: Furniture;
  criteria?: Parameters<typeof trySizes>[4];
  onApply: (trial: SizeTrial) => void;
  /** 재 볼 곳을 연다(확인 필요 이슈 key가 있으면 그 이슈). */
  onMeasure?: (trial?: SizeTrial) => void;
  /** 후보 목록을 바꾼다(가구에 저장, 되돌리기 가능). */
  onCandidates?: (list: ProductCandidate[]) => void;
  /** 조건부 후보를 놓고 어디가 닿는지 보여 준다. */
  onWhere?: (trial: SizeTrial) => void;
}) {
  const choices: SizeChoice[] = useMemo(() => PRESETS[f.kind].map(p => ({
    width: p.width, depth: p.depth, label: p.label, ...(p.doorType ? { doorType: p.doorType } : {}),
  })), [f.kind]);
  const guide = useMemo(() => trySizes(room, layout, f.id, choices, criteria), [room, layout, f.id, choices, criteria]);
  const current = (t: SizeTrial) => t.choice.width === f.width && t.choice.depth === f.depth
    && (f.kind !== 'wardrobe' || (t.choice.doorType ?? 'hinged') === (f.doorType ?? 'hinged'))
    && (f.kind !== 'wardrobe' || (t.choice.leaves ?? 0) === (f.leaves ?? 0));
  const cands = f.candidates ?? [];
  const compare = useMemo(() => (cands.length ? compareCandidates(room, layout, f.id, cands, criteria) : null), [room, layout, f.id, cands, criteria]);
  const [editing, setEditing] = useState<number | null>(null);

  const setCand = (i: number, patch: Partial<ProductCandidate>) => {
    const next = cands.map((c, j) => (j === i ? { ...c, ...patch } : c));
    // 슬라이딩에는 문짝 수가 없다.
    if (next[i]?.doorType === 'sliding') delete next[i]!.leaves;
    onCandidates?.(next);
  };

  return (
    <div className="size-guide">
      <span className="label">살 규격 고르기</span>
      <p className="size-sentence">{guide.sentence}</p>
      {guide.extras.map(x => <p key={x} className="help good-text">{x}</p>)}
      <div className="chips">
        {guide.trials.map(t => (
          <button key={t.choice.label} type="button" className={`chip-btn trial v-${t.verdict} ${t.ok ? 'ok' : 'no'}`} aria-pressed={current(t)}
            disabled={!t.ok} title={t.note} onClick={() => onApply(t)}>
            <MarkIcon mark={t.verdict} size={14} /> {t.choice.label}
          </button>
        ))}
      </div>
      <p className="help">{guide.scope}. 누르면 그 크기로 바꿔 놓아요.</p>
      {guide.measure.length > 0 && (
        <div className="measure-ask">
          <span>이 치수를 재 보세요: {guide.measure.join(' · ')}</span>
          {onMeasure && <button className="link" type="button" onClick={() => onMeasure()}>재는 위치 보기</button>}
        </div>
      )}

      {onCandidates && (
        <div className="cands">
          <div className="cands-head">
            <span className="label">살 제품 비교 <small className="muted">상세 페이지의 바깥 치수</small></span>
            {cands.length < MAX_CANDIDATES && (
              <button className="btn small" type="button" onClick={() => { onCandidates([...cands, blank(f, cands.length + 1)]); setEditing(cands.length); }}>
                <Plus size={14} /> 후보 넣기
              </button>
            )}
          </div>
          {!cands.length && <p className="help">장바구니에 담은 제품의 바깥 폭·깊이{f.kind === 'wardrobe' ? '와 문 구성' : ''}을 넣으면 이 자리에서 최대 세 개까지 함께 비교해요.</p>}
          {compare && (
            <>
              <p className="size-sentence">{compare.sentence}</p>
              <ol className="cand-list">
                {compare.trials.map((t, i) => {
                  const c = cands[i]!;
                  const open = editing === i;
                  return (
                    <li key={i} className={`cand v-${t.verdict}`}>
                      <div className="cand-row">
                        <MarkIcon mark={t.verdict} />
                        <span className="cand-main">
                          <b>{c.label}</b>
                          <small className="muted"> {c.width}×{c.depth}cm{f.kind === 'wardrobe' ? ` · ${(c.doorType ?? 'hinged') === 'sliding' ? '슬라이딩' : `여닫이${c.leaves ? ` ${c.leaves}짝` : ''}`}` : ''}</small>
                          <span className="cand-verdict">{VERDICT_LABEL[t.verdict]}</span>
                          <span className="cand-note">{t.note}</span>
                        </span>
                        <button className="btn icon ghost" type="button" aria-label={`${c.label} 지우기`} onClick={() => { onCandidates(cands.filter((_, j) => j !== i)); setEditing(null); }}><X size={15} /></button>
                      </div>
                      <div className="cand-links">
                        {t.ok && <button className="link" type="button" aria-pressed={current(t)} onClick={() => onApply(t)}>{current(t) ? '지금 놓인 후보' : '이 후보로 놓기'}</button>}
                        {t.verdict === 'conditional' && onWhere && <button className="link" type="button" onClick={() => onWhere(t)}>어디가 닿나요?</button>}
                        {t.verdict === 'uncertain' && onMeasure && <button className="link" type="button" onClick={() => onMeasure(t)}>재는 곳 보기</button>}
                        <button className="link" type="button" onClick={() => setEditing(open ? null : i)}>{open ? '접기' : '치수 고치기'}</button>
                      </div>
                      {open && (
                        <div className="cand-edit">
                          <label className="text-field">
                            <span>이름</span>
                            <input key={c.label} defaultValue={c.label} maxLength={20}
                              onBlur={e => { const v = e.currentTarget.value.trim() || `후보 ${i + 1}`; if (v !== c.label) setCand(i, { label: v }); }}
                              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                          </label>
                          <div className="row">
                            <NumberField label="바깥 폭" value={c.width} min={30} max={400} onChange={v => setCand(i, { width: v })} />
                            <NumberField label="깊이" value={c.depth} min={20} max={250} onChange={v => setCand(i, { depth: v })} />
                          </div>
                          {f.kind === 'wardrobe' && (
                            <div className="row">
                              <div className="seg small" role="group" aria-label="문 종류">
                                <button type="button" aria-pressed={(c.doorType ?? 'hinged') === 'hinged'} onClick={() => setCand(i, { doorType: 'hinged' })}>여닫이</button>
                                <button type="button" aria-pressed={c.doorType === 'sliding'} onClick={() => setCand(i, { doorType: 'sliding' })}>슬라이딩</button>
                              </div>
                              {(c.doorType ?? 'hinged') === 'hinged' && (
                                <div className="seg small" role="group" aria-label="문짝 수">
                                  {[0, 1, 2, 3, 4].map(n => (
                                    <button key={n} type="button" aria-pressed={(c.leaves ?? 0) === n}
                                      onClick={() => { const { leaves: _l, ...rest } = c; onCandidates(cands.map((x, j) => (j === i ? (n ? { ...rest, leaves: n } : rest) : x))); }}>
                                      {n ? `${n}짝` : '모름'}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
              <p className="help">{compare.scope}.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
