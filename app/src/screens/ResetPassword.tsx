import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, api, errorText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Link, navigate, useLocation } from '../lib/router';
import { passwordProblem } from '../lib/validate';
import { AuthShell, Notice } from '../components/AuthShell';
import { Field } from '../components/Field';

export function ResetPassword() {
  const auth = useAuth();
  const { query } = useLocation();
  const token = query.get('token') ?? '';
  const [valid, setValid] = useState<boolean | null>(token ? null : false);
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    api<{ valid: boolean }>(`/api/auth/password/reset/check?token=${encodeURIComponent(token)}`, { quiet401: true })
      .then(r => setValid(r.valid), () => setValid(false));
  }, [token]);

  const pwProblem = passwordProblem(pw);
  const confirmProblem = !confirm ? '비밀번호를 한 번 더 입력해 주세요' : confirm !== pw ? '비밀번호가 서로 달라요' : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (pwProblem || confirmProblem) return;
    setBusy(true); setError(null);
    try {
      await api('/api/auth/password/reset', { method: 'POST', body: { token, password: pw }, quiet401: true });
      auth.forget();
      navigate('/login?reset=1', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'RESET_TOKEN_INVALID') setValid(false);
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (valid === false) {
    return (
      <AuthShell title="링크를 열 수 없어요" pose="wipe" foot={<Link to="/login">← 로그인으로</Link>}>
        <Notice kind="error">링크가 만료됐거나 이미 쓰였어요. 비밀번호 찾기를 다시 해 주세요.</Notice>
        <Link className="btn primary big" to="/forgot">비밀번호 찾기 다시 하기</Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="새 비밀번호 정하기" lead="새 비밀번호를 정하면 모든 기기에서 로그아웃돼요.">
      {valid === null ? <p className="help">링크를 확인하는 중이에요…</p> : (
        <form className="form" onSubmit={submit} noValidate>
          {error && <Notice kind="error">{error}</Notice>}
          <Field label="새 비밀번호" type="password" autoComplete="new-password" value={pw} onChange={setPw} reveal
            error={touched ? pwProblem : null} hint="8자 이상, 영문과 숫자를 섞어 주세요" />
          <Field label="새 비밀번호 확인" type="password" autoComplete="new-password" value={confirm} onChange={setConfirm}
            error={touched ? confirmProblem : null} />
          <button className="btn primary big" type="submit" disabled={busy}>{busy ? '바꾸는 중…' : '비밀번호 바꾸기'}</button>
        </form>
      )}
    </AuthShell>
  );
}
