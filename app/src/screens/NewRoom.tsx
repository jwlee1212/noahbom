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
  const [pending, setPending] = useState<'current' | 'empty' | 'demo' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async (kind: 'current' | 'empty' | 'demo') => {
    if (pending) return;
    setPending(kind); setError(null);
    try {
      const list = await store.list();
      const doc: RoomDoc = kind === 'demo' ? demoDoc() : newDoc(kind);
      const name = kind === 'demo' ? '예시 방' : nextRoomName(list);
      const r = await store.create(name, doc);
      track('room_create', { from: kind });
      navigate(`/rooms/${r.id}`, { replace: true });
    } catch (e) {
      setError(errorText(e));
      setPending(null);
    }
  };

  return (
    <div className="screen">
      <AppHeader />
      <main className="start">
        <div className="start-head">
          {query.get('first') && auth.user && <p className="notice ok">가입을 환영해요, {auth.user.nickname}님! 첫 방을 만들어 볼까요?</p>}
          <p className="journey-kicker">내 방 만들기</p>
          <h1>지금 가구를 그대로 쓸까요?</h1>
          <p className="muted">지금 방을 옮겨 그리거나, 빈방에 꼭 필요한 가구를 골라 배치를 추천받아요.</p>
        </div>
        {error && <p className="notice error" role="alert">{error}</p>}
        {pending && <span className="journey-sr" role="status">방을 준비하고 있어요.</span>}
        <div className="start-cards">
          <button className="start-card" type="button" disabled={!!pending} aria-busy={pending === 'current'} onClick={() => void start('current')}>
            <Diorama/>
            <span><b>기존 가구가 있어요</b><small>지금 배치를 먼저 저장하고, 가구를 옮겨 전후를 비교해요.</small></span>
            <ChevronRight size={20}/>
          </button>
          <button className="start-card" type="button" disabled={!!pending} aria-busy={pending === 'empty'} onClick={() => void start('empty')}>
            <Diorama empty/>
            <span><b>빈방부터 채울래요</b><small>가져갈 가구와 새로 살 가구를 골라 배치를 추천받아요.</small></span>
            <ChevronRight size={20}/>
          </button>
        </div>
        <Link to="/scan" className="scan-entry">
          {prefs.mascot && <img src="/noa/noa-scan.png" alt="" />}
          <span><b>스캔한 방 가져오기</b><small>iPhone에서 저장한 방 스캔 파일이 있다면 여기서 열어요.</small></span>
          <ChevronRight size={20} aria-hidden="true"/>
        </Link>
        <button className="try-demo" type="button" disabled={!!pending} aria-busy={pending === 'demo'} onClick={() => void start('demo')}>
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
