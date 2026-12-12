import { useState, type FormEvent } from 'react';
import { ApiError, api, errorText } from '../lib/api';
import { useAuth, type User } from '../lib/auth';
import { localRooms } from '../lib/rooms';
import { Link, navigate } from '../lib/router';
import { emailProblem, nicknameProblem, passwordProblem } from '../lib/validate';
import { AuthShell, Notice } from '../components/AuthShell';
import { Check, Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { PrivacyText, TermsText } from '../components/Policies';

type Key = 'email' | 'nickname' | 'password' | 'confirm' | 'terms';

export function Signup() {
  const auth = useAuth();
  const [v, setV] = useState({ email: '', nickname: '', password: '', confirm: '' });
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [agreePrivacy, setAgreePrivacy] = useState(false);
  const [research, setResearch] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<Key, boolean>>>({});
  const [server, setServer] = useState<Partial<Record<Key, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [taken, setTaken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doc, setDoc] = useState<'terms' | 'privacy' | null>(null);

  const problems: Record<Key, string | null> = {
    email: emailProblem(v.email),
    nickname: nicknameProblem(v.nickname),
    password: passwordProblem(v.password),
    confirm: !v.confirm ? '비밀번호를 한 번 더 입력해 주세요' : v.confirm !== v.password ? '비밀번호가 서로 달라요' : null,
    terms: !agreeTerms ? '이용약관에 동의해 주세요' : !agreePrivacy ? '개인정보 수집·이용에 동의해 주세요' : null,
  };
  const shown = (k: Key) => server[k] ?? (touched[k] ? problems[k] : null);
  const set = (k: Exclude<Key, 'terms'>) => (val: string) => {
    setV(o => ({ ...o, [k]: val }));
    setServer(s => ({ ...s, [k]: undefined }));
    if (k === 'email') setTaken(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched({ email: true, nickname: true, password: true, confirm: true, terms: true });
    if (Object.values(problems).some(Boolean)) return;
    setBusy(true); setError(null);
    try {
      const r = await api<{ user: User }>('/api/auth/signup', {
        method: 'POST', quiet401: true,
        body: { email: v.email.trim(), nickname: v.nickname.trim(), password: v.password, agreeTerms, agreePrivacy, researchConsent: research },
      });
      auth.signedIn(r.user);
      auth.setBrowsing(false);
      // 이 기기에 둘러보기 방이 있으면 내 방 목록에서 옮길지 묻는다. 없으면 새 방부터.
      navigate(localRooms.count() > 0 ? '/rooms' : '/rooms/new?first=1', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_TAKEN') { setTaken(true); setServer({ email: err.message }); }
      else if (err instanceof ApiError && err.code === 'WEAK_PASSWORD') setServer({ password: err.message });
      else if (err instanceof ApiError && err.fields) {
        const f = err.fields;
        setServer({ email: f.email, nickname: f.nickname, password: f.password, terms: f.agreeTerms ?? f.agreePrivacy });
      } else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="놓아봄 시작하기" lead="이메일로 가입하면 내 방을 저장하고 공유할 수 있어요."
      foot={<>이미 가입했어요? <Link to="/login">로그인</Link></>}>
      {error && <Notice kind="error">{error}</Notice>}
      <form className="form" onSubmit={submit} noValidate>
        <Field label="이메일" type="email" autoComplete="email" inputMode="email" value={v.email} onChange={set('email')}
          onBlur={() => setTouched(t => ({ ...t, email: true }))} error={shown('email')} />
        {taken && <p className="field-after"><Link to="/login">로그인하러 가기 →</Link></p>}
        <Field label="닉네임" autoComplete="nickname" value={v.nickname} onChange={set('nickname')} maxLength={12}
          onBlur={() => setTouched(t => ({ ...t, nickname: true }))} error={shown('nickname')} hint="2~12자, 화면에만 보여요" />
        <Field label="비밀번호" type="password" autoComplete="new-password" value={v.password} onChange={set('password')} reveal
          onBlur={() => setTouched(t => ({ ...t, password: true }))} error={shown('password')} hint="8자 이상, 영문과 숫자를 섞어 주세요" />
        <Field label="비밀번호 확인" type="password" autoComplete="new-password" value={v.confirm} onChange={set('confirm')}
          onBlur={() => setTouched(t => ({ ...t, confirm: true }))} error={shown('confirm')} />

        <fieldset className="agree">
          <legend className="label">동의</legend>
          <Check required checked={agreeTerms} onChange={setAgreeTerms}>
            이용약관 <button type="button" className="link inline" onClick={() => setDoc('terms')}>보기</button>
          </Check>
          <Check required checked={agreePrivacy} onChange={setAgreePrivacy}>
            개인정보 수집·이용 <button type="button" className="link inline" onClick={() => setDoc('privacy')}>보기</button>
          </Check>
          <Check checked={research} onChange={setResearch}>
            <span className="opt">선택</span>사용성 실험 참여 <small className="muted">— 조작 기록을 익명 통계로만 써요. 안 해도 모든 기능을 써요.</small>
          </Check>
          {shown('terms') && <p className="field-error" role="alert">{shown('terms')}</p>}
        </fieldset>
        <button className="btn primary big" type="submit" disabled={busy}>{busy ? '만드는 중…' : '가입하기'}</button>
      </form>
      {doc && (
        <Modal title={doc === 'terms' ? '이용약관' : '개인정보 수집·이용'} onClose={() => setDoc(null)}>
          {doc === 'terms' ? <TermsText /> : <PrivacyText />}
          <div className="row end">
            <button className="btn primary" type="button" onClick={() => { if (doc === 'terms') setAgreeTerms(true); else setAgreePrivacy(true); setDoc(null); }}>동의하고 닫기</button>
          </div>
        </Modal>
      )}
    </AuthShell>
  );
}
