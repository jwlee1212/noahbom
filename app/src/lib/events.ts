import { api } from './api';

/**
 * 사용성 실험 기록(기획서 8절). 동의한 경우에만 모아서 보낸다.
 * 이메일·닉네임은 넣지 않는다. 기기마다 무작위 anonId, 페이지를 열 때마다 sessionId.
 */

interface Ev { type: string; at: number; data?: Record<string, unknown> }

const ANON_KEY = 'noahbom.anon';
function randomId(): string {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
}
function anonId(): string {
  let v = localStorage.getItem(ANON_KEY);
  if (!v) { v = randomId(); localStorage.setItem(ANON_KEY, v); }
  return v;
}
const sessionId = randomId();

let consent: () => boolean = () => false;
/** 지금 기록해도 되는지 알려 주는 함수를 건다(로그인 사용자 동의 또는 둘러보기 동의). */
export function setConsentSource(fn: () => boolean): void {
  consent = fn;
}

let queue: Ev[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

export function track(type: string, data?: Record<string, unknown>): void {
  if (!consent()) return;
  queue.push({ type: type.slice(0, 40), at: Date.now(), ...(data ? { data } : {}) });
  if (queue.length >= 40) void flush();
  else if (!timer) timer = setTimeout(() => void flush(), 5000);
}

export async function flush(keepalive = false): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!queue.length) return;
  if (!consent()) { queue = []; return; }
  const batch = queue.slice(0, 50);
  queue = queue.slice(50);
  try {
    await api('/api/events', { method: 'POST', body: { anonId: anonId(), sessionId, consent: true, events: batch }, keepalive, quiet401: true });
  } catch {
    // 기록은 잃어도 괜찮다(편집에는 영향 없음).
  }
  if (queue.length) void flush(keepalive);
}

window.addEventListener('pagehide', () => void flush(true));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flush(true); });
