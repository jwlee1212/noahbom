import { describe, expect, it } from 'vitest';
import { DEFAULT_CRITERIA, recommend, LayoutSession, accessStrips, actionsOf, evaluate, furnitureName, type Furniture, type Room } from '../src/index.js';

const room: Room = { width: 400, depth: 400, doors: [], windows: [{ wall: 'top', offset: 30, length: 100 }] };
const sofa: Furniture = { id: 'sofa', kind: 'sofa', x: 0, y: 0, rotation: 0, width: 150, depth: 82 };

describe('추가 가구와 색상', () => {
  it('새 가구는 본체 충돌을 검사하고 책상 의자나 옷장 문 동작을 만들지 않는다', () => {
    for (const kind of ['chair', 'sofa', 'table', 'bookshelf', 'tvstand', 'nightstand'] as const) {
      const f = { ...sofa, id: kind + '-2', kind };
      expect(furnitureName(f)).toBeTruthy();
      expect(actionsOf(room, { furniture: [f] }, DEFAULT_CRITERIA)).toHaveLength(0);
      const session = new LayoutSession(room, { furniture: [sofa] });
      expect(session.apply({ type: 'add', furniture: f }).ok).toBe(false);
      expect(session.apply({ type: 'add', furniture: { ...f, y: 160 } }).ok).toBe(true);
    }
  });
  it('책장은 창문 가림을 확인하고 탁자는 네 면에서 접근한다', () => {
    const result = evaluate(room, { furniture: [{ ...sofa, kind: 'bookshelf' }] });
    expect(result.issues.some(i => i.type === 'window')).toBe(true);
    expect(accessStrips({ ...sofa, kind: 'table' }, 30)).toHaveLength(4);
  });
  it('소파와 TV장은 서로 마주 보는 배치를 우선한다', () => {
    const result = recommend({ room: { width: 320, depth: 300, doors: [{ id: 'd', wall: 'top', offset: 80, length: 80, swing: 'in', hinge: 'start' }] },
      priority: 'passage', items: [
        { id: 'sofa', kind: 'sofa', sizes: [{ width: 150, depth: 82 }], tone: 'peach' },
        { id: 'tv', kind: 'tvstand', sizes: [{ width: 120, depth: 40 }] },
      ] });
    expect(result.options[0]?.highlights.join(' ')).toContain('마주 봐요');
    expect(result.options[0]?.layout.furniture.find(f => f.kind === 'sofa')?.tone).toBe('peach');
  });
  it('색상은 되돌리기·다시 하기와 저장 후 불러오기를 지원한다', () => {
    const session = new LayoutSession(room, { furniture: [sofa] });
    session.apply({ type: 'setTone', id: sofa.id, tone: 'peach' });
    expect(session.original.furniture[0]?.tone).toBeUndefined();
    session.undo();
    expect(session.working.furniture[0]?.tone).toBeUndefined();
    session.redo();
    const next = LayoutSession.fromSnapshot(session.snapshot());
    expect(next.working.furniture[0]?.tone).toBe('peach');
  });
});
