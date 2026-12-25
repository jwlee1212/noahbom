import {
  actionsOf, DEFAULT_CRITERIA, fixtureRect, footprint, leafAt, pointRectDistance, toWorld,
  type Layout, type Point, type Room,
} from '@noahbom/engine';
import type { Panel } from './doors';

export const RADIUS = 20;
export type Blocked = (p: Point) => boolean;

/** Cache footprints for both the walking controls and the floor-tap path search. */
export function obstacles(room: Room, layout: Layout, panels: Panel[] = []): Blocked {
  const boxes = [...layout.furniture.map(footprint), ...(room.fixtures ?? []).map(fixtureRect)];
  // Match the pulled-out chair in the 3D desk model.
  for (const f of layout.furniture) if (f.kind === 'desk') {
    const a = toWorld(f,f.width/2-22,f.depth), b = toWorld(f,f.width/2+22,f.depth+40);
    boxes.push({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(b.x-a.x),h:Math.abs(b.y-a.y)});
  }
  const open = new Map(panels.filter(p => p.action && p.target).map(p => [p.action,p.target]));
  const leaves = open.size ? actionsOf(room,layout,DEFAULT_CRITERIA).flatMap(action => {
    const amount = open.get(action.id);
    if (!action.swing || !amount) return [];
    const [a,b] = leafAt(action.swing,amount*90);
    const dx=b!.x-a!.x, dy=b!.y-a!.y;
    return [{x:a!.x,y:a!.y,dx,dy,length2:dx*dx+dy*dy}];
  }) : [];
  return p => {
    if (p.x<RADIUS || p.y<RADIUS || p.x>room.width-RADIUS || p.y>room.depth-RADIUS) return true;
    for (const box of boxes) if (pointRectDistance(p,box) < RADIUS) return true;
    for (const l of leaves) {
      const x=p.x-l.x, y=p.y-l.y;
      const t = Math.max(0,Math.min(1,(x*l.dx+y*l.dy)/l.length2));
      if (Math.hypot(x-t*l.dx,y-t*l.dy)<RADIUS+1) return true;
    }
    return false;
  };
}

export function clearLine(a:Point,b:Point,blocked:Blocked) {
  const dx=b.x-a.x, dy=b.y-a.y;
  const steps = Math.max(1,Math.ceil(Math.hypot(dx,dy)/2));
  for (let i=1;i<=steps;i++) if (blocked({x:a.x+dx*i/steps,y:a.y+dy*i/steps})) return false;
  return true;
}

/** Flood from the actual standing position. Skip intermediate grid points wherever
 * the same 40 cm diameter body can pass in a straight line. */
export function pathTo(room:Room, start:Point, end:Point, blocked:Blocked): Point[] | null {
  if (blocked(start) || blocked(end)) return null;
  if (clearLine(start,end,blocked)) return [end];
  const step = Math.max(5,Math.ceil(Math.max(room.width,room.depth)/200));
  const cols = Math.ceil(room.width/step)+2, rows = Math.ceil(room.depth/step)+2;
  const x0 = start.x%step-step, y0 = start.y%step-step;
  const point = (i:number) => ({x:x0+(i%cols)*step, y:y0+Math.floor(i/cols)*step});
  const first = Math.round((start.y-y0)/step)*cols+Math.round((start.x-x0)/step);
  const prev = new Int32Array(cols*rows).fill(-1);
  prev[first]=first;
  const queue=[first], offsets=[1,-1,cols,-cols,cols-1,cols+1,-cols-1,1-cols];
  for (let i=0;i<queue.length;i++) {
    const index=queue[i]!, p=point(index);
    if (Math.hypot(p.x-end.x,p.y-end.y) <= step*1.5 && clearLine(p,end,blocked)) {
      const reverse=[end];
      for (let at=index;at!==first;at=prev[at]!) reverse.push(point(at));
      const route:Point[]=[];
      let from=start;
      for (let j=reverse.length-1;j>=0;j--) {
        if (j>0 && clearLine(from,reverse[j-1]!,blocked)) continue;
        from=reverse[j]!;
        route.push(from);
      }
      return route;
    }
    for (const offset of offsets) {
      const next=index+offset;
      if (prev[next]!==-1) continue;
      const q=point(next);
      if (blocked(q)) { prev[next]=-2; continue; }
      if (!clearLine(p,q,blocked)) continue;
      prev[next]=index;
      queue.push(next);
    }
  }
  return null;
}
