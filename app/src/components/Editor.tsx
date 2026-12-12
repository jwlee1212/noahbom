import { ArrowLeft, ChevronDown, ChevronUp, Undo2, Redo2, Sofa, ChartNoAxesColumn, Sparkles, Bookmark, Box, X, RotateCw, LockKeyhole, LockKeyholeOpen, Trash2, ChevronLeft, ChevronRight } from 'lucide-react';
import { ObjectArt } from './StudioArt';
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import {
  allClearances, analyzePassage, checkPlacement, evaluate, footprint, furnitureName, resizeForMeasure, snapToWalls, withJosa,
  type ApplyResult, type Furniture, type FurnitureKind, type Issue, type Layout, type LayoutOp, type LayoutSession, type Room, type Rotation,
} from '@noahbom/engine';
import { track } from '../lib/events';
import { play } from '../lib/sound';
import { findSpot, roomViewBox, svgPoint } from '../geom';
import { KIND_LABEL, PRESETS, nextName, presetName, type Preset } from '../presets';
import { AlternativesDialog } from './AlternativesDialog';
import { FurnitureShape, type ShapeState } from './FurnitureShape';
import { Mascot, type Mood } from './Mascot';
import { MeasureGuide } from './MeasureGuide';
import { NumberField } from './NumberField';
import { RoomDefs, RoomFloor, RoomOpenings } from './RoomShell';
import { SizeGuide } from './SizeGuide';

interface Props {
  mode: 'setup' | 'edit';
  session: LayoutSession;
  onChange: () => void;
  onFinishSetup?: () => void;
  onBackToRoom?: () => void;
  onHome: () => void;
  /** 방 이름(위 막대). */
  title?: string;
  /** 저장 상태(위 막대). */
  status?: ReactNode;
  /** 마무리 열기. */
  onFinish?: () => void;
  /** 들어가 보기. */
  onWalk?: () => void;
  /** 방 이름 누르기(이름 바꾸기). */
  onTitle?: () => void;
}

interface Drag {
  id: string;
  dx: number;
  dy: number;
  x: number;
  y: number;
  moved: boolean;
  /** 지금 닿아 있는 벽 (L·T·R·B). 새로 닿는 순간 '톡' 반응을 낸다. */
  walls: string;
  startedAt: number;
}

type Fx = 'land' | 'land-ok' | 'shake' | 'return';
type Side = 'L' | 'T' | 'R' | 'B';

/** 반응 시간(ms, 잠정값). 1~2주차 조작감 시험에서 조정한다. styles.css의 값과 맞춘다. */
const FX_MS: Record<Fx, number> = { land: 160, 'land-ok': 700, shake: 340, return: 220 };
const TOK_MS = 320;

function touching(room: Room, f: Furniture): string {
  const r = footprint(f);
  return (r.x <= 0.5 ? 'L' : '') + (r.y <= 0.5 ? 'T' : '') + (r.x + r.w >= room.width - 0.5 ? 'R' : '') + (r.y + r.h >= room.depth - 0.5 ? 'B' : '');
}

/** 벽에 닿은 쪽 벽 띠 안에 그리는 짧은 '톡' 표시. */
function TokMark({ f, side }: { f: Furniture; side: Side }) {
  const r = footprint(f);
  const horiz = side === 'L' || side === 'R';
  const len = horiz ? r.h : r.w;
  const marks = [0.3, 0.5, 0.7].map(t => t * len);
  return (
    <g className={`tok-mark ${side}`} pointerEvents="none">
      {marks.map(m => {
        if (side === 'L') return <path key={m} d={`M${r.x - 3} ${r.y + m}h-7`} />;
        if (side === 'R') return <path key={m} d={`M${r.x + r.w + 3} ${r.y + m}h7`} />;
        if (side === 'T') return <path key={m} d={`M${r.x + m} ${r.y - 3}v-7`} />;
        return <path key={m} d={`M${r.x + m} ${r.y + r.h + 3}v7`} />;
      })}
    </g>
  );
}

const REASON: Record<string, string> = {
  locked: '잠근 가구예요. 잠금을 풀면 옮길 수 있어요',
  invalidPlacement: '여기엔 놓을 수 없어요. 벽이나 다른 가구와 겹쳐요',
  notFound: '가구를 찾을 수 없어요',
  duplicateId: '이미 있는 가구예요',
};

/** 불편 key에서 빨갛게/노랗게 칠할 동작 공간(kind:owner)을 뽑는다. */
function zoneStatus(issues: Issue[]): Map<string, 'bad' | 'warn'> {
  const m = new Map<string, 'bad' | 'warn'>();
  for (const i of issues) {
    if (i.key.startsWith('clearance-pair:')) {
      for (const tag of i.key.slice('clearance-pair:'.length).split('|')) m.set(tag, 'bad');
    } else if (i.key.startsWith('clearance:')) {
      const [, kind, owner] = i.key.split(':');
      m.set(`${kind}:${owner}`, 'bad');
    }
  }
  for (const i of issues) {
    const p = i.key.split(':');
    if (p[0] === 'tight' && p.length === 4) {
      const tag = `${p[1]}:${p[2]}`;
      if (!m.has(tag)) m.set(tag, 'warn');
    }
  }
  return m;
}

