import { recommend, type RecommendInput, type RecommendResult } from '@noahbom/engine';

export type RecommendRequest = Omit<RecommendInput, 'onProgress' | 'now'>;

/** 추천을 Web Worker에서 돌린다. 워커를 못 쓰면 화면 스레드에서 돌린다. */
export function runRecommend(input: RecommendRequest, onProgress: (p: number) => void): { promise: Promise<RecommendResult>; cancel: () => void } {
  let worker: Worker | null = null;
  let cancelled = false;
  const promise = new Promise<RecommendResult>((resolve, reject) => {
    try {
      worker = new Worker(new URL('../workers/recommend.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      worker = null;
    }
    if (!worker) {
      setTimeout(() => {
        if (cancelled) return;
        try { resolve(recommend({ ...input, onProgress })); } catch (e) { reject(e); }
      }, 30);
      return;
    }
    worker.onmessage = (e: MessageEvent<{ type: string; p?: number; res?: RecommendResult; message?: string }>) => {
      if (e.data.type === 'progress') onProgress(e.data.p ?? 0);
      else if (e.data.type === 'done') { resolve(e.data.res!); worker?.terminate(); }
      else { reject(new Error(e.data.message)); worker?.terminate(); }
    };
    worker.onerror = () => {
      // 워커를 띄우지 못했으면(오래된 브라우저 등) 화면 스레드에서 계산한다.
      worker?.terminate();
      if (cancelled) return;
      try { resolve(recommend({ ...input, onProgress })); } catch (e) { reject(e); }
    };
    worker.postMessage({ id: 1, input });
  });
  return {
    promise,
    cancel: () => { cancelled = true; worker?.terminate(); },
  };
}
