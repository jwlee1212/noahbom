import { actionId, doorOpening, type Furniture, type Layout, type Room } from '@noahbom/engine';

export const cabinetKey = (f: Furniture) => 'cabinet:' + f.id;
export const roomKey = (id: string) => actionId('roomDoor', id);

export interface Panel {
  key: string;
  /** Only inward-swinging leaves need a clearance check. */
  action?: string;
  apply: (fraction: number) => void;
  t: number;
  target: number;
}

export function opened(panels: Panel[]) {
  return new Set(panels.filter(p => p.target > 0).map(p => p.key));
}

/** Operate all leaves of a cabinet together, respecting each leaf's own hinge and obstacles. */
export function togglePanels(room: Room, layout: Layout, panels: Panel[], key: string) {
  const closing = opened(panels).has(key);
  const doorsOpen = new Map<string, number>();
  for (const p of panels) {
    if (p.key !== key && p.action && p.target) doorsOpen.set(p.action, p.target * 90);
  }
  let message = '', least = 90;
  for (const p of panels) {
    if (p.key !== key) continue;
    if (closing || !p.action) { p.target = closing ? 0 : 1; continue; }
    const result = doorOpening(room, layout, p.action, { doorsOpen });
    p.target = result.angle / 90;
    if (result.angle < least) {
      least = result.angle;
      message = result.message;
    }
  }
  return { message, angle: closing ? 0 : least };
}

export function animatePanels(panels: Panel[], dt: number, reduce: boolean) {
  for (const p of panels) {
    if (p.target === p.t) continue;
    const step = dt * 2.1;
    p.t = reduce ? p.target : p.t + Math.max(-step, Math.min(step, p.target - p.t));
    p.apply(p.t * p.t * (3 - 2 * p.t));
  }
}
