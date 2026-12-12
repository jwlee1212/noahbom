import { EPS } from './geometry.js';
import type { Rect, Room } from './types.js';

/**
 * 가구·고정 요소가 차지하지 않은 가장 큰 빈 직사각형(격자 단위).
 * 칸에 조금이라도 걸치면 찬 칸으로 본다(보수적).
 */
export function largestFreeRect(room: Room, occupied: Rect[], cell: number): Rect {
  const cols = Math.max(1, Math.round(room.width / cell));
  const rows = Math.max(1, Math.round(room.depth / cell));
  const cw = room.width / cols, ch = room.depth / rows;
  const full = new Uint8Array(cols * rows);
  for (const r of occupied) {
    const i0 = Math.max(0, Math.floor((r.x + EPS) / cw)), i1 = Math.min(cols - 1, Math.ceil((r.x + r.w - EPS) / cw) - 1);
    const j0 = Math.max(0, Math.floor((r.y + EPS) / ch)), j1 = Math.min(rows - 1, Math.ceil((r.y + r.h - EPS) / ch) - 1);
    for (let j = j0; j <= j1; j++) full.fill(1, j * cols + i0, j * cols + i1 + 1);
  }
  const heights = new Int32Array(cols);
  const stack = new Int32Array(cols + 1);
  let best: Rect = { x: 0, y: 0, w: 0, h: 0 };
  let bestArea = 0;

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) heights[i] = full[j * cols + i] ? 0 : heights[i]! + 1;
    // 히스토그램 최대 직사각형
    let sp = 0;
    for (let i = 0; i <= cols; i++) {
      const h = i === cols ? 0 : heights[i]!;
      while (sp && heights[stack[sp - 1]!]! >= h) {
        const top = stack[--sp]!;
        const height = heights[top]!;
        const left = sp ? stack[sp - 1]! + 1 : 0;
        const width = i - left;
        const area = width * cw * height * ch;
        if (area > bestArea + 1e-9) {
          bestArea = area;
          best = { x: left * cw, y: (j - height + 1) * ch, w: width * cw, h: height * ch };
        }
      }
      stack[sp++] = i;
    }
  }
  return best;
}
