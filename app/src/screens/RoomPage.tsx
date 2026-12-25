import { useCallback, useEffect, useRef, useState } from 'react';
import { LayoutSession, type Layout, type Room } from '@noahbom/engine';
import { ApiError, errorText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { DEFAULT_PLAN, docFromPlan, type PlanState, type RoomDoc } from '../lib/doc';
import { track } from '../lib/events';
import {
  ConflictError, dropPending, isLocalId, keepPending, localRooms, remoteRooms, takePending,
  type RoomFull, type RoomStore,
} from '../lib/rooms';
import { Link, navigate, setNavigationBlocker } from '../lib/router';
import { Editor } from '../components/Editor';
import { FinishSheet } from '../components/FinishSheet';
import { Modal } from '../components/Modal';
import { RoomSetup } from '../components/RoomSetup';
import { useToast } from '../components/Toast';
import { EmptyRoomPlanner } from './EmptyRoomPlanner';
import { NotFound } from './NotFound';

type SaveState = 'saved' | 'dirty' | 'saving' | 'offline' | 'error' | 'conflict' | 'expired';

const SAVE_DELAY = 800;

function buildSession(d: RoomDoc): LayoutSession | null {
  if (d.phase === 'edit' && d.session) return LayoutSession.fromSnapshot({ ...d.session, room: d.room });
  if (d.phase === 'furniture') {
    const s = d.setup ?? { room: d.room, original: { furniture: [] }, working: { furniture: [] }, saves: [] };
    // 지금 방의 가구를 놓는 단계: 실제 자리를 눈대중으로 옮겨 놓는 것이라 위치 출처는 ‘눈대중’(기획서 7-1).
    return LayoutSession.fromSnapshot({ ...s, room: d.room }, undefined, 'eyeball');
  }
  return null;
}

function SaveBadge({ state, local, onRetry }: { state: SaveState; local: boolean; onRetry: () => void }) {
  switch (state) {
    case 'saved': return <span className="save-badge ok" role="status">{local ? '이 기기에 저장됨' : '저장됨'}</span>;
    case 'dirty':
    case 'saving': return <span className="save-badge" role="status">저장 중…</span>;
    case 'offline': return <button className="save-badge bad" type="button" onClick={onRetry} title="연결되면 저장해요">연결 끊김 · 다시 시도</button>;
    case 'error': return <button className="save-badge bad" type="button" onClick={onRetry}>저장 못 함 · 다시 시도</button>;
    case 'conflict': return <span className="save-badge bad" role="status">다른 곳에서 바뀜</span>;
    case 'expired': return <span className="save-badge bad" role="status">다시 로그인 필요</span>;
  }
}

export function RoomPage({ id }: { id: string }) {
  const auth = useAuth();
  const local = isLocalId(id);
  const store: RoomStore = local ? localRooms : remoteRooms;
  const { say, toast } = useToast();

  const [meta, setMeta] = useState<Omit<RoomFull, 'data'> | null>(null);
  const [doc, setDoc] = useState<RoomDoc | null>(null);
  const [session, setSession] = useState<LayoutSession | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [save, setSave] = useState<SaveState>('saved');
  const [conflict, setConflict] = useState<RoomFull | null>(null);
  const [editingWalls, setEditingWalls] = useState(false);
  const [finish, setFinish] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);

  const docRef = useRef<RoomDoc | null>(null);
  const sessionRef = useRef<LayoutSession | null>(null);
  const versionRef = useRef(0);
  const dirtyRef = useRef(false);
  const inflight = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdRef = useRef(false); // 충돌·만료: 사용자가 고를 때까지 자동 저장을 멈춘다.

  /** 문서를 통째로 바꾼다(불러오기·단계 전환). 편집 세션도 새로 만든다. */
  const replaceDoc = useCallback((d: RoomDoc) => {
    docRef.current = d;
    setDoc(d);
    const s = buildSession(d);
    sessionRef.current = s;
    setSession(s);
  }, []);

  const flushSave = useCallback(async (): Promise<void> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (inflight.current) { await inflight.current; if (!dirtyRef.current) return; }
    const d = docRef.current;
    if (!d || !dirtyRef.current || holdRef.current) return;
    dirtyRef.current = false;
    setSave('saving');
    let retry: number | null = null;
    const job = (async () => {
      try {
        const r = await store.save(id, d, versionRef.current);
        versionRef.current = r.version;
        setMeta(m => (m ? { ...m, version: r.version, updatedAt: r.updatedAt, preview: r.preview } : m));
        dropPending(id);
        setSave(dirtyRef.current ? 'dirty' : 'saved');
        if (dirtyRef.current) retry = 200;
      } catch (e) {
        dirtyRef.current = true;
        if (e instanceof ConflictError) {
          holdRef.current = true;
          setConflict(e.current);
          setSave('conflict');
          track('save_conflict');
        } else if (e instanceof ApiError && e.status === 401) {
          holdRef.current = true;
          keepPending(id, docRef.current ?? d);
          setSave('expired');
        } else if (e instanceof ApiError && e.offline) {
          keepPending(id, docRef.current ?? d);
          setSave('offline');
          retry = 5000;
        } else {
          keepPending(id, docRef.current ?? d);
          setSave('error');
          if (e instanceof ApiError && e.status >= 500) retry = 8000;
          else say(errorText(e));
        }
      }
    })();
    inflight.current = job;
    await job;
    inflight.current = null;
    if (retry !== null) timer.current = setTimeout(() => void flushSave(), retry);
  }, [id, store, say]);

  const markDirty = useCallback((delay = SAVE_DELAY) => {
    dirtyRef.current = true;
    if (holdRef.current) return;
    setSave(s => (s === 'offline' || s === 'error' ? s : 'dirty'));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushSave(), delay);
  }, [flushSave]);

  /** 편집 중 바뀐 내용(세션은 그대로). */
  const updateDoc = useCallback((d: RoomDoc) => {
    docRef.current = d;
    setDoc(d);
    markDirty();
  }, [markDirty]);

  // 불러오기 (+ 저장하지 못했던 편집 이어서 저장)
  useEffect(() => {
    let alive = true;
    store.get(id).then(r => {
      if (!alive) return;
      const { data, ...m } = r;
      setMeta(m);
      versionRef.current = r.version;
      const pend = takePending(id);
      if (pend && pend.at > Date.parse(r.updatedAt)) {
        replaceDoc(pend.data);
        markDirty(50);
        say('저장하지 못했던 편집을 이어서 저장할게요');
      } else {
        if (pend) dropPending(id);
        replaceDoc(data);
      }
      track('room_open', { phase: data.phase, local });
    }, e => { if (alive) setLoadError(e instanceof ApiError ? e : new ApiError(500, 'ERROR', errorText(e))); });
    return () => { alive = false; };
  }, [id, store, replaceDoc, markDirty, say, local]);

  // 다시 연결되면 저장
  useEffect(() => {
    const online = () => { if (dirtyRef.current) void flushSave(); };
    const hide = () => { if (dirtyRef.current && docRef.current) keepPending(id, docRef.current); };
    window.addEventListener('online', online);
    window.addEventListener('pagehide', hide);
    return () => { window.removeEventListener('online', online); window.removeEventListener('pagehide', hide); };
  }, [id, flushSave]);

  // 다시 로그인하면(같은 화면에서) 멈췄던 저장을 이어서 한다.
  useEffect(() => {
    if (auth.user && save === 'expired') { holdRef.current = false; void flushSave(); }
  }, [auth.user, save, flushSave]);

  // 화면을 떠날 때: 저장 중이면 마칠 때까지 기다렸다가 이동
  useEffect(() => {
    setNavigationBlocker((to, replace) => {
      if (holdRef.current) {
        if (docRef.current && dirtyRef.current) keepPending(id, docRef.current);
        return false;
      }
      if (!dirtyRef.current && !inflight.current) return false;
      setNavigationBlocker(null);
      void flushSave().finally(() => {
        if (dirtyRef.current && docRef.current) keepPending(id, docRef.current);
        navigate(to, { replace });
      });
      return true;
    });
    return () => {
      setNavigationBlocker(null);
      if (timer.current) clearTimeout(timer.current);
      if (dirtyRef.current && docRef.current) keepPending(id, docRef.current);
    };
  }, [id, flushSave]);

  if (loadError) {
    if (loadError.status === 401) {
      return (
        <main className="page narrow center">
          <h1>로그인하면 볼 수 있는 방이에요</h1>
          <Link className="btn primary" to={`/login?next=${encodeURIComponent(`/rooms/${id}`)}`}>로그인</Link>
        </main>
      );
    }
    if (loadError.status === 404 || loadError.status === 403 || loadError.status === 400) return <NotFound message="방을 찾을 수 없어요" />;
    return (
      <main className="page narrow center">
        <h1>방을 불러오지 못했어요</h1>
        <p className="muted">{loadError.message}</p>
        <button className="btn primary" type="button" onClick={() => location.reload()}>다시 시도</button>
      </main>
    );
  }
  if (!doc || !meta) return <main className="splash" aria-busy="true"><p className="brand">놓아봄</p></main>;

  const home = () => navigate('/rooms');
  const name = meta.name;

  const onEditorChange = () => {
    const s = sessionRef.current, d = docRef.current;
    if (!s || !d) return;
    const snap = s.snapshot();
    updateDoc(d.phase === 'edit' ? { ...d, session: snap } : { ...d, setup: snap });
  };

  const goPhase = (d: RoomDoc) => {
    replaceDoc(d);
    window.scrollTo(0, 0);
    markDirty(0);
    track('phase', { to: d.phase });
  };

  const renameModal = renaming !== null && (
    <Modal title="방 이름 바꾸기" onClose={() => setRenaming(null)}>
      <form className="form" onSubmit={async e => {
        e.preventDefault();
        const n = renaming.trim();
        if (!n) return;
        try {
          const m = await store.rename(id, n);
          setMeta(x => (x ? { ...x, name: m.name } : x));
          setRenaming(null);
          say('이름을 바꿨어요');
        } catch (err) { say(errorText(err)); }
      }}>
        <input className="text" value={renaming} onChange={e => setRenaming(e.target.value)} maxLength={40} aria-label="방 이름" />
        <div className="row end">
          <button className="btn" type="button" onClick={() => setRenaming(null)}>취소</button>
          <button className="btn primary" type="submit" disabled={!renaming.trim()}>바꾸기</button>
        </div>
      </form>
    </Modal>
  );

  const conflictModal = conflict && (
    <Modal title="다른 곳에서 먼저 바뀌었어요" modal>
      <p>이 방을 다른 기기나 창에서 먼저 저장했어요. 어느 쪽을 남길까요?</p>
      <p className="help">{new Date(conflict.updatedAt).toLocaleString('ko-KR')}에 저장된 내용이 있어요.</p>
      <div className="row end">
        <button className="btn" type="button" onClick={() => {
          holdRef.current = false;
          versionRef.current = conflict.version;
          dirtyRef.current = false;
          dropPending(id);
          const { data, ...m } = conflict;
          setMeta(m);
          replaceDoc(data);
          setConflict(null);
          setSave('saved');
          say('그쪽에서 저장한 내용을 불러왔어요');
        }}>그쪽 것 불러오기</button>
        <button className="btn primary" type="button" onClick={() => {
          holdRef.current = false;
          versionRef.current = conflict.version;
          setConflict(null);
          dirtyRef.current = true;
          void flushSave();
        }}>이 기기 것으로 덮어쓰기</button>
      </div>
    </Modal>
  );

  const extras = <>{renameModal}{conflictModal}{toast}</>;
  const badge = <>
    {doc.scan && <span className="scan-origin" title="스캔 치수에는 오차가 있을 수 있어요. 구매 전에는 실제 치수를 확인해 주세요.">스캔 추정</span>}
    <SaveBadge state={save} local={local} onRetry={() => { holdRef.current = false; void flushSave(); }} />
  </>;

  if (doc.phase === 'room') {
    return (
      <>
        <RoomSetup status={badge} onDraft={room => updateDoc({ ...doc, room,
            ...(doc.setup ? { setup: { ...doc.setup, room } } : {}) })}
          initial={doc.room} furniture={doc.setup?.working.furniture} scanned={!!doc.scan} onHome={home} startFrom={doc.startFrom} title={name}
          onNext={(room: Room) => {
            if (doc.startFrom === 'empty') goPhase({ ...doc, room, phase: 'plan', plan: doc.plan ?? DEFAULT_PLAN });
            else goPhase({ ...doc, room, phase: 'furniture', ...(doc.setup ? { setup: { ...doc.setup, room } } : {}) });
          }} />
        {extras}
      </>
    );
  }

  if (doc.phase === 'plan') {
    return (
      <>
        <EmptyRoomPlanner room={doc.room} plan={doc.plan ?? DEFAULT_PLAN} title={name} status={badge}
          onHome={home}
          onPlanChange={(plan: PlanState) => updateDoc({ ...doc, plan })}
          onBack={() => goPhase({ ...doc, phase: 'room' })}
          onChoose={(layout: Layout, how) => {
            track('plan_choose', { how });
            goPhase(docFromPlan(docRef.current ?? doc, layout));
            say(how === 'manual' ? '빈방에서 직접 놓아 보세요' : '고른 안으로 시작해요. 마음대로 옮겨 보세요');
          }} />
        {extras}
      </>
    );
  }

  if (!session) return null;

  if (editingWalls) {
    return <>
      <RoomSetup editing initial={session.room} furniture={session.working.furniture} title={name}
        earlierLayouts={[session.original.furniture, ...session.listSaves().map(save => save.layout.furniture)]}
        onHome={() => setEditingWalls(false)}
        onNext={room => {
          session.updateWalls(room);
          const snap = session.snapshot();
          updateDoc(doc.phase === 'edit'
            ? { ...doc, room: session.room, session: snap, ...(doc.setup ? { setup: { ...doc.setup, room: session.room } } : {}) }
            : { ...doc, room: session.room, setup: snap });
          setEditingWalls(false);
          say('방 설정을 반영했어요');
        }}/>
      {extras}
    </>;
  }

  if (doc.phase === 'furniture') {
    return (
      <>
        <Editor key={`setup-${doc.room.width}x${doc.room.depth}`} mode="setup" session={session} onChange={onEditorChange} onHome={home} onWalls={() => setEditingWalls(true)}
          title={name} status={badge} onTitle={() => setRenaming(name)}
          onBackToRoom={() => goPhase({ ...doc, phase: 'room', setup: session.snapshot() })}
          onFinishSetup={() => {
            const original = session.working;
            const s = new LayoutSession(doc.room, original);
            goPhase({ ...doc, phase: 'edit', setup: session.snapshot(), session: s.snapshot() });
            say('원래 방으로 저장했어요. 이제 마음껏 바꿔 보세요');
          }} />
        {extras}
      </>
    );
  }

  return (
    <>
      <Editor key="edit" mode="edit" session={session} onChange={onEditorChange} onHome={home} onWalls={() => setEditingWalls(true)}
        title={name} status={badge} onTitle={() => setRenaming(name)}
        onFinish={() => { setFinish(true); track('finish_open'); }}
        onWalk={() => navigate(`/rooms/${id}/walk`)} />
      {finish && (
        <FinishSheet roomId={id} roomName={name} local={local || !auth.user} session={session} doc={doc} say={say}
          onWalk={() => { setFinish(false); navigate(`/rooms/${id}/walk`); }}
          onClose={() => setFinish(false)} />
      )}
      {extras}
    </>
  );
}
