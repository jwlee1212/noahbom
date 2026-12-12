/// <reference lib="webworker" />
import { recommend, type RecommendInput } from '@noahbom/engine';

type Msg = { id: number; input: Omit<RecommendInput, 'onProgress' | 'now'> };

self.onmessage = (e: MessageEvent<Msg>) => {
  const { id, input } = e.data;
  let last = 0;
  try {
    const res = recommend({
      ...input,
      onProgress: p => {
        if (p - last >= 0.02 || p === 1) { last = p; self.postMessage({ id, type: 'progress', p }); }
      },
    });
    self.postMessage({ id, type: 'done', res });
  } catch (err) {
    self.postMessage({ id, type: 'error', message: String((err as Error)?.message ?? err) });
  }
};
