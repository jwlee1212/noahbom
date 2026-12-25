import { scanBridge } from '../lib/native';
import { useEffect, useRef, useState } from 'react';
import { LayoutSession, readScan, scanPlan, withJosa, type RoomScan } from '@noahbom/engine';
import { PlanSvg } from '../components/PlanSvg';
import fixture from '../fixtures/scan.json';
import { useAuth } from '../lib/auth';
import type { RoomDoc } from '../lib/doc';
import { errorText } from '../lib/api';
import { usePrefs } from '../lib/prefs';
import { localRooms, findScanRoom, type RoomMeta } from '../lib/rooms';
import { Link, navigate } from '../lib/router';
import { useStore } from '../lib/useStore';

export function Scan() {
  const auth = useAuth();
  const prefs = usePrefs();
  const store = useStore();
  const input = useRef<HTMLInputElement>(null);
  const [scan, setScan] = useState<RoomScan | null>(null);
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');
  /** 같은 스캔으로 이미 만든 방. 있으면 새로 만들지 않고 그 방을 연다. */
  const [existing, setExisting] = useState<RoomMeta | null>(null);
  const plan = scan && scanPlan(scan);
  const desk = plan?.layout.furniture[0];
  const sample = scan?.scanId === fixture.scanId;
  const back = auth.user || auth.browsing ? '/rooms/new' : '/welcome';

  useEffect(() => {
    setExisting(null);
    if (!scan) return;
    let live = true;
    findScanRoom(store, scan.scanId).then(r => { if (live) setExisting(r); }, () => undefined);
    return () => { live = false; };
  }, [scan, store]);

  async function load(file: File) {
    setError('');
    setBusy(true);
    try {
      if (file.size > 65536) throw new Error('파일이 너무 커요. 놓아봄에서 저장한 JSON 파일을 선택해 주세요.');
      setScan(readScan(JSON.parse(await file.text())));
    } catch (err) {
      setError(err instanceof Error && !(err instanceof SyntaxError) ? err.message : '파일을 읽을 수 없어요. JSON 파일을 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!plan || !scan || busy || (auth.user && !consent)) return;
    setBusy(true);
    setError('');
    try {
      // 저장 직전에 한 번 더: 다른 탭에서 같은 스캔을 막 가져왔을 수 있다.
      const dup = await findScanRoom(store, scan.scanId);
      if (dup) { navigate('/rooms/' + dup.id, { replace: true }); return; }
      const saved = await store.create(sample ? '스캔 예시 방' : '스캔한 내 방', scanDocument(scan));
      if (!auth.user) auth.setBrowsing(true);
      navigate('/rooms/' + saved.id, { replace: true });
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <main className="scan-page">
      <nav><Link className="brand-btn" to={back}>놓아봄</Link><Link className="link" to={back}>돌아가기</Link></nav>
      <section className="scan-sheet">
        <div className="scan-art">
          {plan ? <PlanSvg room={plan.room} layout={plan.layout} label="스캔한 방 미리보기" />
            : prefs.mascot ? <img src="/noa/noa-scan.png" alt="" /> : <span>놓아봄</span>}
        </div>
        <div className="scan-info">
          <span className="scan-mark">{!scan ? 'iPhone 스캔' : sample ? '가상 예시 · 실측 아님' : '스캔 추정값'}</span>
          {scan && plan ? <>
            <h1>내 방과 닮았나요?</h1>
            <dl>
              <div><dt>방 가로 × 세로</dt><dd>{plan.room.width} × {plan.room.depth} cm</dd></div>
              {desk && <div><dt>책상 폭 × 깊이</dt><dd>{desk.width} × {desk.depth} cm</dd></div>}
              {desk && <div><dt>책상 높이</dt><dd>{Math.round(scan.furniture[0]!.height)} cm</dd></div>}
            </dl>
            <p>첫 번째 벽이 위쪽이에요. 다음 화면에서 방 크기를 고치고 방문을 놓은 뒤 {desk ? '책상 위치와 방향을 확인' : '가구를 추가'}해 주세요.</p>
            <p className="muted">1cm 단위로 표시해요. 스캔 오차가 있을 수 있어 구매 전에는 직접 재 주세요.</p>
            {!existing && (auth.user ? <label><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> 방 치수와 가구 정보를 내 계정에 업로드해 저장할게요.</label>
              : <small>이 브라우저에만 저장해요.</small>)}
            {existing ? <>
              <p className="notice" role="status">이 스캔으로 만든 {withJosa(`‘${existing.name}’`, '이/가')} 이미 있어요. 같은 스캔으로 방을 또 만들지 않아요.</p>
              <button className="btn big primary" onClick={() => navigate('/rooms/' + existing.id)}>‘{existing.name}’ 열기</button>
            </> : <button className="btn big primary" disabled={busy || (!!auth.user && !consent)} onClick={save}>저장하고 방문 놓기</button>}
            <button className="link" disabled={busy} onClick={() => { setError(''); setConsent(false); setScan(null); }}>다른 파일 선택</button>
          </> : <>
            <h1>스캔한 방을<br />모형으로 옮겨 볼까요?</h1>
            <p>iPhone용 놓아봄 스캐너에서 바닥과 벽 네 면을 짚고 저장한 파일을 열어 주세요. 책상도 한 개까지 함께 가져올 수 있어요.</p>
            <p className="muted">웹에서는 카메라를 켜지 않아요. 파일을 선택하면 저장 전에 먼저 도면을 보여드려요.</p>
            <input type="file" hidden ref={input} accept=".json,application/json" aria-label="놓아봄 스캔 파일" onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void load(file);
            }} />
            <button className="btn big primary" disabled={busy} onClick={() => input.current?.click()}>스캔 파일 열기 (.json)</button>
            <button className="btn big" disabled={busy} onClick={() => { setError(''); setScan(readScan(fixture)); }}>파일 없이 예시로 체험하기</button>
          </>}
          {error && <p className="notice error" role="alert">{error}</p>}
        </div>
      </section>
    </main>
  );
}

function scanDocument(scan: RoomScan): RoomDoc {
  const { room, layout } = scanPlan(scan);
  return {
    v: 2, phase: 'room', startFrom: 'current', room, scan,
    setup: new LayoutSession(room, layout).snapshot(),
  };
}

async function receiveScan() {
  if (!scanBridge) throw new Error('스캐너를 열어 주세요.');
  const raw = await scanBridge.postMessage({ type: 'ready' });
  if (raw === null) return '/rooms';
  let scan: RoomScan;
  try { scan = readScan(raw); }
  catch { throw new Error('스캔한 치수나 책상 위치를 확인할 수 없어요. 다시 측정해 주세요.'); }
  const room = await localRooms.create('스캔한 내 방', scanDocument(scan));
  await scanBridge.postMessage({ type: 'saved', scanId: scan.scanId });
  return '/rooms/' + room.id;
}

export function NativeScan() {
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  const pending = useRef<Promise<string> | null>(null);
  useEffect(() => {
    let live = true;
    pending.current ??= receiveScan();
    pending.current.then(path => {
      if (live) navigate(path, { replace: true });
    }, e => {
      if (live) { pending.current = null; setError(e instanceof Error ? e.message : errorText(e)); }
    });
    return () => { live = false; };
  }, [attempt]);
  return <main className="scan-page"><section className="scan-sheet">
    {error ? <>
      <h1>방을 열지 못했어요</h1><p role="alert">{error}</p>
      <button className="btn primary" onClick={() => { setError(''); retry(n => n + 1); }}>다시 시도</button>
      <Link to="/rooms" replace>저장한 방 관리하기</Link>
      <button className="link" onClick={() => void scanBridge?.postMessage({ type: 'close' })}>스캐너로 돌아가기</button>
    </> : <p role="status">내 방을 열고 있어요…</p>}
  </section></main>;
}
