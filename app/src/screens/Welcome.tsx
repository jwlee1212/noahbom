import { useEffect } from 'react';
import { useAuth } from '../lib/auth';
import { Link, navigate } from '../lib/router';
import { usePrefs } from '../lib/prefs';

export function Welcome() {
  const auth = useAuth();
  const prefs = usePrefs();
  useEffect(() => { if (auth.status === 'user') navigate('/rooms', { replace: true }); }, [auth.status]);

  const browse = () => { auth.setBrowsing(true); navigate('/rooms'); };

  return (
    <main className="welcome">
      <section className="welcome-hero">
        <p className="brand">놓아봄</p>
        <h1>무거운 가구를 옮기기 전에,<br />작은 모형 방에서 먼저 놓아 봐요</h1>
        <p className="muted">방 크기와 가구 치수만 넣으면 의자를 뺄 자리, 옷장 문이 열리는 자리, 지나갈 길까지 바로 알려 드려요.</p>
        {auth.offline ? (
          <div className="welcome-actions">
            <p className="notice info">지금은 로그인할 수 없어요. 로그인 없이 둘러볼 수 있어요.</p>
            <button className="btn primary big" type="button" onClick={browse}>로그인 없이 둘러보기</button>
            <button className="link" type="button" onClick={() => void auth.refresh()}>다시 연결해 보기</button>
          </div>
        ) : (
          <div className="welcome-actions">
            <Link className="btn primary big" to="/signup">시작하기</Link>
            <Link className="btn big" to="/login">로그인</Link>
            <button className="link" type="button" onClick={browse}>로그인 없이 둘러보기</button>
          </div>
        )}
      </section>
      <section className="welcome-art" aria-hidden>
        {prefs.mascot && <img src="/noa/noa-push.png" alt="" />}
        <ul className="welcome-points">
          <li><b>지금 방 그대로</b><span>옮겨 놓고, 불편한 곳부터 찾아요</span></li>
          <li><b>빈방에서</b><span>가구 조합을 두 가지 안으로 추천받아요</span></li>
          <li><b>들어가 보기</b><span>바꾼 방을 눈높이에서 걸어 봐요</span></li>
        </ul>
      </section>
    </main>
  );
}
