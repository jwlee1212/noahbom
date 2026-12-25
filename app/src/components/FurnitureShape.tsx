import { DEFAULT_CRITERIA, hasFurnitureDoors, chairOf, footprint, leafLayout, type Furniture, type Verdict } from '@noahbom/engine';
import type { CSSProperties } from 'react';
import { isExtra, TONES } from '../furnitureDesign';
import { ExtraFurniture } from './ExtraFurniture';
import { furnitureMatrix } from '../geom';
import { MarkGlyph, type Mark } from '../verdict';

/**
 * 앞면 높이(cm, 그림용). 살짝 기울인 탑뷰라서 윗면은 이만큼 납작하게 눌러 그리고,
 * 그 아래에 앞면을 붙인다. 판정은 바닥 자리(footprint) 그대로 하므로 그림 전체는 자리 안에 들어간다.
 */
const FRONT: Partial<Record<Furniture['kind'], number>> = { bed: 12, desk: 12, wardrobe: 24 };

/** bad·warn은 예전 두 단계(끌 때 빨강/초록 등). 판정(Verdict)을 그대로 넣으면 판정별 색·모양으로 그린다. */
export type ShapeState = 'normal' | 'bad' | 'warn' | 'ok' | Verdict;

/** 눌러 보기 상태(기획서 4-3 ③). */
export interface Pose {
  /** 책상 앞면에서 의자 뒤 끝까지(cm). 없으면 넣어 둔 자리. */
  chair?: number;
  /** 여닫이 문짝마다 열린 각도(°). */
  leaves?: number[];
  /** 슬라이딩 문을 밀어 연 상태. */
  slide?: boolean;
}

interface Props {
  f: Furniture;
  state: ShapeState;
  selected: boolean;
  /** 의자·문 상태. */
  pose?: Pose;
}

const OUTLINE: Record<Exclude<ShapeState, 'normal'>, string> = {
  bad: 'var(--bad)', collision: 'var(--bad)', blocked: 'var(--blocked)', conditional: 'var(--cond)',
  warn: 'var(--warn)', tight: 'var(--warn)', uncertain: 'var(--unsure)', ok: 'var(--good)',
};

function markOf(state: ShapeState): Mark | null {
  if (state === 'normal') return null;
  if (state === 'bad') return 'collision';
  if (state === 'warn') return 'tight';
  return state;
}

/** 화면 아래쪽(보는 사람 쪽)을 향한 면. */
type Facing = 'front' | 'back' | 'side';
function facingOf(f: Furniture): Facing {
  return f.rotation === 0 ? 'front' : f.rotation === 180 ? 'back' : 'side';
}

const INK = { stroke: 'var(--ink)', strokeWidth: 1 } as const;

/* ───────────── 윗면 (가구 기준 좌표: 폭 W × 깊이 D, 앞면이 v = D) ───────────── */

function BedTop({ f }: { f: Furniture }) {
  const W = f.width, D = f.depth;
  const ph = Math.min(26, D * 0.14);
  const two = W >= 140;
  const pw = two ? (W - 30) / 2 : Math.min(W - 24, 80);
  const yb = 14 + ph + 9;
  return (
    <g>
      <rect width={W} height={D} rx={9} fill="var(--bed-frame)" {...INK} />
      <rect x={2} y={2} width={W - 4} height={10} rx={5} fill="var(--bed-head)" />
      <rect x={5} y={9} width={W - 10} height={D - 14} rx={8} fill="var(--mattress)" stroke="var(--ink)" strokeWidth={0.7} />
      {(two ? [12, 18 + pw] : [(W - pw) / 2]).map(px => (
        <g key={px}>
          <rect x={px} y={14} width={pw} height={ph} rx={9} fill="var(--pillow)" stroke="var(--ink)" strokeWidth={0.8} />
          <path d={`M${px + 8} ${14 + ph / 2}h${pw - 16}`} stroke="var(--pillow-crease)" strokeWidth={1.2} strokeLinecap="round" />
        </g>
      ))}
      <rect x={4} y={yb} width={W - 8} height={D - yb - 4} rx={9} fill="var(--blanket)" stroke="var(--ink)" strokeWidth={0.8} />
      <rect x={4} y={yb} width={W - 8} height={13} rx={6} fill="var(--blanket-turn)" stroke="var(--ink)" strokeWidth={0.7} />
      {[0.45, 0.7].map(t => (
        <path key={t} d={`M14 ${yb + 13 + (D - yb - 17) * t}H${W - 14}`} stroke="var(--blanket-stitch)" strokeWidth={1.2}
          strokeDasharray="3 4" strokeLinecap="round" />
      ))}
    </g>
  );
}

