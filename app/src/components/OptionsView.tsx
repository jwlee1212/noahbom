import { useState } from 'react';
import type { Layout, RecommendResult, Room } from '@noahbom/engine';
import { PlanSvg } from './PlanSvg';
import { useTabSlide } from './useTabSlide';

/** 추천 두 안을 나란히 보여 주고 고르게 한다. */
export function OptionsView({ room, result, ghosts, onChoose, chooseLabel }: {
  room: Room;
  result: RecommendResult;
  ghosts?: Layout;
  onChoose: (layout: Layout, index: number) => void;
  chooseLabel: string;
}) {
  const [choice, setChoice] = useState(0);
  const visible = result.options[choice] ? choice : 0;
  const tabs = useTabSlide<HTMLDivElement>(String(visible));
  return (
    <div className="options">
      {result.options.length > 1 && <div ref={tabs} className="phone seg option-tabs tab-slide" role="group" aria-label="추천 배치 전환">
        {result.options.map((_, i) => <button type="button" key={i} aria-pressed={visible === i} onClick={() => setChoice(i)}>
          {i === 0 ? 'A안' : 'B안'}
        </button>)}
      </div>}
      <div className="option-grid">
        {result.options.map((o, i) => (
          <article key={i} className="option-card journey-enter" data-selected={i === visible}>
            <header className="option-head">
              <b className="option-name">{i === 0 ? 'A안' : 'B안'}</b>
              {i === 0 && <span className="chip small">선택한 기준에 가장 맞아요</span>}
            </header>
            <PlanSvg room={room} layout={o.layout} ghosts={ghosts} label={`${i === 0 ? 'A안' : 'B안'} 평면도`} />
            <ul className="option-lines">
              {o.highlights.map(h => <li key={h}>{h}</li>)}
            </ul>
            <button className="btn primary" type="button" onClick={() => onChoose(o.layout, i)}>{chooseLabel}</button>
          </article>
        ))}
      </div>
      {result.reasons.length > 0 && (
        <div className="reasons">
          <span className="label">두 안은 이렇게 달라요</span>
          <ul>
            {result.reasons.map(r => <li key={r.text}><span className={`tag ${r.option === 0 ? 'a' : 'b'}`}>{r.option === 0 ? 'A' : 'B'}</span>{r.text}</li>)}
          </ul>
        </div>
      )}
      {result.options.length === 1 && <p className="help">이 방에서는 서로 다른 안을 하나만 찾았어요.</p>}
      {!result.complete && <p className="help">시간 안에 모든 조합을 다 보지는 못했어요. 찾은 것 중 좋은 안을 보여 드려요.</p>}
    </div>
  );
}

export function Progress({ value, onCancel, text = '배치를 찾는 중이에요' }: { value: number; onCancel: () => void; text?: string }) {
  return (
    <div className="progress-box">
      <p>{text}… <span aria-hidden="true">{Math.round(value * 100)}%</span></p>
      <div className="progress" role="progressbar" aria-label={text} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
        <div style={{ width: `${Math.max(0, Math.min(100, value * 100))}%` }} />
      </div>
      <button className="btn small" type="button" onClick={onCancel}>그만 찾기</button>
    </div>
  );
}
