import { usePrefs } from '../lib/prefs';

/** idle 손 흔들기 · push 밀기(끌 때) · wipe 땀 닦기(문제가 풀림) · stepback 한 걸음 물러서기(눌러 보기) · measure 줄자(실측) · compare 비교. */
export type Mood = 'idle' | 'push' | 'wipe' | 'stepback' | 'measure' | 'compare';

const SRC: Record<Mood, string> = {
  idle: '/noa/noa-wave.png', push: '/noa/noa-push.png', wipe: '/noa/noa-wipe.png',
  stepback: '/noa/noa-stepback.png', measure: '/noa/noa-measure.png', compare: '/noa/noa-compare.png',
};
const MOODS = Object.keys(SRC) as Mood[];

/** 마스코트 노아. 설정에서 끌 수 있다. 화면 읽기 프로그램에는 숨긴다. */
export function Mascot({ mood, say }: { mood: Mood; say?: string | null }) {
  const prefs = usePrefs();
  if (!prefs.mascot) return null;
  return (
    <div className={`noa noa-${mood}`} aria-hidden>
      {say && <span className="noa-say">{say}</span>}
      {MOODS.map(m => (
        <img key={m} src={SRC[m]} alt="" className={m === mood ? 'on' : ''} draggable={false} />
      ))}
    </div>
  );
}
