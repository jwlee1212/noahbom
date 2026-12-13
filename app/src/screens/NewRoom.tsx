import { ChevronRight, ArrowLeft, Sparkles } from 'lucide-react';
import { Diorama } from '../components/StudioArt';
import { useState } from 'react';
import { errorText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { demoDoc, newDoc, type RoomDoc } from '../lib/doc';
import { track } from '../lib/events';
import { nextRoomName } from '../lib/rooms';
import { Link, navigate, useLocation } from '../lib/router';
import { usePrefs } from '../lib/prefs';
import { useStore } from '../lib/useStore';
import { AppHeader } from '../components/AppHeader';
import { MigratePrompt } from '../components/MigratePrompt';

export function NewRoom() {
  const auth = useAuth();
  const store = useStore();
  const prefs = usePrefs();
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
          <h1>어떤 방에서<br/>시작할까요?</h1>
          <p className="muted">지금 방을 바꿔 보거나 새로 꾸며 보세요.</p>
        </div>
        {error && <p className="notice error">{error}</p>}
        <Link to="/scan" className="scan-entry">
          {prefs.mascot && <img src="/noa/noa-scan.png" alt="" />}
          <span><b>내 방 스캔 가져오기</b><small>iPhone에서 저장한 방과 책상을 모형으로 확인해요.</small></span>
          <span aria-hidden>→</span>
        </Link>
        <div className="start-cards">
          <button className="start-card" type="button" disabled={busy} onClick={() => void start('current')}>
            <Diorama/>
            <span><b>지금 사는 방</b><small>가진 가구를 옮겨 보고<br/>불편한 곳을 찾아요.</small></span>
            <ChevronRight size={20}/>
          </button>
          <button className="start-card" type="button" disabled={busy} onClick={() => void start('empty')}>
            <Diorama empty/>
            <span><b>새로운 빈방</b><small>가구를 고르면 두 가지<br/>배치를 추천해 드려요.</small></span>
            <ChevronRight size={20}/>
          </button>
        </div>
        <button className="try-demo" type="button" disabled={busy} onClick={() => void start('demo')}>
          {prefs.mascot ? <img src="/noa/noa-push.png" alt=""/> : <Sparkles/>}
          <span><small>치수를 몰라도 괜찮아요</small><b>예시 방으로 둘러보기</b></span>
          <ChevronRight size={20}/>
        </button>
        <Link className="back-list" to="/rooms"><ArrowLeft size={17}/> 내 방 목록</Link>
      </main>
      <MigratePrompt onDone={() => undefined} />
    </div>
  );
}
