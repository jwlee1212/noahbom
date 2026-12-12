import { useCallback, useEffect, useState, type ReactNode } from 'react';

/** 화면 아래 짧은 알림. */
export function useToast(): { say: (text: string) => void; toast: ReactNode } {
  const [t, setT] = useState<{ text: string; n: number } | null>(null);
  const say = useCallback((text: string) => setT(o => ({ text, n: (o?.n ?? 0) + 1 })), []);
  useEffect(() => {
    if (!t) return;
    const h = setTimeout(() => setT(null), 2800);
    return () => clearTimeout(h);
  }, [t]);
  return { say, toast: t ? <div className="toast" key={t.n} role="status">{t.text}</div> : null };
}
