import { useState } from 'react';
import { errorText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { demoDoc, newDoc, type RoomDoc } from '../lib/doc';
import { track } from '../lib/events';
import { nextRoomName } from '../lib/rooms';
import { Link, navigate, useLocation } from '../lib/router';
import { useStore } from '../lib/useStore';
import { AppHeader } from '../components/AppHeader';
import { MigratePrompt } from '../components/MigratePrompt';

export function NewRoom() {
  const auth = useAuth();
  const store = useStore();
  const { query } = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async (kind: 'current' | 'empty' | 'demo') => {
    setBusy(true); setError(null);
    try {
      const list = await store.list();
      const doc: RoomDoc = kind === 'demo' ? demoDoc() : newDoc(kind);
      const name = kind === 'demo' ? '예시 방' : nextRoomName(list);
      const r = await store.create(name, doc);
      track('room_create', { from: kind });
      navigate(`/rooms/${r.id}`, { replace: true });
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="screen">
      <AppHeader />
      <main className="start">
        <div className="start-head">
          {query.get('first') && auth.user && <p className="notice ok">가입을 환영해요, {auth.user.nickname}님! 첫 방을 만들어 볼까요?</p>}
          <h1>어떤 방에서 시작할까요?</h1>
          <p className="muted">무거운 가구를 옮기기 전에, 작은 모형 방에서 먼저 놓아 봐요.</p>
        </div>
        {error && <p className="notice error">{error}</p>}
        <div className="start-cards">
          <button className="start-card" type="button" disabled={busy} onClick={() => void start('current')}>
            <span className="start-icon" aria-hidden>🏠</span>
            <b>지금 방 그대로 시작</b>
            <span className="muted">지금 사는 방을 옮겨 놓고, 불편한 곳을 찾아 바꿔 봐요</span>
          </button>
          <button className="start-card" type="button" disabled={busy} onClick={() => void start('empty')}>
            <span className="start-icon" aria-hidden>📦</span>
            <b>빈방에서 시작</b>
            <span className="muted">이사할 방에 넣을 가구를 고르면 배치 두 가지를 추천해요</span>
          </button>
        </div>
        <div className="start-foot">
          <button className="btn" type="button" disabled={busy} onClick={() => void start('demo')}>예시 방으로 둘러보기</button>
          <Link className="link" to="/rooms">← 내 방으로</Link>
        </div>
      </main>
      <MigratePrompt onDone={() => undefined} />
    </div>
  );
}