function DeskTop({ f }: { f: Furniture }) {
  const W = f.width, D = f.depth;
  const lw = Math.min(36, W * 0.32), lh = Math.min(24, D * 0.42);
  const lx = W * 0.46 - lw / 2;
  return (
    <g>
      <rect width={W} height={D} rx={5} fill="var(--desk)" {...INK} />
      <path d={`M8 ${D * 0.36}H${W * 0.34}M${W * 0.58} ${D * 0.72}H${W - 10}`} stroke="var(--desk-grain)" strokeWidth={1.1} strokeLinecap="round" />
      {/* 노트북: 화면은 뒤쪽 가는 막대, 키보드는 앞쪽 판 */}
      <rect x={lx} y={7} width={lw} height={lh} rx={3} fill="var(--laptop)" stroke="var(--ink)" strokeWidth={0.7} />
      <rect x={lx + 1} y={6} width={lw - 2} height={3.5} rx={1.5} fill="var(--laptop-screen)" />
      <rect x={lx + lw * 0.3} y={7 + lh - 7} width={lw * 0.4} height={4} rx={1.5} fill="var(--laptop-pad)" />
      {/* 화분 */}
      <circle cx={Math.max(11, W * 0.12)} cy={13} r={7} fill="var(--plant)" stroke="var(--ink)" strokeWidth={0.7} />
      <circle cx={Math.max(11, W * 0.12) - 2} cy={11.5} r={2.6} fill="var(--plant-light)" />
      {/* 머그 */}
      <circle cx={W * 0.84} cy={D * 0.38} r={5} fill="var(--mug)" stroke="var(--ink)" strokeWidth={0.7} />
      <circle cx={W * 0.84} cy={D * 0.38} r={2.6} fill="var(--mug-in)" />
    </g>
  );
}

function Chair({ f, reach }: { f: Furniture; reach?: number }) {
  const W = f.width, D = f.depth;
  const ch = chairOf(f, DEFAULT_CRITERIA);
  const s = Math.min(44, W * 0.45, ch.width * 0.8);
  // 등받이 끝이 판정의 의자 끝(책상 앞면 + 넣은 길이)에 오도록 그린다. 빼면 그만큼 앞으로 민다.
  const H = s * 0.86 + 7;
  const pull = Math.max(0, (reach ?? ch.inReach) - ch.inReach);
  const x = W / 2 - s / 2, y = D + ch.inReach - H;
  return (
    <g className="chair" style={{ transform: `translate(0px, ${pull}px)` }}>
      <rect x={x + 2} y={y + 4} width={s} height={s * 0.92} rx={11} fill="var(--soft-shadow)" />
      <rect x={x} y={y} width={s} height={s * 0.86} rx={11} fill="var(--chair)" {...INK} />
      <rect x={x + 5} y={y + 5} width={s - 10} height={s * 0.86 - 14} rx={8} fill="var(--chair-seat)" />
      <rect x={x + 2} y={y + s * 0.86 - 2} width={s - 4} height={9} rx={4.5} fill="var(--chair-back)" {...INK} strokeWidth={0.8} />
    </g>
  );
}

