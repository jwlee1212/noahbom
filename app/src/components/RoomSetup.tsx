import { ArrowLeft } from 'lucide-react';
import { useRef, useState } from 'react';
import { FurnitureShape } from './FurnitureShape';
import type { Furniture, Room, RoomDoor, Wall, WallSpan } from '@noahbom/engine';
import { clampOffset, nearestWall, roomViewBox, svgPoint, wallLength } from '../geom';
import { NumberField } from './NumberField';
import { RoomDefs, RoomFloor, RoomOpenings } from './RoomShell';

type Tool = 'door' | 'window' | 'blocked';

const TOOL_LEN: Record<Tool, number> = { door: 80, window: 100, blocked: 60 };
const WALL_NAME: Record<Wall, string> = { top: '위쪽 벽', bottom: '아래쪽 벽', left: '왼쪽 벽', right: '오른쪽 벽' };

interface Props {
  initial: Room;
  furniture?: Furniture[];
  scanned?: boolean;
  onNext: (room: Room) => void;
  onHome: () => void;
  /** 빈방에서 시작하면 다음 단계가 '가구 고르기'. */
  startFrom?: 'current' | 'empty';
  title?: string;
}

export function RoomSetup({ initial, furniture = [], scanned, onNext, onHome, startFrom = 'current', title }: Props) {
  const step2 = startFrom === 'empty' ? '가구 고르기' : '가구 놓기';
  const [room, setRoom] = useState<Room>(initial);
  const [tool, setTool] = useState<Tool>('door');
  const [hover, setHover] = useState<WallSpan | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const spanAt = (clientX: number, clientY: number): WallSpan | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const hit = nearestWall(room, svgPoint(svg, clientX, clientY));
    if (!hit) return null;
    const len = Math.min(TOOL_LEN[tool], wallLength(room, hit.wall));
    return { wall: hit.wall, offset: clampOffset(room, hit.wall, hit.s - len / 2, len), length: len };
  };

  const addAt = (span: WallSpan) => {
    if (tool === 'door') {
      const id = `door-${Date.now().toString(36)}`;
      const door: RoomDoor = { ...span, id, hinge: 'start', swing: 'in' };
      setRoom(r => ({ ...r, doors: [...r.doors, door] }));
    } else if (tool === 'window') {
      setRoom(r => ({ ...r, windows: [...(r.windows ?? []), span] }));
    } else {
      setRoom(r => ({ ...r, blockedWalls: [...(r.blockedWalls ?? []), span] }));
    }
  };

  const setSize = (key: 'width' | 'depth', v: number) => {
    setRoom(r => {
      const next = { ...r, [key]: v };
      const fix = <T extends WallSpan>(s: T): T => {
        const length = Math.min(s.length, wallLength(next, s.wall));
        return { ...s, length, offset: clampOffset(next, s.wall, s.offset, length) };
      };
      return { ...next, doors: next.doors.map(fix), windows: (next.windows ?? []).map(fix), blockedWalls: (next.blockedWalls ?? []).map(fix) };
    });
  };

  const updateDoor = (id: string, patch: Partial<RoomDoor>) =>
    setRoom(r => ({
      ...r, doors: r.doors.map(d => {
        if (d.id !== id) return d;
        const n = { ...d, ...patch };
        n.length = Math.min(n.length, wallLength(r, n.wall));
        n.offset = clampOffset(r, n.wall, n.offset, n.length);
        return n;
      }),
    }));
  const updateSpan = (key: 'windows' | 'blockedWalls', i: number, patch: Partial<WallSpan>) =>
    setRoom(r => ({
      ...r, [key]: (r[key] ?? []).map((s, j) => {
        if (j !== i) return s;
        const n = { ...s, ...patch };
        n.length = Math.min(n.length, wallLength(r, n.wall));
        n.offset = clampOffset(r, n.wall, n.offset, n.length);
        return n;
      }),
    }));
  const removeSpan = (key: 'windows' | 'blockedWalls', i: number) =>
    setRoom(r => ({ ...r, [key]: (r[key] ?? []).filter((_, j) => j !== i) }));

  const preview: Room | null = hover
    ? tool === 'door'
      ? { ...room, doors: [...room.doors, { ...hover, id: 'preview', hinge: 'start', swing: 'in' }] }
      : tool === 'window' ? { ...room, windows: [...(room.windows ?? []), hover] } : { ...room, blockedWalls: [...(room.blockedWalls ?? []), hover] }
    : null;

  return (
    <div className="screen">
      <header className="topbar">
        <div className="topbar-left">
          <button className="brand-btn" type="button" onClick={onHome} title="내 방으로" aria-label="내 방으로"><ArrowLeft className="phone" size={21}/><span className="wide-only">놓아봄</span></button>
          {title && <span className="room-title">{title}</span>}
        </div>
        <div className="steps"><b>1. 방 입력</b><span>2. {step2}</span><span>3. 바꿔 보기</span></div>
        <span className="wide-only" />
      </header>
      <div className="layout">
        <section className="canvas-card">
          <div className="canvas-frame">
            <svg ref={svgRef} viewBox={roomViewBox(room)} className="room-svg setup"
              onPointerMove={e => setHover(spanAt(e.clientX, e.clientY))}
              onPointerLeave={() => setHover(null)}
              onClick={e => { const s = spanAt(e.clientX, e.clientY); if (s) addAt(s); }}>
              <RoomDefs />
              <RoomFloor room={room} />
              <g opacity={hover ? 0.6 : 1}><RoomOpenings room={preview ?? room} /></g>
              <g pointerEvents="none" opacity={0.75}>
                {furniture.map(f => <FurnitureShape key={f.id} f={f} state="normal" selected={false} motion={false} />)}
              </g>
              <text x={room.width / 2} y={room.depth / 2} textAnchor="middle" className="dim">{room.width} × {room.depth} cm</text>
            </svg>
          </div>
          <p className="hint">벽을 눌러 {tool === 'door' ? '방문' : tool === 'window' ? '창문' : '못 쓰는 벽 구간'}을 놓아요.</p>
        </section>

        <aside className="panel">
          <div className="group">
            <span className="label">방 크기</span>
            <div className="row">
              <NumberField label="가로" value={room.width} min={150} max={1000} onChange={v => setSize('width', v)} />
              <NumberField label="세로" value={room.depth} min={150} max={1000} onChange={v => setSize('depth', v)} />
            </div>
            {scanned && <p className="help">스캔한 치수는 추정값이에요. 방문 위치를 짚고 다음 단계에서 가구를 확인해 주세요.</p>}
            {furniture.length > 0 && <p className="help">방 크기를 줄이면 벽 밖으로 나간 가구는 다음 단계에서 다시 옮겨 주세요.</p>}
          </div>

          <div className="group">
            <span className="label">벽에 놓을 것</span>
            <div className="seg" role="group">
              {(['door', 'window', 'blocked'] as Tool[]).map(t => (
                <button key={t} type="button" aria-pressed={tool === t} onClick={() => setTool(t)}>
                  {t === 'door' ? '방문' : t === 'window' ? '창문 (선택)' : '못 쓰는 벽 (선택)'}
                </button>
              ))}
            </div>
          </div>

          <div className="group">
            {room.doors.length > 0 && <span className="label">방문</span>}
            {room.doors.length === 0 && <p className="help">방문을 하나 이상 놓아 주세요.</p>}
            {room.doors.map((d, i) => (
              <div className="item" key={d.id}>
                <div className="item-head"><b>방문 {i + 1}</b><span className="muted">{WALL_NAME[d.wall]}</span>
                  <button className="link" type="button" onClick={() => setRoom(r => ({ ...r, doors: r.doors.filter(x => x.id !== d.id) }))}>지우기</button></div>
                <div className="row">
                  <NumberField label="폭" value={d.length} min={50} max={200} onChange={v => updateDoor(d.id, { length: v })} />
                  <NumberField label="벽 끝에서" value={d.offset} max={1000} onChange={v => updateDoor(d.id, { offset: v })} />
                </div>
                <div className="row">
                  <div className="seg small">
                    <button type="button" aria-pressed={d.swing === 'in'} onClick={() => updateDoor(d.id, { swing: 'in' })}>안으로 열림</button>
                    <button type="button" aria-pressed={d.swing === 'out'} onClick={() => updateDoor(d.id, { swing: 'out' })}>밖으로 열림</button>
                  </div>
                  <button className="btn small" type="button" onClick={() => updateDoor(d.id, { hinge: d.hinge === 'start' ? 'end' : 'start' })}>경첩 반대로</button>
                </div>
              </div>
            ))}
          </div>

          {(['windows', 'blockedWalls'] as const).map(key => (room[key] ?? []).length > 0 && (
            <div className="group" key={key}>
              <span className="label">{key === 'windows' ? '창문' : '못 쓰는 벽 구간'}</span>
              {(room[key] ?? []).map((s, i) => (
                <div className="item" key={i}>
                  <div className="item-head"><b>{key === 'windows' ? '창문' : '구간'} {i + 1}</b><span className="muted">{WALL_NAME[s.wall]}</span>
                    <button className="link" type="button" onClick={() => removeSpan(key, i)}>지우기</button></div>
                  <div className="row">
                    <NumberField label="폭" value={s.length} min={20} max={1000} onChange={v => updateSpan(key, i, { length: v })} />
                    <NumberField label="벽 끝에서" value={s.offset} max={1000} onChange={v => updateSpan(key, i, { offset: v })} />
                  </div>
                </div>
              ))}
            </div>
          ))}

          <button className="btn primary big" type="button" disabled={room.doors.length === 0} onClick={() => onNext(room)}>
            다음: {step2}
          </button>
        </aside>
      </div>
    </div>
  );
}
