import { describe, expect, it } from 'vitest';
import { LayoutSession, evaluate, type Furniture, type Room } from '../src/index.js';

const desk: Furniture = { id: 'd', kind: 'desk', width: 120, depth: 60, x: 60, y: 0, rotation: 0 };
const outlet = { wall: 'top', offset: 95, length: 10, height: 30 } as const;
const room: Room = { width: 320, depth: 400, doors: [], outlets: [outlet] };
const issues = (r: Room, f = desk) => evaluate(r, { furniture: [f] }).issues;

describe('벽 설정', () => {
  it('창문 아래의 콘센트와 창문 높이를 따로 판정한다', () => {
    const r: Room = { ...room, windows: [{ wall: 'top', offset: 80, length: 100, sill: 90 }] };
    expect(issues(r).find(i => i.type === 'outlet')?.verdict).toBe('tight');
    expect(issues(r).some(i => i.type === 'window')).toBe(false);
    expect(issues(r, { ...desk, height: 100 }).some(i => i.type === 'window')).toBe(true);
    expect(issues({ ...room, windows: [{ ...r.windows![0]!, sill: 60 }] }).some(i => i.type === 'window')).toBe(true);
  });

  it('가구 방향과 무관하게 콘센트 앞 10cm, 높이, 알림 설정을 확인한다', () => {
    const covered = (r: Room, f: Furniture) => issues(r, f).some(i => i.type === 'outlet');
    expect(covered(room, { ...desk, rotation: 90, y: 9 })).toBe(true);
    expect(covered(room, { ...desk, y: 10 })).toBe(false);
    expect(covered(room, { ...desk, x: 110 })).toBe(false);
    expect(covered({ ...room, outlets: [{ ...outlet, height: 80 }] }, desk)).toBe(false);
    expect(covered({ ...room, outlets: [{ ...outlet, warn: false }] }, desk)).toBe(false);
    expect(covered({ ...room, outlets: [{ ...outlet, wall: 'right' }] }, { ...desk, x: 200, y: 80 })).toBe(true);
  });

  it('비워 둘 구간에 붙이면 입력한 이름으로 알려준다', () => {
    const r: Room = { ...room, blockedWalls: [{ wall: 'top', offset: 80, length: 60, name: '라디에이터' }] };
    for (const rotation of [0, 90, 180, 270] as const) {
      expect(issues(r, { ...desk, rotation }).find(i => i.type === 'blockedWall')?.message).toContain('라디에이터');
    }
  });

  it('벽을 바꿔도 가구 기록과 저장된 배치를 보존한다', () => {
    const session = new LayoutSession({ ...room, outlets: [] }, { furniture: [desk] });
    session.apply({ type: 'setTone', id: desk.id, tone: 'peach' });
    session.save('책상');
    session.updateWalls({ ...room, width: 999 });
    session.undo();
    expect(session.working.furniture[0]?.tone).toBeUndefined();
    const next = LayoutSession.fromSnapshot(session.snapshot());
    expect(next.room).toMatchObject(room);
    expect(next.snapshot().saves[0]?.layout.furniture[0]?.tone).toBe('peach');
  });
});
