import { scanBridge } from './native';
import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

/** 아주 작은 경로 라우터(history API). */

const listeners = new Set<() => void>();
const notify = () => listeners.forEach(l => l());
window.addEventListener('popstate', notify);
if (scanBridge) window.addEventListener('hashchange', notify);
const current = () => scanBridge ? location.hash.slice(1) || '/native-scan' : location.pathname + location.search;

let blocker: ((to: string, replace: boolean) => boolean) | null = null;
/**
 * 떠나기 전에 할 일이 있으면(저장 중 등) true를 돌려 이동을 멈추는 함수를 건다.
 * 멈춘 쪽이 일을 마친 뒤 직접 navigate를 다시 부른다.
 */
export function setNavigationBlocker(fn: ((to: string, replace: boolean) => boolean) | null): void {
  blocker = fn;
}

export function navigate(to: string, opts: { replace?: boolean } = {}): void {
  if (blocker && blocker(to, !!opts.replace)) return;
  if (to === current()) { notify(); return; }
  if (scanBridge) to = '#' + to;
  if (opts.replace) history.replaceState(null, '', to);
  else history.pushState(null, '', to);
  window.scrollTo(0, 0);
  notify();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export interface Loc {
  path: string;
  query: URLSearchParams;
}

let cachedKey = '';
let cached: Loc = { path: '/', query: new URLSearchParams() };
function snapshot(): Loc {
  const key = current();
  if (key !== cachedKey) {
    cachedKey = key;
    const url = scanBridge ? new URL(key, 'https://editor.invalid') : location;
    cached = { path: url.pathname, query: new URLSearchParams(url.search) };
  }
  return cached;
}

export function useLocation(): Loc {
  return useSyncExternalStore(subscribe, snapshot);
}

/** '/rooms/:id' 같은 패턴과 경로를 맞춰 본다. */
export function match(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/').filter(Boolean), b = path.split('/').filter(Boolean);
  if (a.length !== b.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!, v = b[i]!;
    if (p.startsWith(':')) params[p.slice(1)] = decodeURIComponent(v);
    else if (p !== v) return null;
  }
  return params;
}

export function Link({ to, replace, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; replace?: boolean }) {
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to, replace ? { replace } : {});
  };
  return <a href={scanBridge ? '#' + to : to} onClick={go} {...rest} />;
}