function sameSpot(a: Furniture, b: Furniture): boolean {
  return a.x === b.x && a.y === b.y && a.rotation === b.rotation && a.width === b.width && a.depth === b.depth;
}

export function Editor({ mode, session, onChange, onFinishSetup, onBackToRoom, onHome, title, status, onFinish, onWalk, onTitle }: Props) {
  const room = session.room;
  const [rev, bump] = useReducer((x: number) => x + 1, 0);
  const [view, setView] = useState<'working' | 'original'>('working');
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [fx, setFx] = useState<Record<string, Fx>>({});
  const [motion, setMotion] = useState<string | null>(null);
  const [tok, setTok] = useState<{ id: string; side: Side; n: number } | null>(null);
  /** 놓을 수 없는 곳에 내려놓았을 때 잠깐 그 자리에서 흔들리게 하는 위치. */
  const [bounce, setBounce] = useState<{ id: string; x: number; y: number } | null>(null);
  const [back, setBack] = useState<Record<string, { dx: number; dy: number }>>({});
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null);
  const [compareTo, setCompareTo] = useState('original');
  const [showFloor, setShowFloor] = useState(() => window.matchMedia('(min-width: 901px)').matches);
  const [drawer, setDrawer] = useState<'items' | 'sizes' | 'analysis' | 'saved'>('items');
  const [expanded, setExpanded] = useState(false);
  const sheet = useRef<HTMLElement>(null);
  const [kindTab, setKindTab] = useState<FurnitureKind>('bed');
  const [saveName, setSaveName] = useState('');
  const [alt, setAlt] = useState(false);
  const [measure, setMeasure] = useState<string | null>(null);
  const [cheer, setCheer] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);

  const readOnly = view === 'original';
  const say = (text: string) => setToast(t => ({ text, n: (t?.n ?? 0) + 1 }));
  useEffect(() => {
    if (!toast) return;
    const h = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(h);
  }, [toast]);

  const playFx = (id: string, kind: Fx) => {
    setFx(m => ({ ...m, [id]: kind }));
    setTimeout(() => setFx(m => { const n = { ...m }; if (n[id] === kind) delete n[id]; return n; }), FX_MS[kind]);
  };
  useEffect(() => {
    if (!tok) return;
    const h = setTimeout(() => setTok(t => (t === tok ? null : t)), TOK_MS);
    return () => clearTimeout(h);
  }, [tok]);
  useEffect(() => {
    if (!cheer) return;
    const h = setTimeout(() => setCheer(false), 1400);
    return () => clearTimeout(h);
  }, [cheer]);

  const working = useMemo(() => session.working, [session, rev]);
  const base: Layout = readOnly ? session.original : working;
  const shown: Layout = useMemo(() => {
    const at = readOnly ? null : drag ?? bounce;
    if (!at) return base;
    return { furniture: base.furniture.map(f => (f.id === at.id ? { ...f, x: at.x, y: at.y } : f)) };
  }, [base, drag, bounce, readOnly]);

  const evaluation = useMemo(() => evaluate(room, shown, session.criteria), [room, shown, session]);
  const clearances = useMemo(() => allClearances(room, shown, session.criteria), [room, shown, session]);
  const zones = useMemo(() => zoneStatus(evaluation.issues), [evaluation]);
  const badIds = useMemo(() => new Set(evaluation.issues.filter(i => i.severity === 'conflict').flatMap(i => i.ids)), [evaluation]);
  const warnIds = useMemo(() => new Set(evaluation.issues.filter(i => i.severity === 'warning').flatMap(i => i.ids)), [evaluation]);
  const dragged = drag ? shown.furniture.find(f => f.id === drag.id) : undefined;
  const dragInvalid = dragged ? !checkPlacement(room, shown, dragged).ok : false;
  // 길이 좁은 곳: 가장 좁은 자리에 노란 치수선
  const narrow = useMemo(() => {
    if (!evaluation.issues.some(i => i.type === 'passage')) return [];
    const p = analyzePassage(room, shown, session.criteria, { detail: true });
    return p.perFurniture.filter(x => x.width !== null && x.width < session.criteria.passageWidth && x.narrow).map(x => x.narrow!)
      .filter((n, i, arr) => arr.findIndex(o => Math.hypot(o.at.x - n.at.x, o.at.y - n.at.y) < 15) === i);
  }, [evaluation, room, shown, session]);

  const saves = useMemo(() => session.listSaves(), [session, rev]);
  useEffect(() => {
    if (compareTo !== 'original' && !saves.some(s => s.name === compareTo)) setCompareTo('original');
  }, [saves, compareTo]);
  const comparison = useMemo(() => {
    if (mode !== 'edit') return null;
    try { return session.compare(compareTo); } catch { return session.compare('original'); }
  }, [mode, session, rev, compareTo]);

  const commit = (op: LayoutOp, failId?: string): ApplyResult => {
    const r = session.apply(op);
    if (r.ok) { bump(); onChange(); } else {
      say(REASON[r.reason] ?? '할 수 없어요');
      play('nope');
      if (failId) playFx(failId, 'shake');
    }
    return r;
  };

  const sel = selected ? working.furniture.find(f => f.id === selected) ?? null : null;

  const rotate = (f: Furniture) => {
    const r = commit({ type: 'rotate', id: f.id, rotation: ((f.rotation + 90) % 360) as Rotation }, f.id);
    if (!r.ok && r.reason === 'invalidPlacement') say('돌릴 자리가 없어요. 조금 옮긴 뒤 돌려 보세요');
    if (r.ok) track('rotate', { kind: f.kind });
  };
  const nudge = (f: Furniture, dx: number, dy: number) => {
    const p = snapToWalls(room, { ...f, x: f.x + dx, y: f.y + dy }, 0);
    if (commit({ type: 'place', id: f.id, x: p.x, y: p.y }, f.id).ok) track('nudge');
  };
  const undo = () => { if (session.undo()) { bump(); onChange(); track('undo'); } };
  const redo = () => { if (session.redo()) { bump(); onChange(); track('redo'); } };

  const addPreset = (kind: FurnitureKind, p: Preset) => {
    const name = nextName(kind, working.furniture) ?? (kind === 'wardrobe' && p.doorType === 'sliding' ? '슬라이딩 옷장' : undefined);
    const f: Furniture = {
      id: `${kind}-${Date.now().toString(36)}`, kind, width: p.width, depth: p.depth, x: 0, y: 0, rotation: 0,
      ...(name ? { name } : {}), ...(p.doorType ? { doorType: p.doorType } : {}), owned: mode === 'setup',
    };
    const spot = findSpot(room, working, f);
    if (!spot) { say(`${withJosa(presetName(kind, p), '을/를')} 놓을 빈자리가 없어요`); play('nope'); return; }
    const r = commit({ type: 'add', furniture: { ...f, ...spot } });
    if (r.ok) { setSelected(f.id); playFx(f.id, 'land'); play('drop'); track('add', { kind, preset: p.label, mode }); }
  };

  // 키보드: R 돌리기, 화살표 1cm(Shift 10cm), Delete 빼기, ⌘Z/⌘⇧Z
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.body.classList.contains('has-modal')) return;
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA') return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (!sel || readOnly) return;
      const step = e.shiftKey ? 10 : 1;
      if (e.key === 'r' || e.key === 'R') rotate(sel);
      else if (e.key === 'ArrowLeft') { e.preventDefault(); nudge(sel, -step, 0); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); nudge(sel, step, 0); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); nudge(sel, 0, -step); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); nudge(sel, 0, step); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { if (commit({ type: 'remove', id: sel.id }, sel.id).ok) { setSelected(null); track('remove'); } }
      else if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const onFurnitureDown = (e: React.PointerEvent, f: Furniture) => {
    e.stopPropagation();
    setSelected(f.id);
    if (readOnly) { say('원래 방은 바꿀 수 없어요. 바꿔본 방에서 옮겨 보세요'); return; }
    if (f.locked) { playFx(f.id, 'shake'); say(REASON.locked!); play('nope'); return; }
    if (bounce) return;
    const svg = svgRef.current;
    if (!svg) return;
    svg.setPointerCapture(e.pointerId);
    const p = svgPoint(svg, e.clientX, e.clientY);
    setDrag({ id: f.id, dx: p.x - f.x, dy: p.y - f.y, x: f.x, y: f.y, moved: false, walls: touching(room, f), startedAt: performance.now() });
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag || !svgRef.current) return;
    const f = working.furniture.find(o => o.id === drag.id);
    if (!f) return;
    const p = svgPoint(svgRef.current, e.clientX, e.clientY);
    const s = snapToWalls(room, { ...f, x: p.x - drag.dx, y: p.y - drag.dy }, 8);
    const x = Math.round(s.x), y = Math.round(s.y);
    const moved = drag.moved || Math.hypot(x - f.x, y - f.y) > 2;
    const walls = touching(room, { ...f, x, y });
    if (moved) {
      const added = [...walls].find(c => !drag.walls.includes(c)) as Side | undefined;
      if (added) { setTok(t => ({ id: f.id, side: added, n: (t?.n ?? 0) + 1 })); play('tok'); }
    }
    if (x !== drag.x || y !== drag.y || moved !== drag.moved || walls !== drag.walls) setDrag({ ...drag, x, y, moved, walls });
  };

  const onUp = () => {
    if (!drag) return;
    const d = drag;
    setDrag(null);
    const f = working.furniture.find(o => o.id === d.id);
    if (!f) return;
    if (!d.moved) {
      if (f.kind !== 'bed') {
        setMotion(f.id);
        setTimeout(() => setMotion(m => (m === f.id ? null : m)), 1600);
      }
      return;
    }
    const ms = Math.round(performance.now() - d.startedAt);
    const target = { ...f, x: d.x, y: d.y };
    if (!checkPlacement(room, { furniture: working.furniture.map(o => (o.id === f.id ? target : o)) }, target).ok) {
      // 놓을 수 없는 곳: 그 자리에서 짧게 흔들고 원래 자리로 미끄러져 돌아간다.
      setBounce({ id: f.id, x: d.x, y: d.y });
      playFx(f.id, 'shake');
      play('nope');
      say(REASON.invalidPlacement!);
      track('drag', { kind: f.kind, ms, ok: false });
      setTimeout(() => {
        setBounce(null);
        setBack(m => ({ ...m, [f.id]: { dx: d.x - f.x, dy: d.y - f.y } }));
        playFx(f.id, 'return');
      }, FX_MS.shake);
      return;
    }
    const r = commit({ type: 'place', id: f.id, x: d.x, y: d.y }, f.id);
    if (r.ok) {
      const after = evaluate(room, session.working, session.criteria);
      const clean = !after.issues.some(i => i.severity === 'conflict' && i.ids.includes(f.id));
      playFx(f.id, clean ? 'land-ok' : 'land');
      play(clean ? 'ok' : 'drop');
      if (clean) setCheer(true);
      track('drag', { kind: f.kind, ms, ok: true, clean, issues: after.issues.filter(i => i.severity === 'conflict').length });
    }
  };

  const stateOf = (f: Furniture): ShapeState => {
    if (drag?.id === f.id && drag.moved) return dragInvalid || badIds.has(f.id) ? 'bad' : 'ok';
    if (badIds.has(f.id)) return 'bad';
    if (warnIds.has(f.id)) return 'warn';
    return 'normal';
  };

  const ghosts = mode === 'edit' && !readOnly
    ? session.original.furniture.filter(o => {
      const w = shown.furniture.find(f => f.id === o.id);
      return !w || !sameSpot(o, w);
    })
    : [];

  const ff = evaluation.freeFloor;
  const prefix = mode === 'setup' ? '지금 방에서도 ' : '';
  const conflicts = evaluation.issues.filter(i => i.severity === 'conflict');
  const warnings = evaluation.issues.filter(i => i.severity === 'warning');
  const mood: Mood = drag?.moved ? 'push' : cheer ? 'wipe' : 'idle';
  const emptyOriginal = session.original.furniture.length === 0;

  const active = readOnly ? 'analysis' : sel ? 'selected' : drawer;
  useEffect(() => { if (sheet.current) sheet.current.scrollTop = 0; }, [active, sel?.id]);
  const openDrawer = (target: typeof drawer) => {
    setSelected(null);
    setDrawer(target);
    setExpanded(false);
  };
  const alternatives = () => { setAlt(true); track('alternatives_open'); };

  const applyLayout = (layout: Layout, message: string) => {
    if (commit({ type: 'arrange', layout }).ok) { say(message); play('ok'); setCheer(true); }
  };

  return (
    <div className="screen studio" data-mode={mode} data-expanded={expanded && active !== 'items'}>
      <header className="topbar">
        <div className="topbar-left">
          <button className="brand-btn" type="button" onClick={onHome} aria-label="내 방으로"><ArrowLeft className="phone" size={22}/><span className="wide-only">놓아봄</span></button>
          {title && (onTitle
            ? <button className="room-title as-button" type="button" title="이름 바꾸기" onClick={onTitle}>{title}</button>
            : <span className="room-title" title={title}>{title}</span>)}
        </div>
        {mode === 'edit' ? (
          <div className="seg view-toggle" role="group" aria-label="보기 전환">
            <button type="button" aria-pressed={view === 'original'} onClick={() => { openDrawer('items'); setView('original'); setDrag(null); track('view', { to: 'original' }); }}>{emptyOriginal ? '빈방' : '원래 방'}</button>
            <button type="button" aria-pressed={view === 'working'} onClick={() => { openDrawer('items'); setView('working'); track('view', { to: 'working' }); }}>바꿔본 방</button>
          </div>
        ) : (
          <div className="steps"><span>1. 방 입력</span><b>2. 가구 놓기</b><span>3. 바꿔 보기</span></div>
        )}
        <div className="row tight">
          {status}
          <button className="btn icon" type="button" onClick={undo} disabled={!session.canUndo || readOnly} title="되돌리기 (⌘Z)" aria-label="되돌리기"><Undo2 size={19}/></button>
          <button className="btn icon" type="button" onClick={redo} disabled={!session.canRedo || readOnly} title="다시 하기 (⌘⇧Z)" aria-label="다시 하기"><Redo2 size={19}/></button>
          {mode === 'edit' && onFinish && !readOnly && <button className="btn primary phone" onClick={onFinish}>완료</button>}
          {mode === 'setup' && <button className="btn primary phone" onClick={onFinishSetup} disabled={!working.furniture.length}>다음</button>}
        </div>
      </header>

      <div className="layout">
        <section className="canvas-card">
          <div className={`canvas-frame ${readOnly ? 'is-original' : ''}`}>
            {readOnly && <span className="badge-original">{emptyOriginal ? '빈방' : '원래 방'} · 읽기 전용</span>}
            <svg ref={svgRef} viewBox={roomViewBox(room)} className="room-svg"
              onPointerDown={() => { setSelected(null); setExpanded(false); }} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDrag(null)}
              role="img" aria-label="살짝 기울인 탑뷰로 그린 방. 가구를 끌어 옮길 수 있어요.">
              <RoomDefs />
              <RoomFloor room={room} />
              {showFloor && ff.w > 0 && (
                <g className="free-floor" pointerEvents="none">
                  <rect x={ff.x + 3} y={ff.y + 3} width={ff.w - 6} height={ff.h - 6} rx={10} />
                  <text x={ff.x + ff.w / 2} y={ff.y + ff.h / 2 + 3} textAnchor="middle">빈 바닥 {Math.round(ff.w)}×{Math.round(ff.h)}</text>
                </g>
              )}
              <RoomOpenings room={room} />
              {ghosts.map(g => {
                const r = footprint(g);
                return <rect key={`g-${g.id}`} className="ghost" x={r.x} y={r.y} width={r.w} height={r.h} rx={5} pointerEvents="none" />;
              })}
              <g className="zones" pointerEvents="none">
                {clearances.map((cl, i) => {
                  const st = zones.get(`${cl.kind}:${cl.ownerId}`);
                  const focus = cl.ownerId === selected || cl.ownerId === drag?.id || cl.ownerId === motion;
                  return <polygon key={i} points={cl.polygon.map(p => `${p.x},${p.y}`).join(' ')}
                    className={`zone ${st ?? ''} ${focus ? 'focus' : ''} ${cl.kind}`} />;
                })}
              </g>
              {[...shown.furniture]
                .sort((a, b) => (a.id === drag?.id ? 1 : b.id === drag?.id ? -1 : footprint(a).y + footprint(a).h - footprint(b).y - footprint(b).h))
                .map(f => {
                  const r = footprint(f);
                  const held = drag?.id === f.id;
                  const t = tok?.id === f.id ? tok : null;
                  const ret = fx[f.id] === 'return' ? back[f.id] : undefined;
                  return (
                    <g key={f.id} className={`furn ${held ? 'held' : ''} ${fx[f.id] ?? ''} ${f.locked ? 'locked' : ''}`}
                      style={ret ? { ['--dx' as string]: `${ret.dx}px`, ['--dy' as string]: `${ret.dy}px` } : undefined}
                      onPointerDown={e => onFurnitureDown(e, f)}>
                      <rect className="shadow" x={r.x + 1.5} y={r.y + 3} width={r.w} height={r.h} rx={8} />
                      <g className="lift">
                        <g key={t ? `tok-${t.n}` : 'still'} className={`bump ${t ? `tok-${t.side}` : ''}`}>
                          <FurnitureShape f={f} state={stateOf(f)} selected={selected === f.id} motion={motion === f.id} />
                        </g>
                      </g>
                      {t && <TokMark key={`m-${t.n}`} f={f} side={t.side} />}
                      {fx[f.id] === 'land-ok' && (
                        <g className="sparkle" transform={`translate(${r.x + r.w / 2} ${r.y + r.h / 2})`}>
                          {[0, 60, 120, 180, 240, 300].map(a => (
                            <path key={a} d="M0 -4L1.1 -1.1L4 0L1.1 1.1L0 4L-1.1 1.1L-4 0L-1.1 -1.1Z" style={{ ['--a' as string]: `${a}deg` }} />
                          ))}
                        </g>
                      )}
                    </g>
                  );
                })}
              {narrow.map((n, i) => (
                <g key={`n${i}`} className="narrow-mark" pointerEvents="none">
                  <line x1={n.from.x} y1={n.from.y} x2={n.to.x} y2={n.to.y} />
                  <circle cx={n.from.x} cy={n.from.y} r={2.6} />
                  <circle cx={n.to.x} cy={n.to.y} r={2.6} />
                  <text x={(n.from.x + n.to.x) / 2} y={(n.from.y + n.to.y) / 2 - 6} textAnchor="middle">좁은 곳 {n.width}cm</text>
                </g>
              ))}
              {dragged && drag?.moved && dragInvalid && (
                <text x={footprint(dragged).x + footprint(dragged).w / 2} y={footprint(dragged).y - 8} textAnchor="middle" className="drag-tip">여기엔 놓을 수 없어요</text>
              )}
            </svg>
            <div className="wide-only"><Mascot mood={mood} /></div>
          </div>
          <button className="phone feedback" onClick={() => openDrawer('analysis')}>
            <Mascot mood={mood} />
            <span>
              <b className={conflicts.length ? 'alert-text' : ''}>{evaluation.issues[0]?.message ?? (shown.furniture.length ? '불편한 곳이 없어요!' : '아래에서 가구를 골라 보세요.')}</b>
              <small>{room.width} × {room.depth} cm · 통로 {evaluation.passageWidth === null ? '막힘' : evaluation.passageWidth >= 100 ? '넉넉해요' : evaluation.passageWidth+'cm'}</small>
            </span>
            <ChevronRight size={18}/>
          </button>
          <div className="statusbar wide-only">
            <span className={`chip ${conflicts.length ? 'bad' : warnings.length ? 'warn' : 'good'}`}>
              <span className="dot" />{conflicts.length ? `불편 ${conflicts.length}곳` : warnings.length ? `확인할 곳 ${warnings.length}곳` : '불편한 곳이 없어요'}
            </span>
            <span className="muted">통로 {evaluation.passageWidth === null ? '막힘' : evaluation.passageWidth >= 100 ? '넉넉해요' : `${evaluation.passageWidth}cm`}</span>
            <label className="check"><input type="checkbox" checked={showFloor} onChange={e => setShowFloor(e.target.checked)} />빈 바닥 보기</label>
            <span className="muted keys">끌어서 옮기기 · R 돌리기 · 화살표 1cm(Shift 10cm) · 누르면 의자·문 동작</span>
          </div>
        </section>

        <aside className="panel" ref={sheet} data-active={active} aria-label="편집 도구">
          {active !== 'items' && <button className="phone sheet-toggle" aria-expanded={expanded}
            aria-label={expanded ? '도구 접기' : '도구 펼치기'}
            onClick={() => { setExpanded(v => !v); if (sheet.current) sheet.current.scrollTop = 0; }}>
            {expanded ? <ChevronDown size={19}/> : <ChevronUp size={19}/>}{active === 'selected' && (expanded ? '접기' : '상세 설정')}
          </button>}
          <div className="phone catalog">
            <div className="item-head"><b>{mode === 'setup' ? '가진 가구 놓기' : '가구 추가'}</b><small>종류를 고르면 크기를 볼 수 있어요</small></div>
            <div className="tiles">
              {(['bed','desk','wardrobe'] as const).map(k =>
                <button key={k} onClick={() => { setKindTab(k); openDrawer('sizes'); }}>
                  <ObjectArt kind={k}/>{KIND_LABEL[k]}
                </button>)}
            </div>

          </div>
          {mode === 'setup' && (
            <div className="group wide-only">
              <h2>가진 가구를 지금 자리에 놓아 주세요</h2>
              <p className="help">대략이면 충분해요. 빠듯한 곳이 나오면 그 치수만 다시 재 보라고 알려 드려요. 지금 방의 불편한 배치도 그대로 놓아 주세요.</p>
            </div>
          )}

          {mode === 'edit' && !readOnly && (
            <div className="group actions wide-only">
              <div className="row">
                <button className="btn" type="button" onClick={alternatives}>다른 배치도 보기</button>
                {onWalk && <button className="btn" type="button" onClick={onWalk}>들어가 보기</button>}
                {onFinish && <button className="btn primary" type="button" onClick={onFinish}>마무리</button>}
              </div>
            </div>
          )}

          {sel && !readOnly && (
            <div className="group card chosen">
              <div className="item-head">
                <b>{furnitureName(sel)}</b>
                <span className="muted">{sel.width}×{sel.depth}cm{sel.kind === 'wardrobe' ? (sel.doorType === 'sliding' ? ' · 슬라이딩' : ' · 여닫이') : ''}</span>
                <button className="phone close-tool" aria-label="선택 해제" onClick={() => openDrawer('items')}><X size={18}/></button>
              </div>
              <div className="row selection-actions">
                <button className="btn" type="button" onClick={() => rotate(sel)} disabled={sel.locked}><RotateCw size={16}/>돌리기</button>
                <button className="btn" type="button" onClick={() => { commit({ type: 'setLock', id: sel.id, locked: !sel.locked }); track('lock', { on: !sel.locked }); }}>{sel.locked ? <LockKeyholeOpen size={16}/> : <LockKeyhole size={16}/>}{sel.locked ? '잠금 풀기' : '잠그기'}</button>
                <button className="btn" type="button" onClick={() => { if (commit({ type: 'remove', id: sel.id }, sel.id).ok) { setSelected(null); track('remove'); } }} disabled={sel.locked}><Trash2 size={16}/>빼기</button>
              </div>
              <div className="row">
                <NumberField label="폭" value={sel.width} min={30} max={400} onChange={v => commit({ type: 'resize', id: sel.id, width: v, depth: sel.depth }, sel.id)} />
                <NumberField label={sel.kind === 'bed' ? '길이' : '깊이'} value={sel.depth} min={30} max={400} onChange={v => commit({ type: 'resize', id: sel.id, width: sel.width, depth: v }, sel.id)} />
              </div>
              {mode === 'edit' && (
                <div className="seg small ownership" role="group" aria-label="가진 가구인지">
                  <button type="button" aria-pressed={!!sel.owned} onClick={() => commit({ type: 'setOwned', id: sel.id, owned: true })}>가진 가구</button>
                  <button type="button" aria-pressed={!sel.owned} onClick={() => commit({ type: 'setOwned', id: sel.id, owned: false })}>새로 살 가구</button>
                </div>
              )}
              {mode === 'edit' && !sel.owned && !sel.locked ? (
                <SizeGuide room={room} layout={working} f={sel}
                  onApply={t => {
                    const layout = { furniture: working.furniture.map(o => (o.id === sel.id ? { ...t.furniture } : o)) };
                    if (commit({ type: 'arrange', layout }, sel.id).ok) { say(`${t.choice.label} 규격으로 바꿔 놓았어요`); track('size_pick', { kind: sel.kind, label: t.choice.label }); }
                  }}
                  onMeasure={() => {
                    const tight = evaluation.issues.find(i => i.type === 'tight' && i.ids.includes(sel.id));
                    if (tight) setMeasure(tight.key); else say('지금은 빠듯한 곳이 없어요. 규격 안내의 막힌 이유를 확인해 주세요');
                  }} />
              ) : (
                <div className="chips">
                  {PRESETS[sel.kind].filter(p => sel.kind !== 'wardrobe' || (p.doorType ?? 'hinged') === (sel.doorType ?? 'hinged')).map(p => (
                    <button key={p.label} type="button" className="chip-btn" aria-pressed={p.width === sel.width && p.depth === sel.depth}
                      onClick={() => commit({ type: 'resize', id: sel.id, width: p.width, depth: p.depth }, sel.id)}>{p.label}</button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="group analysis">
            <label className="check phone"><input type="checkbox" checked={showFloor} onChange={e => setShowFloor(e.target.checked)} />빈 바닥 보기</label>
            <span className="label">{readOnly ? `${emptyOriginal ? '빈방' : '원래 방'}의 불편` : '불편한 곳'}</span>
            {evaluation.issues.length === 0 && <p className="help">지금은 불편한 곳이 없어요.</p>}
            <ul className="issues">
              {evaluation.issues.map(i => (
                <li key={i.key} className={i.severity}>
                  <button type="button" onClick={() => setSelected(i.ids.find(id => shown.furniture.some(f => f.id === id)) ?? null)}>
                    <span className="ico" aria-hidden>{i.severity === 'conflict' ? '✕' : '!'}</span>
                    <span>
                      {prefix}{i.message}
                      {i.measure && <small>다시 재 볼 치수: {i.measure.join(' · ')}</small>}
                    </span>
                  </button>
                  {i.type === 'tight' && !readOnly && (
                    <button className="link measure-link" type="button" onClick={() => { setMeasure(i.key); track('measure_open'); }}>재는 위치 보기</button>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {mode === 'edit' && comparison && !readOnly && (
            <div className="group card summary">
              <div className="item-head">
                <span className="label">달라진 점</span>
                <select value={compareTo} onChange={e => setCompareTo(e.target.value)} aria-label="비교 기준">
                  <option value="original">{emptyOriginal ? '빈방과 비교' : '원래 방과 비교'}</option>
                  {saves.map(s => <option key={s.name} value={s.name}>‘{s.name}’ 배치와 비교</option>)}
                </select>
              </div>
              <ul className="summary-lines">
                {comparison.summary.map((s, i) => <li key={i}>{s}</li>)}
              </ul>
              <p className="stat">해결된 불편 <b>{comparison.resolved.length}</b>곳 · 새로 생긴 불편 <b>{comparison.introduced.length}</b>곳</p>
              {comparison.resolved.length > 0 && (
                <ul className="mini good">{comparison.resolved.map(i => <li key={i.key}>✓ {i.message}</li>)}</ul>
              )}
              {comparison.introduced.length > 0 && (
                <ul className="mini bad">{comparison.introduced.map(i => <li key={i.key}>✕ {i.message}</li>)}</ul>
              )}
            </div>
          )}

          {!readOnly && (
            <div className="group sizes">
              <button className="phone back-tool" onClick={() => openDrawer('items')}><ChevronLeft size={18}/>{KIND_LABEL[kindTab]} 크기 선택</button>
              <span className="label wide-only">{mode === 'setup' ? '가진 가구 꺼내기' : '가구 하나 더 꺼내 보기'}</span>
              <div className="seg small">
                {(['bed', 'desk', 'wardrobe'] as FurnitureKind[]).map(k => (
                  <button key={k} type="button" aria-pressed={kindTab === k} onClick={() => setKindTab(k)}>{KIND_LABEL[k]}</button>
                ))}
              </div>
              <div className="chips">
                {PRESETS[kindTab].map(p => (
                  <button key={p.label} type="button" className="chip-btn add" onClick={() => addPreset(kindTab, p)}>
                    + {p.label} <small>{p.width}×{p.depth}</small>
                  </button>
                ))}
              </div>
              {kindTab === 'bed' && <p className="help">매트리스 기준 크기예요. 프레임은 더 클 수 있어요.</p>}
              {mode === 'edit' && <p className="help">새로 꺼낸 가구는 ‘새로 살 가구’예요. 고르면 이 자리에 맞는 규격을 알려 드려요.</p>}
            </div>
          )}

          {mode === 'edit' && !readOnly && (
            <div className="group saved">
              <span className="label">배치 저장</span>
              <form className="row" onSubmit={e => {
                e.preventDefault();
                const name = saveName.trim();
                if (!name) return;
                session.save(name); setSaveName(''); bump(); onChange(); say(`‘${name}’ 배치로 저장했어요`); track('save_layout');
              }}>
                <input className="text" placeholder="예: 창가 책상안" value={saveName} onChange={e => setSaveName(e.target.value)} maxLength={20} aria-label="저장할 배치 이름" />
                <button className="btn primary" type="submit" disabled={!saveName.trim()}>저장</button>
              </form>
              {saves.length > 0 && (
                <ul className="saves">
                  {saves.map(s => (
                    <li key={s.name}>
                      <b>{s.name}</b>
                      <span className="row tight">
                        <button className="link" type="button" onClick={() => { session.load(s.name); bump(); onChange(); say(`‘${s.name}’ 배치를 불러왔어요`); }}>불러오기</button>
                        <button className="link" type="button" onClick={() => { setCompareTo(s.name); openDrawer('analysis'); }}>비교</button>
                        <button className="link" type="button" onClick={() => { session.deleteSave(s.name); bump(); onChange(); }}>지우기</button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <button className="link" type="button" onClick={() => { session.resetToOriginal(); bump(); onChange(); say(`${emptyOriginal ? '빈방' : '원래 방'}으로 되돌렸어요. 되돌리기로 취소할 수 있어요`); }}>
                바꿔본 방을 {emptyOriginal ? '빈방' : '원래 방'}으로 되돌리기
              </button>
            </div>
          )}

          {readOnly && <p className="help">{emptyOriginal ? '빈방' : '원래 방'}이에요. 바꿀 수 없고, 같은 위치·확대로 바꿔본 방과 번갈아 볼 수 있어요.</p>}

          {mode === 'setup' && (
            <div className="group wide-only">
              <button className="btn primary big" type="button" onClick={onFinishSetup} disabled={working.furniture.length === 0}>
                다 놓았어요 · 원래 방으로 저장
              </button>
              <button className="link" type="button" onClick={onBackToRoom}>← 방 입력으로 돌아가기</button>
            </div>
          )}
        </aside>
        <nav className="phone tool-dock" aria-label="배치 도구">
          <button aria-pressed={['items','sizes','selected'].includes(active)} disabled={readOnly} onClick={() => openDrawer('items')}><Sofa/>가구</button>
          <button aria-pressed={active === 'analysis'} onClick={() => openDrawer('analysis')}><ChartNoAxesColumn/>배치 확인</button>
          {mode === 'edit' ? <>
            <button disabled={readOnly} onClick={alternatives}><Sparkles/>추천</button>
            <button disabled={readOnly} aria-pressed={active === 'saved'} onClick={() => openDrawer('saved')}><Bookmark/>저장</button>
            {onWalk && <button disabled={readOnly} onClick={onWalk}><Box/>3D 체험</button>}
          </> : <button onClick={onBackToRoom}><ArrowLeft/>방 입력</button>}
        </nav>
      </div>
      {alt && (
        <AlternativesDialog room={room} working={working} onClose={() => setAlt(false)}
          onApply={layout => { setAlt(false); applyLayout(layout, '고른 안으로 바꿨어요. 되돌리기로 취소할 수 있어요'); }} />
      )}
      {measure && (
        <MeasureGuide room={room} layout={working} issueKey={measure} onClose={() => setMeasure(null)}
          onResize={(f, w, d) => {
            if (f.locked) { say('잠근 가구예요. 잠금을 풀면 잰 크기로 바꿀 수 있어요'); return; }
            const g = resizeForMeasure(room, working, f.id, w, d);
            if (!g) { say('그 크기로는 지금 자리에 들어가지 않아요. 가구를 조금 옮긴 뒤 다시 넣어 보세요'); play('nope'); return; }
            const layout = { furniture: working.furniture.map(o => (o.id === g.id ? g : o)) };
            if (commit({ type: 'arrange', layout }, f.id).ok) track('measure_input');
          }} />
      )}
      {toast && <div className="toast" key={toast.n} role="status">{toast.text}</div>}
    </div>
  );
}
