import { useEffect, useRef, useState } from 'react';
import { PRIORITY_LABEL, type Layout, type Priority, type RecommendResult, type Room } from '@noahbom/engine';
import { track } from '../lib/events';
import { runRecommend } from '../lib/recommendClient';
import { Modal } from './Modal';
import { OptionsView, Progress } from './OptionsView';

/**
 * 다른 배치 추천(기획서 6-5). 잠금 푼 가구만 지금 크기 그대로 다시 놓아 본다. 잠근 가구는 움직이지 않는다.
 */
export function AlternativesDialog({ room, working, onApply, onClose }: {
  room: Room;
  working: Layout;
  onApply: (layout: Layout) => void;
  onClose: () => void;
}) {
  const movable = working.furniture.filter(f => !f.locked);
  const [priority, setPriority] = useState<Priority>('passage');
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<RecommendResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelRef.current?.(), []);

  const run = () => {
    setResult(null); setError(null); setProgress(0);
    const job = runRecommend({
      room,
      fixed: working.furniture.filter(f => f.locked),
      items: movable.map(f => ({
        id: f.id, kind: f.kind, tone: f.tone, height: f.height, owned: true, ...(f.name ? { name: f.name } : {}),
        sizes: [{ width: f.width, depth: f.depth, ...(f.doorType ? { doorType: f.doorType } : {}) }],
      })),
      priority,
      avoid: working,
    }, setProgress);
    cancelRef.current = job.cancel;
    const t0 = performance.now();
    job.promise.then(res => {
      setProgress(null);
      setResult(res);
      track('alternatives', { ms: Math.round(performance.now() - t0), options: res.options.length, movable: movable.length });
    }, e => { setProgress(null); setError(String(e?.message ?? e)); });
  };

  // 원래 자리를 그대로 지킨 채 다시 놓은 안이므로, 잠근 가구의 다른 속성(이름·잠금 등)은 지금 것을 쓴다.
  const merge = (layout: Layout): Layout => ({
    furniture: working.furniture.map(f => {
      const g = layout.furniture.find(o => o.id === f.id);
      return g ? { ...f, x: g.x, y: g.y, rotation: g.rotation } : f;
    }),
  });

  return (
    <Modal title="다른 배치 추천" onClose={onClose} wide>
      {movable.length === 0 ? (
        <p className="notice info">옮겨도 되는 가구의 잠금을 풀어 주세요.</p>
      ) : (
        <>
          <p className="help">잠그지 않은 가구 {movable.length}개를 옮겨 볼게요. 마음에 들지 않으면 되돌릴 수 있어요.</p>
          <div className="row recommend-actions">
            <span className="label">가장 중요한 것</span>
            <div className="seg small" role="group" aria-label="가장 중요한 것">
              {(Object.keys(PRIORITY_LABEL) as Priority[]).map(p => (
                <button key={p} type="button" aria-pressed={priority === p} onClick={() => setPriority(p)}>{PRIORITY_LABEL[p]}</button>
              ))}
            </div>
            <button className="btn primary" type="button" onClick={run} disabled={progress !== null}>{result ? '다시 찾기' : '배치 찾기'}</button>
          </div>
          {progress !== null && <Progress value={progress} onCancel={() => { cancelRef.current?.(); setProgress(null); }} />}
          {error && <p className="notice error">계산하다 문제가 생겼어요. 다시 해 주세요.</p>}
          {result?.failure && <p className="notice info">{result.failure}</p>}
          {result && result.options.length > 0 && (
            <OptionsView room={room} result={result} ghosts={working} chooseLabel="이 안으로 바꾸기"
              onChoose={(layout, i) => { track('alternative_pick', { option: i }); onApply(merge(layout)); }} />
          )}
        </>
      )}
    </Modal>
  );
}
