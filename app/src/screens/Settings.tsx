import { scanBridge } from '../lib/native';
import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, api, download, errorText, saveBlob } from '../lib/api';
import { useAuth, type User } from '../lib/auth';
import { setPrefs, usePrefs, type Prefs } from '../lib/prefs';
import { localRooms } from '../lib/rooms';
import { Link, navigate } from '../lib/router';
import { play } from '../lib/sound';
import { nicknameProblem, passwordProblem } from '../lib/validate';
import { AppHeader } from '../components/AppHeader';
import { Notice } from '../components/AuthShell';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';

interface Account { user: User; stats: { rooms: number; shares: number; events: number } }

function Toggle({ label, desc, checked, onChange }: { label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle-row">
      <span>
        <b>{label}</b>
        {desc && <small className="muted">{desc}</small>}
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={e => onChange(e.target.checked)} />
    </label>
  );
}

export function Settings() {
  const auth = useAuth();
  const prefs = usePrefs();
  const { say, toast } = useToast();
  const user = auth.user;

  return (
    <div className="screen">
      <AppHeader />
      <main className="page narrow settings">
        <div className="page-title"><h1>설정</h1><Link className="link" to="/rooms">← 내 방으로</Link></div>
        {user ? <AccountSection user={user} say={say} /> : <GuestSection say={say} />}

        <section className="card">
          <h2>화면과 소리</h2>
          <p className="help">이 기기에만 저장돼요.</p>
          <Toggle label="마스코트 노아" desc="가구를 옮길 때 반응해요" checked={prefs.mascot} onChange={v => setPrefs({ mascot: v })} />
          <Toggle label="효과음" desc="가구가 벽에 닿거나 놓일 때 작은 소리" checked={prefs.sound} onChange={v => { setPrefs({ sound: v }); if (v) setTimeout(() => play('ok'), 0); }} />
          <div className="setting-row">
            <span><b>움직임</b><small className="muted">반응 애니메이션을 줄일 수 있어요</small></span>
            <div className="seg small" role="group" aria-label="움직임">
              {([['system', '기기 설정대로'], ['reduce', '줄이기'], ['full', '모두 보기']] as [Prefs['motion'], string][]).map(([v, l]) => (
                <button key={v} type="button" aria-pressed={prefs.motion === v} onClick={() => setPrefs({ motion: v })}>{l}</button>
              ))}
            </div>
          </div>
          <div className="setting-row">
            <span><b>들어가 보기 시야</b><small className="muted">넓을수록 방이 넓어 보여요. 실제 눈과 비슷한 건 70°예요</small></span>
            <label className="range">
              <input type="range" min={55} max={90} step={5} value={prefs.fov} onChange={e => setPrefs({ fov: Number(e.target.value) })} aria-label="시야각" />
              <span>{prefs.fov}°</span>
            </label>
          </div>
          <div className="setting-row">
            <span><b>걷는 속도</b></span>
            <div className="seg small" role="group" aria-label="걷는 속도">
              <button type="button" aria-pressed={prefs.walkSpeed === 'slow'} onClick={() => setPrefs({ walkSpeed: 'slow' })}>천천히</button>
              <button type="button" aria-pressed={prefs.walkSpeed === 'normal'} onClick={() => setPrefs({ walkSpeed: 'normal' })}>보통</button>
              <button type="button" aria-pressed={prefs.walkSpeed === 'fast'} onClick={() => setPrefs({ walkSpeed: 'fast' })}>빠르게</button>
            </div>
          </div>
        </section>

        <section className="card">
          <h2>안내</h2>
          <Toggle label="다음 편집 때 가구 배치 안내 보기" desc="편집 화면의 물음표를 눌러도 다시 볼 수 있어요."
            checked={!prefs.editorTourSeen} onChange={v => setPrefs({ editorTourSeen: !v })} />
          <Toggle label="다음 벽 설정 때 안내 보기" desc="방 입력이나 벽 설정 화면의 물음표로 다시 볼 수 있어요."
            checked={!prefs.wallTourSeen} onChange={v => setPrefs({ wallTourSeen: !v })} />
          <p className="help">판정은 입력한 치수와 정해 둔 기준(통로 60cm, 의자 뺄 자리 70cm 등)으로 계산해요. 실제와 다를 수 있으니 빠듯한 곳은 줄자로 다시 재 주세요.</p>
          {import.meta.env.DEV && <p className="help">개발 모드 · <Link to="/dev/mailbox">개발용 메일함</Link></p>}
        </section>
      </main>
      {toast}
    </div>
  );
}

