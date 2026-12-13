import type { MoveCandidate, MoveSearch } from '@noahbom/engine';

interface Props {
  /** 고른 문제 문장. */
  title: string;
  res: MoveSearch | null;
  picked: MoveCandidate | null;
  onPick: (m: MoveCandidate | null) => void;
  onApply: (m: MoveCandidate) => void;
  onApplySwap: (layout: MoveSearch['swaps'][number]) => void;
  onClose: () => void;
}

function sub(m: MoveCandidate): string {
  const parts: string[] = [];
  const more = m.resolved.length - 1;
  if (more > 0) parts.push(`다른 불편 ${more}곳도 풀려요`);
  const firm = m.added.filter(i => i.verdict !== 'uncertain').length;
  const unsure = m.added.length - firm;
  if (firm) parts.push(`새로 주의할 곳 ${firm}곳`);
  if (unsure) parts.push(`새로 확인할 곳 ${unsure}곳`);
  if (!m.keepsWall) parts.push('벽에서 떨어져요');
  return parts.length ? parts.join(' · ') : '새로 생기는 불편이 없어요';
}

/** ‘둘 다 쓰고 싶어요’(기획서 9-1): 가구 하나를 조금 옮기는 안. 누르면 미리보기, 적용은 되돌릴 수 있는 한 번의 편집. */
export function MovesPanel({ title, res, picked, onPick, onApply, onApplySwap, onClose }: Props) {
  return (
    <div className="group card moves-panel" aria-live="polite">
      <div className="item-head">
        <span className="label">조금 옮겨 보기</span>
        <button className="link" type="button" onClick={onClose}>닫기</button>
      </div>
      <p className="help">‘{title}’를 풀려고 가구 하나만 벽을 따라 옮겨 봤어요.</p>
      {!res && <p className="help">옮겨 보는 중…</p>}
      {res && res.candidates.length > 0 && (
        <div className="moves" style={{ margin: 0 }}>
          {res.candidates.map(m => {
            const on = picked?.id === m.id && picked.direction === m.direction && picked.distance === m.distance;
            return (
              <button key={`${m.id}:${m.direction}`} type="button" className="move-card" aria-pressed={on} onClick={() => onPick(on ? null : m)}>
                <b>{m.label}</b>
                <small>{sub(m)}</small>
              </button>
            );
          })}
          {picked && (
            <div className="move-actions">
              <button className="btn primary" type="button" onClick={() => onApply(picked)}>이렇게 옮기기</button>
              <button className="btn" type="button" onClick={() => onPick(null)}>미리보기 끄기</button>
            </div>
          )}
        </div>
      )}
      {res && res.candidates.length === 0 && res.message && <p className="notice info">{res.message}</p>}
      {res && res.swaps.length > 0 && (
        <div className="moves" style={{ margin: 0 }}>
          {res.swaps.map(s => (
            <button key={s.id} type="button" className="move-card" onClick={() => onApplySwap(s)}>
              <b>{s.label}</b>
              <small>새로 살 가구라 제품을 바꾸는 안도 봤어요{s.added.length ? ` · 새로 확인할 곳 ${s.added.length}곳` : ''}</small>
            </button>
          ))}
        </div>
      )}
      {res && res.tried.length > 0 && (
        <p className="note help">
          {res.tried.map(t => `${t.axes.length === 1 ? '벽을 따라' : '상하좌우로'} ±${t.range}cm, ${t.step}cm 간격(경계 앞뒤 ${t.fine}cm)`).filter((v, i, a) => a.indexOf(v) === i).join(' · ')}
          {' '}· 시험 {res.tried.reduce((s, t) => s + t.checks, 0)}번
        </p>
      )}
    </div>
  );
}
