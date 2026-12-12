import { useState } from 'react';
import { ApiError, errorText } from '../lib/api';
import { useAuth } from '../lib/auth';
import { localRooms, remoteRooms } from '../lib/rooms';
import { Modal } from './Modal';

const LATER = 'noahbom.migrate.later';

/** 로그인·가입 직후 이 기기에 둘러보기 방이 있으면 내 계정으로 옮길지 묻는다. */
export function MigratePrompt({ onDone }: { onDone: () => void }) {
  const auth = useAuth();
  const [count] = useState(() => localRooms.count());
  const [later, setLater] = useState(() => sessionStorage.getItem(LATER) === '1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);

  if (!auth.user || count === 0 || later) return null;

  const move = async () => {
    setBusy(true); setError(null);
    try {
      const list = await localRooms.list();
      let moved = 0;
      for (const m of list) {
        const r = await localRooms.get(m.id);
        await remoteRooms.create(r.name, r.data);
        await localRooms.remove(m.id);
        moved++;
        setProgress(moved);
      }
      onDone();
      setLater(true);
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'ROOM_LIMIT' ? `${e.message} 옮기지 못한 방은 이 기기에 그대로 있어요.` : errorText(e));
      onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="이 기기에 있던 방을 옮길까요?" modal>
      <p>로그인 없이 만든 방 {count}개가 이 기기에 있어요. 내 계정으로 옮기면 다른 기기에서도 이어서 하고, 공유 링크도 만들 수 있어요.</p>
      {busy && <p className="help">옮기는 중… {progress}/{count}</p>}
      {error && <p className="notice error">{error}</p>}
      <div className="row end">
        <button className="btn" type="button" disabled={busy} onClick={() => { sessionStorage.setItem(LATER, '1'); setLater(true); }}>나중에</button>
        <button className="btn primary" type="button" disabled={busy} onClick={() => void move()}>방 {count}개 옮기기</button>
      </div>
    </Modal>
  );
}
