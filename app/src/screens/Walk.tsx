import { SlidersHorizontal, ArrowLeft, Armchair, BedDouble, Box, Footprints, DoorOpen, DoorClosed,
  PersonStanding, ChevronUp, ChevronDown, Scan, Crosshair, Minus, Plus, MousePointer2, Check } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '../components/Modal';
import { cabinetKey, roomKey } from '../walk/doors';
import { RADIUS } from '../walk/path';
import { seatKinds, SPEED, type View } from '../walk/navigation';
import { mountWalk, type Focus } from '../walk/runtime';
import '../walk/walk.css';
import {
  DEFAULT_CRITERIA, analyzePassage, footprint, furnitureName, hasFurnitureDoors, wallPoint,
  type Furniture, type Layout, type NarrowSpot, type Room,
} from '@noahbom/engine';
import { ApiError, errorText } from '../lib/api';
import { track } from '../lib/events';
import { setPrefs, usePrefs } from '../lib/prefs';
import { isLocalId, localRooms, remoteRooms } from '../lib/rooms';
import { Link } from '../lib/router';
import { shares } from '../lib/shares';
import { svgPoint } from '../geom';
import { TONES } from '../furnitureDesign';
import { type Finish } from '../walk/scene';
import { NotFound } from './NotFound';

export type WalkSource = { kind: 'room'; id: string } | { kind: 'share'; token: string };

interface WalkData {
  title: string;
  room: Room;
  original: Layout;
  working: Layout;
  originalLabel: string;
  workingLabel: string;
  back: string;
  backLabel: string;
}



function narrowSpots(room: Room, layout: Layout): NarrowSpot[] {
  if (!layout.furniture.length) return [];
  const p = analyzePassage(room, layout, DEFAULT_CRITERIA, { detail: true });
  return p.perFurniture
    .filter(x => x.status !== 'ok' && x.narrow)
    .map(x => x.narrow!)
    .filter((n, i, arr) => arr.findIndex(o => Math.hypot(o.at.x - n.at.x, o.at.y - n.at.y) < 15) === i);
}