function AccountSection({ user, say }: { user: User; say: (t: string) => void }) {
  const auth = useAuth();
  const [account, setAccount] = useState<Account | null>(null);
  const [nickname, setNickname] = useState(user.nickname);
  const [nickError, setNickError] = useState<string | null>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api<Account>('/api/account').then(a => { setAccount(a); auth.updateUser(a.user); }, () => undefined); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const saveNick = async (e: FormEvent) => {
    e.preventDefault();
    const p = nicknameProblem(nickname);
    setNickError(p);
    if (p || nickname.trim() === user.nickname) return;
    try {
      const a = await api<Account>('/api/account', { method: 'PATCH', body: { nickname: nickname.trim() } });
      auth.updateUser(a.user); setAccount(a);
      say('닉네임을 바꿨어요');
    } catch (err) {
      setNickError(err instanceof ApiError && err.fields?.nickname ? err.fields.nickname : errorText(err));
    }
  };

  const setConsent = async (v: boolean) => {
    try {
      const a = await api<Account>('/api/account', { method: 'PATCH', body: { researchConsent: v } });
      auth.updateUser(a.user); setAccount(a);
      say(v ? '사용성 실험에 참여해요. 고마워요!' : '이제 조작 기록을 모으지 않아요');
    } catch (err) { say(errorText(err)); }
  };

  const exportData = async () => {
    setBusy(true);
    try { await download('/api/account/export', 'noahbom.json'); say('내 데이터를 내려받았어요'); } catch (err) { say(errorText(err)); } finally { setBusy(false); }
  };

  return (
    <>
      <section className="card">
        <h2>계정</h2>
        <dl className="kv">
          <dt>이메일</dt><dd>{user.email}</dd>
          <dt>가입한 날</dt><dd>{new Date(user.createdAt).toLocaleDateString('ko-KR')}</dd>
          {account && <><dt>내 방</dt><dd>{account.stats.rooms}개 · 공유 링크 {account.stats.shares}개</dd></>}
        </dl>
        <form className="row align-end" onSubmit={saveNick}>
          <Field label="닉네임" value={nickname} onChange={v => { setNickname(v); setNickError(null); }} error={nickError} maxLength={12} />
          <button className="btn" type="submit" disabled={nickname.trim() === user.nickname}>바꾸기</button>
        </form>
        <div className="row">
          <button className="btn" type="button" onClick={() => setPwOpen(true)}>비밀번호 바꾸기</button>
          <button className="btn" type="button" onClick={async () => { await auth.signOut(); navigate('/welcome', { replace: true }); }}>로그아웃</button>
        </div>
      </section>

      <section className="card">
        <h2>사용성 실험</h2>
        <label className="toggle-row">
          <span>
            <b>실험 참여</b>
            <small className="muted">끌기 횟수·걸린 시간 같은 조작 기록을 이메일과 묶지 않고 통계로만 써요. 안 해도 모든 기능을 써요.</small>
          </span>
          <input type="checkbox" role="switch" checked={user.researchConsent} onChange={e => void setConsent(e.target.checked)} />
        </label>
      </section>

      <section className="card">
        <h2>내 데이터</h2>
        <p className="help">계정 정보, 방과 저장한 배치, 공유 링크를 JSON 파일로 내려받아요.</p>
        <div className="row">
          <button className="btn" type="button" onClick={() => void exportData()} disabled={busy}>{busy ? '준비하는 중…' : '내 데이터 내려받기'}</button>
        </div>
        <hr />
        <Link className="link danger" to="/settings/withdraw">회원탈퇴</Link>
      </section>

      {pwOpen && <PasswordModal onClose={() => setPwOpen(false)} onDone={() => { setPwOpen(false); say('비밀번호를 바꿨어요. 다른 기기에서는 로그아웃됐어요'); }} />}
    </>
  );
}

function PasswordModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [touched, setTouched] = useState(false);
  const [server, setServer] = useState<{ current?: string; next?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const nextProblem = passwordProblem(next) ?? (next && next === current ? '지금 비밀번호와 다른 비밀번호로 정해 주세요' : null);
  const confirmProblem = !confirm ? '새 비밀번호를 한 번 더 입력해 주세요' : confirm !== next ? '비밀번호가 서로 달라요' : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!current || nextProblem || confirmProblem) return;
    setBusy(true); setServer({});
    try {
      await api('/api/account/password', { method: 'POST', body: { currentPassword: current, newPassword: next } });
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'WRONG_PASSWORD') setServer({ current: err.message });
      else if (err instanceof ApiError && (err.code === 'WEAK_PASSWORD' || err.code === 'SAME_PASSWORD')) setServer({ next: err.message });
      else setServer({ form: errorText(err) });
    } finally { setBusy(false); }
  };

  return (
    <Modal title="비밀번호 바꾸기" onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        {server.form && <Notice kind="error">{server.form}</Notice>}
        <Field label="지금 비밀번호" type="password" autoComplete="current-password" value={current} onChange={v => { setCurrent(v); setServer({}); }} reveal
          error={server.current ?? (touched && !current ? '지금 비밀번호를 입력해 주세요' : null)} />
        <Field label="새 비밀번호" type="password" autoComplete="new-password" value={next} onChange={v => { setNext(v); setServer({}); }} reveal
          error={server.next ?? (touched ? nextProblem : null)} hint="8자 이상, 영문과 숫자를 섞어 주세요" />
        <Field label="새 비밀번호 확인" type="password" autoComplete="new-password" value={confirm} onChange={setConfirm} error={touched ? confirmProblem : null} />
        <p className="help">바꾸면 이 기기만 로그인된 채로 남고, 다른 기기에서는 로그아웃돼요.</p>
        <div className="row end">
          <button className="btn" type="button" onClick={onClose}>취소</button>
          <button className="btn primary" type="submit" disabled={busy}>{busy ? '바꾸는 중…' : '바꾸기'}</button>
        </div>
      </form>
    </Modal>
  );
}

function GuestSection({ say }: { say: (t: string) => void }) {
  const prefs = usePrefs();
  const [count, setCount] = useState(() => localRooms.count());
  const [confirmClear, setConfirmClear] = useState(false);

  const exportLocal = async () => {
    const list = await localRooms.list();
    const rooms = await Promise.all(list.map(m => localRooms.get(m.id)));
    const out = { exportedAt: new Date().toISOString(), device: true, rooms: rooms.map(r => ({ name: r.name, createdAt: r.createdAt, updatedAt: r.updatedAt, data: r.data })) };
    saveBlob(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }), `noahbom-device-${new Date().toISOString().slice(0, 10)}.json`);
    say('이 기기의 방을 내려받았어요');
  };

  return (
    <>
      <section className="card">
        {scanBridge ? <h2>이 iPhone에만 저장 중이에요</h2> : <>
          <h2>로그인하지 않았어요</h2>
          <p className="help">지금 만든 방은 이 기기에만 저장돼요. 가입하면 다른 기기에서도 이어서 하고 공유 링크를 만들 수 있어요. 이 기기의 방은 가입할 때 옮길 수 있어요.</p>
          <div className="row">
            <Link className="btn primary" to="/signup">가입하기</Link>
            <Link className="btn" to="/login">로그인</Link>
          </div>
        </>}
      </section>
      {!scanBridge && <section className="card">
        <h2>사용성 실험</h2>
        <label className="toggle-row">
          <span>
            <b>실험 참여 (이 기기)</b>
            <small className="muted">조작 기록을 익명 통계로만 써요. 안 해도 모든 기능을 써요.</small>
          </span>
          <input type="checkbox" role="switch" checked={prefs.guestResearch} onChange={e => setPrefs({ guestResearch: e.target.checked })} />
        </label>
      </section>}
      <section className="card">
        <h2>이 기기의 방</h2>
        <p className="help">방 {count}개가 이 기기에 있어요.</p>
        <div className="row">
          <button className="btn" type="button" onClick={() => void exportLocal()} disabled={!count}>내려받기</button>
          <button className="btn danger" type="button" onClick={() => setConfirmClear(true)} disabled={!count}>모두 지우기</button>
        </div>
      </section>
      {confirmClear && (
        <Modal title="이 기기의 방을 모두 지울까요?" onClose={() => setConfirmClear(false)}>
          <p>방 {count}개와 저장한 배치가 지워지고 되돌릴 수 없어요.</p>
          <div className="row end">
            <button className="btn" type="button" onClick={() => setConfirmClear(false)}>취소</button>
            <button className="btn danger-fill" type="button" onClick={() => {
              localRooms.clear().then(() => { setCount(0); setConfirmClear(false); say('이 기기의 방을 지웠어요'); }, () => say('지우지 못했어요. 다시 시도해 주세요'));
            }}>모두 지우기</button>
          </div>
        </Modal>
      )}
    </>
  );
}
