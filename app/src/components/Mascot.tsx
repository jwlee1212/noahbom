import { usePrefs } from '../lib/prefs';

export type Mood = 'idle' | 'push' | 'wipe';

const SRC: Record<Mood, string> = { idle: '/noa/noa-wave.png', push: '/noa/noa-push.png', wipe: '/noa/noa-wipe.png' };

/** 마스코트 노아. 설정에서 끌 수 있다. 화면 읽기 프로그램에는 숨긴다. */
export function Mascot({ mood, say }: { mood: Mood; say?: string | null }) {
  const prefs = usePrefs();
  if (!prefs.mascot) return null;
  return (
    <div className={`noa noa-${mood}`} aria-hidden>
      {say && <span className="noa-say">{say}</span>}
      {(['idle', 'push', 'wipe'] as Mood[]).map(m => (
        <img key={m} src={SRC[m]} alt="" className={m === mood ? 'on' : ''} draggable={false} />
      ))}
    </div>
  );
}
