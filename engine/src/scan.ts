import { footprint } from './furniture.js';
import type { Furniture, Layout, Room } from './types.js';

/** iOS 1차 검증용 형식. 위치는 회전한 외곽의 왼쪽 위, 모든 길이는 cm. */
export interface RoomScan {
  schemaVersion: 1;
  unit: 'cm';
  source: 'ar';
  scanId: string;
  room: Pick<Room, 'width' | 'depth'>;
  furniture: (Furniture & { kind: 'desk'; height: number })[];
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function dimension(n: unknown, min: number, max: number, label: string): number {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) {
    throw new Error(`${label} 값이 올바르지 않아요. ${min}~${max}cm 범위를 확인해 주세요.`);
  }
  return n;
}

/** 허용한 필드만 새로 만들어 파일의 임의 속성이나 원본 영상을 저장하지 않는다. */
export function readScan(value: unknown): RoomScan {
  if (!record(value) || value.schemaVersion !== 1 || value.unit !== 'cm' || value.source !== 'ar') {
    throw new Error('놓아봄 스캐너에서 저장한 1버전 파일(cm)을 선택해 주세요.');
  }
  const { scanId, room, furniture } = value;
  if (typeof scanId !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(scanId) || !record(room)) {
    throw new Error('방 정보가 없어요. 스캔 파일을 다시 저장해 주세요.');
  }
  const width = dimension(room.width, 150, 1000, '방 가로');
  const depth = dimension(room.depth, 150, 1000, '방 세로');
  if (!Array.isArray(furniture) || furniture.length > 1) {
    throw new Error('지금은 방 한 칸과 책상 한 개까지 불러올 수 있어요.');
  }
  const scan: RoomScan = { schemaVersion: 1, unit: 'cm', source: 'ar', scanId, room: { width, depth }, furniture: [] };
  if (furniture.length) {
    const d: unknown = furniture[0];
    if (!record(d) || d.kind !== 'desk' || d.id !== 'desk-1') throw new Error('책상 정보를 확인해 주세요.');
    const rotation = d.rotation;
    if (rotation !== 0 && rotation !== 90 && rotation !== 180 && rotation !== 270) {
      throw new Error('책상 방향이 올바르지 않아요.');
    }
    const desk = {
      id: d.id, kind: d.kind, rotation,
      x: dimension(d.x, 0, width, '책상 가로 위치'),
      y: dimension(d.y, 0, depth, '책상 세로 위치'),
      width: dimension(d.width, 30, 400, '책상 폭'),
      depth: dimension(d.depth, 20, 200, '책상 깊이'),
      height: dimension(d.height, 30, 150, '책상 높이'),
    } satisfies RoomScan['furniture'][number];
    const { x, y, w, h } = footprint(desk);
    if (x + w > width + 0.001 || y + h > depth + 0.001) {
      throw new Error('책상이 벽을 넘어가요. 책상을 다시 짚거나 방만 저장해 주세요.');
    }
    scan.furniture.push(desk);
  }
  return scan;
}

/** 스캔 원본은 소수 정밀도를 유지한다. 정수 cm 편집기용 사본만 변환한다. */
export function scanPlan(scan: RoomScan): { room: Room; layout: Layout } {
  const width = Math.round(scan.room.width);
  const depth = Math.round(scan.room.depth);
  const furniture = scan.furniture.map(d => {
    const desk: Furniture = {
      id: d.id, kind: d.kind, owned: true, rotation: d.rotation, height: Math.round(d.height),
      src: { width: 'scan', depth: 'scan', pos: 'scan' },
      width: Math.round(d.width), depth: Math.round(d.depth), x: Math.round(d.x), y: Math.round(d.y),
    };
    const { w, h } = footprint(desk);
    desk.x = Math.min(desk.x, width - w);
    desk.y = Math.min(desk.y, depth - h);
    return desk;
  });
  return { room: { width, depth, doors: [], src: { size: 'scan' } }, layout: { furniture } };
}
