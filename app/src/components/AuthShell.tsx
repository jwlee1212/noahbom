import type { ReactNode } from 'react';
import { Link } from '../lib/router';
import { usePrefs } from '../lib/prefs';

/** 로그인·가입·비밀번호 화면의 틀. */
export function AuthShell({ title, lead, children, foot, pose = 'wave' }: { title: string; lead?: ReactNode; children: ReactNode; foot?: ReactNode; pose?: 'wave' | 'push' | 'wipe' }) {
  const prefs = usePrefs();
  return (
    <main className="auth">
      <div className="auth-card">
        <Link to="/welcome" className="brand auth-brand">놓아봄</Link>
        {prefs.mascot && <img className={`auth-noa noa-${pose}`} src={`/noa/noa-${pose}.png`} alt="" aria-hidden />}
        <h1>{title}</h1>
        {lead && <p className="muted auth-lead">{lead}</p>}
        {children}
      </div>
      {foot && <div className="auth-foot">{foot}</div>}
    </main>
  );
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'error' | 'ok'; children: ReactNode }) {
  return <div className={`notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>;
}
