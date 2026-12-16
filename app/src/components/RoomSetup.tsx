import { CircleHelp, ArrowLeft, DoorOpen, Grid2X2, PlugZap, Plus, Ban, Trash2 } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { BlockedWall, Furniture, Outlet, Room, RoomDoor, RoomWindow, Wall, WallSpan } from '@noahbom/engine';
import { clampOffset, nearestWall, roomViewBox, svgPoint, wallLength, spanBand } from '../geom';
import { FurnitureShape } from './FurnitureShape';
import { NumberField } from './NumberField';
import { RoomDefs, RoomFloor, RoomOpenings } from './RoomShell';
import { getPrefs, setPrefs } from '../lib/prefs';
import { useTabSlide } from './useTabSlide';
import { WallTutorial, wallPreview, type WallStep } from './WallTutorial';
import './RoomSetup.css';
import { RoomProgress } from './RoomProgress';

const TOOLS = {
  doors: { label: '방문', icon: DoorOpen, length: 80, min: 50, hint: '문이 열리는 방향과 경첩 위치도 바꿀 수 있어요.' },
  windows: { label: '창문', icon: Grid2X2, length: 100, min: 20, hint: '창문 앞에 높은 가구가 있으면 알려드려요.' },
  outlets: { label: '콘센트', icon: PlugZap, length: 10, min: 5, hint: '높이는 바닥에서 콘센트 가운데까지 재 주세요.' },
  blockedWalls: { label: '비울 곳', icon: Ban, length: 60, min: 5, hint: '라디에이터처럼 가구를 붙일 수 없는 벽을 표시해요.' },
};
type Tool = keyof typeof TOOLS;
type Patch = Partial<RoomDoor & Outlet & RoomWindow & BlockedWall>;
const WALLS = { top: '위쪽 벽', right: '오른쪽 벽', bottom: '아래쪽 벽', left: '왼쪽 벽' };
const tools = Object.keys(TOOLS) as Tool[];

function fit<T extends WallSpan>(room: Room, s: T): T {
  const length = Math.min(s.length, wallLength(room, s.wall));
  return { ...s, length, offset: clampOffset(room, s.wall, s.offset, length) };
}

function overlaps(a: WallSpan, b: WallSpan) {
  return a.wall === b.wall && a.offset < b.offset + b.length && b.offset < a.offset + a.length;
}

function wallError(room: Room) {
  const openings = [...room.doors, ...(room.windows ?? [])];
  if (openings.some((a, i) => openings.slice(i+1).some(b => overlaps(a, b)))) return '문이나 창문이 서로 겹쳐요. 위치나 폭을 조정해 주세요.';
  for (const [i, o] of (room.outlets ?? []).entries()) {
    if (room.doors.some(d => overlaps(o, d)) || room.windows?.some(w => overlaps(o, w) && o.height + 4 > (w.sill ?? 90) && o.height - 4 < 210))
      return `콘센트 ${i+1} 위치가 문이나 창문과 겹쳐요. 위치나 높이를 조정해 주세요.`;
    if (room.outlets?.slice(i+1).some(p => overlaps(o, p) && Math.abs(o.height - p.height) < 8))
      return '콘센트끼리 겹쳐요. 위치나 높이를 조정해 주세요.';
  }
}

interface Props {
  initial: Room;
  furniture?: Furniture[];
  scanned?: boolean;
  onNext: (room: Room) => void;
  onHome: () => void;
  startFrom?: 'current' | 'empty';
  title?: string;
  editing?: boolean;
}

