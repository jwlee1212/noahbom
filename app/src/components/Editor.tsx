import { Check, CircleHelp, ArrowLeft, ChevronDown, ChevronUp, Undo2, Redo2, Sofa, ChartNoAxesColumn, Sparkles, Bookmark, Box, X, RotateCw, LockKeyhole, LockKeyholeOpen, Trash2, ChevronLeft, ChevronRight } from 'lucide-react';
import { getPrefs, setPrefs } from '../lib/prefs';
import { NoaTutorial, type GuideStep } from './NoaTutorial';
import { FurnitureMotion } from './FurnitureMotion';
import { useTabSlide } from './useTabSlide';
import { Inventory } from './Inventory';
import { FurnitureTray } from './FurnitureTray';
import { ObjectArt } from './StudioArt';
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import {
  actionsOf, hasFurnitureDoors, allClearances, analyzePassage, chairPull, checkPlacement, doorOpening, evaluate, fixtureRect, footprint, furnitureName,
  issueFigure, leafAt, m2, minimalMoves, parseActionId, pointRectDistance, resizeForMeasure, snapToWalls, sweepTo, withJosa,
  type ApplyResult, type SizeTrial, type Evaluation, type Furniture, type FurnitureKind, type Issue, type Layout, type LayoutOp, type LayoutSession,
  type MoveCandidate, type MoveSearch, type Point, type Rect, type Room, type Rotation,
} from '@noahbom/engine';
import { track } from '../lib/events';
import { useLocation } from '../lib/router';
import { play } from '../lib/sound';
import { findSpot, roomViewBox, svgPoint } from '../geom';
import { TONES } from '../furnitureDesign';
import { type Category, KIND_LABEL, PRESETS, nextName, presetName, type Preset } from '../presets';
import { AlternativesDialog } from './AlternativesDialog';
import { FurnitureShape, type Pose, type ShapeState } from './FurnitureShape';
import { IssueList } from './IssueList';
import { MovesPanel } from './MovesPanel';
import { countByVerdict, sortIssues, worstByAction, worstById } from '../verdict';
import { Mascot, type Mood } from './Mascot';
import { MeasureGuide } from './MeasureGuide';
import { NumberField } from './NumberField';
import { RoomDefs, RoomFloor, RoomOpenings } from './RoomShell';
import { SizeGuide } from './SizeGuide';
import { RoomProgress } from './RoomProgress';

interface Props {
  mode: 'setup' | 'edit';
  session: LayoutSession;
  onChange: () => void;
  onWalls: () => void;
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

/** 물리적 충돌 두 본체가 겹친 곳(빗금). */
function overlaps(room: Room, layout: Layout, issues: Issue[]): Rect[] {
  const rectOf = (id: string): Rect | null => {
    const f = layout.furniture.find(o => o.id === id);
    if (f) return footprint(f);
    const fx = room.fixtures?.find(o => o.id === id);
    return fx ? fixtureRect(fx) : null;
  };
  const out: Rect[] = [];
  for (const i of issues) {
    if (i.type !== 'collision' || i.verdict !== 'collision' || i.ids.length !== 2) continue;
    const a = rectOf(i.ids[0]!), b = rectOf(i.ids[1]!);
    if (!a || !b) continue;
    const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
    const w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y;
    if (w > 0.5 && h > 0.5) out.push({ x, y, w, h });
  }
  return out;
}

/** 통로 문장(방문이 없으면 검사하지 않았다고 말한다). */
function passageText(ev: Evaluation): string {
  if (!ev.passageChecked) return '방문이 없어 통로는 안 봤어요';
  if (ev.passageWidth === null) return '막힘';
  return ev.passageWidth >= 100 ? '넉넉해요' : `${ev.passageWidth}cm`;
}

function sameSpot(a: Furniture, b: Furniture): boolean {
  return a.x === b.x && a.y === b.y && a.rotation === b.rotation && a.width === b.width && a.depth === b.depth;
}

export function Editor({ mode, session, onChange, onWalls, onFinishSetup, onBackToRoom, onHome, title, status, onFinish, onWalk, onTitle }: Props) {
  const room = session.room;
  const [rev, bump] = useReducer((x: number) => x + 1, 0);
  const [view, setView] = useState<'working' | 'original'>('working');
  // 1인칭에서 ‘평면에서 보기’로 오면 그 가구를 고른 채 연다.
  const loc = useLocation();
  const [selected, setSelected] = useState<string | null>(() => {
    const id = loc.query.get('select');
    return id && session.working.furniture.some(f => f.id === id) ? id : null;
  });
  const [tour, setTour] = useState<GuideStep | null>(() => !getPrefs().editorTourSeen && !selected ? 'catalog' : null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [fx, setFx] = useState<Record<string, Fx>>({});
  /** 눌러 보기: 의자를 빼 둔 책상, 열어 둔 옷장·방문(연 순서), 밀어 연 슬라이딩 옷장. */
  const [chairsOut, setChairsOut] = useState<string[]>([]);
  const [opened, setOpened] = useState<string[]>([]);
  const [slid, setSlid] = useState<string[]>([]);
  const [hit, setHit] = useState<{ at: Point; n: number } | null>(null);
  const [poked, setPoked] = useState(0);
  /** ‘둘 다 쓰고 싶어요’: 고른 문제, 찾은 안, 미리보기 중인 안. */
  const [moves, setMoves] = useState<{ key: string; title: string; res: MoveSearch | null } | null>(null);
  const [preview, setPreview] = useState<MoveCandidate | null>(null);
  const [tok, setTok] = useState<{ id: string; side: Side; n: number } | null>(null);
  /** 놓을 수 없는 곳에 내려놓았을 때 잠깐 그 자리에서 흔들리게 하는 위치. */
  const [bounce, setBounce] = useState<{ id: string; x: number; y: number } | null>(null);
  const [back, setBack] = useState<Record<string, { dx: number; dy: number }>>({});
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null);
  const [compareTo, setCompareTo] = useState('original');
  const [showFloor, setShowFloor] = useState(false);
  const [pickup, setPickup] = useState<{ kind: FurnitureKind; x: number; y: number; target: Furniture | null; valid: boolean } | null>(null);
  const [drawer, setDrawer] = useState<'items' | 'sizes' | 'analysis' | 'saved'>('items');
  const [expanded, setExpanded] = useState(false);
  const sheet = useRef<HTMLElement>(null);
  const [inventory, setInventory] = useState<'batch' | 'custom' | null>(null);
  const [category, setCategory] = useState<Category>('기본');
  const [kindTab, setKindTab] = useState<FurnitureKind>('bed');
  const [saveName, setSaveName] = useState('');
  /** 방향 버튼 한 번에 옮길 거리(cm). */
  const [step, setStep] = useState(10);
  const [alt, setAlt] = useState(false);
  const [measure, setMeasure] = useState<string | null>(null);
  const [cheer, setCheer] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);

