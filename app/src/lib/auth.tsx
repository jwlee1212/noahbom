import { scanBridge } from './native';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, api, onUnauthorized } from './api';

export interface User {
  id: number;
  email: string;
  nickname: string;
  researchConsent: boolean;
  createdAt: string;
}

export type AuthStatus = 'loading' | 'guest' | 'user';

interface AuthValue {
  status: AuthStatus;
  user: User | null;
  /** 서버에 닿지 않아 로그인할 수 없는 상태. */
  offline: boolean;
  /** 로그인해 있다가 세션이 끝났다(401). */
  expired: boolean;
  /** 로그인 없이 둘러보기를 골랐다(이 기기에 기억). */
  browsing: boolean;
  setBrowsing: (v: boolean) => void;
  refresh: () => Promise<User | null>;
  signedIn: (u: User) => void;
  updateUser: (u: User) => void;
  /** 서버에 로그아웃을 알리고 상태를 지운다. */
  signOut: () => Promise<void>;
  /** 탈퇴·비밀번호 재설정 뒤처럼 이미 서버 세션이 없을 때 상태만 지운다. */
  forget: () => void;
  clearExpired: () => void;
}

const Ctx = createContext<AuthValue | null>(null);
const BROWSE_KEY = 'noahbom.browse';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [offline, setOffline] = useState(false);
  const [expired, setExpired] = useState(false);
  const [browsing, setBrowsingState] = useState(() => !!scanBridge || localStorage.getItem(BROWSE_KEY) === '1');

  const setBrowsing = useCallback((v: boolean) => {
    setBrowsingState(v);
    if (v) localStorage.setItem(BROWSE_KEY, '1'); else localStorage.removeItem(BROWSE_KEY);
  }, []);

  const refresh = useCallback(async (): Promise<User | null> => {
    if (scanBridge) { setStatus('guest'); setOffline(true); return null; }
    try {
      const r = await api<{ user?: User | null }>('/api/auth/me', { quiet401: true });
      const u = r.user ?? null;
      setUser(u);
      setStatus(u ? 'user' : 'guest');
      setOffline(false);
      return u;
    } catch (e) {
      setUser(null);
      setStatus('guest');
      setOffline(e instanceof ApiError && e.offline);
      return null;
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => onUnauthorized(() => {
    setUser(prev => {
      if (prev) setExpired(true);
      return null;
    });
    setStatus('guest');
  }), []);

  const value = useMemo<AuthValue>(() => ({
    status, user, offline, expired, browsing, setBrowsing, refresh,
    signedIn: u => { setUser(u); setStatus('user'); setExpired(false); setOffline(false); },
    updateUser: u => setUser(u),
    signOut: async () => {
      try { await api('/api/auth/logout', { method: 'POST', quiet401: true }); } catch { /* 이미 끊겼으면 그대로 */ }
      setUser(null); setStatus('guest'); setBrowsing(false);
    },
    forget: () => { setUser(null); setStatus('guest'); setBrowsing(false); },
    clearExpired: () => setExpired(false),
  }), [status, user, offline, expired, browsing, setBrowsing, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('AuthProvider 밖이에요');
  return v;
}
