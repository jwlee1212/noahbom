import { useEffect, useState } from 'react';
import { api, errorText } from '../lib/api';
import { Link } from '../lib/router';

interface Mail { to: string; subject: string; body: string; sentAt: string }

/** 개발 모드에서만: 서버가 보낸(척한) 메일을 본다. */
export function DevMailbox() {
  const [mails, setMails] = useState<Mail[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<Mail[]>('/api/dev/mails', { quiet401: true }).then(m => { setMails(m); setError(null); }, e => setError(errorText(e)));
  useEffect(() => { void load(); }, []);

  const linkify = (text: string) => text.split(/(https?:\/\/\S+)/g).map((part, i) => {
    if (!/^https?:\/\//.test(part)) return <span key={i}>{part}</span>;
    let href = part;
    try { const u = new URL(part); if (u.host === location.host || u.hostname === 'localhost') href = u.pathname + u.search; } catch { /* 그대로 */ }
    return <a key={i} href={href}>{part}</a>;
  });

  return (
    <main className="page narrow">
      <header className="page-head">
        <Link to="/welcome" className="brand">놓아봄</Link>
        <h1>개발용 메일함</h1>
        <p className="muted">개발 모드에서는 메일을 실제로 보내지 않고 여기에 남겨요. 최근 50통까지.</p>
        <button className="btn" type="button" onClick={() => void load()}>새로 고침</button>
      </header>
      {error && <p className="notice error">{error === '찾을 수 없어요' ? '개발용 메일함이 꺼져 있어요(운영 모드).' : error}</p>}
      {mails && mails.length === 0 && <p className="help">아직 보낸 메일이 없어요.</p>}
      <ul className="mails">
        {[...(mails ?? [])].reverse().map((m, i) => (
          <li key={i} className="mail">
            <div className="mail-head"><b>{m.subject}</b><span className="muted">{new Date(m.sentAt).toLocaleString('ko-KR')}</span></div>
            <p className="muted">받는 사람: {m.to}</p>
            <pre>{linkify(m.body)}</pre>
          </li>
        ))}
      </ul>
    </main>
  );
}
