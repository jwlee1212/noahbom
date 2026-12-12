import { compareLayouts, type Layout } from '@noahbom/engine';
import type { RoomDoc } from './doc';
import type { ShareSnapshot } from './shares';

/** 공유 링크에 담을 사본: 원래 방과 (바꿔본 방 또는 저장본). */
export function shareSnapshotOf(doc: RoomDoc, which: 'working' | string = 'working'): ShareSnapshot | null {
  const s = doc.session;
  if (doc.phase !== 'edit' || !s) return null;
  const target: Layout | undefined = which === 'working' ? s.working : s.saves.find(x => x.name === which)?.layout;
  if (!target) return null;
  const cmp = compareLayouts(doc.room, s.original, target);
  return {
    v: 1, room: doc.room, original: s.original, working: target,
    label: which === 'working' ? '바꿔본 방' : which,
    summary: cmp.summary,
  };
}