  const readOnly = view === 'original';
  const say = (text: string) => setToast(t => ({ text, n: (t?.n ?? 0) + 1 }));
  useEffect(() => {
    if (!toast || tour) return;
    const h = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(h);
  }, [toast, tour]);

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
    if (!readOnly && preview) return preview.layout;
    const at = readOnly ? null : drag ?? bounce;
    if (!at) return base;
    return { furniture: base.furniture.map(f => (f.id === at.id ? { ...f, x: at.x, y: at.y } : f)) };
  }, [base, drag, bounce, readOnly, preview]);

  const evaluation = useMemo(() => evaluate(room, shown, session.criteria), [room, shown, session]);
  const clearances = useMemo(() => allClearances(room, shown, session.criteria), [room, shown, session]);
  const issues = useMemo(() => sortIssues(evaluation.issues), [evaluation]);
  const byAction = useMemo(() => worstByAction(evaluation.issues), [evaluation]);
  const byId = useMemo(() => worstById(evaluation.issues), [evaluation]);
  const hatch = useMemo(() => overlaps(room, shown, evaluation.issues), [room, shown, evaluation]);
  const dragged = drag ? shown.furniture.find(f => f.id === drag.id) : undefined;
  const dragInvalid = dragged ? !checkPlacement(room, shown, dragged).ok : false;
  // 길이 좁은 곳: 가장 좁은 자리에 노란 치수선
  const narrow = useMemo(() => {
    if (!evaluation.issues.some(i => i.type === 'passage')) return [];
    const p = analyzePassage(room, shown, session.criteria, { detail: true });
    return p.perFurniture.filter(x => x.status !== 'ok' && x.narrow).map(x => x.narrow!)
      .filter((n, i, arr) => arr.findIndex(o => Math.hypot(o.at.x - n.at.x, o.at.y - n.at.y) < 15) === i);
  }, [evaluation, room, shown, session]);

  // 눌러 보기 상태를 지금 배치에서 다시 계산한다(옮기면 열리는 각도·빠지는 길이도 바뀐다).
  const motionState = useMemo(() => {
    const crit = session.criteria;
    const desks = chairsOut.filter(id => shown.furniture.some(f => f.id === id && f.kind === 'desk'));
    const open = new Map<string, number>();
    for (const owner of opened) {
      for (const a of actionsOf(room, shown, crit, new Set([owner]))) {
        if (!a.swing) continue;
        open.set(a.id, doorOpening(room, shown, a.id, { chairsOut: desks, doorsOpen: open }, crit).angle);
      }
    }
    const reach = new Map<string, number>();
    for (const id of desks) reach.set(id, chairPull(room, shown, id, { chairsOut: desks.filter(x => x !== id), doorsOpen: open }, crit).reach);
    return { desks, open, reach };
  }, [chairsOut, opened, room, shown, session]);
  const poseOf = (f: Furniture): Pose | undefined => {
    if (f.kind === 'desk') return motionState.reach.has(f.id) ? { chair: motionState.reach.get(f.id)! } : undefined;
    if (!hasFurnitureDoors(f)) return undefined;
    if (f.doorType === 'sliding') return slid.includes(f.id) ? { slide: true } : undefined;
    const leaves = actionsOf(room, shown, session.criteria, new Set([f.id])).filter(a => a.swing).map(a => motionState.open.get(a.id) ?? 0);
    return leaves.some(a => a > 0) ? { leaves } : undefined;
  };
  const roomDoorsOpen = room.doors.flatMap(d => {
    const a = actionsOf(room, shown, session.criteria, new Set([d.id])).find(x => x.swing);
    const deg = a ? motionState.open.get(a.id) : undefined;
    return a?.swing && deg !== undefined ? [{ id: d.id, leaf: leafAt(a.swing, deg), sweep: sweepTo(a.swing, deg, session.criteria) }] : [];
  });
  useEffect(() => {
    if (!hit) return;
    const h = setTimeout(() => setHit(x => (x === hit ? null : x)), 2600);
    return () => clearTimeout(h);
  }, [hit]);
  useEffect(() => {
    if (!poked) return;
    const h = setTimeout(() => setPoked(0), 1400);
    return () => clearTimeout(h);
  }, [poked]);

  /** 누르면 의자를 넣고 빼거나 문을 연다. 걸린 곳에 점을 찍고 한 문장으로 알린다. */
  const poke = (owner: string) => {
    const crit = session.criteria;
    const f = shown.furniture.find(o => o.id === owner);
    const door = room.doors.find(d => d.id === owner);
    const mark = (at?: Point) => setHit(h => (at ? { at, n: (h?.n ?? 0) + 1 } : null));
    setPoked(n => n + 1);
    if (f?.kind === 'desk') {
      if (chairsOut.includes(f.id)) { setChairsOut(l => l.filter(x => x !== f.id)); mark(); say('의자를 넣었어요'); return; }
      const others = motionState.desks;
      const r = chairPull(room, shown, f.id, { chairsOut: others, doorsOpen: motionState.open }, crit);
      setChairsOut(l => [...l, f.id]);
      mark(r.hit?.at);
      say(r.message);
      track('poke', { kind: 'chair', reach: r.reach });
      return;
    }
    if (f?.kind === 'wardrobe' && f.doorType === 'sliding') {
      const on = slid.includes(f.id);
      setSlid(l => (on ? l.filter(x => x !== f.id) : [...l, f.id]));
      if (!on) {
        const front = evaluation.issues.find(i => i.actions?.includes(`slidingFront:${f.id}`));
        say(front?.message ?? '슬라이딩 문은 앞에 설 자리만 있으면 돼요');
      } else say('옷장 문을 닫았어요');
      mark();
      return;
    }
    if ((f && hasFurnitureDoors(f)) || door) {
      const id = (f ?? door)!.id;
      if (opened.includes(id)) { setOpened(l => l.filter(x => x !== id)); mark(); say(f ? furnitureName(f) + ' 문을 닫았어요' : '방문을 닫았어요'); return; }
      const open = new Map(motionState.open);
      const results = actionsOf(room, shown, crit, new Set([id])).filter(a => a.swing).map(a => {
        const o = doorOpening(room, shown, a.id, { chairsOut: motionState.desks, doorsOpen: open }, crit);
        open.set(a.id, o.angle);
        return o;
      });
      if (!results.length) { say('바깥으로 여는 문이라 방 안에서는 걸릴 게 없어요'); return; }
      setOpened(l => [...l, id]);
      const stuck = results.find(o => o.angle < 90);
      mark(stuck?.hit?.at);
      say((stuck ?? results[0]!).message);
      track('poke', { kind: f ? 'wardrobeDoor' : 'roomDoor', angle: Math.min(...results.map(o => o.angle)) });
    }
  };

  const pokeRef = useRef(poke);
  pokeRef.current = poke;

  /** 고른 규격·후보로 바꿔 놓는다(되돌리기 가능). */
  const applySize = (t: SizeTrial, f: Furniture): Layout | null => {
    const layout = { furniture: working.furniture.map(o => (o.id === f.id ? { ...t.furniture } : o)) };
    if (!commit({ type: 'arrange', layout }, f.id).ok) return null;
    track('size_pick', { kind: f.kind, label: t.choice.label ?? '' });
    return layout;
  };

  /**
   * ‘어디가 닿나요?’(기획서 9-3): 후보를 놓고, 막는 쪽을 끝 상태로 둔 뒤 막히는 동작을 눌러 본다.
   * 예: 의자를 빼 둔 채 옷장 문을 열면 문이 의자에서 멈추고 닿는 곳에 점이 찍힌다.
   */
  const showWhere = (t: SizeTrial, f: Furniture) => {
    const layout = applySize(t, f);
    if (!layout) return;
    const issue = evaluate(room, layout, session.criteria).issues.find(i => i.key === t.issueKey);
    const [end, sweep] = (issue?.between ?? []).map(r => (r.t === 'action' ? parseActionId(r.id) : null));
    setOpened([]); setSlid([]); setChairsOut([]); setHit(null);
    if (!end || !sweep) { say(t.note); return; }
    if (end.kind === 'chair') setChairsOut([end.ownerId]);
    else if (end.kind === 'slidingFront') setSlid([end.ownerId]);
    else setOpened([end.ownerId]);
    setExpanded(false); // 휴대폰: 시트를 내려 평면이 보이게
    setTimeout(() => pokeRef.current(sweep.ownerId), 80);
  };

  const solve = (i: Issue) => {
    setPreview(null);
    setMoves({ key: i.key, title: i.message, res: null });
    setDrawer('analysis'); setSelected(null);
    // 휴대폰: 아래 시트를 펼치고 맨 위(안 카드)로 올린다.
    setExpanded(true);
    requestAnimationFrame(() => sheet.current?.scrollTo({ top: 0, behavior: 'smooth' }));
    // 그림을 먼저 그리고 찾는다(수십 번 판정).
    setTimeout(() => {
      const owners = working.furniture.filter(f => i.ids.includes(f.id));
      const res = minimalMoves(room, working, i.key, session.criteria, { allowSwap: owners.some(f => !f.owned && f.kind === 'wardrobe') });
      setMoves(m => (m && m.key === i.key ? { ...m, res } : m));
      track('moves_open', { n: res.candidates.length, checks: res.tried.reduce((s, t) => s + t.checks, 0) });
    }, 30);
  };
  const closeMoves = () => { setMoves(null); setPreview(null); };

  const recordMeasure = (f: Furniture, field: 'width' | 'depth', value: number) => {
    if (f.locked) { say('잠근 가구예요. 잠금을 풀면 잰 크기로 바꿀 수 있어요'); return; }
    const w = field === 'width' ? value : f.width, d = field === 'depth' ? value : f.depth;
    const g = w === f.width && d === f.depth ? f : resizeForMeasure(room, working, f.id, w, d, session.criteria);
    if (!g) { say('그 크기로는 지금 자리에 들어가지 않아요. 가구를 조금 옮긴 뒤 다시 넣어 보세요'); play('nope'); return; }
    const r = session.recordMeasurement(f.id, { width: w, depth: d, measured: [field] }, g);
    if (!r.ok) { say(REASON[r.reason] ?? '할 수 없어요'); play('nope'); return; }
    bump(); onChange();
    say(`${withJosa(furnitureName(f), '은/는')} 잰 ${field === 'width' ? '폭' : f.kind === 'bed' ? '길이' : '깊이'} ${value}cm로 적었어요`);
    track('measure_input', { field });
  };
  const recordGap = (i: Issue, value: number) => {
    const f = working.furniture.find(o => o.id === i.ask?.id);
    const line = issueFigure(room, working, i).gapLine;
    if (!f || !line) { say('이 간격은 가구를 직접 옮겨 맞춰 주세요'); return; }
    if (f.locked) { say(REASON.locked!); return; }
    const fp = footprint(f);
    const [near, far] = pointRectDistance(line.from, fp) <= pointRectDistance(line.to, fp) ? [line.from, line.to] : [line.to, line.from];
    const len = Math.hypot(near.x - far.x, near.y - far.y);
    if (len < 0.5) { say('두 곳이 붙어 있어 어느 쪽으로 옮길지 알 수 없어요. 가구를 직접 옮겨 맞춰 주세요'); return; }
    const delta = value - (i.gap ?? len);
    const x = Math.round((f.x + ((near.x - far.x) / len) * delta) * 2) / 2, y = Math.round((f.y + ((near.y - far.y) / len) * delta) * 2) / 2;
    const r = session.recordPosition(f.id, x, y);
    if (!r.ok) {
      say(r.reason === 'invalidPlacement' && !r.placement ? '옮겨 본 자리는 잴 수 없어요. 원래 방 자리에서 재 주세요' : REASON[r.reason] ?? '할 수 없어요');
      play('nope');
      return;
    }
    bump(); onChange();
    say(`잰 간격 ${value}cm에 맞춰 ${withJosa(furnitureName(f), '을/를')} 고쳐 놓았어요`);
    track('measure_input', { field: 'gap' });
  };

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
    if (p.x === f.x && p.y === f.y) { say('그쪽은 벽이라 더 갈 수 없어요'); playFx(f.id, 'shake'); return; }
    if (commit({ type: 'place', id: f.id, x: p.x, y: p.y }, f.id).ok) track('nudge', { step: Math.abs(dx || dy) });
  };
  const undo = () => { if (session.undo()) { bump(); onChange(); track('undo'); } };
  const redo = () => { if (session.redo()) { bump(); onChange(); track('redo'); } };

  const makeFurniture = (kind: FurnitureKind, p: Preset): Furniture => {
    const name = nextName(kind, working.furniture) ?? (kind === 'wardrobe' && p.doorType === 'sliding' ? '슬라이딩 옷장' : undefined);
    return {
      id: `${kind}-${Date.now().toString(36)}`, kind, width: p.width, depth: p.depth, x: 0, y: 0, rotation: 0,
      ...(name ? { name } : {}), ...(p.doorType ? { doorType: p.doorType } : {}), owned: mode === 'setup', src: {width:'spec',depth:'spec'},
    };
  };

  const addPreset = (kind: FurnitureKind, p: Preset, target?: Furniture) => {
    const f = target ?? makeFurniture(kind, p);
    const spot = target ?? findSpot(room, working, f);
    if (!spot) { say(`${withJosa(presetName(kind, p), '을/를')} 놓을 빈자리가 없어요`); play('nope'); return; }
    const r = commit({ type: 'add', furniture: { ...f, ...spot } });
    if (r.ok) {
      openDrawer('items');
      if (!target) setSelected(f.id);
      if (tour === 'place') setTour('analysis');
      playFx(f.id, 'land-ok'); play('drop'); track('add', { kind, preset: p.label, mode });
    }
  };

  // 키보드: R 돌리기, 화살표 1cm(Shift 10cm), Delete 빼기, ⌘Z/⌘⇧Z
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (tour || document.body.classList.contains('has-modal')) return;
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

  const dragFromTray = (kind: FurnitureKind, x: number, y: number, drop: boolean) => {
    const svg = svgRef.current;
    if (!svg || readOnly || preview) { setPickup(null); return; }
    const p = svgPoint(svg, x, y);
    const preset = PRESETS[kind][0]!;
    let target: Furniture | null = null;
    if (p.x >= 0 && p.x <= room.width && p.y >= 0 && p.y <= room.depth) {
      target = makeFurniture(kind, preset);
      const spot = snapToWalls(room, { ...target, x: p.x - preset.width / 2, y: p.y - preset.depth / 2 }, 8);
      target.x = Math.round(spot.x);
      target.y = Math.round(spot.y);
    }
    const valid = !!target && checkPlacement(room, working, target).ok;
    if (!drop) { setPickup({ kind, x, y, target, valid }); return; }
    setPickup(null);
    if (!target) return;
    if (valid) addPreset(kind, preset, target);
    else { play('nope'); say('여긴 자리가 부족해요. 빈 곳에 놓아 주세요.'); }
  };

  const onFurnitureDown = (e: React.PointerEvent, f: Furniture) => {
    e.stopPropagation();
    if (tour) return;
    if (!readOnly && !preview) setSelected(f.id);
    if (readOnly) { say('원래 방은 바꿀 수 없어요. 바꿔본 방에서 옮겨 보세요'); return; }
    if (preview) { say('미리보기 중이에요. ‘이렇게 옮기기’나 ‘미리보기 끄기’를 눌러 주세요'); return; }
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
      if (f.kind === 'desk' || hasFurnitureDoors(f)) poke(f.id);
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
      const clean = !after.issues.some(i => i.ids.includes(f.id));
      playFx(f.id, clean ? 'land-ok' : 'land');
      play(clean ? 'ok' : 'drop');
      if (clean) setCheer(true);
      track('drag', { kind: f.kind, ms, ok: true, clean, issues: after.issues.filter(i => i.severity === 'conflict').length });
    }
  };

  const stateOf = (f: Furniture): ShapeState => {
    if (drag?.id === f.id && drag.moved) return dragInvalid ? 'collision' : byId.get(f.id) ?? 'ok';
    return analyzing || selected === f.id ? byId.get(f.id) ?? 'normal' : 'normal';
  };

  const ghosts = mode === 'edit' && !readOnly
    ? session.original.furniture.filter(o => {
      const w = shown.furniture.find(f => f.id === o.id);
      return !w || !sameSpot(o, w);
    })
    : [];

  const ff = evaluation.freeFloor;
  const prefix = mode === 'setup' ? '지금 방에서도 ' : '';
  const counts = countByVerdict(evaluation.issues);
  const heavy = counts.collision + counts.blocked, mid = counts.conditional + counts.tight;
  const chipTone = heavy ? 'bad' : mid ? 'warn' : counts.uncertain ? 'info' : 'good';
  const chipText = evaluation.issues.length
    ? [heavy && `불편 ${heavy}곳`, mid && `주의 ${mid}곳`, counts.uncertain && `확인 필요 ${counts.uncertain}곳`].filter(Boolean).join(' · ')
    : '불편한 곳이 없어요';
  const mood: Mood = pickup || drag?.moved ? 'push' : cheer ? 'wipe' : poked ? 'stepback' : preview ? 'compare' : 'idle';
  const emptyOriginal = session.original.furniture.length === 0;

  const active = readOnly ? 'analysis' : sel ? 'selected' : drawer;
  const dock = useTabSlide<HTMLElement>(active);
  const viewTabs = useTabSlide<HTMLDivElement>(view);
  const analyzing = active === 'analysis' || !!preview;
  const feedback = pickup
    ? !pickup.target ? '방 안으로 끌어 주세요' : pickup.valid ? '여기에 놓을까요?' : '다른 자리를 찾아볼까요?'
    : issues[0]?.message ?? (shown.furniture.length ? '불편한 곳이 없어요!' : '가구를 끌어다 놓아 보세요!');
  useEffect(() => { if (sheet.current) sheet.current.scrollTop = 0; }, [active, sel?.id]);
  const openDrawer = (target: typeof drawer) => {
    setSelected(null);
    if (target !== 'analysis') closeMoves();
    setDrawer(target);
    setExpanded(false);
  };
  const guideItem = tour === 'item' ? working.furniture.find(f => f.kind === 'desk' && !f.locked)
    ?? working.furniture.find(f => f.kind === 'wardrobe' && !f.locked)
    ?? working.furniture.find(f => !f.locked) : undefined;
  const endTour = () => {
    setTour(null);
    setPrefs({ editorTourSeen: true });
    setToast(null);
  };
  const guideTap = (f: Furniture) => {
    setSelected(f.id);
    if (f.kind === 'desk' || hasFurnitureDoors(f)) poke(f.id);
    setTour('analysis');
  };
  const chooseKind = (kind: FurnitureKind) => {
    setKindTab(kind);
    openDrawer('sizes');
    if (tour !== 'catalog') return;
    if (working.furniture.some(f => !f.locked)) setTour('item');
    else if (!working.furniture.length && findSpot(room, working, makeFurniture('desk', PRESETS.desk[0]!))) setTour('place');
    else setTour('back');
  };
  const alternatives = () => { setAlt(true); track('alternatives_open'); };

  const applyLayout = (layout: Layout, message: string) => {
    if (commit({ type: 'arrange', layout }).ok) { say(message); play('ok'); setCheer(true); }
  };

  return (
    <div className="screen studio" data-mode={mode} data-guiding={tour ? true : undefined} data-expanded={expanded && active !== 'items'}>
      <header className="topbar">
        <div className="topbar-left">
          <button className="brand-btn" type="button" onClick={onHome} aria-label="내 방으로"><ArrowLeft className="phone" size={22}/><span className="wide-only">놓아봄</span></button>
          {title && (onTitle
            ? <button className="room-title as-button" type="button" title="이름 바꾸기" onClick={onTitle}>{title}</button>
            : <span className="room-title" title={title}>{title}</span>)}
        </div>
        {mode === 'edit' ? (
          <div ref={viewTabs} className="seg view-toggle tab-slide" role="group" aria-label="보기 전환">
            <button type="button" aria-pressed={view === 'original'} onClick={() => { openDrawer('items'); setView('original'); setDrag(null); track('view', { to: 'original' }); }}>{emptyOriginal ? '빈방' : '원래 방'}</button>
            <button type="button" aria-pressed={view === 'working'} onClick={() => { openDrawer('items'); setView('working'); track('view', { to: 'working' }); }}>바꿔본 방</button>
          </div>
        ) : (
          <RoomProgress step={2} furniture="가구 놓기"/>
        )}
        <div className="row tight">
          {status}
          <button className="btn icon ghost" type="button" onClick={() => {
            setView('working'); openDrawer('items'); setToast(null); setCategory('기본'); setTour('catalog');
          }}
            title="가구 배치 안내" aria-label="가구 배치 튜토리얼"><CircleHelp size={20}/></button>
          <button className="btn icon" type="button" onClick={undo} disabled={!session.canUndo || readOnly} title="되돌리기 (⌘Z)" aria-label="되돌리기"><Undo2 size={19}/></button>
          <button className="btn icon" type="button" onClick={redo} disabled={!session.canRedo || readOnly} title="다시 하기 (⌘⇧Z)" aria-label="다시 하기"><Redo2 size={19}/></button>
          {mode === 'edit' && onFinish && !readOnly && <button className="btn primary" type="button" onClick={onFinish}>비교·공유</button>}
          {mode === 'setup' && <button className="btn primary" type="button" onClick={onFinishSetup} disabled={!working.furniture.length}>원래 방 저장</button>}
        </div>
      </header>

      <div className="layout">
        <section className="canvas-card">
          <div className={`canvas-frame ${readOnly ? 'is-original' : ''}`}>
            {readOnly && <span className="badge-original">{emptyOriginal ? '빈방' : '원래 방'} · 읽기 전용</span>}
            {!readOnly && preview && <span className="preview-badge">미리보기 · {preview.label}</span>}
            <svg ref={svgRef} viewBox={roomViewBox(room)} className="room-svg"
              onPointerDown={() => { setSelected(null); setExpanded(false); }} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDrag(null)}
              role={tour === 'item' ? 'group' : 'img'} aria-label="살짝 기울인 탑뷰로 그린 방. 가구를 끌어 옮길 수 있어요.">
              <RoomDefs />
              <RoomFloor room={room} />
              {showFloor && ff.w > 0 && (
                <g className="free-floor" pointerEvents="none">
                  <rect x={ff.x + 3} y={ff.y + 3} width={ff.w - 6} height={ff.h - 6} rx={10} />
                  <text x={ff.x + ff.w / 2} y={ff.y + ff.h / 2 + 3} textAnchor="middle">넓게 펼 곳 {Math.round(ff.w)}×{Math.round(ff.h)}</text>
                </g>
              )}
              <RoomOpenings room={room} />
              {analyzing && ghosts.filter(g => !preview || g.id !== preview.id).map(g => {
                const r = footprint(g);
                return <rect key={`g-${g.id}`} className="ghost" x={r.x} y={r.y} width={r.w} height={r.h} rx={5} pointerEvents="none" />;
              })}
              {preview && (() => {
                const from = working.furniture.find(o => o.id === preview.id);
                if (!from) return null;
                const a = footprint(from);
                return <rect className="move-from" x={a.x} y={a.y} width={a.w} height={a.h} rx={5} pointerEvents="none" />;
              })()}
              <g className="zones" pointerEvents="none">
                {clearances.map((cl, i) => {
                  const v = byAction.get(cl.action);
                  const focus = cl.ownerId === selected || cl.ownerId === drag?.id;
                  if (!analyzing && !focus) return null;
                  return <polygon key={i} points={cl.polygon.map(p => `${p.x},${p.y}`).join(' ')}
                    className={`zone ${v ? `v-${v}` : ''} ${focus ? 'focus' : ''} ${cl.kind}`} />;
                })}
                {hatch.map((r, i) => <rect key={`o${i}`} className="overlap" x={r.x} y={r.y} width={r.w} height={r.h} />)}
              </g>
              {roomDoorsOpen.map(d => (
                <g key={`dt-${d.id}`} className="door-try" pointerEvents="none">
                  <path d={`M${d.sweep.map(p => `${p.x} ${p.y}`).join('L')}Z`} />
                  <line x1={d.leaf[0]!.x} y1={d.leaf[0]!.y} x2={d.leaf[1]!.x} y2={d.leaf[1]!.y} />
                </g>
              ))}
              {!readOnly && room.doors.filter(d => d.swing === 'in').map(d => {
                const a = actionsOf(room, shown, session.criteria, new Set([d.id])).find(x => x.swing);
                if (!a?.swing) return null;
                const h = a.swing.hinge, r = a.swing.r;
                return <circle key={`dh-${d.id}`} className="door-hit" cx={h.x} cy={h.y} r={r * 0.75}
                  onPointerDown={e => { e.stopPropagation(); poke(d.id); }} aria-label="방문 눌러 보기" />;
              })}
              {[...shown.furniture]
                .sort((a, b) => (a.id === drag?.id ? 1 : b.id === drag?.id ? -1 : footprint(a).y + footprint(a).h - footprint(b).y - footprint(b).h))
                .map(f => {
                  const r = footprint(f);
                  const guided = guideItem?.id === f.id;
                  const held = drag?.id === f.id;
                  const t = tok?.id === f.id ? tok : null;
                  const ret = fx[f.id] === 'return' ? back[f.id] : undefined;
                  return (
                    <FurnitureMotion key={f.id} item={f} direct={!!tour || held || bounce?.id === f.id || !!ret}>
                      <g className={`furn ${held ? 'held' : ''} ${fx[f.id] ?? ''} ${f.locked ? 'locked' : ''}`}
                        style={ret ? { ['--dx' as string]: `${ret.dx}px`, ['--dy' as string]: `${ret.dy}px` } : undefined}
                        onPointerDown={e => onFurnitureDown(e, f)}
                        {...(guided ? {
                          'data-guide-target': true, role: 'button', tabIndex: 0, 'aria-label': furnitureName(f),
                          onClick: () => guideTap(f),
                          onKeyDown: (e: React.KeyboardEvent) => {
                            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); guideTap(f); }
                          },
                        } : {})}>
                        <rect className="shadow" x={r.x + 1.5} y={r.y + 3} width={r.w} height={r.h} rx={8} />
                        <g className="lift">
                          <g key={t ? `tok-${t.n}` : 'still'} className={`bump ${t ? `tok-${t.side}` : ''}`}>
                            <FurnitureShape f={f} state={stateOf(f)} selected={selected === f.id} {...(poseOf(f) ? { pose: poseOf(f)! } : {})} />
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
                    </FurnitureMotion>
                  );
                })}
              {analyzing && narrow.map((n, i) => (
                <g key={`n${i}`} className="narrow-mark" pointerEvents="none">
                  <line x1={n.from.x} y1={n.from.y} x2={n.to.x} y2={n.to.y} />
                  <circle cx={n.from.x} cy={n.from.y} r={2.6} />
                  <circle cx={n.to.x} cy={n.to.y} r={2.6} />
                  <text x={(n.from.x + n.to.x) / 2} y={(n.from.y + n.to.y) / 2 - 6} textAnchor="middle">좁은 곳 {n.width}cm</text>
                </g>
              ))}
              {preview && (() => {
                const from = working.furniture.find(o => o.id === preview.id), to = preview.layout.furniture.find(o => o.id === preview.id);
                if (!from || !to) return null;
                const a = footprint(from), b = footprint(to);
                const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2;
                return <line className="move-arrow" x1={ax} y1={ay} x2={bx} y2={by} />;
              })()}
              {hit && (
                <g key={`hit-${hit.n}`} className="poke-hit" transform={`translate(${hit.at.x} ${hit.at.y})`} pointerEvents="none">
                  <circle className="ring" r={6} /><circle r={3.5} />
                </g>
              )}
              {dragged && drag?.moved && dragInvalid && (
                <text x={footprint(dragged).x + footprint(dragged).w / 2} y={footprint(dragged).y - 8} textAnchor="middle" className="drag-tip">여기엔 놓을 수 없어요</text>
              )}
              {pickup?.target && <g pointerEvents="none" opacity=".82">
                <FurnitureShape f={pickup.target} state={pickup.valid ? 'ok' : 'collision'} selected={false}/>
              </g>}
            </svg>
          </div>
          <button type="button" className="feedback" onClick={() => openDrawer('analysis')}>
            <Mascot mood={mood} />
            <span>
              <b key={drag || pickup ? 'moving' : feedback} className={!pickup && heavy ? 'alert-text' : ''}>{feedback}</b>
              <small>{room.width} × {room.depth} cm · 통로 {passageText(evaluation)}</small>
            </span>
            <ChevronRight size={18}/>
          </button>
        </section>

        <aside className="panel" ref={sheet} data-active={active} aria-label="편집 도구">
          {active !== 'items' && <button className="phone sheet-toggle" aria-expanded={expanded}
            aria-label={expanded ? '도구 접기' : '도구 펼치기'}
            onClick={() => { setExpanded(v => !v); if (sheet.current) sheet.current.scrollTop = 0; }}>
            {expanded ? <ChevronDown size={19}/> : <ChevronUp size={19}/>}{active === 'selected' && (expanded ? '접기' : '상세 설정')}
          </button>}
          {active === 'items' && <FurnitureTray onInventory={custom => setInventory(custom ? 'custom' : 'batch')} onWalls={onWalls} category={category} onCategory={setCategory} guiding={tour === 'catalog'} onDrag={dragFromTray} onCancel={() => setPickup(null)}
            onChoose={chooseKind} />}

          {sel && !readOnly && (
            <div key={sel.id} className="group card chosen">
              <div className="item-head">
                <b>{furnitureName(sel)}</b>
                <span className="muted">{sel.width}×{sel.depth}cm{hasFurnitureDoors(sel) ? (sel.doorType === 'sliding' ? ' · 슬라이딩' : ' · 여닫이') : ''}</span>
                <button className="close-tool" aria-label="선택 해제" onClick={() => openDrawer('items')}><X size={18}/></button>
              </div>
              <div className="row selection-actions">
                <button className="btn" type="button" onClick={() => rotate(sel)} disabled={sel.locked}><RotateCw size={16}/>돌리기</button>
                <button className="btn" type="button" onClick={() => { commit({ type: 'setLock', id: sel.id, locked: !sel.locked }); track('lock', { on: !sel.locked }); }}>{sel.locked ? <LockKeyholeOpen size={16}/> : <LockKeyhole size={16}/>}{sel.locked ? '잠금 풀기' : '잠그기'}</button>
                <button className="btn" type="button" onClick={() => { if (commit({ type: 'remove', id: sel.id }, sel.id).ok) { setSelected(null); track('remove'); } }} disabled={sel.locked}><Trash2 size={16}/>빼기</button>
              </div>
              <div className="tone-picker" role="group" aria-label="가구 색상">
                <span>{sel.tone ? TONES[sel.tone].name : '기본색'}</span>
                {([undefined, ...Object.keys(TONES)] as Furniture['tone'][]).map(tone => {
                  const name = tone ? TONES[tone].name : '기본색';
                  const colors = tone && TONES[tone];
                  return <button type="button" key={name} aria-label={name} title={name} aria-pressed={sel.tone === tone}
                    onClick={() => { if (sel.tone !== tone) commit({ type: 'setTone', id: sel.id, tone }); }}>
                    <span style={colors ? { background: `linear-gradient(135deg,${colors.fabric} 50%,${colors.wood} 50%)` } : undefined}>
                      {sel.tone === tone && <Check size={15} strokeWidth={3}/>}
                    </span>
                  </button>;
                })}
              </div>
              <button className="detail-toggle wide-only" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                크기와 위치 조정 {expanded ? <ChevronUp size={17}/> : <ChevronDown size={17}/>}
              </button>
              <div className="nudge" role="group" aria-label="방향 버튼으로 옮기기">
                <div className="seg small" role="group" aria-label="한 번에 옮길 거리">
                  {[1, 10].map(n => <button key={n} type="button" aria-pressed={step === n} onClick={() => setStep(n)}>{n}cm</button>)}
                </div>
                <div className="pad">
                  <button className="btn icon up" type="button" aria-label={`위로 ${step}cm`} disabled={sel.locked} onClick={() => nudge(sel, 0, -step)}><ChevronUp size={18}/></button>
                  <button className="btn icon left" type="button" aria-label={`왼쪽으로 ${step}cm`} disabled={sel.locked} onClick={() => nudge(sel, -step, 0)}><ChevronLeft size={18}/></button>
                  <button className="btn icon right" type="button" aria-label={`오른쪽으로 ${step}cm`} disabled={sel.locked} onClick={() => nudge(sel, step, 0)}><ChevronRight size={18}/></button>
                  <button className="btn icon down" type="button" aria-label={`아래로 ${step}cm`} disabled={sel.locked} onClick={() => nudge(sel, 0, step)}><ChevronDown size={18}/></button>
                </div>
              </div>
              <div className="row">
                <NumberField label="폭" value={sel.width} min={sel.kind === 'custom' ? 10 : 30} max={400} onChange={v => commit({ type: 'resize', id: sel.id, width: v, depth: sel.depth }, sel.id)} />
                <NumberField label={sel.kind === 'bed' ? '길이' : '깊이'} value={sel.depth} min={sel.kind === 'custom' ? 10 : 30} max={400} onChange={v => commit({ type: 'resize', id: sel.id, width: sel.width, depth: v }, sel.id)} />
              </div>
              {sel.kind === 'custom' && <fieldset className="inv-custom" disabled={sel.locked}>
                <input className="text" aria-label="가구 이름" key={sel.name} defaultValue={furnitureName(sel)} maxLength={24}
                  onBlur={e => {
                    const name = e.target.value.trim() || furnitureName(sel);
                    e.target.value = name;
                    if (name !== furnitureName(sel)) commit({ type:'customize', id:sel.id, name, height:sel.height ?? 80, hinged:!!sel.doorType });
                  }}/>
                <NumberField label="높이" min={5} max={240} value={sel.height ?? 80}
                  onChange={height => commit({ type:'customize', id:sel.id, name:furnitureName(sel), height, hinged:!!sel.doorType })}/>
                <label className="check"><input type="checkbox" checked={!!sel.doorType}
                  onChange={e => commit({ type:'customize', id:sel.id, name:furnitureName(sel), height:sel.height ?? 80, hinged:e.target.checked })}/>여닫이문 공간 확인</label>
              </fieldset>}
              {mode === 'edit' && (
                <div className="seg small ownership" role="group" aria-label="가진 가구인지">
                  <button type="button" aria-pressed={!!sel.owned} onClick={() => commit({ type: 'setOwned', id: sel.id, owned: true })}>가진 가구</button>
                  <button type="button" aria-pressed={!sel.owned} onClick={() => commit({ type: 'setOwned', id: sel.id, owned: false })}>새로 살 가구</button>
                </div>
              )}
              {sel.kind === 'custom' ? null : mode === 'edit' && !sel.owned && !sel.locked ? (
                <SizeGuide room={room} layout={working} f={sel} criteria={session.criteria}
                  onApply={t => { if (applySize(t, sel)) say(`${t.choice.label} 크기로 바꿔 놓았어요`); }}
                  onCandidates={list => { if (commit({ type: 'setCandidates', id: sel.id, candidates: list }, sel.id).ok) track('candidates', { n: list.length }); }}
                  onWhere={t => showWhere(t, sel)}
                  onMeasure={t => {
                    if (t?.issueKey) { if (applySize(t, sel)) setMeasure(t.issueKey); return; }
                    const unsure = evaluation.issues.find(i => i.verdict === 'uncertain' && i.ids.includes(sel.id));
                    if (unsure) setMeasure(unsure.key); else say('지금은 재 볼 곳이 없어요. 규격 안내의 막힌 이유를 확인해 주세요');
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

          {moves && !readOnly && (
            <MovesPanel title={moves.title} res={moves.res} picked={preview}
              onPick={m => { setPreview(m); if (m) track('moves_preview', { distance: m.distance }); }}
              onApply={m => {
                setPreview(null);
                if (commit({ type: 'arrange', layout: m.layout }, m.id).ok) {
                  say(`${m.label} 옮겼어요. 되돌리기로 취소할 수 있어요`); play('ok'); setCheer(true); setMoves(null);
                  track('moves_apply', { distance: m.distance });
                }
              }}
              onApplySwap={sw => {
                if (commit({ type: 'arrange', layout: sw.layout }, sw.id).ok) { say('슬라이딩 문으로 바꿔 놓았어요. 되돌리기로 취소할 수 있어요'); setMoves(null); track('moves_swap'); }
              }}
              onClose={closeMoves} />
          )}

          <div className="group analysis">
            <span className={`chip ${chipTone}`}>{chipText}</span>
            <label className="check"><input type="checkbox" checked={showFloor} onChange={e => setShowFloor(e.target.checked)} />빈 바닥 보기</label>
            <span className="label">{readOnly ? `${emptyOriginal ? '빈방' : '원래 방'}의 불편` : preview ? '옮기면 이렇게 돼요' : '불편한 곳'}</span>
            {evaluation.issues.length === 0 && <p className="help">지금은 불편한 곳이 없어요.</p>}
            <IssueList issues={issues} checks={evaluation.checks} prefix={prefix} readOnly={readOnly || !!preview}
              onSelect={i => setSelected(i.ids.find(id => shown.furniture.some(f => f.id === id)) ?? null)}
              onMeasure={i => { setMeasure(i.key); track('measure_open'); }}
              {...(mode === 'edit' ? { onSolve: solve } : {})} />
            <p className="help wide-only">책상을 누르면 의자를, 옷장·방문을 누르면 문을 열어 봐요. 다시 누르면 넣거나 닫아요.</p>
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
              <MetricsTable cmp={comparison} beforeLabel={compareTo === 'original' ? (emptyOriginal ? '빈방' : '원래 방') : `‘${compareTo}’`} />
            </div>
          )}

          {!readOnly && (
            <div className="group sizes">
              <button className="back-tool" data-guide-target={tour === 'back' || undefined}
                onClick={() => { openDrawer('items'); if (tour === 'back') setTour('analysis'); }}><ChevronLeft size={18}/>{KIND_LABEL[kindTab]} 크기 선택</button>
              <div className="chips">
                {PRESETS[kindTab].map(p => (
                  <button key={p.label} type="button" className="chip-btn add"
                    data-guide-target={tour === 'place' && p === PRESETS.desk[0] || undefined}
                    onClick={() => addPreset(kindTab, p)}>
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

        </aside>
        <nav ref={dock} className="tool-dock tab-slide" aria-label="배치 도구">
          <button aria-pressed={['items','sizes','selected'].includes(active)} disabled={readOnly}
            data-guide-target={tour === 'return' || undefined} onClick={() => {
              openDrawer('items');
              if (tour === 'return') { endTour(); setCheer(true); say('이제 가구를 방으로 끌어다 놓아 보세요!'); }
            }}><Sofa/>가구</button>
          <button aria-pressed={active === 'analysis'} data-guide-target={tour === 'analysis' || undefined}
            onClick={() => { openDrawer('analysis'); if (tour === 'analysis') setTour('return'); }}><ChartNoAxesColumn/>배치 확인</button>
          {mode === 'edit' ? <>
            <button disabled={readOnly} onClick={alternatives}><Sparkles/>추천</button>
            <button disabled={readOnly} aria-pressed={active === 'saved'} onClick={() => openDrawer('saved')}><Bookmark/>배치 저장</button>
            {onWalk && <button disabled={readOnly} onClick={onWalk}><Box/>3D 체험</button>}
          </> : <button onClick={onBackToRoom}><ArrowLeft/>방 입력</button>}
        </nav>
      </div>
      {inventory && <Inventory room={room} working={working} custom={inventory === 'custom'}
        onClose={() => setInventory(null)} onAdd={items => {
          if (!commit({ type: 'addMany', furniture: items }).ok) return false;
          setInventory(null);
          openDrawer('items');
          if (items.length === 1) setSelected(items[0]!.id);
          say(`가구 ${items.length}개를 놓았어요. 실제 위치로 옮겨 주세요.`);
          play('drop');
          return true;
        }}/>}
      {tour && <NoaTutorial step={tour} item={guideItem}
        onInventory={mode === 'setup' ? () => { endTour(); setInventory('batch'); } : undefined} result={toast?.text} issue={issues[0]?.message} onClose={endTour} />}
      {alt && (
        <AlternativesDialog room={room} working={working} onClose={() => setAlt(false)}
          onApply={layout => { setAlt(false); applyLayout(layout, '고른 안으로 바꿨어요. 되돌리기로 취소할 수 있어요'); }} />
      )}
      {measure && (
        <MeasureGuide room={room} layout={working} criteria={session.criteria} issueKey={measure} onClose={() => setMeasure(null)}
          onMeasure={recordMeasure} onGap={recordGap} />
      )}
      {pickup && !pickup.target && <div className="carry" style={{ left: pickup.x, top: pickup.y }}><ObjectArt kind={pickup.kind}/></div>}
      {!tour && toast && <div className="toast" key={toast.n} role="status">{toast.text}</div>}
    </div>
  );
}

/** 넓이 지표 표(기획서 9-2). 첫 화면에는 요약 한 줄만, 수치와 근사 조건은 펼쳐 본다. */
function MetricsTable({ cmp, beforeLabel }: { cmp: ReturnType<LayoutSession['compare']>; beforeLabel: string }) {
  const { before: b, after: a } = cmp.metrics;
  const rect = (r: Rect | null, none: string) => (r ? `${Math.round(r.w)}×${Math.round(r.h)}cm` : none);
  const area = (v: number | null) => (v === null ? '방문 없음' : m2(v));
  const pass = (w: number | null, checked: boolean) => (!checked ? '방문 없음' : w === null ? '막힘' : `${w}cm`);
  const rows: [string, string, string][] = [
    ['전체 빈 바닥', m2(b.freeArea), m2(a.freeArea)],
    ['가장 큰 이어진 빈 곳', m2(b.largestRegion), m2(a.largestRegion)],
    ['방 가운데 빈 곳', rect(b.centerRect, '가구 있음'), rect(a.centerRect, '가구 있음')],
    ['가장 넓게 펼 곳', rect(b.largestRect, '없음'), rect(a.largestRect, '없음')],
    ['들어가 설 수 있는 곳', area(b.accessibleArea), area(a.accessibleArea)],
    ['가장 좁은 길', pass(cmp.before.passageWidth, cmp.before.passageChecked), pass(cmp.after.passageWidth, cmp.after.passageChecked)],
  ];
  return (
    <details className="metrics">
      <summary>넓이 자세히 보기</summary>
      <table>
        <thead><tr><td /><th scope="col">{beforeLabel}</th><th scope="col">지금</th></tr></thead>
        <tbody>
          {rows.map(([k, x, y]) => <tr key={k} className={x === y ? 'same' : ''}><th scope="row">{k}</th><td>{x}</td><td>{y}</td></tr>)}
        </tbody>
      </table>
      <p className="help">
        전체 빈 바닥은 가구 본체·붙박이만 빼서 정확히 쟀어요. 나머지는 {a.cell}cm 격자로 어림했고, 사람은 반지름 {a.radius}cm 원으로,
        의자는 넣고 방문은 열 수 있는 만큼 연 상태로 봤어요. ‘가장 넓게 펼 곳’은 구석일 수도 있어요.
      </p>
    </details>
  );
}