function WardrobeTop({ f, motion }: { f: Furniture; motion: boolean }) {
  const W = f.width, D = f.depth;
  const sliding = f.doorType === 'sliding';
  const leaves = leafLayout(f, DEFAULT_CRITERIA).length;
  return (
    <g>
      <rect width={W} height={D} rx={5} fill="var(--wardrobe)" {...INK} />
      <rect x={4} y={4} width={W - 8} height={D - 13} rx={3.5} fill="var(--wardrobe-top)" />
      <path d={`M8 7H${W - 8}`} stroke="var(--highlight)" strokeWidth={1.6} strokeLinecap="round" />
      {sliding ? (
        <g>
          <rect className="slide" style={{ transform: `translateX(${motion ? W * 0.42 : 0}px)` }}
            x={2} y={D - 9} width={W * 0.55 - 2} height={4.5} rx={2} fill="var(--wardrobe-door)" stroke="var(--ink)" strokeWidth={0.7} />
          <rect x={W * 0.45} y={D - 5} width={W * 0.55 - 2} height={4.5} rx={2} fill="var(--wardrobe-door)" stroke="var(--ink)" strokeWidth={0.7} />
        </g>
      ) : (
        !motion && Array.from({ length: leaves }, (_, i) => (
          <rect key={i} x={i * (W / leaves) + 1} y={D - 5} width={W / leaves - 2} height={4.5} rx={1.5}
            fill="var(--wardrobe-door)" stroke="var(--ink)" strokeWidth={0.7} />
        ))
      )}
    </g>
  );
}

/** 여닫이 문짝. 동작 공간과 맞도록 납작하게 누르지 않은 바닥 좌표에, 판정과 같은 문짝 나눔·경첩으로 그린다. */
function WardrobeLeaves({ f, angles }: { f: Furniture; angles: number[] }) {
  const D = f.depth;
  const open = angles.some(a => a > 0);
  return (
    <g className={`leaves ${open ? 'open' : ''}`}>
      {leafLayout(f, DEFAULT_CRITERIA).map((l, i) => {
        const ang = angles[i] ?? 0;
        const sign = l.hingeU === l.u0 ? 1 : -1;
        return (
          <g key={i} className="leaf" style={{ transformOrigin: `${l.hingeU}px ${D}px`, transform: `rotate(${sign * ang}deg)` }}>
            <rect x={l.u0} y={D - 4} width={l.u1 - l.u0} height={4} rx={1.5} fill="var(--wardrobe-door)" stroke="var(--ink)" strokeWidth={0.8} />
          </g>
        );
      })}
    </g>
  );
}

/* ───────────── 앞면 (화면 좌표: x, y, 폭 w, 높이 h) ───────────── */

interface FaceProps { f: Furniture; x: number; y: number; w: number; h: number; motion: boolean }

function BedFace({ f, x, y, w, h }: FaceProps) {
  const facing = facingOf(f);
  if (facing === 'back') {
    return (
      <g>
        <rect x={x} y={y} width={w} height={h} rx={3} fill="var(--bed-head-front)" {...INK} />
        {[0.25, 0.5, 0.75].map(t => <path key={t} d={`M${x + w * t} ${y + 3}v${h - 6}`} stroke="var(--bed-head)" strokeWidth={1.4} strokeLinecap="round" />)}
      </g>
    );
  }
  // 이불이 앞면으로 살짝 흘러내린 모양. 옆면이면 머리 쪽은 비운다.
  const headLeft = f.rotation === 270;
  const dx = facing === 'side' ? (headLeft ? 34 : 4) : 4;
  const dw = facing === 'side' ? w - 38 : w - 8;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={3} fill="var(--front-bed)" {...INK} />
      <path d={`M${x + dx} ${y}h${dw}v${h * 0.5}q0 3 -3 3h${-(dw - 6)}q-3 0 -3 -3z`} fill="var(--blanket-side)" stroke="var(--ink)" strokeWidth={0.7} />
    </g>
  );
}

function DeskFace({ f, x, y, w, h }: FaceProps) {
  const leg = 5;
  return (
    <g>
      <rect x={x + 2} y={y} width={leg} height={h} rx={1.5} fill="var(--front-desk)" {...INK} strokeWidth={0.8} />
      <rect x={x + w - 2 - leg} y={y} width={leg} height={h} rx={1.5} fill="var(--front-desk)" {...INK} strokeWidth={0.8} />
      <rect x={x} y={y} width={w} height={4.5} rx={2} fill="var(--front-desk)" {...INK} strokeWidth={0.8} />
      {facingOf(f) === 'front' && (
        <g>
          <rect x={x + w * 0.64} y={y + 1} width={w * 0.24} height={7} rx={1.5} fill="var(--front-desk)" {...INK} strokeWidth={0.8} />
          <path d={`M${x + w * 0.76 - 4} ${y + 5}h8`} stroke="var(--ink)" strokeWidth={1.2} strokeLinecap="round" />
        </g>
      )}
    </g>
  );
}

