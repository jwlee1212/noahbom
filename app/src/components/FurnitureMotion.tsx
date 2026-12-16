import { footprint, type Furniture } from '@noahbom/engine';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { reducedMotion } from '../lib/prefs';

/** Keep the engine's final coordinates. Only the drawing travels from the previous pose. */
export function FurnitureMotion({ item, direct, children }: {
  item: Furniture;
  direct: boolean;
  children: ReactNode;
}) {
  const group = useRef<SVGGElement>(null);
  const previous = useRef(item);
  const { x, y, width, depth, rotation } = item;

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = item;
    const node = group.current;
    if (direct || !node?.animate || reducedMotion()) return;

    const a = footprint(before), b = footprint(item);
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const oldX = a.x + a.w / 2, oldY = a.y + a.h / 2;
    const angle = (before.rotation - rotation + 540) % 360 - 180;
    if (oldX === cx && oldY === cy && angle === 0) return;

    // SVG coordinates include the wall margin. Rotate about the footprint, not the SVG origin.
    const pose = (px: number, py: number, deg: number) =>
      `translate(${px}px, ${py}px) rotate(${deg}deg) translate(${-cx}px, ${-cy}px)`;
    const movement = node.animate([
      { transform: pose(oldX, oldY, angle) },
      { transform: pose(cx, cy, 0) },
    ], {
      duration: angle ? 265 : Math.min(270, 100 + Math.hypot(oldX - cx, oldY - cy)),
      easing: angle ? 'cubic-bezier(.24,.8,.31,1.09)' : 'cubic-bezier(.22,.76,.24,1)',
    });
    return () => movement.cancel();
  }, [x, y, width, depth, rotation, direct]);

  return <g className="furniture-motion" ref={group}>{children}</g>;
}