export function RoomSetup({ initial, furniture = [], scanned, onNext, onHome, startFrom = 'current', title, editing }: Props) {
  const step2 = startFrom === 'empty' ? '가구 고르기' : '가구 놓기';
  const [draft, setRoom] = useState(initial);
  const [chosenTool, setTool] = useState<Tool>(editing ? 'windows' : 'doors');
  const [chosenIndex, setIndex] = useState(0);
  const [tour, setTour] = useState<WallStep | null>(() => getPrefs().wallTourSeen ? null : 'windows');
  const room = tour ? wallPreview(draft, tour) : draft;
  const tool = tour === 'windowSpot' || tour === 'windowSize' || tour === 'outlets' ? 'windows'
    : tour === 'outletSpot' || tour === 'outletSize' ? 'outlets' : chosenTool;
  const toolTabs = useTabSlide<HTMLDivElement>(tool);
  const index = tour ? 0 : chosenIndex;
  const guiding = !!tour;
  const spot = tour === 'windowSpot' || tour === 'outletSpot';
  const sizes = tour === 'windowSize' || tour === 'outletSize';
  const helpRef = useRef<HTMLButtonElement>(null);
  const scrollBeforeTour = useRef<number | null>(guiding ? 0 : null);
  useLayoutEffect(() => {
    if (guiding || scrollBeforeTour.current === null) return;
    window.scrollTo({ top: scrollBeforeTour.current, behavior: 'instant' });
    helpRef.current?.focus({ preventScroll: true });
    scrollBeforeTour.current = null;
  }, [guiding]);
  const endTour = () => {
    setTour(null);
    setPrefs({ wallTourSeen: true });
  };
  const nextTour = () => {
    switch (tour) {
      case 'windows': setTour('windowSpot'); break;
      case 'windowSpot': setTour('windowSize'); break;
      case 'windowSize': setTour('outlets'); break;
      case 'outlets': setTour('outletSpot'); break;
      case 'outletSpot': setTour('outletSize'); break;
      case 'outletSize': endTour(); break;
    }
  };
  const [hover, setHover] = useState<WallSpan | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const current = TOOLS[tool];
  const list = room[tool] ?? [];
  const selected = list[index];
  const door = tool === 'doors' && room.doors[index];
  const outlet = tool === 'outlets' && room.outlets?.[index];
  const error = wallError(draft);

  const targetAt = (x: number, y: number) => {
    const hit = svgRef.current && nearestWall(room, svgPoint(svgRef.current, x, y));
    if (!hit) return null;
    const match = list.findIndex(s => s.wall === hit.wall && hit.s >= s.offset && hit.s < s.offset + s.length);
    const span = list[match] ?? fit(room, { wall: hit.wall, offset: hit.s - current.length / 2, length: current.length });
    return { match, span };
  };
  const add = (span: WallSpan) => {
    const extra = tool === 'doors' ? { id: `door-${Date.now().toString(36)}`, hinge: 'start', swing: 'in' }
      : tool === 'windows' ? { sill: 90 } : tool === 'outlets' ? { height: 30 } : {};
    setRoom({ ...room, [tool]: [...list, { ...span, ...extra }] });
    setIndex(list.length);
    setHover(null);
  };
  const addInGap = () => {
    const used = tool === 'blockedWalls' ? list : [...room.doors, ...(room.windows ?? []), ...(room.outlets ?? [])];
    for (const wall of Object.keys(WALLS) as Wall[]) {
      for (let offset = 0; offset + current.length <= wallLength(room, wall); offset += 5) {
        const span = { wall, offset, length: current.length };
        if (!used.some(s => overlaps(s, span))) { add(span); return; }
      }
    }
    add({ wall: 'top', offset: 0, length: current.length });
  };
  const update = (patch: Patch) => {
    setRoom({ ...room, [tool]: list.map((s, i) => i === index ? fit(room, { ...s, ...patch }) : s) });
  };
  const setSize = (key: 'width' | 'depth', v: number) => {
    const next = { ...room, [key]: v };
    setRoom({ ...next, doors: room.doors.map(s => fit(next, s)), windows: room.windows?.map(s => fit(next, s)),
      outlets: room.outlets?.map(s => fit(next, s)), blockedWalls: room.blockedWalls?.map(s => fit(next, s)) });
  };
  const highlight = spot && selected && selected.length > 100
    ? { ...selected, offset: selected.offset + (selected.length - 100) / 2, length: 100 }
    : hover ?? selected;
  const band = highlight && spanBand(room, highlight);
  return (
    <div className="screen wall-setup" data-guiding={guiding || undefined}>
      <header className="topbar">
        <div className="topbar-left">
          <button className="brand-btn" type="button" onClick={onHome} aria-label={editing ? '취소' : '내 방으로'}>
            <ArrowLeft size={21}/><span className="wide-only">{editing ? '취소' : '놓아봄'}</span>
          </button>
          {title && <span className="room-title">{title}</span>}
        </div>
        {editing ? <h2>벽 설정</h2> : <RoomProgress step={1} furniture={step2}/>}
        <button ref={helpRef} className="btn icon ghost" type="button" aria-label="벽 설정 튜토리얼" title="벽 설정 안내"
          onClick={() => { scrollBeforeTour.current = window.scrollY; setHover(null); setTour('windows'); }}><CircleHelp size={20}/></button>
      </header>
      <div className="layout">
        <section className="canvas-card">
          <div className="canvas-frame">
            <svg ref={svgRef} viewBox={roomViewBox(room)} className="room-svg setup" aria-label="벽을 눌러 위치 추가"
              onPointerMove={e => { if (!guiding && e.pointerType === 'mouse') setHover(targetAt(e.clientX, e.clientY)?.span ?? null); }}
              onPointerLeave={() => setHover(null)}
              onClick={e => {
                if (guiding) return;
                const target = targetAt(e.clientX, e.clientY);
                if (!target) return;
                if (target.match < 0) add(target.span);
                else { setIndex(target.match); setHover(null); }
              }}>
              <RoomDefs/>
              <RoomFloor room={room}/>
              <g pointerEvents="none" opacity=".66">
                {furniture.map(f => <FurnitureShape key={f.id} f={f} state="normal" selected={false}/>)}
              </g>
              <RoomOpenings room={spot && !draft[tool]?.length ? { ...room, [tool]: [] } : room}/>
              {spot && band && !draft[tool]?.length && <rect x={band.x} y={band.y} width={band.w} height={band.h}
                rx={3} fill="#ffe9a7" stroke="#16624f" strokeWidth={2.5} strokeDasharray="5 3"/>}
              {spot && band && <rect data-guide-target role="button" tabIndex={0} aria-label={current.label + ' 위치'}
                className="wall-spot" x={band.x} y={band.y} width={band.w} height={band.h} rx={3}
                fill="transparent" stroke="transparent" strokeWidth={36} vectorEffect="non-scaling-stroke"
                onClick={nextTour} onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); nextTour(); }
                }}/>}
              {!spot && band && <rect key={tool + index} className={hover ? undefined : 'wall-selection'} x={band.x-2} y={band.y-2} width={band.w+4} height={band.h+4} rx={4}
                fill={hover ? '#ffd36599' : 'none'} stroke="#16624f" strokeWidth={2.5} strokeDasharray={hover ? '5 3' : undefined}/>}
              {!furniture.length && <text x={room.width/2} y={room.depth/2} textAnchor="middle" className="dim">{room.width} × {room.depth} cm</text>}
            </svg>
          </div>
          <p className="hint">벽을 톡 눌러 <b>{current.label}</b> 위치를 {list.length ? '추가하거나 선택해요.' : '추가해요.'}</p>
        </section>
        <aside className="panel">
          {!editing && <div className="group">
            <div className="journey-wall-intro">
              <h1>방 치수를 입력해요</h1>
              <p className="help">벽 안쪽부터 벽 안쪽까지 잰 길이를 cm로 적고, 방문 위치를 확인해 주세요.</p>
            </div>
            <div className="wall-fields">
              <NumberField label="가로" value={room.width} min={150} max={1000} onChange={v => setSize('width', v)}/>
              <NumberField label="세로" value={room.depth} min={150} max={1000} onChange={v => setSize('depth', v)}/>
            </div>
            {scanned && <p className="help">스캔한 치수는 추정값이에요. 방문 위치를 짚고 가구를 확인해 주세요.</p>}
            {furniture.length > 0 && <p className="help">방을 줄이면 벽 밖으로 나간 가구는 다시 옮겨 주세요.</p>}
          </div>}
          <div ref={toolTabs} className="wall-tools tab-slide" role="group" aria-label="벽에 놓을 것">
            {tools.map(t => {
              const Icon = TOOLS[t].icon;
              const count = room[t]?.length ?? 0;
              return <button key={t} type="button" aria-pressed={tool === t} aria-label={TOOLS[t].label}
                data-guide-target={tour === t || undefined}
                onClick={() => { if (guiding) nextTour(); else { setTool(t); setIndex(0); setHover(null); } }}>
                <Icon size={21}/>{TOOLS[t].label}{count > 0 && <small>{count}</small>}
              </button>;
            })}
          </div>
          <div className="wall-list">
            {list.map((_, i) => <button type="button" key={i} aria-pressed={index === i}
              onClick={() => setIndex(i)}>{current.label} {i+1}</button>)}
            <button type="button" onClick={addInGap} aria-label={current.label + ' 추가'}><Plus size={15}/>추가</button>
          </div>
          {selected && <div className="wall-item" key={tool+index}>
            <div className="item-head">
              <select value={selected.wall} aria-label="벽 선택" onChange={e => update({ wall: e.target.value as Wall })}>
                {Object.entries(WALLS).map(([wall, name]) => <option key={wall} value={wall}>{name}</option>)}
              </select>
              <button className="link" type="button" onClick={() => {
                setRoom({ ...room, [tool]: list.filter((_, i) => i !== index) });
                setIndex(Math.max(0, index-1));
              }}><Trash2 size={15}/>지우기</button>
            </div>
            <div className="wall-measures" data-guide-target={sizes || undefined} role="group" aria-label={current.label + ' 치수'}>
              <div className="wall-fields" inert={sizes}>
                <NumberField label={selected.wall === 'top' || selected.wall === 'bottom' ? '왼쪽 끝에서' : '위쪽 끝에서'}
                  value={selected.offset} max={wallLength(room, selected.wall)-selected.length} onChange={offset => update({ offset })}/>
                <NumberField label="폭" value={selected.length} min={current.min}
                  max={Math.min(wallLength(room, selected.wall), door ? 200 : 1000)} onChange={length => update({ length })}/>
                {tool === 'windows' && <NumberField label="창 아래 높이" value={room.windows?.[index]?.sill ?? 90}
                  max={200} onChange={sill => update({ sill })}/>}
                {outlet && <NumberField label="중심 높이" value={outlet.height} min={5} max={235} onChange={height => update({ height })}/>}
              </div>
              {outlet && <label className="check" inert={sizes}><input type="checkbox" checked={outlet.warn !== false}
                onChange={e => update({ warn: e.target.checked })}/>가구가 콘센트를 가리면 알려주기</label>}
            </div>
            {tool === 'blockedWalls' && <input className="text" aria-label="비울 곳 이름" placeholder="라디에이터 등 이름 입력" maxLength={24}
              value={room.blockedWalls?.[index]?.name ?? ''} onChange={e => update({ name: e.target.value })}/>}
            {door && <div className="row">
              <div className="seg small">
                <button type="button" aria-pressed={door.swing === 'in'} onClick={() => update({ swing: 'in' })}>안으로</button>
                <button type="button" aria-pressed={door.swing === 'out'} onClick={() => update({ swing: 'out' })}>밖으로</button>
              </div>
              <button className="btn small" type="button" onClick={() => update({ hinge: door.hinge === 'start' ? 'end' : 'start' })}>경첩 반대로</button>
            </div>}
          </div>}
          <p className="help">{current.hint}</p>
          <div className="wall-submit">
            {error ? <p role="alert">{error}</p> : !room.doors.length && <p className="help">방문을 하나 이상 놓아 주세요.</p>}
            {editing && <button type="button" className="btn" onClick={onHome}>취소</button>}
            <button type="button" className="btn primary big" disabled={!!error || !room.doors.length} onClick={() => onNext(draft)}>
              {editing ? '벽 설정 적용' : '다음: ' + step2}
            </button>
          </div>
        </aside>
      </div>
      {tour && <WallTutorial step={tour} room={draft} onNext={nextTour} onClose={endTour}/>}
    </div>
  );
}
