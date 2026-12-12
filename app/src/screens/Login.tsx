import { useState, type FormEvent } from 'react';
import { ApiError, api, errorText } from '../lib/api';
import { useAuth, type User } from '../lib/auth';
import { Link, navigate, useLocation } from '../lib/router';
import { AuthShell, Notice } from '../components/AuthShell';
import { Check, Field } from '../components/Field';
import { emailProblem } from '../lib/validate';

/** 로그인 뒤 돌아갈 곳(같은 사이트 경로만). */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return '/rooms';
  if (['/login', '/signup', '/welcome', '/goodbye'].some(p => next.startsWith(p))) return '/rooms';
  return next;
}

export function Login() {
  const auth = useAuth();
  const { query } = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const f: Record<string, string> = {};
    const ep = emailProblem(email);
    if (ep) f.email = ep;
    if (!password) f.password = '비밀번호를 입력해 주세요';
    setFields(f);
    if (Object.keys(f).length) return;
    setBusy(true); setError(null);
    try {
      const r = await api<{ user: User }>('/api/auth/login', { method: 'POST', body: { email: email.trim(), password, remember }, quiet401: true });
      auth.signedIn(r.user);
      auth.setBrowsing(false);
      navigate(safeNext(query.get('next')), { replace: true });
    } catch (err) {
      setError(errorText(err));
      if (err instanceof ApiError && err.fields) setFields(err.fields);
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="다시 만나서 반가워요" lead="로그인하면 내 방을 어느 기기에서든 이어서 할 수 있어요."
      foot={<>처음이에요? <Link to="/signup">회원가입</Link></>}>
      {query.get('reset') && <Notice kind="ok">비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.</Notice>}
      {query.get('expired') && <Notice>다시 로그인해 주세요. 로그인하면 하던 화면으로 돌아가요.</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <form className="form" onSubmit={submit} noValidate>
        <Field label="이메일" type="email" autoComplete="email" inputMode="email" value={email} onChange={setEmail} error={fields.email} />
        <Field label="비밀번호" type="password" autoComplete="current-password" value={password} onChange={setPassword} error={fields.password} reveal />
        <Check checked={remember} onChange={setRemember}>로그인 상태 유지 <small className="muted">(30일)</small></Check>
        <button className="btn primary big" type="submit" disabled={busy}>{busy ? '확인하는 중…' : '로그인'}</button>
      </form>
      <div className="auth-links">
        <Link to="/forgot">비밀번호를 잊었어요</Link>
      </div>
    </AuthShell>
  );
}
