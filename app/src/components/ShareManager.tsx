import { useEffect, useState } from 'react';
import { errorText } from '../lib/api';
import type { RoomDoc } from '../lib/doc';
import { shareSnapshotOf } from '../lib/snapshot';
import { copyText, shares, shareUrl, type ShareLink } from '../lib/shares';
import { relativeTime } from '../lib/validate';

interface Props {
  roomId: string;
  roomName: string;
  /** 새 링크를 만들 때 쓸 방 내용. 없으면 만들기는 숨긴다. */
  doc?: RoomDoc | null;
  /** 저장본 이름 목록(무엇을 공유할지 고르기). */
  say: (text: string) => void;
}

/** 공유 링크 만들기·복사·끄기. 링크는 만든 순간의 사본이다. */
export function ShareManager({ roomId, roomName, doc, say }: Props) {
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [which, setWhich] = useState('working');
  const saves = doc?.session?.saves ?? [];

  useEffect(() => {
    shares.list(roomId).then(setLinks, e => setError(errorText(e)));
  }, [roomId]);

  const canCreate = !!doc && doc.phase === 'edit';
  const create = async () => {
    if (!doc) return;
    const snap = shareSnapshotOf(doc, which);
    if (!snap) return;
    setBusy(true); setError(null);
    try {
      const title = which === 'working' ? roomName : `${roomName} · ${which}`;
      const link = await shares.create(roomId, title.slice(0, 60), snap);
      setLinks(l => [link, ...(l ?? [])]);
      const ok = await copyText(shareUrl(link.token));
      say(ok ? '공유 링크를 만들고 복사했어요' : '공유 링크를 만들었어요');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (token: string) => {
    if (!window.confirm('이 링크를 끌까요? 받은 사람도 더 이상 열 수 없어요.')) return;
    try {
      await shares.revoke(roomId, token);
      setLinks(l => (l ?? []).filter(x => x.token !== token));
      say('공유 링크를 껐어요');
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="share-manager">
      {canCreate ? (
        <div className="group">
          <p className="help">링크를 아는 사람은 로그인 없이 원래 방과 바뀐 방을 볼 수 있어요. 지금 모습의 사본이라, 이후에 바꿔도 링크 속 방은 그대로예요. 이메일·닉네임은 보이지 않아요.</p>
          <div className="row">
            {saves.length > 0 && (
              <select value={which} onChange={e => setWhich(e.target.value)} aria-label="공유할 배치">
                <option value="working">지금 바꿔본 방</option>
                {saves.map(s => <option key={s.name} value={s.name}>저장본 ‘{s.name}’</option>)}
              </select>
            )}
            <button className="btn primary" type="button" onClick={() => void create()} disabled={busy}>{busy ? '만드는 중…' : '공유 링크 만들기'}</button>
          </div>
        </div>
      ) : (
        <p className="help">바꿔 보기까지 마친 방만 공유할 수 있어요.</p>
      )}
      {error && <p className="notice error">{error}</p>}
      {links && links.length > 0 && (
        <ul className="links">
          {links.map(l => (
            <li key={l.token}>
              <div className="link-meta">
                <b>{l.title}</b>
                <span className="muted">{relativeTime(l.createdAt)} 만듦</span>
              </div>
              <code className="link-url">{shareUrl(l.token)}</code>
              <div className="row tight">
                <button className="btn small" type="button" onClick={async () => say((await copyText(shareUrl(l.token))) ? '링크를 복사했어요' : '복사하지 못했어요. 주소를 길게 눌러 복사해 주세요')}>복사</button>
                <a className="btn small" href={`/s/${l.token}`} target="_blank" rel="noreferrer">열어 보기</a>
                <button className="btn small danger" type="button" onClick={() => void revoke(l.token)}>끄기</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {links && links.length === 0 && <p className="help">아직 만든 공유 링크가 없어요.</p>}
    </div>
  );
}
