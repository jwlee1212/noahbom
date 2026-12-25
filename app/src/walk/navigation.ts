import * as THREE from 'three';
import {
  fixtureRect, footprint, furnitureHeight, pointRectDistance, toWorld, wallPoint,
  type Furniture, type Layout, type Point, type Room,
} from '@noahbom/engine';
import type { Prefs } from '../lib/prefs';

import { clearLine, obstacles, pathTo, type Blocked } from './path';
import type { Panel } from './doors';

export const SPEED = { slow: 120, normal: 180, fast: 270 };
export const RAD = Math.PI / 180;
export const clamp = THREE.MathUtils.clamp;
export const seatKinds = new Set(['bed','desk','chair','sofa','bench']);
export type View = 'walk' | 'overview' | 'seat';
type Pose = Point & { yaw: number; pitch: number; height: number };

export function seatPose(f: Furniture): Pose {
  const bed = f.kind === 'bed', desk = f.kind === 'desk';
  const depth = bed ? Math.min(32, f.depth / 2) : desk ? f.depth + 16 : f.depth * .55;
  return {
    ...toWorld(f, f.width/2, depth),
    height: bed ? 78 : f.kind === 'sofa' ? 110 : 119,
    yaw: (desk ? 0 : Math.PI) - f.rotation * RAD,
    pitch: (bed ? 18 : desk ? -24 : -6) * RAD,
  };
}

function obstructed(room: Room, layout: Layout, p: Point, seatedHeight: number) {
  const margin = 9;
  if (p.x < margin || p.y < margin || p.x > room.width-margin || p.y > room.depth-margin) return true;
  return layout.furniture.some(f => furnitureHeight(f) >= seatedHeight-6 &&
    pointRectDistance(p,footprint(f)) < margin) ||
    !!room.fixtures?.some(f => (f.height ?? 220) >= seatedHeight-6 &&
      pointRectDistance(p, fixtureRect(f)) < margin);
}

/** Search outward from the comparison anchor. Never put the camera inside a cabinet. */
function nearestFree(room: Room, blocked: Blocked, p: Point): Point | null {
  if (!blocked(p)) return p;
  const limit = Math.max(room.width,room.depth);
  for (let r=5; r<=limit+5; r+=5) {
    for (let d=-r; d<r; d+=5) {
      for (const [dx,dy] of [[r,d],[-r,-d],[d,-r],[-d,r]] as const) {
        const q = { x:p.x+dx, y:p.y+dy };
        if (!blocked(q)) return q;
      }
    }
  }
  return null;
}

const initialOrbit = () => ({yaw: 33*RAD, pitch:-43*RAD, zoom:1});

/** Fit the eight corners to a perspective camera. Keep the orbit pivot at room centre. */
export function overviewRadius(room: Room, yaw: number, pitch: number, tanX: number, tanY: number) {
  const sx = Math.sin(yaw), cx = Math.cos(yaw), sy = Math.sin(pitch), cy = Math.cos(pitch);
  let radius = 0;
  for (const x of [-1,1]) for (const y of [-1,1]) for (const z of [-1,1]) {
    const X = x*(room.width/2+12), Y = y*125, Z = z*(room.depth/2+12);
    const back = sx*X+cx*Z;
    const projectedX = Math.abs(cx*X-sx*Z)/tanX;
    const projectedY = Math.abs(sy*back+cy*Y)/tanY;
    radius = Math.max(radius, cy*back-sy*Y + Math.max(projectedX,projectedY));
  }
  return radius;
}

export class Tour {
  mode: View = 'walk';
  orbit = initialOrbit();
  standing: Pose;
  seat: Pose | null = null;
  seatItem: Furniture | null = null;
  private anchor: Point;
  private layout: Layout;
  private blocked: Blocked;
  private route: Point[] = [];
  canStand = true;
  get destination() { return this.route.at(-1); }
  cancelRoute() { this.route = []; }

  constructor(readonly room: Room, layout: Layout) {
    this.layout = layout;
    const door = room.doors[0];
    const entrance = door ? wallPoint(room, door.wall, door.offset+door.length/2,55)
      : {x:room.width/2,y:room.depth-60};
    this.blocked = obstacles(room,layout);
    const first = nearestFree(room,this.blocked,entrance);
    this.canStand = !!first;
    this.anchor = first ?? entrance;
    if (!first) this.mode = 'overview';
    this.standing = { ...this.anchor, yaw:this.heading(), pitch:-.08, height:160 };
  }

  private heading() {
    const p = this.standing ?? this.anchor;
    return Math.atan2(p.x-this.room.width/2, p.y-this.room.depth/2);
  }

  get pose() { return this.mode === 'seat' && this.seat ? this.seat : this.standing; }
  get angles() { return this.mode === 'overview' ? this.orbit : this.pose; }

  compare(layout: Layout, panels: Panel[] = []) {
    this.layout = layout;
    this.cancelRoute();
    this.blocked = obstacles(this.room,layout,panels);
    if (this.mode === 'overview') return this.positionWalker();
    if (this.mode === 'seat' && !obstructed(this.room,layout,this.pose,this.pose.height)) return '';
    const wasSitting = this.mode === 'seat';
    if (wasSitting) {
      this.standing = {...this.pose};
      this.anchor = {x:this.pose.x,y:this.pose.y};
    }
    return this.walk() || (wasSitting ? '이 자리에서 시야가 가려져 걷는 시점으로 바꿨어요.' : '');
  }

