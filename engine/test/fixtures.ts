import type { Furniture, Layout, Room } from '../src/index.js';

/**
 * 대표 장면용 방 (320×300cm, 위가 창가 벽).
 *
 *   ┌──────[  창  ]───────────────┐
 *   │                             │
 *   │█옷장                    책상█│  ← 책상은 처음에 오른쪽 벽
 *   │█                           █│
 *   │                             │
 *   │              ███침대████████│
 *   └─[방문]──────────────────────┘
 */
export const room: Room = {
  width: 320,
  depth: 300,
  doors: [{ id: 'door', wall: 'bottom', offset: 20, length: 80, hinge: 'start', swing: 'in' }],
  windows: [{ wall: 'top', offset: 60, length: 120 }],
};

export const wardrobe: Furniture = { id: 'wardrobe', kind: 'wardrobe', width: 80, depth: 60, x: 0, y: 80, rotation: 270 };
export const desk: Furniture = { id: 'desk', kind: 'desk', width: 120, depth: 60, x: 260, y: 40, rotation: 90 };
export const bed: Furniture = { id: 'bed', kind: 'bed', width: 100, depth: 200, x: 120, y: 200, rotation: 90 };

export const original: Layout = { furniture: [wardrobe, desk, bed] };

export function emptyRoom(width = 300, depth = 300): Room {
  return { width, depth, doors: [{ id: 'door', wall: 'bottom', offset: 0, length: 80, hinge: 'start', swing: 'out' }] };
}
