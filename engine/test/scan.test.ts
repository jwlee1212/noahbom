import { describe, expect, it } from 'vitest';
import { LayoutSession, readScan, scanPlan } from '../src/index.js';
import sample from '../../app/src/fixtures/scan.json';

describe('iPhone 방 스캔', () => {
  it('실측되지 않은 방문을 만들지 않고 책상 원본과 편집본을 분리한다', () => {
    const scan = readScan(sample);
    const { room, layout } = scanPlan(scan);
    expect(room).toEqual({ width: 320, depth: 400, doors: [], src: { size: 'scan' } });
    expect(layout.furniture[0]).toMatchObject({ height: 74, src: { width: 'scan', depth: 'scan', pos: 'scan' } });
    const session = new LayoutSession(room, layout);
    expect(session.apply({ type: 'place', id: 'desk-1', x: 92, y: 0 }).ok).toBe(true);
    expect(session.working.furniture[0]?.x).toBe(92);
    expect(session.original.furniture[0]?.x).toBe(74);
    expect(scan.furniture[0]?.x).toBe(74);
  });

  it('방만 가져오고 허용되지 않은 필드를 버린다', () => {
    const scan = readScan({ ...sample, photo: 'not saved', furniture: [] });
    expect(scan).not.toHaveProperty('photo');
    expect(scanPlan(scan).layout.furniture).toEqual([]);
  });

  it('회전한 외곽으로 판정하고 반올림한 가구를 벽 안에 유지한다', () => {
    const scan = readScan({ ...sample, furniture: [
      { ...sample.furniture[0], rotation: 90, x: 259.6, depth: 60.6 },
    ], room: { width: 320.2, depth: 400 } });
    expect(scanPlan(scan).layout.furniture[0]?.x).toBe(259);
    expect(scan.furniture[0]?.x).toBe(259.6);
  });

  it.each([null, {}, { ...sample, schemaVersion: 2 }, { ...sample, unit: 'm' },
    { ...sample, room: { width: Infinity, depth: 320 } }, { ...sample, furniture: [null] },
    { ...sample, furniture: [...sample.furniture, ...sample.furniture] },
    ...[{ rotation: 45 }, { rotation: 270, y: 285 }, { x: -1 }, { kind: 'bed' }, { width: '120' }]
      .map(patch => ({ ...sample, furniture: [{ ...sample.furniture[0], ...patch }] })),
  ])('범위나 형식이 다른 스캔 거부 #%#', value => {
    expect(() => readScan(value)).toThrow();
  });
});
