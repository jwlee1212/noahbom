import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Minus, Plus, Trash2 } from 'lucide-react';
import { furnitureName, stageFurniture, type Furniture, type FurnitureKind, type Layout, type Room } from '@noahbom/engine';
import { CATEGORIES, KIND_LABEL, nextName, PRESETS } from '../presets';
import { TONES } from '../furnitureDesign';
import { ObjectArt } from './StudioArt';
import { Modal } from './Modal';
import { NumberField } from './NumberField';
import { PlanSvg } from './PlanSvg';
import './Inventory.css';

type Entry = { kind: FurnitureKind; count: number; key: string };
const kinds = Object.values(CATEGORIES).flat();
const limit = 24;
let serial = 0;
const uid = () => 'item-' + Date.now().toString(36) + '-' + (++serial);
const entry = (kind: FurnitureKind): Entry => ({ kind, count: 1, key: uid() });

export function Inventory({ room, working, custom, onClose, onAdd }: {
  room: Room; working: Layout; custom: boolean; onClose: () => void; onAdd: (items: Furniture[]) => boolean;
}) {
  const [rows, setRows] = useState<Entry[]>(() => custom ? [entry('custom')] : []);
  const [review, setReview] = useState(custom);
  const [options, setOptions] = useState<Record<string, Partial<Furniture>>>({});
  const list = useRef<HTMLDivElement>(null);
  const revealNew = useRef(false);
  useLayoutEffect(() => {
    if (!review || !revealNew.current) return;
    revealNew.current = false;
    list.current?.querySelector('section:last-of-type')?.scrollIntoView({block:'center'});
  }, [review, rows.length]);
  const [failed, setFailed] = useState(false);
  const count = rows.reduce((n, r) => n + r.count, 0);
  const change = (r: Entry, amount: number) => {
    setFailed(false);
    setRows(old => old.map(row => row.key === r.key ? { ...row, count: row.count + amount } : row).filter(row => row.count > 0));
  };
  const append = (kind: FurnitureKind) => {
    revealNew.current = review || kind === 'custom';
    const row = entry(kind);
    setRows(old => [...old, row]);
    setFailed(false);
  };
  const patch = (r: Entry, changes: Partial<Furniture>) => {
    setOptions(old => ({ ...old, [r.key]: { ...old[r.key], ...changes } }));
    setFailed(false);
  };
  const stage = useMemo(() => {
    if (!review) return null;
    const items: Furniture[] = [];
    for (const { kind, key, count } of rows) {
      const { width, depth, doorType } = PRESETS[kind][0]!;
      const details = options[key];
      for (let j = 0; j < count; j++) {
        const name = details?.name?.trim() || nextName(kind, [...working.furniture, ...items]);
        items.push({
          id: key + '-' + j, kind, width, depth, doorType, owned: true,
          ...(kind === 'custom' ? {height:80} : {}),
          x: 0, y: 0, rotation: 0, ...details, name: j && details?.name?.trim() ? name + ' ' + (j+1) : name,
          src: { width: details?.src?.width ?? 'spec', depth: details?.src?.depth ?? 'spec' },
        });
      }
    }
    return stageFurniture(room, working, items);
  }, [review, rows, options, room, working]);
  const switchView = (next: boolean) => {
    setReview(next);
    document.querySelector('.inventory')?.closest('.modal')?.scrollTo?.(0,0);
  };
  const counter = (r: Entry) => <div className="inv-counter">
    <button type="button" aria-label={KIND_LABEL[r.kind]+' 수량 줄이기'} onClick={() => change(r,-1)}>{r.count === 1 ? <Trash2 size={16}/> : <Minus size={16}/>}</button>
    <b>{r.count}</b>
    <button type="button" aria-label={KIND_LABEL[r.kind]+' 수량 늘리기'} disabled={count >= limit} onClick={() => change(r,1)}><Plus size={16}/></button>
  </div>;
  return <Modal title={review ? rows.length === 1 && rows[0]?.kind === 'custom' ? '내 가구 만들기' : '치수와 배치 확인' : '가구 일괄 등록'} wide onClose={onClose} focus="dialog">
    <div className="inventory">
      {!review ? <>
        <p className="help">가진 가구를 골라 주세요. 같은 규격은 수량을 늘리고, 크기가 다르면 다음 화면에서 따로 추가할 수 있어요.</p>
        <div className="inv-grid">
          {kinds.map(kind => {
            const r = rows.find(row => row.kind === kind);
            return <div className="inv-choice" key={kind} data-picked={!!r}>
              <button type="button" disabled={count >= limit} onClick={() => r ? change(r,1) : append(kind)}>
                <ObjectArt kind={kind}/>{KIND_LABEL[kind]}
              </button>
              {r && counter(r)}
            </div>;
          })}
        </div>
        <button className="btn" type="button" disabled={count >= limit} onClick={() => { append('custom'); switchView(true); }}>+ 목록에 없는 가구 직접 만들기</button>
      </> : stage && <div className="inv-review">
        <div className="inv-preview">
          <PlanSvg room={room} layout={stage.layout} label="기존 가구와 새 가구의 임시 배치"/>
          <p className="help">빈자리에 임시로 놓았어요. 등록 후 실제 위치로 옮겨 주세요.</p>
        </div>
        <div className="inv-rows" ref={list}>
          {rows.map(r => {
            const { kind, key } = r, spec = PRESETS[kind][0]!, o = options[key] ?? {};
            const width = o.width ?? spec.width, depth = o.depth ?? spec.depth;
            const own = kind === 'custom';
            return <section key={key} className="inv-row">
              <div className="item-head"><b>{KIND_LABEL[kind]}</b>{counter(r)}</div>
              {own ? <input className="text" aria-label="가구 이름" maxLength={24} placeholder="이름 입력 (예: 원목 수납함)" value={o.name ?? ''} onChange={e => patch(r,{ name: e.target.value })}/>
                : <select aria-label={KIND_LABEL[kind]+' 규격'} value={PRESETS[kind].findIndex(p => p.width === width && p.depth === depth && p.doorType === (o.doorType ?? spec.doorType))}
                  onChange={e => {
                    const p = PRESETS[kind][Number(e.target.value)]!;
                    patch(r, { width: p.width, depth: p.depth, doorType: p.doorType, src: {} });
                  }}>
                  <option value="-1" disabled>직접 입력</option>
                  {PRESETS[kind].map((p,i) => <option key={p.label} value={i}>{p.label.includes('×') ? '' : p.label + ' · '}{p.width} × {p.depth} cm</option>)}
                </select>}
              <div className="wall-fields">
                <NumberField label="폭" min={own?10:30} max={400} value={width} onChange={v => patch(r,{ width:v, src:{...o.src,width:'typed'} })}/>
                <NumberField label="깊이" min={own?10:30} max={400} value={depth} onChange={v => patch(r,{ depth:v, src:{...o.src,depth:'typed'} })}/>
                {own && <NumberField label="높이" min={5} max={240} value={o.height ?? 80} onChange={height => patch(r,{ height })}/>}
              </div>
              {own && <>
                <div className="inv-tones" role="group" aria-label="가구 색상">
                  {(Object.keys(TONES) as (keyof typeof TONES)[]).map(t => <button key={t} type="button" aria-pressed={o.tone === t}
                    onClick={() => patch(r,{ tone: o.tone === t ? undefined : t })}><i style={{background:TONES[t].wood}}/>{TONES[t].name}</button>)}
                </div>
                <label className="check"><input type="checkbox" checked={o.doorType === 'hinged'} onChange={e => patch(r,{doorType:e.target.checked?'hinged':undefined})}/>여닫이문 공간 확인</label>
              </>}
              {!own && <button type="button" className="link" disabled={count >= limit} onClick={() => append(kind)}>+ 다른 크기로 한 개 더</button>}
            </section>;
          })}
          <button className="btn" type="button" disabled={count >= limit} onClick={() => append('custom')}>+ 직접 만든 가구 추가</button>
        </div>
      </div>}
      <div className="inv-footer">
        {count >= limit && <p className="help">한 번에 {limit}개까지 등록할 수 있어요.</p>}
        {!!stage?.missing.length && <p role="alert">{stage.missing.map(furnitureName).join(', ')} 자리를 찾지 못했어요. 치수나 수량을 조정해 주세요.</p>}
        {failed && <p role="alert">배치가 바뀌었어요. 다시 확인해 주세요.</p>}
        <div>
          {review && <button className="btn" type="button" onClick={() => switchView(false)}><ArrowLeft size={16}/>목록</button>}
          <button className="btn primary" type="button" disabled={!count || !!stage?.missing.length}
            onClick={() => { if (!stage) switchView(true); else if (!onAdd(stage.placed)) setFailed(true); }}>
            {review && count === 1 ? '방에 놓기' : count + (review ? '개 한 번에 놓기' : '개 치수 확인하기')}
          </button>
        </div>
      </div>
    </div>
  </Modal>;
}
