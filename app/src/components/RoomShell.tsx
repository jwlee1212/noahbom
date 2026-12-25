import { wallFrame, wallPoint, type Room, type RoomDoor } from '@noahbom/engine';
import { palette } from '../interior';
import { WALL, spanBand } from '../geom';

/** 방 껍데기: 두툼한 벽, 나무 바닥, 창문, 방문, 못 쓰는 벽. */
export function RoomDefs() {
  return (
    <defs>
      <pattern id="wood" width="60" height="16" patternUnits="userSpaceOnUse">
        <rect width="60" height="16" fill="var(--floor)" />
        <path d="M0 15.5H60M38 0V16" stroke="var(--floor-line)" strokeWidth="0.8" />
      </pattern>
      <pattern id="wood2" width="60" height="16" patternUnits="userSpaceOnUse" patternTransform="translate(22 8)">
        <path d="M0 15.5H60M38 0V16" stroke="var(--floor-line)" strokeWidth="0.8" />
      </pattern>
      <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="var(--blocked-bg)" />
        <path d="M0 0V6" stroke="var(--bad)" strokeWidth="2" />
      </pattern>
      <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
        <path d="M0 0L10 5L0 10z" fill="var(--navy)" />
      </marker>
    </defs>
  );
}

export function RoomFloor({ room }: { room: Room }) {
  const T = WALL;
  const { wall, floor, lamp, brightness } = palette(room.interior);
  return (
    <g className="room-floor">
      <rect x={-T} y={-T} width={room.width + 2 * T} height={room.depth + 2 * T} rx={8} fill={room.interior ? wall : 'var(--wall)'} stroke="#473d3533" />
      <rect x={0} y={0} width={room.width} height={room.depth} fill={room.interior ? floor : 'url(#wood)'} />
      {room.interior && <path stroke="#594838" opacity=".16" fill="none" strokeWidth=".75"
        d={Array.from({ length: Math.floor(room.depth/16) }, (_,i) => `M0 ${16*i}h${room.width} M${i%2 ? 35 : 86} ${16*i}v16`).join(' ')}/>}
      {room.interior && <rect width={room.width} height={room.depth} fill={lamp} opacity={brightness*.0015}/>}
      {room.fixtures?.map(f => <g key={f.id} transform={`translate(${f.x} ${f.y})`}>
        <title>{f.name} · {f.width} × {f.depth} cm</title>
        <rect width={f.width} height={f.depth} fill={f.kind === 'closet' ? '#ccad8e' : '#a2afac'} stroke="#435453" strokeWidth="1.5" rx="2"/>
        {f.kind === 'closet' ? <path d={`M${f.width/2} 0v${f.depth}`} stroke="#795739"/> :
          <path d={`M0 0L${f.width} ${f.depth}M${f.width} 0L0 ${f.depth}`} stroke="#5e7477" opacity=".6"/>}
        {f.width >= 24 && f.depth >= 16 && <text textAnchor="middle" x={f.width/2} y={f.depth/2+3} fontSize={Math.min(12, (f.width-3)/Math.min(6,f.name.length||1))} fill="#233e3d" stroke="#f6f3e9" strokeWidth="2" paintOrder="stroke">{f.name.slice(0,6)}</text>}
      </g>)}
      <rect x={0} y={0} width={room.width} height={room.depth} fill="none" stroke="var(--wall-edge)" strokeWidth="1" />
    </g>
  );
}

function DoorMark({ room, door }: { room: Room; door: RoomDoor }) {
  const band = spanBand(room, door);
  const { inward } = wallFrame(room, door.wall);
  const dir = door.swing === 'in' ? inward : { x: -inward.x, y: -inward.y };
  const hingeS = door.hinge === 'start' ? door.offset : door.offset + door.length;
  const closedS = door.hinge === 'start' ? door.offset + door.length : door.offset;
  const hinge = wallPoint(room, door.wall, hingeS, 0);
  const closed = wallPoint(room, door.wall, closedS, 0);
  const open = { x: hinge.x + dir.x * door.length, y: hinge.y + dir.y * door.length };
  const cross = (closed.x - hinge.x) * (open.y - hinge.y) - (closed.y - hinge.y) * (open.x - hinge.x);
  const sweep = cross > 0 ? 1 : 0;
  return (
    <g className="door-mark">
      <rect x={band.x} y={band.y} width={band.w} height={band.h} fill="var(--floor)" />
      <path d={`M${closed.x} ${closed.y} A${door.length} ${door.length} 0 0 ${sweep} ${open.x} ${open.y}`}
        fill="none" stroke="var(--muted)" strokeWidth="1" strokeDasharray="3 3" />
      <line x1={hinge.x} y1={hinge.y} x2={open.x} y2={open.y} stroke="var(--door)" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx={hinge.x} cy={hinge.y} r="2.4" fill="var(--door)" />
    </g>
  );
}

export function RoomOpenings({ room }: { room: Room }) {
  return (
    <g className="room-openings">
      {(room.blockedWalls ?? []).map((b, i) => {
        const r = spanBand(room, b);
        return <rect key={`b${i}`} x={r.x} y={r.y} width={r.w} height={r.h} fill="url(#hatch)" opacity="0.85"><title>{b.name || '비울 곳'}</title></rect>;
      })}
      {(room.windows ?? []).map((w, i) => {
        const r = spanBand(room, w);
        const horiz = w.wall === 'top' || w.wall === 'bottom';
        return (
          <g key={`w${i}`}>
            <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="var(--window)" stroke="var(--window-edge)" strokeWidth="1" />
            {horiz
              ? <line x1={r.x} x2={r.x + r.w} y1={r.y + r.h / 2} y2={r.y + r.h / 2} stroke="var(--window-edge)" strokeWidth="1" />
              : <line y1={r.y} y2={r.y + r.h} x1={r.x + r.w / 2} x2={r.x + r.w / 2} stroke="var(--window-edge)" strokeWidth="1" />}
          </g>
        );
      })}
      {room.doors.map(d => <DoorMark key={d.id} room={room} door={d} />)}
      {room.outlets?.map((o, i) => {
        const r = spanBand(room, o);
        const width = Math.max(16, o.length);
        const angle = o.wall === 'left' || o.wall === 'right' ? 90 : 0;
        return <g key={i} className="outlet-mark" transform={`translate(${r.x+r.w/2} ${r.y+r.h/2}) rotate(${angle})`}>
          <title>{`콘센트 ${i+1} · 높이 ${o.height}cm`}</title>
          <rect x={-width/2} y={-7} width={width} height={14} rx={4} fill="#fff2ba" stroke="#955523" strokeWidth={1.7}/>
          <circle cx={-3} cy={0} r={1.7} fill="#643914"/>
          <circle cx={3} cy={0} r={1.7} fill="#643914"/>
        </g>;
      })}
    </g>
  );
}
