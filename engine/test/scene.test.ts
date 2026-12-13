import { describe, expect, it } from 'vitest';
import { LayoutSession } from '../src/index.js';
import { original, room } from './fixtures.js';

/**
 * 대표 장면 (기획서 11절):
 * 책상을 창가로 옮김 → 의자 빼는 자리가 옷장 문과 겹침 → 책상을 20cm 옮겨 해결 → 원래 방과 비교 → 저장.
 */
describe('대표 장면', () => {
  it('원래 방에는 빨간 불편이 없다', () => {
    const s = new LayoutSession(room, original);
    const ev = s.evaluate('original');
    expect(ev.issues.filter(i => i.severity === 'conflict')).toEqual([]);
    expect(ev.passageWidth).not.toBeNull();
    expect(ev.passageWidth!).toBeGreaterThanOrEqual(60);
  });

  it('창가로 옮기면 겹치고, 20cm 옮기면 풀리고, 원래 방과 비교해 저장한다', () => {
    const s = new LayoutSession(room, original);

    // 1) 책상을 창가(위쪽 벽)로: 등을 창 쪽에 붙이고 앞면이 방 안을 보게
    expect(s.apply({ type: 'place', id: 'desk', x: 60, y: 0, rotation: 0 })).toEqual({ ok: true });
    const atWindow = s.evaluate();
    const overlap = atWindow.issues.find(i => i.key === 'pair:chair:desk|wardrobeDoor:wardrobe');
    expect(overlap).toBeDefined();
    // 따로는 되지만 의자를 뺀 채로는 옷장 문을 끝까지 못 연다 → 조건부 사용
    expect(overlap!.verdict).toBe('conditional');
    expect(overlap!.message).toBe('의자를 넣어야 옷장 문이 열려요');
    expect(overlap!.requires).toEqual({ action: 'chair:desk', state: 'in' });
    expect(overlap!.message).not.toMatch(/\d+cm/); // 기준값을 드러내지 않음
    expect(overlap!.detail).toMatch(/cm/); // 자세히 보기에는 근거 수치

    // 2) 오른쪽으로 20cm
    expect(s.apply({ type: 'place', id: 'desk', x: 80, y: 0 })).toEqual({ ok: true });
    const fixed = s.evaluate();
    expect(fixed.issues.filter(i => i.severity === 'conflict')).toEqual([]);
    expect(fixed.issues.filter(i => i.verdict === 'conditional')).toEqual([]);

    // 방금 단계만 비교: 20cm 옮겨서 하나가 풀렸다
    s.save('창가 겹침');
    s.undo();
    s.save('겹친 상태');
    s.redo();
    const step = s.compare('겹친 상태');
    expect(step.summary).toContain('책상을 20cm 옮겼어요');
    expect(step.resolved.map(i => i.key)).toContain('pair:chair:desk|wardrobeDoor:wardrobe');
    // 조건부 사용과, 넣어 둔 의자에 문이 닿을지 애매했던 곳(옷장 위치는 눈대중 ±5cm)이 함께 풀린다
    expect(step.summary).toContain('불편 2곳이 풀렸어요');
    expect(step.introduced).toEqual([]);

    // 3) 원래 방과 비교
    const cmp = s.compare('original');
    expect(cmp.changes).toEqual([{ id: 'desk', name: '책상', change: 'changed', moved: expect.any(Number), rotated: true }]);
    expect(cmp.summary[0]).toBe('책상을 돌려서 옮겼어요');
    expect(cmp.introduced.filter(i => i.severity === 'conflict')).toEqual([]);
    // 다른 가구는 그대로
    const w = s.working.furniture;
    expect(w.find(f => f.id === 'wardrobe')).toEqual(original.furniture[0]);
    expect(w.find(f => f.id === 'bed')).toEqual(original.furniture[2]);

    // 4) 저장
    s.save('창가 책상');
    expect(s.listSaves().map(x => x.name)).toContain('창가 책상');

    // 원래 방은 바뀌지 않았다
    expect(s.original.furniture.find(f => f.id === 'desk')).toMatchObject({ x: 260, y: 40, rotation: 90 });
  });
});
