import { useMemo } from 'react';
import {
  evaluate, footprint, furnitureName, issueFigure,
  type Furniture, type Issue, type Layout, type Room,
} from '@noahbom/engine';
import { WALL } from '../geom';
import { Dimension, labelWidth } from './Dimension';
import { FurnitureShape } from './FurnitureShape';
import { Modal } from './Modal';
import { NumberField } from './NumberField';
import { RoomDefs, RoomFloor, RoomOpenings } from './RoomShell';

/**
 * 실측 안내(기획서 6-9). 빠듯한 곳에서 어디를 재는지 치수선으로 보여 주고,
 * 잰 값을 넣으면 바로 다시 판정한다.
 */
export function MeasureGuide({ room, layout, issueKey, onResize, onClose }: {
  room: Room;
  layout: Layout;
  issueKey: string;
  onResize: (f: Furniture, width: number, depth: number) => void;
  onClose: () => void;
}) {
  const ev = useMemo(() => evaluate(room, layout), [room, layout]);
  const issue: Issue | undefined = ev.issues.find(i => i.key === issueKey);
  const [first] = useMemo(() => [issueKey.split(':')], [issueKey]);
  const ids = issue?.ids ?? (first?.[0] === 'tight' ? first.slice(1).join(':').split(/[|:]/) : []);
  const fig = useMemo(() => (issue ? issueFigure(room, layout, issue) : null), [room, layout, issue]);
  const involved = layout.furniture.filter(f => ids.includes(f.id));

  // 관련 가구와 치수선(글자까지)이 다 들어오는 만큼만 크게 보여 준다.
  const box = useMemo(() => {
    const rects = involved.map(footprint);
    if (!rects.length) return { x: -WALL, y: -WALL, w: room.width + 2 * WALL, h: room.depth + 2 * WALL };
    const xs: number[] = [], ys: number[] = [];
    const add = (x: number, y: number) => { xs.push(x); ys.push(y); };
    for (const r of rects) { add(r.x, r.y); add(r.x + r.w, r.y + r.h); }
    const lines = [...(fig?.dims.map(d => ({ d, gap: 14 })) ?? []), ...(fig?.gapLine ? [{ d: fig.gapLine, gap: 0 }] : [])];
    for (const { d, gap } of lines) {
      const out = gap + 9 + 8; // 선 + 글자까지
      add(d.from.x + d.offset.x * out, d.from.y + d.offset.y * out);
      add(d.to.x + d.offset.x * out, d.to.y + d.offset.y * out);
      const mx = (d.from.x + d.to.x) / 2 + d.offset.x * (gap + 9), my = (d.from.y + d.to.y) / 2 + d.offset.y * (gap + 9);
      const half = labelWidth(d.label) / 2 + 3;
      if (Math.abs(d.to.y - d.from.y) > Math.abs(d.to.x - d.from.x)) { add(mx, my - half); add(mx, my + half); }
      else { add(mx - half, my); add(mx + half, my); }
    }
    const pad = 12, min = 150;
    let x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
    if (x1 - x0 < min) { const c = (x0 + x1) / 2; x0 = c - min / 2; x1 = c + min / 2; }
    if (y1 - y0 < min * 0.6) { const c = (y0 + y1) / 2; y0 = c - min * 0.3; y1 = c + min * 0.3; }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }, [involved, room, fig]);

  return (
    <Modal title="여기를 재 보세요" onClose={onClose} wide focus="dialog">
      <div className="measure">
        <svg className="measure-svg" viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} role="img" aria-label="재는 위치 그림">
          <RoomDefs />
          <RoomFloor room={room} />
          <RoomOpenings room={room} />
          {layout.furniture.map(f => (
            <g key={f.id} className={`furn static ${ids.includes(f.id) ? '' : 'dimmed'}`}>
              <FurnitureShape f={f} state={ids.includes(f.id) ? (issue ? 'warn' : 'ok') : 'normal'} selected={false} motion={false} />
            </g>
          ))}
          {fig?.dims.map((d, i) => <Dimension key={i} d={d} />)}
          {fig?.gapLine && <Dimension d={fig.gapLine} gap={0} tone="warn" />}
        </svg>
        <div className="measure-side">
          {issue ? (
            <p className="notice info">{issue.message}</p>
          ) : (
            <p className="notice ok">이제 빠듯하지 않아요 ✓</p>
          )}
          {fig && fig.tips.length > 0 && (
            <ul className="tips">{fig.tips.map(t => <li key={t}>{t}</li>)}</ul>
          )}
          <span className="label">잰 값 넣기</span>
          {involved.map(f => (
            <div key={f.id} className="item">
              <b>{furnitureName(f)}</b>
              <div className="row">
                <NumberField label="폭" value={f.width} min={30} max={400} onChange={v => onResize(f, v, f.depth)} />
                <NumberField label={f.kind === 'bed' ? '길이' : '깊이'} value={f.depth} min={30} max={400} onChange={v => onResize(f, f.width, v)} />
              </div>
            </div>
          ))}
          <p className="help">재서 넣으면 바로 다시 판정해요. 줄자는 2~3cm쯤 틀릴 수 있어요.</p>
        </div>
      </div>
    </Modal>
  );
}
