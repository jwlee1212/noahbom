import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, api, download, errorText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { track } from '../lib/events';
import { localRooms } from '../lib/rooms';
import { Link, navigate } from '../lib/router';
import { AppHeader } from '../components/AppHeader';
import { Notice } from '../components/AuthShell';
import { Check, Field } from '../components/Field';

interface Stats { rooms: number; shares: number; events: number }

/** 회원탈퇴(기획서 흐름 M). 지워지는 것을 보여 주고, 비밀번호와 확인을 받는다. */
export function Withdraw() {
  const auth = useAuth();
  const [stats, setStats] = useState<Stats | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [touched, setTouched] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [exported, setExported] = useState(false);
  const localCount = localRooms.count();

  useEffect(() => { api<{ stats: Stats }>('/api/account').then(a => setStats(a.stats), e => setError(errorText(e))); }, []);

  if (!auth.user) return null;

  const exportData = async () => {
    try { await download('/api/account/export', 'noahbom.json'); setExported(true); } catch (e) { setError(errorText(e)); }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!password || !confirm) return;
    setBusy(true); setError(null); setPwError(null);
    try {
      track('withdraw');
      await api('/api/account', { method: 'DELETE', body: { password, confirm: true } });
      auth.forget();
      navigate('/goodbye', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'WRONG_PASSWORD') setPwError(err.message);
      else setError(errorText(err));
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen">
      <AppHeader />
      <main className="page narrow">
        <div className="page-title"><h1>회원탈퇴</h1><Link className="link" to="/settings">← 설정으로</Link></div>
        <section className="card danger-card">
          <h2>탈퇴하면 바로 지워져요</h2>
          <ul className="wipe-list">
            <li><b>내 방 {stats?.rooms ?? '…'}개</b>와 저장한 배치</li>
            <li><b>공유 링크 {stats?.shares ?? '…'}개</b> — 받은 사람도 더 이상 열 수 없어요</li>
            <li><b>실험 기록 {stats?.events ?? '…'}건</b></li>
            <li><b>계정 정보</b>: 이메일 {auth.user.email}, 닉네임</li>
          </ul>
          <p className="help">지운 뒤에는 되돌릴 수 없어요. 같은 이메일로 다시 가입할 수는 있어요.</p>
          {localCount > 0 && <p className="help">로그인 없이 이 기기에 만든 방 {localCount}개는 계정과 상관없어서 그대로 남아요.</p>}
        </section>

        <section className="card">
          <h2>지우기 전에 내려받아 두세요</h2>
          <p className="help">방과 배치를 JSON 파일로 받아 둘 수 있어요.</p>
          <button className="btn" type="button" onClick={() => void exportData()}>{exported ? '다시 내려받기' : '내 데이터 내려받기'}</button>
          {exported && <p className="help good-text">내려받았어요 ✓</p>}
        </section>

        <form className="card form" onSubmit={submit} noValidate>
          {error && <Notice kind="error">{error}</Notice>}
          <Field label="비밀번호" type="password" autoComplete="current-password" value={password} onChange={v => { setPassword(v); setPwError(null); }} reveal
            error={pwError ?? (touched && !password ? '비밀번호를 입력해 주세요' : null)} />
          <Check checked={confirm} onChange={setConfirm}>방·공유 링크·기록이 모두 지워지고 되돌릴 수 없다는 것을 확인했어요</Check>
          {touched && !confirm && <p className="field-error" role="alert">모두 지워지는 것을 확인해 주세요</p>}
          <div className="row end">
            <Link className="btn" to="/settings">그만두기</Link>
            <button className="btn danger-fill" type="submit" disabled={busy}>{busy ? '지우는 중…' : '탈퇴하기'}</button>
          </div>
        </form>
      </main>
    </div>
  );
}
