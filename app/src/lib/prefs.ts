import { useSyncExternalStore } from 'react';

/** 이 기기에 저장하는 화면·소리 설정. */
export interface Prefs {
  /** 마스코트 노아 보이기. */
  mascot: boolean;
  /** 첫 편집 안내를 마치거나 건너뛴 기기. */
  editorTourSeen: boolean;
  welcomeSeen: boolean;
  wallTourSeen: boolean;
  /** 효과음. */
  sound: boolean;
  /** 움직임 줄이기: 기기 설정을 따르거나, 항상 줄이거나, 항상 보이기. */
  motion: 'system' | 'reduce' | 'full';
  /** 1인칭 시야각(도). */
  fov: number;
  /** 1인칭 걷는 속도. */
  walkSpeed: 'slow' | 'normal' | 'fast';
  lookSensitivity: number;
  personHeight: number;
  /** 로그인 없이 쓸 때 사용성 실험 참여. */
  guestResearch: boolean;
}

const KEY = 'noahbom.prefs.v1';
const DEFAULTS: Prefs = { mascot: true, editorTourSeen: false, welcomeSeen: false, wallTourSeen: false, sound: false, motion: 'system', fov: 70, walkSpeed: 'normal', lookSensitivity: 100, personHeight: 172, guestResearch: false };

function read(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Prefs>) } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

let current = read();
const listeners = new Set<() => void>();

function apply(p: Prefs): void {
  const root = document.documentElement;
  if (p.motion === 'system') delete root.dataset.motion;
  else root.dataset.motion = p.motion;
}
apply(current);

export function getPrefs(): Prefs {
  return current;
}

export function setPrefs(patch: Partial<Prefs>): void {
  current = { ...current, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* 저장 공간 없음 */ }
  apply(current);
  listeners.forEach(l => l());
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb); }, () => current);
}

/** 지금 움직임을 줄여야 하는지(설정 + 기기). */
export function reducedMotion(): boolean {
  if (current.motion === 'reduce') return true;
  if (current.motion === 'full') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}
