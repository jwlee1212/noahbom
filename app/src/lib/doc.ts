import {
  LayoutSession, evaluate,
  type Furniture, type FurnitureKind, type Layout, type Priority, type Room, type RoomScan, type SessionSnapshot,
} from '@noahbom/engine';
import { defaultRoom, demoLayout, demoRoom } from '../demo';

/** 방 하나의 저장 내용(서버의 rooms.data, 이 기기의 둘러보기 방). */

export type Phase = 'room' | 'furniture' | 'plan' | 'edit';

export type PickMode = 'own' | 'buy' | 'none';

/** 빈방 추천에서 종류 하나를 어떻게 할지. */
export interface Pick {
  mode: PickMode;
  /** 가져갈 가구의 크기. */
  width?: number;
  depth?: number;
  doorType?: 'hinged' | 'sliding';
  label?: string;
}

export interface PlanState {
  picks: Partial<Record<FurnitureKind, Pick>>;
  priority: Priority;
}

export interface RoomDoc {
  v: 2;
  phase: Phase;
  startFrom: 'current' | 'empty';
  room: Room;
  /** 편집 전 관측값. AR 오차는 미검증이므로 실측값으로 간주하지 않는다. */
  scan?: RoomScan;
  /** 지금 방 가구 놓기 단계(원래 방이 되기 전). */
  setup?: SessionSnapshot;
  /** 바꿔 보기 단계. */
  session?: SessionSnapshot;
  /** 빈방 추천 고르기 상태. */
  plan?: PlanState;
}

/** 목록에 그릴 작은 요약. */
export interface RoomPreview {
  room: Room;
  furniture: Furniture[];
  /** 충돌·필수 동작 불가. */
  conflicts: number;
  /** 조건부·여유 부족·확인 필요(예전 노랑 전체). */
  warnings: number;
  /** 그중 확인 필요(파랑). 예전 저장에는 없다. */
  unsure?: number;
  /** 스캔에서 만든 방이면 그 scanId(같은 스캔을 다시 가져와도 방을 또 만들지 않는다, 10-3). */
  scanId?: string;
  phase: Phase;
}

export const DEFAULT_PLAN: PlanState = {
  picks: {
    bed: { mode: 'buy' },
    desk: { mode: 'buy' },
    wardrobe: { mode: 'buy' },
  },
  priority: 'passage',
};

export function newDoc(startFrom: 'current' | 'empty'): RoomDoc {
  return { v: 2, phase: 'room', startFrom, room: structuredClone(defaultRoom) };
}

export function demoDoc(): RoomDoc {
  const s = new LayoutSession(demoRoom, demoLayout);
  return { v: 2, phase: 'edit', startFrom: 'current', room: structuredClone(demoRoom), session: s.snapshot() };
}

/** 빈방에서 고른 추천 안으로 바꿔 보기를 시작한다. 원래 방은 빈방. */
export function docFromPlan(doc: RoomDoc, chosen: Layout): RoomDoc {
  const s = LayoutSession.fromSnapshot({ room: doc.room, original: { furniture: [] }, working: chosen, saves: [] });
  return { ...doc, phase: 'edit', session: s.snapshot() };
}

export function layoutOf(doc: RoomDoc): Layout {
  if (doc.phase === 'edit') return doc.session?.working ?? { furniture: [] };
  if (doc.phase === 'furniture' || doc.phase === 'room') return doc.setup?.working ?? { furniture: [] };
  return { furniture: [] };
}

export function previewOf(doc: RoomDoc): RoomPreview {
  const furniture = layoutOf(doc).furniture;
  const ev = furniture.length ? evaluate(doc.room, { furniture }) : null;
  return {
    room: doc.room,
    furniture,
    conflicts: ev?.issues.filter(i => i.severity === 'conflict').length ?? 0,
    warnings: ev?.issues.filter(i => i.severity === 'warning').length ?? 0,
    unsure: ev?.issues.filter(i => i.verdict === 'uncertain').length ?? 0,
    ...(doc.scan?.scanId ? { scanId: doc.scan.scanId } : {}),
    phase: doc.phase,
  };
}

/** 예전 한 방짜리 저장(v1)을 옮긴다. */
export function fromV1(p: { phase: 'room' | 'furniture' | 'edit'; startFrom: 'current' | 'empty'; room: Room; setup?: SessionSnapshot; session?: SessionSnapshot }): RoomDoc {
  return { v: 2, phase: p.phase, startFrom: p.startFrom, room: p.room, ...(p.setup ? { setup: p.setup } : {}), ...(p.session ? { session: p.session } : {}) };
}

export function isRoomDoc(x: unknown): x is RoomDoc {
  const d = x as RoomDoc | null;
  return !!d && d.v === 2 && typeof d.phase === 'string' && !!d.room && typeof d.room.width === 'number';
}
