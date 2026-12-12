import { getPrefs } from './prefs';

/** 짧은 효과음(기본은 꺼짐). 파일 없이 WebAudio로 만든다. */
let ctx: AudioContext | null = null;

type Kind = 'tok' | 'drop' | 'nope' | 'ok';

const SHAPES: Record<Kind, { f0: number; f1: number; dur: number; type: OscillatorType; gain: number }> = {
  tok: { f0: 520, f1: 260, dur: 0.06, type: 'triangle', gain: 0.18 },
  drop: { f0: 300, f1: 160, dur: 0.09, type: 'sine', gain: 0.22 },
  nope: { f0: 220, f1: 140, dur: 0.16, type: 'square', gain: 0.06 },
  ok: { f0: 660, f1: 990, dur: 0.12, type: 'sine', gain: 0.12 },
};

export function play(kind: Kind): void {
  if (!getPrefs().sound) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const s = SHAPES[kind];
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = s.type;
    osc.frequency.setValueAtTime(s.f0, t);
    osc.frequency.exponentialRampToValueAtTime(s.f1, t + s.dur);
    g.gain.setValueAtTime(s.gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + s.dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + s.dur + 0.02);
  } catch {
    // 소리를 낼 수 없는 환경이면 조용히 넘어간다.
  }
}
