import { scanBridge } from '../lib/native';
import { Settings2 } from 'lucide-react';
import { Wordmark } from './StudioArt';
import type { ReactNode } from 'react';
import { useAuth } from '../lib/auth';
import { Link } from '../lib/router';

export function AppHeader({ children }: { children?: ReactNode }) {
  const auth = useAuth();
  return (
    <header className="app-head">
      <Link to="/rooms" className="brand-btn"><Wordmark/></Link>
      <div className="app-head-mid">{children}</div>
      <nav className="app-head-nav">
        {scanBridge ? null : auth.user ? (
          <span className="muted who">{auth.user.nickname}님</span>
        ) : (
          <Link className="header-login" to={`/login?next=${encodeURIComponent(location.pathname)}`}>로그인</Link>
        )}
        <Link className="round-link" to="/settings" aria-label="설정"><Settings2 size={20}/></Link>
      </nav>
    </header>
  );
}
