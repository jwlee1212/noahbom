import type { DimLine } from '@noahbom/engine';

/** 치수 글자 폭 어림(10px 굵은 글씨, cm 단위). 그림 범위를 잡을 때 쓴다. */
export function labelWidth(text: string): number {
  let w = 0;
  for (const ch of text) w += /[\u3131-\uD79D]/.test(ch) ? 10 : ch === ' ' ? 3 : 6;
  return w;
}

/** 치수선: 양 끝 눈금 + 가운데 글자. offset 방향으로 띄워 그린다. */
export function Dimension({ d, gap = 14, tone = 'navy' }: { d: DimLine; gap?: number; tone?: 'navy' | 'warn' }) {
  const ox = d.offset.x * gap, oy = d.offset.y * gap;
  const a = { x: d.from.x + ox, y: d.from.y + oy }, b = { x: d.to.x + ox, y: d.to.y + oy };
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const nx = -(b.y - a.y) / len * 4, ny = (b.x - a.x) / len * 4;
  // 세로 치수는 글자도 세워서 선을 따라 쓴다(옆으로 길게 삐져나오지 않게).
  const vertical = Math.abs(b.y - a.y) > Math.abs(b.x - a.x);
  const tx = mx + d.offset.x * 9, ty = my + d.offset.y * 9;
  return (
    <g className={`dimline ${tone}`}>
      <line x1={d.from.x} y1={d.from.y} x2={a.x} y2={a.y} className="ext" />
      <line x1={d.to.x} y1={d.to.y} x2={b.x} y2={b.y} className="ext" />
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
      <line x1={a.x - nx} y1={a.y - ny} x2={a.x + nx} y2={a.y + ny} />
      <line x1={b.x - nx} y1={b.y - ny} x2={b.x + nx} y2={b.y + ny} />
      <text x={tx} y={ty + 3.5} textAnchor="middle" transform={vertical ? `rotate(-90 ${tx} ${ty})` : undefined}>{d.label}</text>
    </g>
  );
}
