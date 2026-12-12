/**
 * 화면의 SVG를 PNG로 그린다. CSS 변수·클래스로 칠한 색은 SVG를 이미지로 바꾸면 사라지므로,
 * 화면에 그려진 계산된 스타일을 요소마다 속성으로 옮겨 적은 사본을 그린다.
 */

const PROPS = [
  'fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'stroke-opacity',
  'opacity', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline', 'paint-order', 'visibility', 'display',
] as const;

function inlineStyles(src: Element, dst: Element): void {
  const cs = getComputedStyle(src);
  const style: string[] = [];
  for (const p of PROPS) {
    const v = cs.getPropertyValue(p);
    if (v) style.push(`${p}:${v}`);
  }
  // 애니메이션·전환 중간 모습이 찍히지 않게 끈다.
  style.push('animation:none', 'transition:none');
  if (cs.filter && cs.filter !== 'none') style.push(`filter:${cs.filter}`);
  dst.setAttribute('style', style.join(';'));
  for (let i = 0; i < src.children.length; i++) {
    const s = src.children[i]!, d = dst.children[i];
    if (d) inlineStyles(s, d);
  }
}

/** SVG 요소를 지정한 픽셀 크기의 이미지로. */
export async function svgToImage(svg: SVGSVGElement, width: number): Promise<HTMLImageElement> {
  const vb = svg.viewBox.baseVal;
  const height = Math.round(width * (vb.height / vb.width));
  const clone = svg.cloneNode(true) as SVGSVGElement;
  inlineStyles(svg, clone);
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  const text = new XMLSerializer().serializeToString(clone);
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > maxWidth && line) { lines.push(line); line = w; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export interface CompareImageInput {
  title: string;
  left: { label: string; svg: SVGSVGElement };
  right: { label: string; svg: SVGSVGElement };
  lines: string[];
  footer: string;
}

/** 원래 방과 바꿔본 방을 나란히 그린 비교 이미지(PNG). */
export async function compareImage(input: CompareImageInput): Promise<Blob> {
  const scale = 2;
  const W = 1200, pad = 40, gap = 32;
  const planW = (W - pad * 2 - gap) / 2;
  const [a, b] = await Promise.all([svgToImage(input.left.svg, planW * scale), svgToImage(input.right.svg, planW * scale)]);
  const planH = Math.max(a.height, b.height) / scale;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = '500 18px "IBM Plex Sans KR", sans-serif';
  const textLines = input.lines.flatMap(l => wrap(ctx, `· ${l}`, W - pad * 2));
  const H = pad + 44 + 34 + planH + 28 + textLines.length * 30 + 40 + pad;
  canvas.width = W * scale;
  canvas.height = H * scale;
  ctx.scale(scale, scale);

  ctx.fillStyle = '#eef0f5';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#3e4a7a';
  ctx.font = '30px "Jua", sans-serif';
  ctx.fillText(input.title, pad, pad + 30);

  let y = pad + 44 + 24;
  ctx.font = '600 17px "IBM Plex Sans KR", sans-serif';
  ctx.fillStyle = '#232845';
  ctx.fillText(input.left.label, pad, y);
  ctx.fillText(input.right.label, pad + planW + gap, y);
  y += 10;
  const card = (x: number) => {
    ctx.fillStyle = '#e3e6ef';
    ctx.beginPath();
    ctx.roundRect(x - 8, y - 8 + 6, planW + 16, planH + 16, 14);
    ctx.fill();
  };
  card(pad); card(pad + planW + gap);
  ctx.drawImage(a, pad, y + 6, planW, a.height / scale);
  ctx.drawImage(b, pad + planW + gap, y + 6, planW, b.height / scale);
  y += planH + 28 + 20;

  ctx.font = '500 18px "IBM Plex Sans KR", sans-serif';
  ctx.fillStyle = '#232845';
  for (const l of textLines) { ctx.fillText(l, pad, y); y += 30; }
  ctx.font = '14px "IBM Plex Sans KR", sans-serif';
  ctx.fillStyle = '#5d6385';
  ctx.fillText(input.footer, pad, H - pad + 6);

  return await new Promise<Blob>((resolve, reject) => canvas.toBlob(b2 => (b2 ? resolve(b2) : reject(new Error('이미지를 만들 수 없어요'))), 'image/png'));
}
