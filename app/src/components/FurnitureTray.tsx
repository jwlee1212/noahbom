import { GripVertical, PanelsTopLeft } from 'lucide-react';
import { useRef, type PointerEvent } from 'react';
import type { FurnitureKind } from '@noahbom/engine';
import { CATEGORIES, KIND_LABEL, PRESETS, type Category } from '../presets';
import { useTabSlide } from './useTabSlide';
import { ObjectArt } from './StudioArt';

interface Props {
  category: Category;
  onCategory: (category: Category) => void;
  guiding?: boolean;
  onChoose: (kind: FurnitureKind) => void;
  onDrag: (kind: FurnitureKind, x: number, y: number, drop: boolean) => void;
  onCancel: () => void;
  onInventory: (custom: boolean) => void;
  onWalls: () => void;
}

export function CategoryTabs({ category, onCategory }: Pick<Props, 'category' | 'onCategory'>) {
  const tabs = useTabSlide<HTMLDivElement>(category);
  return <div ref={tabs} className="tray-tabs tab-slide" role="group" aria-label="가구 분류">
      {(Object.keys(CATEGORIES) as Category[]).map(c =>
        <button type="button" key={c} aria-pressed={c === category} onClick={() => onCategory(c)}>{c}</button>)}
    </div>;
}

export function FurnitureTray({ category, onCategory, guiding, onChoose, onDrag, onCancel, onWalls, onInventory }: Props) {
  const start = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  function move(e: PointerEvent, kind: FurnitureKind, drop: boolean) {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    s.moved ||= Math.hypot(e.clientX - s.x, e.clientY - s.y) > 6;
    if (s.moved) {
      suppressClick.current = true;
      onDrag(kind, e.clientX, e.clientY, drop);
    }
    if (drop) start.current = null;
  }

  return <div className="catalog">
    <div className="item-head"><b>가구 상자</b>
      <button type="button" className="wall-edit" onClick={onWalls}><PanelsTopLeft size={16}/>방 구조·인테리어</button>
    </div>
    {!guiding && <div className="tray-actions">
      <button type="button" onClick={() => onInventory(false)}>가구 일괄 등록</button>
      <button type="button" onClick={() => onInventory(true)}>+ 직접 만들기</button>
    </div>}
    <CategoryTabs category={category} onCategory={onCategory}/>
    <div className="tiles">
      {CATEGORIES[category].map(kind => {
        const p = PRESETS[kind][0]!;
        return <button key={kind} type="button" data-guide-target={guiding && kind === 'desk' || undefined}
          onPointerDown={e => {
            if (guiding || !e.isPrimary || e.button !== 0 || start.current) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
            suppressClick.current = false;
          }}
          onPointerMove={e => move(e, kind, false)}
          onPointerUp={e => move(e, kind, true)}
          onLostPointerCapture={e => {
            if (start.current?.id === e.pointerId) { start.current = null; onCancel(); }
          }}
          onClick={e => { if (guiding || !e.detail || !suppressClick.current) onChoose(kind); }}>
          <ObjectArt kind={kind}/>
          <span>{KIND_LABEL[kind]}<small>{p.width} × {p.depth} cm</small></span>
          <GripVertical aria-hidden size={20}/>
        </button>;
      })}
    </div>
  </div>;
}
