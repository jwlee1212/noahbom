import { scanBridge } from '../lib/native';
import { useMemo, useRef, useState } from 'react';
import { compareLayouts, type LayoutSession } from '@noahbom/engine';
import { saveBlob } from '../lib/api';
import type { RoomDoc } from '../lib/doc';
import { track } from '../lib/events';
import { compareImage } from '../lib/exportImage';
import { Link } from '../lib/router';
import { Modal } from './Modal';
import { PlanSvg } from './PlanSvg';
import { ShareManager } from './ShareManager';

/** 마무리(기획서 4-5): 비교 이미지 저장, 공유 링크, 들어가 보기. */
export function FinishSheet({ roomId, roomName, local, session, doc, onWalk, onClose, say }: {
  roomId: string;
  roomName: string;
  local: boolean;
  session: LayoutSession;
  doc: RoomDoc;
  onWalk: () => void;
  onClose: () => void;
  say: (t: string) => void;
}) {
  const left = useRef<SVGSVGElement>(null);
  const right = useRef<SVGSVGElement>(null);
  const [busy, setBusy] = useState(false);
  const working = session.working;
  const cmp = useMemo(() => compareLayouts(session.room, session.original, working, session.criteria), [session, working]);
  const emptyStart = session.original.furniture.length === 0;

  const exportPng = async () => {
    if (!left.current || !right.current) return;
    setBusy(true);
    try {
      await document.fonts?.ready;
      const lines = [...cmp.summary];
      if (cmp.resolved.length) lines.push(`해결된 불편 ${cmp.resolved.length}곳: ${cmp.resolved.map(i => i.message).join(', ')}`);
      if (cmp.introduced.length) lines.push(`새로 생긴 불편 ${cmp.introduced.length}곳: ${cmp.introduced.map(i => i.message).join(', ')}`);
      const blob = await compareImage({
        title: roomName,
        left: { label: emptyStart ? '빈방' : '원래 방', svg: left.current },
        right: { label: '바꿔본 방', svg: right.current },
        lines,
        footer: `놓아봄 · ${new Date().toLocaleDateString('ko-KR')} · 입력한 치수로 계산한 결과예요. 빠듯한 곳은 줄자로 다시 재 주세요.`,
      });
      const d = new Date();
      saveBlob(blob, `놓아봄-${roomName.replace(/[\\/:*?"<>|]/g, '')}-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.png`);
      track('export_png');
      say('비교 이미지를 저장했어요');
    } catch {
      say('이미지를 만들지 못했어요. 다시 해 주세요');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="배치 비교와 공유" onClose={onClose} wide focus="dialog">
      <div className="finish">
        <div className="finish-compare">
          <figure>
            <figcaption>{emptyStart ? '빈방' : '원래 방'}</figcaption>
            <PlanSvg ref={left} room={session.room} layout={session.original} showIssues />
          </figure>
          <figure>
            <figcaption>바꿔본 방</figcaption>
            <PlanSvg ref={right} room={session.room} layout={working} ghosts={emptyStart ? undefined : session.original} showIssues />
          </figure>
        </div>
        <ul className="summary-lines">{cmp.summary.map((s, i) => <li key={i}>{s}</li>)}</ul>
        <p className="stat">해결된 불편 <b>{cmp.resolved.length}</b>곳 · 새로 생긴 불편 <b>{cmp.introduced.length}</b>곳</p>
        <div className="row finish-actions">
          <button className="btn primary" type="button" onClick={() => void exportPng()} disabled={busy}>{busy ? '그리는 중…' : '비교 이미지 저장'}</button>
          <button className="btn" type="button" onClick={onWalk}>3D로 둘러보기</button>
        </div>
        <hr />
        <h3>공유 링크</h3>
        {scanBridge ? <p className="help">방은 이 iPhone에만 저장돼요.</p> : local ? (
          <p className="help">공유 링크는 로그인해야 만들 수 있어요. <Link to="/signup">가입하기</Link> · <Link to={`/login?next=${encodeURIComponent(location.pathname)}`}>로그인</Link></p>
        ) : (
          <ShareManager roomId={roomId} roomName={roomName} doc={doc} say={say} />
        )}
      </div>
    </Modal>
  );
}