export function Walk({ source }: { source: WalkSource }) {
  const [data, setData] = useState<WalkData | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const sourceKey = source.kind === 'share' ? `s:${source.token}` : `r:${source.id}`;

  useEffect(() => {
    let alive = true;
    const fail = (e: unknown) => { if (alive) setError(e instanceof ApiError ? e : new ApiError(500, 'ERROR', errorText(e))); };
    if (source.kind === 'share') {
      shares.open(source.token).then(s => {
        if (!alive) return;
        const sn = s.snapshot;
        const empty = sn.original.furniture.length === 0;
        setData({
          title: s.title, room: sn.room, original: sn.original, working: sn.working,
          originalLabel: empty ? '빈방' : '원래 방', workingLabel: sn.label,
          back: `/s/${source.token}`, backLabel: '공유 화면으로',
        });
      }, fail);
    } else {
      const store = isLocalId(source.id) ? localRooms : remoteRooms;
      store.get(source.id).then(r => {
        if (!alive) return;
        const d = r.data;
        const original = d.phase === 'edit' && d.session ? d.session.original : { furniture: [] };
        const working = d.phase === 'edit' && d.session ? d.session.working : d.phase === 'furniture' && d.setup ? d.setup.working : { furniture: [] };
        setData({
          title: r.name, room: d.room, original, working,
          originalLabel: original.furniture.length ? '원래 방' : '빈방', workingLabel: d.phase === 'edit' ? '바꿔본 방' : '지금 놓은 방',
          back: `/rooms/${source.id}`, backLabel: '편집으로',
        });
      }, fail);
    }
    return () => { alive = false; };
  }, [sourceKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) {
    if (error.status === 404 || error.status === 400 || error.status === 403) return <NotFound message={source.kind === 'share' ? '열 수 없는 링크예요' : '방을 찾을 수 없어요'} />;
    return (
      <main className="page narrow center">
        <h1>방을 불러오지 못했어요</h1>
        <p className="muted">{error.message}</p>
        <button className="btn primary" type="button" onClick={() => location.reload()}>다시 시도</button>
      </main>
    );
  }
  if (!data) return <main className="splash" aria-busy="true"><p className="brand">놓아봄</p></main>;
  return <WalkView data={data} source={source.kind} />;
}

type Version = 'working' | 'original';
type Sheet = 'settings' | 'seats' | 'doors' | null;
type Engine = ReturnType<typeof mountWalk>;

function WalkView({ data, source }: { data: WalkData; source: 'room' | 'share' }) {
  const prefs = usePrefs();
  const { room } = data;
  const hostRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<SVGGElement>(null);
  const mapRef = useRef<SVGSVGElement>(null);
  const engine = useRef<Engine | null>(null);
  const [which, setWhich] = useState<Version>('working');
  const [showNarrow, setShowNarrow] = useState(true);
  const [finish, setFinish] = useState<Finish>('oak');
  const [eyeOverride, setEye] = useState<number | null>(null);
  const eye = eyeOverride ?? prefs.personHeight - 12;
  const [locked, setLocked] = useState(false);
  const [started, setStarted] = useState(false);
  const [glError, setGlError] = useState(false);
  const [mode,setMode] = useState<View>('walk');
  const [seat,setSeat] = useState<Furniture | null>(null);
  const [sheet,setSheet] = useState<Sheet>(null);
  const [open,setOpen] = useState(new Set<string>());
  const [focus,setFocus] = useState<Focus | null>(null);
  const touch = useMemo(() => window.matchMedia?.('(pointer: coarse)').matches ?? false, []);
  const [note, setNote] = useState<{ text: string; n: number } | null>(null);
  const say = (text: string) => setNote(x => ({ text, n: (x?.n ?? 0) + 1 }));
  useEffect(() => {
    if (!note) return;
    const h = setTimeout(() => setNote(null), 2800);
    return () => clearTimeout(h);
  }, [note]);

  const layout = data[which];
  const canCompare = !!(data.original.furniture.length || data.working.furniture.length);
  const identical = useMemo(() => JSON.stringify(data.original.furniture) === JSON.stringify(data.working.furniture),[data]);
  const narrow = useMemo(() => narrowSpots(room, layout), [room, layout]);
  const seats = layout.furniture.filter(f => seatKinds.has(f.kind));
  const doors = [
    ...layout.furniture.filter(hasFurnitureDoors).map(f => ({
      key:cabinetKey(f), label:furnitureName(f)+' 문', detail:f.doorType === 'sliding' ? '미닫이' : '여닫이',
    })),
    ...room.doors.map((d,i) => ({key:roomKey(d.id),label:room.doors.length > 1 ? '방문 '+(i+1) : '방문',
      detail:d.swing === 'in' ? '안쪽으로' : '바깥쪽으로'})),
  ];
  const targetDoor = doors.find(d => d.key === focus?.door);
  const targetSeat = seats.find(f => f.id === focus?.id && f.id !== seat?.id);
  const compare = (to: Version) => {
    if (!canCompare || to === which) return;
    setWhich(to);
    if (identical) say('두 방의 가구 배치가 같아요.');
    track('walk_toggle',{to});
  };
  const live = useRef({
    paused:true, eye, joy:{x:0,y:0}, say,
    compare: () => compare('original'), onLock:setLocked, onFocus:setFocus, onOpen:setOpen,
    onView: (next: View, item: Furniture | null) => { setMode(next); setSeat(item); },
  });
  live.current.eye = eye;
  live.current.paused = !started || !!sheet;
  live.current.compare = () => compare(which === 'working' ? 'original' : 'working');

  useEffect(() => {
    try {
      engine.current = mountWalk(hostRef.current!,markerRef.current!,data.title,room,data.working,live.current);
    } catch (error) {
      console.warn('3D 체험을 시작하지 못했어요',error);
      setGlError(true);
      return;
    }
    track('walk_open',{source});
    return () => { engine.current?.dispose(); engine.current = null; };
  },[data,room,source]);
  useEffect(() => { engine.current?.setLayout(layout,finish); },[layout,finish]);
  useEffect(() => { engine.current?.setNarrow(showNarrow ? narrow : []); },[narrow,showNarrow]);

  if (glError) {
    return (
      <main className="page narrow center">
        <h1>이 기기에서는 들어가 보기를 열 수 없어요</h1>
        <p className="muted">브라우저가 3D 그리기(WebGL)를 지원하지 않아요. 평면도로 확인해 주세요.</p>
        <Link className="btn primary" to={data.back}><ArrowLeft size={17}/>{data.backLabel}</Link>
      </main>
    );
  }

  const W = room.width, D = room.depth;
  const close = () => setSheet(null);
  const toggleDoor = (key:string) => { close(); engine.current?.toggle(key); };
  const sit = (f:Furniture) => { close(); engine.current?.sit(f); };
  const guide = locked ? 'Esc 마우스 풀기 · E 가구 사용 · C 배치 비교'
    : mode === 'overview' ? (touch ? '빈 바닥을 눌러 걷기 · 끌어서 회전' : '빈 바닥 클릭 또는 WASD로 걷기 · 드래그로 회전')
    : seat ? furnitureName(seat) + '에서 본 시점'
    : touch ? '화면을 끌어 위아래도 보세요' : 'WASD 걷기 · 방향키로 둘러보기 · Shift 빠르게';
  return (
    <div className="walk" data-view={mode} data-touch={touch}>
      <div ref={hostRef} className="walk-host" />
      <header className="tour-top">
        <Link className="tour-back" to={data.back} aria-label={data.backLabel}><ArrowLeft size={19}/><span>{data.backLabel}</span></Link>
        {canCompare ? <div className="tour-compare" role="group" aria-label="같은 시점에서 배치 비교" title="C 키로 배치 전환">
          <button aria-pressed={which === 'original'} onClick={() => compare('original')}>{data.originalLabel}</button>
          <button aria-pressed={which === 'working'} onClick={() => compare('working')}>{data.workingLabel}</button>
        </div> : <b className="walk-title">{data.title}</b>}
        <button className="tour-settings" aria-label="체험 설정" onClick={() => setSheet('settings')}><SlidersHorizontal size={19}/></button>
      </header>

      {!started && <div className="walk-start" role="dialog" aria-label="둘러보기 안내">
        <div className="walk-start-card">
          <h2>{data.workingLabel}에 들어가 볼까요?</h2>
          <div className="tour-tips">
            <p><Footprints/>{touch ? '왼쪽 조이스틱으로 걷고 화면을 끌어 위아래를 봐요.' : 'WASD로 걷고, 방향키나 마우스 드래그로 둘러봐요.'}</p>
            <p><Box/>전체 보기에서 빈 바닥을 누르면 사람이 그곳까지 걸어가요.</p>
            <p><Armchair/>의자나 침대를 누르면 그 자리에서 방을 볼 수 있어요.</p>
            <p><DoorOpen/>냉장고나 옷장을 누르면 문이 열려요.</p>
          </div>
          <button className="btn primary big" type="button" onClick={() => setStarted(true)}>들어가기</button>
        </div>
      </div>}
      {started && <>
        {mode !== 'overview' && <div className="walk-cross" aria-hidden />}
        {mode === 'overview' && <button className="tour-scale" onClick={() => setSheet('settings')} aria-label="사람 키와 체험 설정">
          <PersonStanding size={18}/><b>{prefs.personHeight} cm</b><span>방 {W} × {D} cm</span>
        </button>}
        <div className="tour-camera" role="group" aria-label="시점 조절">
          {mode === 'overview' && <button aria-label="확대" onClick={() => engine.current?.zoom(1.2)}><Plus/></button>}
          <button aria-label={mode === 'overview' ? '더 높은 곳에서 보기' : '위 보기'} onClick={() => engine.current?.turn(mode === 'overview' ? -15 : 15)}><ChevronUp/></button>
          <button aria-label="시점 초기화" title="시점 초기화 (R)" onClick={() => engine.current?.reset()}>{mode === 'overview' ? <Scan/> : <Crosshair/>}</button>
          <button aria-label={mode === 'overview' ? '더 낮은 곳에서 보기' : '아래 보기'} onClick={() => engine.current?.turn(mode === 'overview' ? 15 : -15)}><ChevronDown/></button>
          {mode === 'overview' && <button aria-label="축소" onClick={() => engine.current?.zoom(1/1.2)}><Minus/></button>}
        </div>
        <div className="tour-info">
          {note ? <div key={note.n} className="tour-note" role="status">{note.text}</div> :
            focus && !locked ? <div className="tour-object">
              <span>{targetDoor?.label ?? (targetSeat ? furnitureName(targetSeat) : focus.label)} · {focus.distance.toFixed(1)}m</span>
              {targetDoor ? <button onClick={() => toggleDoor(targetDoor.key)}>{open.has(targetDoor.key) ? '닫기' : '열기'}</button>
                : targetSeat ? <button onClick={() => sit(targetSeat)}>{targetSeat.kind === 'bed' ? '누워보기' : '앉아보기'}</button>
                : focus.id && source === 'room' && <Link to={data.back+'?select='+encodeURIComponent(focus.id)} onClick={() => track('walk_to_plan')}>평면에서 보기</Link>}
            </div> : <span className="tour-guide">{guide}</span>}
        </div>
        <nav className="tour-dock" aria-label="3D 체험 모드">
          <button aria-pressed={mode === 'walk'} onClick={() => engine.current?.walk()}><Footprints/>걷기</button>
          <button aria-pressed={mode === 'overview'} onClick={() => engine.current?.overview()}><Box/>전체 보기</button>
          <button aria-pressed={mode === 'seat'} onClick={() => setSheet('seats')}><Armchair/>생활 시점</button>
          <button onClick={() => setSheet('doors')} aria-label="문 여닫기">{open.size ? <DoorOpen/> : <DoorClosed/>}문 여닫기</button>
        </nav>
      </>}
      <svg ref={mapRef} className="walk-map" aria-hidden={!started || mode === 'overview'} viewBox={`${-16} ${-16} ${W + 32} ${D + 32}`} role="img" aria-label="평면도. 누르면 그 자리로 가요"
        onClick={e => {
          if (!mapRef.current) return;
          const p = svgPoint(mapRef.current, e.clientX, e.clientY);
          engine.current?.teleport(p);
        }}>
        <rect x={-8} y={-8} width={W + 16} height={D + 16} rx={4} className="map-wall" />
        <rect x={0} y={0} width={W} height={D} className="map-floor" />
        {room.doors.map(d => {
          const a = wallPoint(room, d.wall, d.offset, -8), b = wallPoint(room, d.wall, d.offset + d.length, 0);
          return <rect key={d.id} x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(a.x - b.x) || 8} height={Math.abs(a.y - b.y) || 8} className="map-door" />;
        })}
        {(room.windows ?? []).map((w, i) => {
          const a = wallPoint(room, w.wall, w.offset, -4), b = wallPoint(room, w.wall, w.offset + w.length, -4);
          return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="map-window" />;
        })}
        {room.outlets?.map((o, i) => {
          const p = wallPoint(room, o.wall, o.offset + o.length / 2, -4);
          return <circle key={i} cx={p.x} cy={p.y} r={8} fill="#ffdf85" stroke="#75451c" strokeWidth={2}/>;
        })}
        {room.fixtures?.map(f => <rect key={f.id} x={f.x} y={f.y} width={f.width} height={f.depth} fill="#879592" stroke="#415759"/>)}
        {layout.furniture.map(f => {
          const r = footprint(f);
          return <rect key={f.id} x={r.x} y={r.y} width={r.w} height={r.h} rx={3} className={`map-furn ${f.kind}`}
            style={f.tone && TONES[f.tone] ? { fill: TONES[f.tone].wood } : undefined} />;
        })}
        {showNarrow && narrow.map((n, i) => <line key={i} x1={n.from.x} y1={n.from.y} x2={n.to.x} y2={n.to.y} className="map-narrow" />)}
        <g ref={markerRef} className="map-me">
          <path d="M0 0 L46 -26 A53 53 0 0 1 46 26 Z" className="map-cone" />
          <circle r={RADIUS} />
        </g>
      </svg>


      {touch && started && mode !== 'seat' && <Joystick onMove={(x,y) => {live.current.joy = {x,y};}} />}
      {sheet && <Modal title={sheet === 'settings' ? '체험 설정' : sheet === 'doors' ? '문 여닫기' : '생활 시점'} onClose={close}>
        {sheet === 'seats' && <div className="tour-list">
          <p className="help">{seats.length ? '앉거나 누워 볼 자리를 골라 주세요. 걷기를 누르면 원래 자리로 돌아가요.' : '침대, 소파, 의자, 책상 또는 벤치가 있으면 그 자리에서 볼 수 있어요.'}</p>
          {seats.map(f => <button key={f.id} onClick={() => sit(f)}>
            {f.kind === 'bed' ? <BedDouble/> : <Armchair/>}
            <span>{furnitureName(f)}<small>{f.width} × {f.depth} cm</small></span>
            {seat === f && <Check size={17}/>}<b>{f.kind === 'bed' ? '누워보기' : '앉아보기'}</b>
          </button>)}
        </div>}
        {sheet === 'doors' && <div className="tour-list">
          <p className="help">{doors.length ? '문이 가구나 벽에 닿으면 그 지점에서 멈춰요. 방 안에서 직접 눌러도 돼요.' : '방문이나 냉장고, 옷장, 여닫이문이 있는 가구를 추가해 주세요.'}</p>
          {doors.map(d => <button key={d.key} onClick={() => toggleDoor(d.key)}>
            {open.has(d.key) ? <DoorOpen/> : <DoorClosed/>}
            <span>{d.label}<small>{d.detail}</small></span><b>{open.has(d.key) ? '닫기' : '열기'}</b>
          </button>)}
        </div>}
        {sheet === 'settings' && <div className="tour-options">
          <div className="tour-speed"><b>걷는 속도</b><div className="seg small" role="group" aria-label="걷는 속도">
            {(['slow','normal','fast'] as const).map((key,i) =>
              <button key={key} aria-pressed={prefs.walkSpeed === key} onClick={() => setPrefs({walkSpeed:key})}>
                {['천천히','보통','빠르게'][i]}<small>{SPEED[key]/100} m/s</small>
              </button>)}
          </div></div>
          <label>회전 감도<input type="range" min={40} max={180} step={10} value={prefs.lookSensitivity}
            onChange={e => setPrefs({lookSensitivity:Number(e.target.value)})}/>{prefs.lookSensitivity}%</label>
          <label>시야각<input type="range" min={55} max={90} step={5} value={prefs.fov}
            onChange={e => setPrefs({fov:Number(e.target.value)})}/>{prefs.fov}°</label>
          <label>사람 키<input type="range" min={140} max={200} step={1} value={prefs.personHeight}
            onChange={e => setPrefs({personHeight:Number(e.target.value)})}/>{prefs.personHeight}cm</label>
          <label>걷는 눈높이<select value={eyeOverride ?? 'auto'} onChange={e => setEye(e.target.value === 'auto' ? null : Number(e.target.value))}>
            <option value="auto">자동 · {prefs.personHeight-12}cm</option>
            {[140,150,160,170,180].map(v => <option key={v} value={v}>{v}cm</option>)}
          </select></label>
          <label>기본 가구 색<select value={finish} onChange={e => setFinish(e.target.value as Finish)}>
            <option value="oak">밝은 나무</option><option value="white">흰색</option><option value="walnut">어두운 나무</option>
          </select></label>
          <label>좁은 곳 표시 ({narrow.length})<input type="checkbox" checked={showNarrow} onChange={e => setShowNarrow(e.target.checked)}/></label>
          {!touch && <>
            <p className="help">Shift 빠르게 걷기 · E 가구 사용 · R 시점 초기화 · C 배치 비교 · Esc 마우스 풀기</p>
            {mode !== 'overview' && <button className="btn" onClick={() => {close(); void engine.current?.lock();}}><MousePointer2 size={16}/> 마우스 움직임으로 둘러보기</button>}
          </>}
          <button className="btn primary" onClick={close}>완료</button>
        </div>}
      </Modal>}
    </div>
  );
}

function Joystick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const id = useRef<number | null>(null);
  const R = 46;
  const update = (e: React.PointerEvent) => {
    const el = base.current;
    if (!el) return;
    const b = el.getBoundingClientRect();
    let x = e.clientX - (b.left + b.width / 2), y = e.clientY - (b.top + b.height / 2);
    const len = Math.hypot(x, y);
    if (len > R) { x = x / len * R; y = y / len * R; }
    setKnob({ x, y });
    onMove(x / R, y / R);
  };
  const end = () => { id.current = null; setKnob({ x: 0, y: 0 }); onMove(0, 0); };
  return (
    <div ref={base} className="joystick" aria-label="걷기 조이스틱"
      onPointerDown={e => { id.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); update(e); }}
      onPointerMove={e => { if (id.current === e.pointerId) update(e); }}
      onPointerUp={end} onPointerCancel={end}>
      <div className="joystick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}
