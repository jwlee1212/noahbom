import { useMemo } from 'react';
import { trySizes, type Furniture, type Layout, type Room, type SizeChoice, type SizeTrial } from '@noahbom/engine';
import { PRESETS } from '../presets';

/** 구매 규격 안내(기획서 6-7). 새로 살 가구(내 가구 아님)에만 보여 준다. */
export function SizeGuide({ room, layout, f, onApply, onMeasure }: {
  room: Room;
  layout: Layout;
  f: Furniture;
  onApply: (trial: SizeTrial) => void;
  onMeasure?: () => void;
}) {
  const choices: SizeChoice[] = useMemo(() => PRESETS[f.kind].map(p => ({
    width: p.width, depth: p.depth, label: p.label, ...(p.doorType ? { doorType: p.doorType } : {}),
  })), [f.kind]);
  const guide = useMemo(() => trySizes(room, layout, f.id, choices), [room, layout, f.id, choices]);
  const current = (t: SizeTrial) => t.choice.width === f.width && t.choice.depth === f.depth
    && (f.kind !== 'wardrobe' || (t.choice.doorType ?? 'hinged') === (f.doorType ?? 'hinged'));

  return (
    <div className="size-guide">
      <span className="label">살 규격 고르기</span>
      <p className="size-sentence">{guide.sentence}</p>
      {guide.extras.map(x => <p key={x} className="help good-text">{x}</p>)}
      <div className="chips">
        {guide.trials.map(t => (
          <button key={t.choice.label} type="button" className={`chip-btn trial ${t.ok ? 'ok' : 'no'}`} aria-pressed={current(t)}
            disabled={!t.ok} title={t.ok ? '이 규격으로 바꿔 놓기' : t.reason} onClick={() => onApply(t)}>
            {t.ok ? '✓' : '✕'} {t.choice.label}
          </button>
        ))}
      </div>
      <p className="help">{guide.scope}. 누르면 그 크기로 바꿔 놓아요.</p>
      {guide.measure.length > 0 && (
        <div className="measure-ask">
          <span>이 치수를 재 보세요: {guide.measure.join(' · ')}</span>
          {onMeasure && <button className="link" type="button" onClick={onMeasure}>재는 위치 보기</button>}
        </div>
      )}
    </div>
  );
}
