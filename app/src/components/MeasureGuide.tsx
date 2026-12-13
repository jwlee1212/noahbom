import { useMemo, useState } from 'react';
import {
  DEFAULT_CRITERIA, evaluate, footprint, furnitureName, issueFigure,
  type Criteria, type Furniture, type Issue, type Layout, type Room,
} from '@noahbom/engine';
import { WALL } from '../geom';
import { Dimension, labelWidth } from './Dimension';
import { FurnitureShape } from './FurnitureShape';
import { Mascot } from './Mascot';
import { Modal } from './Modal';
import { NumberField } from './NumberField';
import { RoomDefs, RoomFloor, RoomOpenings } from './RoomShell';

type Field = 'width' | 'depth';

/**
 * 한 곳 실측 안내(기획서 7-3). ‘확인 필요’에서 결과를 가장 많이 바꾸는 값 하나를 먼저 묻고,
 * 잰 값은 출처 ‘실측’으로 남겨 같은 치수를 다시 묻지 않는다. 넣으면 바로 다시 판정한다.
 */
export function MeasureGuide({ room, layout, criteria = DEFAULT_CRITERIA, issueKey, onMeasure, onGap, onClose }: {
  room: Room;
  layout: Layout;
  criteria?: Criteria;
  issueKey: string;
  /** 잰 크기(그 칸은 ‘실측’으로 남는다). 값이 같아도 부른다(“이 값이 맞아요”). */
  onMeasure: (f: Furniture, field: Field, value: number) => void;
  /** 두 곳 사이를 직접 잰 값. */
  onGap: (issue: Issue, value: number) => void;
  onClose: () => void;
}) {
  const ev = useMemo(() => evaluate(room, layout, criteria), [room, layout, criteria]);
  const issue: Issue | undefined = ev.issues.find(i => i.key === issueKey);
  // 다 풀려 문제가 사라져도 처음 가구들을 계속 보여 준다.
  const [ids] = useState<string[]>(() => issue?.ids ?? []);
  const [firstAsk] = useState(() => issue?.ask);
  const fig = useMemo(() => (issue ? issueFigure(room, layout, issue, criteria) : null), [room, layout, issue, criteria]);
  const involved = layout.furniture.filter(f => ids.includes(f.id));
  const ask = issue?.ask;
  const askF = ask ? layout.furniture.find(f => f.id === ask.id) : undefined;
  const [gapIn, setGapIn] = useState<number | null>(null);

  // 관련 가구와 치수선(글자까지)이 다 들어오는 만큼만 크게 보여 준다.
  const box = useMemo(() => {
    const rects = involved.map(footprint);
    if (!rects.length) return { x: -WALL, y: -WALL, w: room.width + 2 * WALL, h: room.depth + 2 * WALL };
    const xs: number[] = [], ys: number[] = [];
    const add = (x: number, y: number) => { xs.push(x); ys.push(y); };
    for (const r of rects) { add(r.x, r.y); add(r.x + r.w, r.y + r.h); }
    for (const sh of fig?.shapes ?? []) for (const p of sh ?? []) add(p.x, p.y);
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
    // 방 밖으로는 벽 두께만큼만 넘친다.
    x0 = Math.max(x0, -WALL - 4); y0 = Math.max(y0, -WALL - 4);
    x1 = Math.min(x1, room.width + WALL + 4); y1 = Math.min(y1, room.depth + WALL + 4);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }, [involved, room, fig]);

  const sizeWord = (f: Furniture, field: Field) => (field === 'width' ? '폭' : f.kind === 'bed' ? '길이' : '깊이');
  const measured = (f: Furniture, field: Field) => f.src?.[field] === 'measured';

  return (
    <Modal title="한 곳만 재 주세요" onClose={onClose} wide focus="dialog">
      <div className="measure">
        <svg className="measure-svg" viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} role="img" aria-label="재는 위치 그림">
          <RoomDefs />
          <RoomFloor room={room} />
          <RoomOpenings room={room} />
          {fig?.shapes.map((sh, i) => sh && sh.length > 2 && (
            <polygon key={`s${i}`} points={sh.map(p => `${p.x},${p.y}`).join(' ')} className="zone v-uncertain" />
          ))}
          {layout.furniture.map(f => (
            <g key={f.id} className={`furn static ${ids.includes(f.id) ? '' : 'dimmed'}`}>
              <FurnitureShape f={f} state={ids.includes(f.id) ? (issue ? issue.verdict : 'ok') : 'normal'} selected={false} />
            </g>
          ))}
          {fig?.dims.map((d, i) => <Dimension key={i} d={d} />)}
          {fig?.gapLine && <Dimension d={fig.gapLine} gap={0} tone="warn" />}
        </svg>
        <div className="measure-side">
          {issue ? (
            <p className="notice info">{issue.message}</p>
          ) : (
            <p className="notice ok">이제 확인됐어요 ✓{firstAsk ? ` (${firstAsk.label})` : ''}</p>
          )}
          {issue && ask && (
            <div className="ask-box">
              <b>재 볼 곳: {ask.label}</b>
              {askF && (ask.field === 'width' || ask.field === 'depth') && (
                <>
                  <div className="row">
                    <NumberField label={sizeWord(askF, ask.field)} value={askF[ask.field]} min={30} max={400}
                      onChange={v => onMeasure(askF, ask.field as Field, v)} />
                    <button className="btn" type="button" onClick={() => onMeasure(askF, ask.field as Field, askF[ask.field as Field])}>이 값이 맞아요</button>
                  </div>
                  <small className="help">이 값 하나만 재면 결론이 가장 많이 정해져요(오차 범위가 {ask.gain}cm 줄어요).</small>
                </>
              )}
              {ask.field === 'gap' && (
                <form className="row"
                  onKeyDownCapture={e => {
                    // 숫자 칸은 Enter에서 칸을 벗어나며 값을 확정한다. 그다음에 낸다.
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    const form = e.currentTarget;
                    setTimeout(() => form.requestSubmit(), 0);
                  }}
                  onSubmit={e => {
                  e.preventDefault();
                  // Enter로 내면 입력칸 값이 아직 상태에 안 들어왔을 수 있어 칸에 보이는 값을 읽는다.
                  const raw = e.currentTarget.querySelector('input')?.value.replace(/[^0-9]/g, '') ?? '';
                  onGap(issue, raw ? Math.min(400, Number(raw)) : gapIn ?? Math.max(0, Math.round(issue.gap ?? 0)));
                  setGapIn(null);
                }}>
                  <NumberField label="잰 간격" value={gapIn ?? Math.max(0, Math.round(issue.gap ?? 0))} min={0} max={400} onChange={v => setGapIn(v)} />
                  <button className="btn primary" type="submit">넣기</button>
                </form>
              )}
              {(ask.field === 'roomWidth' || ask.field === 'roomDepth' || ask.field === 'door') && (
                <small className="help">방 크기·방문은 방 정보에서 고쳐 주세요. 고치면 다시 판정해요.</small>
              )}
            </div>
          )}
          {fig && fig.tips.length > 0 && (
            <ul className="tips">{fig.tips.map(t => <li key={t}>{t}</li>)}</ul>
          )}
          {involved.length > 0 && <span className="label">다른 치수도 쟀다면</span>}
          {involved.map(f => (
            <div key={f.id} className="item">
              <b>{furnitureName(f)}</b>
              <div className="row">
                {(['width', 'depth'] as Field[]).map(field => (
                  <span key={field} className="row tight">
                    <NumberField label={sizeWord(f, field)} value={f[field]} min={30} max={400} onChange={v => onMeasure(f, field, v)} />
                    {measured(f, field) && <span className="measured-tag">실측</span>}
                  </span>
                ))}
              </div>
            </div>
          ))}
          <p className="help">잰 값은 ‘실측’으로 남아 다시 묻지 않아요. 줄자는 1cm쯤 틀릴 수 있어요.</p>
          <div className="measure-noa" aria-hidden><Mascot mood="measure" /></div>
        </div>
      </div>
    </Modal>
  );
}
