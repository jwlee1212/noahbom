import { Link } from '../lib/router';
import { usePrefs } from '../lib/prefs';

export function Goodbye() {
  const prefs = usePrefs();
  return (
    <main className="page narrow center goodbye">
      {prefs.mascot && <img className="goodbye-noa" src="/noa/noa-wave.png" alt="" aria-hidden />}
      <h1>그동안 고마웠어요</h1>
      <p className="muted">계정과 방, 공유 링크, 실험 기록을 모두 지웠어요. 모든 기기에서 로그아웃됐어요.</p>
      <p className="muted">언제든 다시 놓아 보러 와 주세요.</p>
      <Link className="btn primary" to="/welcome">처음 화면으로</Link>
    </main>
  );
}