const CLOTHES = ['var(--mug)', 'var(--tape-soft)', 'var(--blanket)', 'var(--plant)', 'var(--chair)'];

function WardrobeFace({ f, x, y, w, h, motion }: FaceProps) {
  const sliding = f.doorType === 'sliding';
  if (facingOf(f) !== 'front') {
    return (
      <g>
        <rect x={x} y={y} width={w} height={h} rx={3} fill="var(--front-wardrobe-side)" {...INK} />
        <path d={`M${x + 5} ${y + 4}v${h - 8}`} stroke="var(--highlight)" strokeWidth={1.4} strokeLinecap="round" />
      </g>
    );
  }
  const inside = (ix: number, iw: number) => (
    <g>
      <rect x={ix} y={y + 1} width={iw} height={h - 2} rx={2} fill="var(--wardrobe-inside)" />
      <path d={`M${ix + 2} ${y + 4}H${ix + iw - 2}`} stroke="var(--highlight)" strokeWidth={0.8} />
      {Array.from({ length: Math.max(1, Math.floor((iw - 4) / 7)) }, (_, i) => (
        <rect key={i} x={ix + 3 + i * 7} y={y + 5} width={5} height={h - 9} rx={1.5} fill={CLOTHES[i % CLOTHES.length]} />
      ))}
    </g>
  );
  if (sliding) {
    const pw = w * 0.55;
    return (
      <g>
        <rect x={x} y={y} width={w} height={h} rx={3} fill="var(--front-wardrobe)" {...INK} />
        {motion && inside(x + 2, w * 0.45)}
        <g className="slide" style={{ transform: `translateX(${motion ? w * 0.42 : 0}px)` }}>
          <rect x={x + 1.5} y={y + 1.5} width={pw - 2} height={h - 3} rx={2} fill="var(--front-wardrobe)" stroke="var(--ink)" strokeWidth={0.7} />
          <path d={`M${x + pw - 6} ${y + h * 0.3}v${h * 0.4}`} stroke="var(--ink)" strokeWidth={1.4} strokeLinecap="round" />
        </g>
        <rect x={x + w - pw + 0.5} y={y + 1.5} width={pw - 2} height={h - 3} rx={2} fill="var(--front-wardrobe)" stroke="var(--ink)" strokeWidth={0.7} />
        <path d={`M${x + w - pw + 5} ${y + h * 0.3}v${h * 0.4}`} stroke="var(--ink)" strokeWidth={1.4} strokeLinecap="round" />
      </g>
    );
  }
  const leaves = leafLayout(f, DEFAULT_CRITERIA).length;
  const pw = w / leaves;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={3} fill="var(--front-wardrobe)" {...INK} />
      {motion ? inside(x + 2, w - 4) : Array.from({ length: leaves }, (_, i) => {
        const px = x + i * pw;
        const hx = leaves === 1 ? px + pw - 6 : i === 0 ? px + pw - 5 : px + 5;
        return (
          <g key={i}>
            <rect x={px + 1.5} y={y + 1.5} width={pw - 3} height={h - 3} rx={2} fill="var(--front-wardrobe)" stroke="var(--ink)" strokeWidth={0.7} />
            <rect x={px + 4} y={y + 4} width={pw - 8} height={h - 8} rx={1.5} fill="none" stroke="var(--highlight)" strokeWidth={0.9} />
            <path d={`M${hx} ${y + h * 0.35}v${h * 0.3}`} stroke="var(--ink)" strokeWidth={1.6} strokeLinecap="round" />
          </g>
        );
      })}
    </g>
  );
}

/* ───────────── 합치기 ───────────── */

