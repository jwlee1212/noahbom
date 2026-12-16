import { useLayoutEffect, useRef } from 'react';

/** Animate only the colored background. Labels, focus rings and touch targets stay put. */
export function useTabSlide<T extends HTMLElement>(selection: string) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const track = ref.current;
    const tab = track?.querySelector<HTMLElement>('button[aria-pressed="true"]');
    if (!track || !tab) return;
    const measure = () => {
      track.style.setProperty('--tab-x', tab.offsetLeft + 'px');
      track.style.setProperty('--tab-y', tab.offsetTop + 'px');
      track.style.setProperty('--tab-w', tab.offsetWidth + 'px');
      track.style.setProperty('--tab-h', tab.offsetHeight + 'px');
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    observer.observe(tab);
    return () => observer.disconnect();
  }, [selection]);
  return ref;
}
