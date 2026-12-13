import { useEffect, useState } from 'react';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { errorText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { demoDoc } from '../lib/doc';
import { track } from '../lib/events';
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
    <div className="intro-body">
      <div className="pitch">
        <h1>옮기기 전에,<br/>내 방에 <em>놓아봄</em></h1>
        <p>가구를 이리저리 놓아 보고<br/>바꾼 방을 3D로 걸어 봐요.</p>
      </div>
      <Diorama host/>
      <div className="entry">
        {error && <p className="notice error">{error}</p>}
        <button className="cta" onClick={() => void demo()} disabled={busy}>예시 방으로 바로 체험하기<ArrowRight size={22}/></button>
        <Link className="btn big" to="/scan">내 방 스캔 가져오기</Link>
        <button className="btn big" onClick={start}>{auth.browsing ? '내 방으로 가기' : '내 방 직접 그리기'}</button>
        {auth.offline ? <button className="link" onClick={() => void auth.refresh()}>로그인 연결 다시 시도</button> :
          <span>다른 기기에서도 이어 하려면 <Link to="/signup">회원가입</Link></span>}
      </div>
    </div>
  </main>;
}
