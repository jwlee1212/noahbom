import { useEffect, useState } from 'react';
import { ApiError, errorText } from '../lib/api';
import { track } from '../lib/events';
import { usePrefs } from '../lib/prefs';
import { Link } from '../lib/router';
import { shares, type PublicShare } from '../lib/shares';
import { PlanSvg } from '../components/PlanSvg';

/** 공유 링크로 연 방(로그인 없이, 읽기 전용). */
export function SharedView({ token }: { token: string }) {
  const prefs = usePrefs();
  const [share, setShare] = useState<PublicShare | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [view, setView] = useState<'both' | 'original' | 'working'>('both');

  useEffect(() => {
    shares.open(token).then(s => { setShare(s); track('share_open'); }, e => setError(e instanceof ApiError ? e : new ApiError(500, 'ERROR', errorText(e))));
  }, [token]);

  if (error) {
    return (
      <main className="page narrow center">
        <p className="brand">놓아봄</p>
        <h1>{error.status === 404 ? '열 수 없는 링크예요' : '방을 불러오지 못했어요'}</h1>
        <p className="muted">{error.status === 404 ? '링크가 꺼졌거나, 방이 지워졌을 수 있어요.' : error.message}</p>
        <Link className="btn primary" to="/welcome">놓아봄 둘러보기</Link>
      </main>
    );
  }
  if (!share) return <main className="splash" aria-busy="true"><p className="brand">놓아봄</p></main>;

  const s = share.snapshot;
  const emptyStart = s.original.furniture.length === 0;
  const leftLabel = emptyStart ? '빈방' : '원래 방';

  return (
    <div className="screen">
      <header className="app-head">
        <Link to="/welcome" className="brand-btn">놓아봄</Link>
        <div className="app-head-mid">
          <div className="seg small view-toggle" role="group" aria-label="보기">
            <button type="button" aria-pressed={view === 'both'} onClick={() => setView('both')}>나란히</button>
            <button type="button" aria-pressed={view === 'original'} onClick={() => setView('original')}>{leftLabel}</button>
            <button type="button" aria-pressed={view === 'working'} onClick={() => setView('working')}>{s.label}</button>
          </div>
        </div>
        <nav className="app-head-nav"><Link className="btn small primary" to="/welcome">나도 놓아 보기</Link></nav>
      </header>
      <main className="page shared">
        <div className="page-title">
          <div>
            <h1>{share.title}</h1>
            <p className="muted">{new Date(share.createdAt).toLocaleDateString('ko-KR')}에 공유한 방이에요 · 읽기 전용</p>
          </div>
          <Link className="btn" to={`/s/${token}/walk`}>들어가 보기 →</Link>
        </div>
        <div className={`shared-plans ${view}`}>
          {view !== 'working' && (
            <figure>
              <figcaption>{leftLabel}</figcaption>
              <PlanSvg room={s.room} layout={s.original} showIssues label={`${leftLabel} 평면도`} />
            </figure>
          )}
          {view !== 'original' && (
            <figure>
              <figcaption>{s.label}</figcaption>
              <PlanSvg room={s.room} layout={s.working} ghosts={emptyStart ? undefined : s.original} showIssues label={`${s.label} 평면도`} />
            </figure>
          )}
        </div>
        {s.summary.length > 0 && (
          <div className="card summary">
            <span className="label">달라진 점</span>
            <ul className="summary-lines">{s.summary.map((t, i) => <li key={i}>{t}</li>)}</ul>
          </div>
        )}
        <p className="help">입력한 치수로 계산한 결과예요. 실제 가구·방과 다를 수 있어요.</p>
        {prefs.mascot && <img className="shared-noa" src="/noa/noa-wave.png" alt="" aria-hidden />}
      </main>
    </div>
  );
}
