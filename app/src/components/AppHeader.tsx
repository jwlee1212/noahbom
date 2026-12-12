import type { ReactNode } from 'react';
import { useAuth } from '../lib/auth';
import { Link } from '../lib/router';

export function AppHeader({ children }: { children?: ReactNode }) {
  const auth = useAuth();
  return (
    <header className="app-head">
      <Link to="/rooms" className="brand-btn">놓아봄</Link>
      <div className="app-head-mid">{children}</div>
      <nav className="app-head-nav">
        {auth.user ? (
          <span className="muted who">{auth.user.nickname}님</span>
        ) : (
          <Link className="btn small primary" to={`/login?next=${encodeURIComponent(location.pathname)}`}>로그인</Link>
        )}
        <Link className="btn small" to="/settings">설정</Link>
      </nav>
    </header>
  );
}