export function FurnitureShape({ f, state, selected, pose }: Props) {
  const tone = f.tone && TONES[f.tone];
  const style = tone ? {
    '--bed-head': tone.dark, '--bed-frame': tone.wood, '--front-bed': tone.wood,
    '--blanket': tone.fabric, '--blanket-turn': tone.wood, '--blanket-side': tone.accent, '--blanket-stitch': tone.accent,
    '--desk': tone.wood, '--desk-grain': tone.dark, '--front-desk': tone.dark,
    '--chair': tone.accent, '--chair-back': tone.dark, '--chair-seat': tone.fabric,
    '--wardrobe': tone.wood, '--wardrobe-top': tone.fabric, '--wardrobe-door': tone.wood, '--front-wardrobe': tone.dark,
  } as CSSProperties : undefined;
  const angles = pose?.leaves ?? [];
  const motion = f.doorType === 'sliding' ? !!pose?.slide : angles.some(a => a > 0);
  const fp = footprint(f);
  const h = Math.min(FRONT[f.kind] ?? 0, fp.h * 0.4);
  const k = (fp.h - h) / fp.h;
  const squash = `translate(0 ${fp.y}) scale(1 ${k}) translate(0 ${-fp.y}) ${furnitureMatrix(f)}`;
  const plan = furnitureMatrix(f);
  const face: FaceProps = { f, x: fp.x, y: fp.y + fp.h - h, w: fp.w, h, motion };
  const outline = state !== 'normal' ? OUTLINE[state] : selected ? 'var(--navy)' : 'none';
  const mark = markOf(state);
  return (
    <g style={style}>
      {/* 책상 다리 사이처럼 빈 곳을 눌러도 집히도록 바닥 자리 전체를 잡는 영역 */}
      <rect className="hit" x={fp.x} y={fp.y} width={fp.w} height={fp.h} fill="transparent" />
      {f.kind === 'desk' && <g transform={plan}><Chair f={f} {...(pose?.chair !== undefined ? { reach: pose.chair } : {})} /></g>}
      {isExtra(f.kind) && <g transform={plan}><ExtraFurniture model={{ ...f, kind: f.kind }}/></g>}
      <g transform={squash}>
        {f.kind === 'bed' && <BedTop f={f} />}
        {f.kind === 'desk' && <DeskTop f={f} />}
        {f.kind === 'wardrobe' && <WardrobeTop f={f} motion={motion} />}
      </g>
      <g>
        {f.kind === 'bed' && <BedFace {...face} />}
        {f.kind === 'desk' && <DeskFace {...face} />}
        {f.kind === 'wardrobe' && <WardrobeFace {...face} />}
        {/* 윗면과 앞면이 만나는 모서리의 밝은 선 */}
        {h > 0 && f.kind !== 'desk' && <path d={`M${fp.x + 4} ${face.y + 0.8}H${fp.x + fp.w - 4}`} stroke="var(--highlight)" strokeWidth={1.2} strokeLinecap="round" />}
      </g>
      {hasFurnitureDoors(f) && f.doorType !== 'sliding' && <g transform={plan} pointerEvents="none"><WardrobeLeaves f={f} angles={angles} /></g>}
      {f.kind === 'custom' && f.name && fp.w >= 28 && fp.h >= 16 && (
        <text pointerEvents="none" textAnchor="middle" x={fp.x+fp.w/2} y={fp.y+fp.h/2+3}
          fontSize={Math.min(12,(fp.w-5)/Math.min(f.name.length,7))} fill="#273f37" stroke="#fff9ec" strokeWidth={2.5} paintOrder="stroke">
          {f.name.length > 7 ? f.name.slice(0,6)+'…' : f.name}
        </text>
      )}
      {outline !== 'none' && (
        <rect x={fp.x - 2.5} y={fp.y - 2.5} width={fp.w + 5} height={fp.h + 5} rx={8} fill="none"
          stroke={outline} strokeWidth={selected && state === 'normal' ? 2.4 : 3} pointerEvents="none"
          strokeDasharray={state === 'uncertain' ? '6 3' : undefined} />
      )}
      {mark && mark !== 'ok' && (
        <g transform={`translate(${fp.x + fp.w - 2} ${fp.y + 2})`} pointerEvents="none">
          <MarkGlyph mark={mark} />
        </g>
      )}
      {f.locked && (
        <g transform={`translate(${fp.x + 4} ${fp.y + 4})`} pointerEvents="none">
          <rect width="14" height="14" rx="4" fill="var(--surface)" stroke="var(--ink)" strokeWidth="0.8" />
          <rect x="3.5" y="6.5" width="7" height="5" rx="1" fill="var(--ink)" />
          <path d="M5 6.5V5a2 2 0 0 1 4 0v1.5" fill="none" stroke="var(--ink)" strokeWidth="1.2" />
        </g>
      )}
    </g>
  );
}