  doorsChanged(panels: Panel[]) {
    this.blocked = obstacles(this.room,this.layout,panels);
    this.cancelRoute();
    if (this.mode === 'seat' || (this.canStand && !this.blocked(this.standing))) return '';
    const message = this.positionWalker();
    return message && this.canStand ? '문이 열리는 자리를 피해 옆으로 옮겼어요.' : message;
  }

  private positionWalker() {
    const place = nearestFree(this.room,this.blocked,this.anchor);
    this.canStand = !!place;
    if (!place) {
      this.mode = 'overview';
      return '설 자리가 부족해 전체 보기로 전환했어요.';
    }
    this.standing.x = place.x;
    this.standing.y = place.y;
    return place === this.anchor ? '' : '같은 자리에 가구가 있어 가까운 빈 곳으로 옮겼어요.';
  }

  overview() {
    this.cancelRoute();
    this.mode = 'overview';
    if (this.canStand && !this.blocked(this.standing)) return '';
    return this.positionWalker();
  }

  walk() {
    this.cancelRoute();
    this.mode = 'walk';
    return this.positionWalker();
  }

  goTo(p: Point) {
    this.cancelRoute();
    if (this.mode !== 'overview' || !this.canStand) return '사람이 설 공간이 부족해요.';
    if (this.blocked(p)) return '벽과 가구에서 조금 더 떨어진 곳을 눌러 주세요.';
    const path = pathTo(this.room,this.standing,p,this.blocked);
    if (!path) return '그곳까지 걸어갈 수 있는 길이 없어요.';
    this.route = path;
    return '';
  }

  sit(f: Furniture) {
    this.cancelRoute();
    const seat = seatPose(f);
    if (obstructed(this.room,this.layout,seat,seat.height)) return '이 자리에는 벽이나 가구가 너무 가까워요.';
    this.seatItem = f;
    this.seat = seat;
    this.mode = 'seat';
    return '';
  }

  teleport(p: Point) {
    if (this.blocked(p)) return false;
    this.anchor = {x:p.x,y:p.y};
    this.walk();
    return true;
  }

  reset() {
    if (this.mode === 'overview') this.orbit = initialOrbit();
    else if (this.mode === 'seat' && this.seatItem) this.seat = seatPose(this.seatItem);
    else { this.standing.yaw = this.heading(); this.standing.pitch = 0; }
  }

  look(yaw: number, pitch: number) {
    const a = this.angles;
    a.yaw += yaw;
    a.pitch = clamp(a.pitch+pitch, -85*RAD, this.mode === 'overview' ? -12*RAD : 85*RAD);
  }

  zoom(factor: number) {
    this.orbit.zoom = clamp(this.orbit.zoom*factor,.65,2.6);
  }

  move(fwd: number, side: number, dt: number, speed: Prefs['walkSpeed'], sprint: boolean) {
    const len = Math.hypot(fwd,side);
    if (this.mode === 'seat' || !this.canStand) return 0;
    const step = SPEED[sprint ? 'fast' : speed]*dt;
    const p = this.standing, x = p.x, y = p.y;
    const overview = this.mode === 'overview';
    if (len >= .02) {
      this.cancelRoute();
      const k = step/Math.max(1,len);
      // Overview input is screen-relative even after orbiting the room.
      const yaw = overview ? this.orbit.yaw : p.yaw;
      const sx = Math.sin(yaw), cx = Math.cos(yaw);
      const dx = (-sx*fwd + cx*side)*k, dy = (-cx*fwd - sx*side)*k;
      if (clearLine(p,{x:x+dx,y:y+dy},this.blocked)) {
        p.x += dx;
        p.y += dy;
      } else {
        if (clearLine(p,{x:x+dx,y},this.blocked)) p.x += dx;
        if (clearLine(p,{x:p.x,y:y+dy},this.blocked)) p.y += dy;
      }
    } else if (overview && this.route.length) {
      const next = this.route[0]!, distance = Math.hypot(next.x-x,next.y-y);
      if (distance <= step) {
        p.x=next.x;
        p.y=next.y;
        this.route.shift();
      } else {
        p.x += (next.x-x)*step/distance;
        p.y += (next.y-y)*step/distance;
      }
    }
    if (p.x !== x || p.y !== y) {
      this.anchor = {x:p.x,y:p.y};
      if (overview) p.yaw = Math.atan2(x-p.x,y-p.y);
    }
    return Math.hypot(p.x-x,p.y-y);
  }

  placeCamera(camera: THREE.PerspectiveCamera, eye: number, fov: number) {
    const {yaw,pitch} = this.angles;
    const overview = this.mode === 'overview';
    const aspect = camera.aspect;
    // Match the shorter screen edge in portrait and landscape.
    const half = Math.tan((overview ? 40 : fov) * RAD / 2);
    const tanY = half / Math.min(1,aspect);
    const next = 2*Math.atan(tanY)/RAD;
    if (camera.fov !== next) { camera.fov = next; camera.updateProjectionMatrix(); }
    camera.rotation.set(pitch,yaw,0,'YXZ');
    if (overview) {
      const fit = overviewRadius(this.room,yaw,pitch,tanY*aspect*.85,tanY*.68);
      camera.position.set(this.room.width/200,1.15,this.room.depth/200);
      camera.translateZ(fit/100/this.orbit.zoom);
    } else {
      const p = this.pose;
      camera.position.set(p.x/100,(this.mode === 'seat' ? p.height : eye)/100,p.y/100);
    }
  }
}
