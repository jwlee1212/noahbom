import { scanBridge } from '../lib/native';
import { Plus, Smartphone, ChevronRight } from 'lucide-react';
import { Diorama } from '../components/StudioArt';
import { useCallback, useEffect, useState } from 'react';
import { errorText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { isLocalId, type RoomMeta } from '../lib/rooms';
import { Link, navigate } from '../lib/router';
import { useStore } from '../lib/useStore';
import { relativeTime } from '../lib/validate';
import { AppHeader } from '../components/AppHeader';
import { MigratePrompt } from '../components/MigratePrompt';
import { Modal } from '../components/Modal';
import { PlanSvg } from '../components/PlanSvg';
import { ShareManager } from '../components/ShareManager';
import { useToast } from '../components/Toast';

const PHASE_TEXT = { room: '방 입력 중', furniture: '가구 놓는 중', plan: '가구 고르는 중', edit: '' } as const;

function StatusChip({ r }: { r: RoomMeta }) {
  const p = r.preview;
  if (!p) return null;
  if (p.phase !== 'edit') return <span className="chip"><span className="dot neutral" />{PHASE_TEXT[p.phase]}</span>;
  if (p.conflicts) return <span className="chip bad"><span className="dot" />불편 {p.conflicts}곳</span>;
  const firm = p.warnings - (p.unsure ?? 0);
  if (firm > 0) return <span className="chip warn"><span className="dot" />주의 {firm}곳{p.unsure ? ` · 확인 ${p.unsure}곳` : ''}</span>;
  if (p.unsure) return <span className="chip info"><span className="dot" />확인 필요 {p.unsure}곳</span>;
  return <span className="chip"><span className="dot" />불편한 곳이 없어요</span>;
}

export function Rooms() {
  const auth = useAuth();
  const store = useStore();
  const { say, toast } = useToast();
  const [rooms, setRooms] = useState<RoomMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<RoomMeta | null>(null);
  const [deleting, setDeleting] = useState<RoomMeta | null>(null);
  const [sharing, setSharing] = useState<RoomMeta | null>(null);
  const [name, setName] = useState('');

  const load = useCallback(() => {
    setError(null);
    store.list().then(setRooms, e => setError(errorText(e)));
  }, [store]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    try { await fn(); say(done); load(); } catch (e) { say(errorText(e)); }
  };

  return (
    <div className="screen">
      <AppHeader />
      <main className="page room-library">
        {!auth.user && (
          <div className="banner">
            <Smartphone size={17}/><span>이 기기에만 저장 중이에요</span>
            {scanBridge ? (
              <button type="button" className="link" onClick={() => void scanBridge?.postMessage({ type: 'close' })}>스캐너로 돌아가기</button>
            ) : <Link className="join" to="/signup">가입하기 <ChevronRight size={14}/></Link>}
          </div>
        )}
        <div className="page-title">
          <h1>내 방 <small>{rooms?.length}</small></h1>
          <Link className="btn primary" to="/rooms/new"><Plus size={18}/> 새 방 만들기</Link>
        </div>
        {error && (
          <div className="notice error row">
            <span>{error}</span>
            <button className="btn small" type="button" onClick={load}>다시 시도</button>
          </div>
        )}
        {!rooms && !error && <p className="help">방을 불러오는 중…</p>}
        {rooms && rooms.length === 0 && (
          <div className="empty">
            <Diorama empty host/><h2>첫 방을 만들어 볼까요?</h2><p>예시 방으로 가볍게 시작해도 좋아요.</p>
            <Link className="cta" to="/rooms/new">시작하기 <ChevronRight/></Link>
          </div>
        )}
        <ul className="room-grid">
          {rooms?.map(r => (
            <li key={r.id} className="room-card">
              <button className="room-open" type="button" onClick={() => navigate(`/rooms/${r.id}`)} aria-label={`${r.name} 열기`}>
                <div className="room-thumb">
                  {r.preview ? <PlanSvg room={r.preview.room} layout={{ furniture: r.preview.furniture }} label={`${r.name} 평면도`} /> : <span className="muted">미리보기 없음</span>}
                </div>
              </button>
              <div className="room-meta">
                <div className="room-name-row">
                  <b className="room-name">{r.name}</b>
                  {r.preview && <span className="thumbnail-size">{r.preview.room.width} × {r.preview.room.depth} cm</span>}
                  <div className="menu-wrap" onPointerDown={e => e.stopPropagation()}>
                    <button className="btn icon ghost" type="button" aria-label={`${r.name} 메뉴`} aria-expanded={menu === r.id}
                      onClick={() => setMenu(m => (m === r.id ? null : r.id))}>⋯</button>
                    {menu === r.id && (
                      <div className="menu" role="menu">
                        <button role="menuitem" type="button" onClick={() => { setMenu(null); setName(r.name); setRenaming(r); }}>이름 바꾸기</button>
                        <button role="menuitem" type="button" onClick={() => { setMenu(null); void act(() => store.duplicate(r.id), `‘${r.name}’을 복제했어요`); }}>복제</button>
                        {!isLocalId(r.id) && <button role="menuitem" type="button" onClick={() => { setMenu(null); setSharing(r); }}>공유 링크</button>}
                        <button role="menuitem" type="button" className="danger" onClick={() => { setMenu(null); setDeleting(r); }}>지우기</button>
                      </div>
                    )}
                  </div>
                </div>
                <div className="row">
                  <StatusChip r={r} />
                  <span className="muted small">{relativeTime(r.updatedAt)}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </main>

      {renaming && (
        <Modal title="방 이름 바꾸기" onClose={() => setRenaming(null)}>
          <form className="form" onSubmit={e => {
            e.preventDefault();
            const n = name.trim();
            if (!n) return;
            const r = renaming;
            setRenaming(null);
            void act(() => store.rename(r.id, n), '이름을 바꿨어요');
          }}>
            <input className="text" value={name} onChange={e => setName(e.target.value)} maxLength={40} aria-label="방 이름" />
            <div className="row end">
              <button className="btn" type="button" onClick={() => setRenaming(null)}>취소</button>
              <button className="btn primary" type="submit" disabled={!name.trim()}>바꾸기</button>
            </div>
          </form>
        </Modal>
      )}
      {deleting && (
        <Modal title={`‘${deleting.name}’을 지울까요?`} onClose={() => setDeleting(null)}>
          <p>방과 저장한 배치가 모두 지워지고 되돌릴 수 없어요.{!isLocalId(deleting.id) && ' 이 방의 공유 링크도 더 이상 열리지 않아요.'}</p>
          <div className="row end">
            <button className="btn" type="button" onClick={() => setDeleting(null)}>취소</button>
            <button className="btn danger-fill" type="button" onClick={() => { const r = deleting; setDeleting(null); void act(() => store.remove(r.id), '방을 지웠어요'); }}>지우기</button>
          </div>
        </Modal>
      )}
      {sharing && (
        <Modal title={`‘${sharing.name}’ 공유 링크`} onClose={() => setSharing(null)} wide>
          <SharingFromList room={sharing} say={say} />
        </Modal>
      )}
      <MigratePrompt onDone={load} />
      {toast}
    </div>
  );
}

function SharingFromList({ room, say }: { room: RoomMeta; say: (t: string) => void }) {
  const store = useStore();
  const [doc, setDoc] = useState<import('../lib/doc').RoomDoc | null>(null);
  useEffect(() => { store.get(room.id).then(r => setDoc(r.data), () => setDoc(null)); }, [store, room.id]);
  return <ShareManager roomId={room.id} roomName={room.name} doc={doc} say={say} />;
}
