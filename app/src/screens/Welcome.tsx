import { useEffect } from 'react';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Link, navigate } from '../lib/router';
import { Diorama, Wordmark } from '../components/StudioArt';

export function Welcome() {
  const auth = useAuth();
  useEffect(() => { if (auth.status === 'user') navigate('/rooms', { replace: true }); }, [auth.status]);
  const start = () => {
    const returning = auth.browsing;
    auth.setBrowsing(true);
    navigate(returning ? '/rooms' : '/rooms/new');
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
        <Link className="btn big" to="/scan">내 방 스캔 가져오기</Link>
        <button className="cta" onClick={start}>{auth.browsing ? '내 방으로 가기' : '로그인 없이 시작하기'}<ArrowRight size={22}/></button>
        {auth.offline ? <button className="link" onClick={() => void auth.refresh()}>로그인 연결 다시 시도</button> :
          <span>다른 기기에서도 이어 하려면 <Link to="/signup">회원가입</Link></span>}
      </div>
    </div>
  </main>;
}
