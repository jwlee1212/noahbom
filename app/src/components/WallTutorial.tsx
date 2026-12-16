import type { Room, RoomWindow, Wall, WallSpan } from '@noahbom/engine';
import { wallLength } from '../geom';
import type { Mood } from './Mascot';
import { NoaGuide } from './NoaTutorial';

export type WallStep = 'windows' | 'windowSpot' | 'windowSize' | 'outlets' | 'outletSpot' | 'outletSize';

// Prefer an existing opening. Otherwise show a temporary example in a free stretch of wall.
function exampleWindow(room: Room): RoomWindow {
  if (room.windows?.[0]) return room.windows[0];
  let best: WallSpan = { wall: 'top', offset: 0, length: 0 };
  for (const wall of ['top', 'right', 'bottom', 'left'] as Wall[]) {
    const end = wallLength(room, wall);
    const taken = [...room.doors, ...(room.outlets ?? []), ...(room.blockedWalls ?? [])]
      .filter(s => s.wall === wall).sort((a, b) => a.offset - b.offset);
    let start = 0;
    for (const s of [...taken, { offset: end, length: 0 }]) {
      if (s.offset - start > best.length) best = { wall, offset: start, length: s.offset - start };
      start = Math.max(start, s.offset + s.length);
    }
    if (best.length >= 120) break;
  }
  if (best.length < 20) best = { wall: 'top', offset: 0, length: room.width };
  const length = Math.min(100, best.length);
  return { wall: best.wall, offset: best.offset + Math.floor((best.length - length) / 2), length, sill: 90 };
}

export function wallPreview(room: Room, step: WallStep): Room {
  if (step === 'windows') return room;
  const win = exampleWindow(room);
  const preview = room.windows?.length ? room : { ...room, windows: [win] };
  if ((step !== 'outletSpot' && step !== 'outletSize') || room.outlets?.length) return preview;
  const sill = win.sill ?? 90;
  const outlet = { wall: win.wall, offset: win.offset + Math.floor((win.length - 10) / 2), length: 10,
    height: sill >= 9 ? Math.min(30, sill - 4) : 220 };
  return { ...preview, outlets: [outlet] };
}

export function WallTutorial({ step, room, onNext, onClose }: {
  step: WallStep; room: Room; onNext: () => void; onClose: () => void;
}) {
  const instructions: Record<WallStep, [number, Mood, string, string]> = {
    windows: [1, 'idle', '창문부터 눌러 볼까요?', '내 방의 벽을 함께 살펴봐요. 안내 중에는 방이 바뀌지 않아요.'],
    windowSpot: room.windows?.length
      ? [2, 'stepback', '창문을 톡 눌러요', '벽에 있는 창문을 다시 누르면 치수를 볼 수 있어요.']
      : [2, 'push', '밝게 표시된 벽을 눌러요', '이렇게 누른 자리에 창문이 생겨요. 지금은 예시로 보여 드릴게요.'],
    windowSize: [3, 'measure', '창문 크기를 맞춰요', '벽 끝에서 창까지의 거리와 창 폭을 적어요. 높이는 바닥부터 창 아래까지 재요.'],
    outlets: [4, 'idle', '콘센트도 찾아볼까요?', '콘센트를 고르면 창문 아래에도 위치를 표시할 수 있어요.'],
    outletSpot: room.outlets?.length
      ? [5, 'stepback', '콘센트를 눌러 보세요', '작은 점 두 개가 있는 표시가 콘센트예요.']
      : [5, 'push', '여기에 콘센트를 놓아 봐요', '벽을 누른 뒤 숫자로 위치를 더 정확히 맞출 수 있어요.'],
    outletSize: [6, 'compare', '가림 알림을 고를 수 있어요', '높이는 바닥부터 콘센트 가운데까지 재요. 가구를 둘 수 없는 벽은 ‘비울 곳’으로 표시해요.'],
  };
  return <NoaGuide step={step} label="벽 설정" instruction={instructions[step]} total={6} onClose={onClose}
    onNext={step === 'windowSize' || step === 'outletSize' ? onNext : undefined}/>;
}
