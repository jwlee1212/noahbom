import type { Layout, Room } from '@noahbom/engine';

/**
 * 예시 방(기획서 4-1 ‘예시 방으로 바로 체험하기’, 9-1 계산 예). 320×400 방, 왼쪽 벽에 두 짝 옷장, 위 벽에 책상.
 * 의자를 뺀 채로는 옷장 위쪽 문짝이 의자에 걸려 ‘의자를 넣어야 옷장 문이 열려요’(조건부)가 나오고,
 * ‘둘 다 쓰고 싶어요’를 누르면 책상을 오른쪽으로 조금 옮기는 안을 보여 준다.
 */
export const demoRoom: Room = {
  width: 320,
  depth: 400,
  doors: [{ id: 'door-1', wall: 'bottom', offset: 220, length: 80, hinge: 'end', swing: 'in' }],
  windows: [{ wall: 'top', offset: 84, length: 100 }],
  blockedWalls: [],
};

export const demoLayout: Layout = {
  furniture: [
    { id: 'wardrobe', kind: 'wardrobe', width: 120, depth: 60, x: 0, y: 80, rotation: 270, doorType: 'hinged', owned: true },
    { id: 'desk', kind: 'desk', width: 120, depth: 60, x: 74, y: 0, rotation: 0, owned: true },
    { id: 'bed', kind: 'bed', width: 100, depth: 200, x: 220, y: 0, rotation: 0, owned: true },
  ],
};

export const defaultRoom: Room = {
  width: 320,
  depth: 300,
  doors: [],
  windows: [],
  blockedWalls: [],
};
