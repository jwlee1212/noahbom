import { useEffect, useState } from 'react';
import { ArrowRight, ChevronRight, Play } from 'lucide-react';
import { errorText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { demoDoc } from '../lib/doc';
import { track } from '../lib/events';
import { getPrefs, setPrefs } from '../lib/prefs';
import { localRooms } from '../lib/rooms';
import { Link, navigate } from '../lib/router';
import { Diorama, Wordmark } from '../components/StudioArt';

/** 예시 방(가입·입력 없이 바로). 이 기기에 이미 있으면 그 방을 연다. */
async function openDemo(): Promise<string> {
  const list = await localRooms.list();
  const found = list.find(r => r.name === '예시 방' && r.preview?.room.width === demoDoc().room.width && r.preview?.room.depth === demoDoc().room.depth);
  if (found) return found.id;
  return (await localRooms.create('예시 방', demoDoc())).id;
}

export function Welcome() {
  const auth = useAuth();
  const [greeting] = useState(() => !auth.user && !auth.browsing && !getPrefs().welcomeSeen && getPrefs().mascot);
  useEffect(() => {
    if (greeting) setPrefs({ welcomeSeen: true });
  }, [greeting]);
  useEffect(() => { if (auth.status === 'user') navigate('/rooms', { replace: true }); }, [auth.status]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = () => {
    const returning = auth.browsing;
    auth.setBrowsing(true);
    navigate(returning ? '/rooms' : '/rooms/new');
  };
  // 기획서 4-1: 가입·입력 없이 가구가 놓인 예시 방을 바로 연다.
  const demo = async () => {
    setBusy(true); setError(null);
    try {
      auth.setBrowsing(true);
      const id = await openDemo();
      track('room_create', { from: 'welcome-demo' });
      navigate(`/rooms/${id}`);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return <main className="intro">
    <header><Wordmark/>{!auth.offline && <Link to="/login">로그인 <ChevronRight size={15}/></Link>}</header>
    <div className="intro-body" data-welcome={greeting || undefined}>
      <div className="pitch">
        {greeting ? <>
          <p className="journey-kicker">놓아봄에 오신 걸 환영해요!</p>
          <h1>반가워요!<br/>저는 <em>노아</em>예요.</h1>
          <p>무거운 가구를 옮기기 전에<br/>내 방 도면에 먼저 놓아 봐요.</p>
          <p className="noa-promise">방문이 잘 열리는지, 지나다닐 자리가 충분한지 제가 함께 확인해 드릴게요.</p>
        </> : <>
          <p className="journey-kicker">내 방 가구 배치 시뮬레이터</p>
          <h1>옮기기 전에,<br/>내 방에 <em>놓아봄</em></h1>
          <p>내 방 치수로 가구를 배치하고,<br/>문이 열리는지, 지나다닐 수 있는지 확인해요.</p>
        </>}
      </div>
      <Diorama host/>
      <div className="entry">
        {error && <p className="notice error" role="alert">{error}</p>}
        <button className="cta" type="button" disabled={busy} onClick={start}>{auth.browsing ? '내 방으로 가기' : '내 방 만들기'}<ArrowRight size={20}/></button>
        <button className="btn big journey-demo" type="button" aria-busy={busy} disabled={busy} onClick={() => void demo()}>
          <Play size={17} aria-hidden="true"/>{busy ? '예시 방 여는 중…' : '치수 없이 예시 방 체험'}
        </button>
        {auth.offline ? <button className="link" onClick={() => void auth.refresh()}>로그인 연결 다시 시도</button> :
          <span>다른 기기에서도 이어 하려면 <Link to="/signup">회원가입</Link></span>}
      </div>
    </div>
  </main>;
}
