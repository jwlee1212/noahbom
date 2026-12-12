import { forwardRef, useMemo } from 'react';
import { evaluate, footprint, type Layout, type Room } from '@noahbom/engine';
import { roomViewBox } from '../geom';
import { FurnitureShape, type ShapeState } from './FurnitureShape';
import { RoomDefs, RoomFloor, RoomOpenings } from './RoomShell';

interface Props {
  room: Room;
  layout: Layout;
  /** 이전 자리(점선)로 그릴 배치. */
  ghosts?: Layout;
  /** 불편한 가구를 빨강/노랑으로. */
  showIssues?: boolean;
  className?: string;
  label?: string;
}

/** 읽기 전용 평면도(목록 미리보기, 추천 안, 공유 화면, 이미지 저장). */
export const PlanSvg = forwardRef<SVGSVGElement, Props>(function PlanSvg({ room, layout, ghosts, showIssues, className, label }, ref) {
  const ev = useMemo(() => (showIssues && layout.furniture.length ? evaluate(room, layout) : null), [room, layout, showIssues]);
  const bad = new Set(ev?.issues.filter(i => i.severity === 'conflict').flatMap(i => i.ids));
  const warn = new Set(ev?.issues.filter(i => i.severity === 'warning').flatMap(i => i.ids));
  const state = (id: string): ShapeState => (bad.has(id) ? 'bad' : warn.has(id) ? 'warn' : 'normal');
  const moved = ghosts?.furniture.filter(g => {
    const w = layout.furniture.find(f => f.id === g.id);
    return !w || w.x !== g.x || w.y !== g.y || w.rotation !== g.rotation || w.width !== g.width || w.depth !== g.depth;
  }) ?? [];
  return (
    <svg ref={ref} viewBox={roomViewBox(room)} className={`plan-svg ${className ?? ''}`} role="img" aria-label={label ?? '방 평면도'}>
      <RoomDefs />
      <RoomFloor room={room} />
      <RoomOpenings room={room} />
      {moved.map(g => {
        const r = footprint(g);
        return <rect key={`g-${g.id}`} className="ghost" x={r.x} y={r.y} width={r.w} height={r.h} rx={5} />;
      })}
      {[...layout.furniture]
        .sort((a, b) => footprint(a).y + footprint(a).h - footprint(b).y - footprint(b).h)
        .map(f => (
          <g key={f.id} className="furn static">
            <rect className="shadow" x={footprint(f).x + 1.5} y={footprint(f).y + 3} width={footprint(f).w} height={footprint(f).h} rx={8} />
            <FurnitureShape f={f} state={state(f.id)} selected={false} motion={false} />
          </g>
        ))}
    </svg>
  );
});
