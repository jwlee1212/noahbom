import type { Layout, Room } from '@noahbom/engine';

/** 대표 장면용 예시 방 (엔진 테스트 fixtures와 같은 방). */
export const demoRoom: Room = {
  width: 320,
  depth: 300,
  doors: [{ id: 'door-1', wall: 'bottom', offset: 20, length: 80, hinge: 'start', swing: 'in' }],
  windows: [{ wall: 'top', offset: 60, length: 120 }],
  blockedWalls: [],
};

export const demoLayout: Layout = {
  furniture: [
    { id: 'wardrobe', kind: 'wardrobe', width: 80, depth: 60, x: 0, y: 80, rotation: 270, doorType: 'hinged', owned: true },
    { id: 'desk', kind: 'desk', width: 120, depth: 60, x: 260, y: 40, rotation: 90, owned: true },
    { id: 'bed', kind: 'bed', width: 100, depth: 200, x: 120, y: 200, rotation: 90, owned: true },
  ],
};

export const defaultRoom: Room = {
  width: 320,
  depth: 300,
  doors: [],
  windows: [],
  blockedWalls: [],
};
