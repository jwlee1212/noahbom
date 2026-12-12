import { useState, type FormEvent } from 'react';
import { api, errorText } from '../lib/api';
import { Link } from '../lib/router';
import { emailProblem } from '../lib/validate';
import { AuthShell, Notice } from '../components/AuthShell';
import { Field } from '../components/Field';

export function Forgot() {
  const [email, setEmail] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const p = emailProblem(email);
    setProblem(p);
    if (p) return;
    setBusy(true); setError(null);
    try {
      const r = await api<{ message: string }>('/api/auth/password/forgot', { method: 'POST', body: { email: email.trim() }, quiet401: true });
      setSent(r.message);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="비밀번호 찾기" lead="가입한 이메일을 넣으면 비밀번호를 다시 정하는 링크를 보내 드려요." pose="wipe"
      foot={<Link to="/login">← 로그인으로</Link>}>
      {sent ? (
        <>
          <Notice kind="ok">{sent}</Notice>
          <p className="help">메일이 안 보이면 스팸함도 확인해 주세요. 링크는 한 번만 쓸 수 있어요.</p>
          {import.meta.env.DEV && <p className="help">개발 모드에서는 메일을 실제로 보내지 않아요. <Link to="/dev/mailbox">개발용 메일함 열기</Link></p>}
          <button className="link" type="button" onClick={() => setSent(null)}>다른 이메일로 다시 보내기</button>
        </>
      ) : (
        <form className="form" onSubmit={submit} noValidate>
          {error && <Notice kind="error">{error}</Notice>}
          <Field label="이메일" type="email" autoComplete="email" inputMode="email" value={email} onChange={v => { setEmail(v); setProblem(null); }} error={problem} />
          <button className="btn primary big" type="submit" disabled={busy}>{busy ? '보내는 중…' : '링크 보내기'}</button>
        </form>
      )}
    </AuthShell>
  );
}
