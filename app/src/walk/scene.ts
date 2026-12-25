import { animatePanels, cabinetKey, opened, roomKey, togglePanels, type Panel } from './doors';
import { palette } from '../interior';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { isExtra, partsFor, TONES } from '../furnitureDesign';
import {
  DEFAULT_CRITERIA, actionId, footprint, furnitureHeight, furnitureName, hasFurnitureDoors, leafLayout, wallPoint,
  type Furniture, type Layout, type NarrowSpot, type Room, type RoomDoor, type Wall,
} from '@noahbom/engine';

/**
 * 1인칭 둘러보기 장면. 엔진은 cm, three.js 장면은 m를 쓴다(빛 세기를 자연스럽게 맞추려고).
 * 엔진 x → 장면 x, 엔진 y → 장면 z, 높이 → 장면 y.
 */

export const m = (cm: number) => cm / 100;
const WALL_T = 12;
export const ROOM_H = 240;
const DOOR_H = 205;
const SILL = 90;
const WIN_TOP = 210;

export type Finish = 'oak' | 'white' | 'walnut';

const FINISH: Record<Finish, { wood: number; woodDark: number; body: number; fabric: number }> = {
  oak: { wood: 0xd9b88c, woodDark: 0xb89262, body: 0xf1ece3, fabric: 0xc7d6ea },
  white: { wood: 0xf3f1ec, woodDark: 0xdedad2, body: 0xf7f6f2, fabric: 0xd6dfe9 },
  walnut: { wood: 0x8a6446, woodDark: 0x6b4a33, body: 0x9b7556, fabric: 0xb9c3cf },
};

export interface WalkScene {
  scene: THREE.Scene;
  furniture: THREE.Group;
  panels: Panel[];
  setCutaway(camera: THREE.Vector3 | null): void;
  pick(ray: THREE.Raycaster): { id?: string; door?: string; label: string; distance: number } | null;
  setLayout(layout: Layout, finish: Finish): void;
  setNarrow(spots: NarrowSpot[]): void;
  /** 문 열림 애니메이션. reduce면 바로. */
  tick(dt: number, reduce: boolean): void;
  dispose(): void;
}

function wallLen(room: Room, wall: Wall): number {
  return wall === 'top' || wall === 'bottom' ? room.width : room.depth;
}

/** 벽 위 구간을 장면 좌표의 상자로. s: 벽을 따라, h: 높이, d: 방 안쪽으로(음수면 벽 속). */
function wallBox(room: Room, wall: Wall, s0: number, s1: number, h0: number, h1: number, d0: number, d1: number, mat: THREE.Material): THREE.Mesh {
  const along = s1 - s0, thick = d1 - d0;
  const horizontal = wall === 'top' || wall === 'bottom';
  const geo = new THREE.BoxGeometry(m(horizontal ? along : thick), m(h1 - h0), m(horizontal ? thick : along));
  const mesh = new THREE.Mesh(geo, mat);
  const c = wallPoint(room, wall, (s0 + s1) / 2, (d0 + d1) / 2);
  mesh.position.set(m(c.x), m((h0 + h1) / 2), m(c.y));
  mesh.userData.wall = wall;
  return mesh;
}

function woodTexture(tint?: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d')!;
  const rows = 8, h = 512 / rows;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let r = 0; r < rows; r++) {
    let x = -rnd() * 300;
    while (x < 512) {
      const len = 220 + rnd() * 200;
      const l = 74 + rnd() * 8;
      g.fillStyle = tint ?? `hsl(33, 42%, ${l}%)`;
      g.fillRect(x, r * h, len, h);
      if (tint) {
        g.fillStyle = `rgba(61,35,12,${(82-l)*.01})`;
        g.fillRect(x, r * h, len, h);
      }
      g.strokeStyle = 'rgba(120, 80, 40, 0.10)';
      g.lineWidth = 1;
      for (let i = 0; i < 5; i++) {
        const yy = r * h + 6 + rnd() * (h - 12);
        g.beginPath();
        g.moveTo(x, yy);
        g.bezierCurveTo(x + len * 0.3, yy + (rnd() - 0.5) * 6, x + len * 0.7, yy + (rnd() - 0.5) * 6, x + len, yy);
        g.stroke();
      }
      g.fillStyle = 'rgba(90, 60, 30, 0.28)';
      g.fillRect(x, r * h, 1.5, h);
      x += len;
    }
    g.fillStyle = 'rgba(90, 60, 30, 0.22)';
    g.fillRect(0, r * h, 512, 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function textSprite(text: string, bg = '#ffd44d', fg = '#2b2b2b'): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d')!;
  g.font = 'bold 54px Jua, "IBM Plex Sans KR", sans-serif';
  const w = Math.min(500, g.measureText(text).width + 56);
  g.fillStyle = bg;
  g.beginPath();
  g.roundRect((512 - w) / 2, 14, w, 100, 50);
  g.fill();
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(0.8, 0.2, 1);
  s.renderOrder = 10;
  return s;
}

// ── 가구 모형 (가구 기준: x는 폭 방향 가운데 0, z는 등 -D/2 → 앞 +D/2) ─────────────

function box(w: number, h: number, d: number, color: number, x: number, y0: number, z: number, rough = 0.8): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(m(w), m(h), m(d)), new THREE.MeshStandardMaterial({ color, roughness: rough }));
  mesh.position.set(m(x), m(y0 + h / 2), m(z));
  return mesh;
}

function bed(g: THREE.Group, W: number, D: number, f: (typeof FINISH)[Finish]): void {
  g.add(box(W, 24, D, f.wood, 0, 6, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(5, 6, 5, f.woodDark, sx * (W / 2 - 5), 0, sz * (D / 2 - 5)));
  g.add(box(W, 92, 6, f.woodDark, 0, 0, -D / 2 + 3));
  g.add(box(W - 4, 22, D - 8, 0xf8f6f1, 0, 30, 2, 0.95));
  const two = W >= 130;
  const pw = two ? (W - 22) / 2 : W - 34;
  for (const px of two ? [-(pw / 2 + 4), pw / 2 + 4] : [0]) g.add(box(pw, 12, 40, 0xffffff, px, 52, -D / 2 + 32, 1));
  const bl = D * 0.62;
  g.add(box(W + 2, 5, bl, f.fabric, 0, 51, D / 2 - bl / 2 + 1, 1));
  g.add(box(W + 2, 26, 2, f.fabric, 0, 30, D / 2 + 1, 1));
}

function desk(g: THREE.Group, W: number, D: number, f: (typeof FINISH)[Finish]): void {
  g.add(box(W, 3, D, f.wood, 0, 71, 0, 0.6));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(4, 71, 4, 0x8d929c, sx * (W / 2 - 4), 0, sz * (D / 2 - 4), 0.4));
  // 스탠드
  g.add(box(14, 2, 14, 0x3f4655, W / 2 - 18, 74, -D / 2 + 14, 0.5));
  g.add(box(2, 36, 2, 0x3f4655, W / 2 - 18, 76, -D / 2 + 14, 0.5));
  g.add(box(16, 6, 8, 0x3f4655, W / 2 - 24, 108, -D / 2 + 18, 0.5));
  // 의자(앞에 반쯤 빼 둔 모습)
  const cz = D / 2 + 16;
  g.add(box(44, 5, 44, 0x51617f, 0, 43, cz, 0.9));
  g.add(box(44, 40, 4, 0x51617f, 0, 48, cz + 22, 0.9));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(3, 43, 3, 0x8d929c, sx * 19, 0, cz + sz * 19, 0.4));
}

/** The front is on the same plane as the engine's door swing. Model a hollow carcass
 * so opening a leaf reveals actual shelves instead of a second solid face. */
function cabinet(g: THREE.Group, f: Furniture, fin: (typeof FINISH)[Finish], panels: Panel[]) {
  const W = f.width, D = f.depth, H = furnitureHeight(f);
  const fridge = f.kind === 'fridge';
  const body = fridge && !f.tone ? 0xe6ecea : f.kind === 'custom' ? fin.wood : fin.body;
  const inner = fridge ? 0xc2dce1 : fin.woodDark;
  const t = Math.min(2, H / 10, W / 10, D / 10);
  const key = cabinetKey(f);
  g.add(box(W, H, t, inner, 0, 0, (t-D)/2));
  for (const side of [-1,1]) {
    g.add(box(t, H, D-t, body, side*(W-t)/2, 0, -t/2));
    g.add(box(W-2*t, t, D-2*t, body, 0, side < 0 ? 0 : H-t, 0));
  }
  for (const level of fridge ? [.16,.32,.51,.69,.87] : [.24,.72]) {
    g.add(box(W-2*t,t*.65,D-3*t,fridge?0xf0fafc:fin.wood,0,level*H,-t/2));
  }
  if (fridge) {
    // Two translucent-looking drawers and a small row of cartons.
    for (const side of [-1,1]) {
      g.add(box(W*.41,H*.11,D*.68,0x91bfc9,side*W*.215,H*.18,0));
      g.add(box(W*.36,2,2,0xeaf9ff,side*W*.215,H*.26,D*.34));
    }
    for (const [i, color] of [0xffca78,0xe5f2e8,0x95b8ae].entries()) {
      g.add(box(W*.12,H*.13,D*.18,color,W*(i*.16-.24),H*.51+t*.65,D*.17));
    }
  }
  if (f.doorType === 'sliding') {
    for (const side of [-1, 1]) {
      const panel = new THREE.Group();
      panel.position.set(m(side*W/4), 0, m(D/2 + (side < 0 ? .6 : -1.4)));
      panel.add(box(W/2-.3,H-.5,1.6,body,0,.25,0), box(1.4,H*.18,.5,0x716b63,side*W*.17,H*.41,1));
      g.add(panel);
      if (side < 0) panels.push({ key, t:0, target:0, apply: v => { panel.position.x = m(W*(.46*v-.25)); } });
    }
    return;
  }
  leafLayout(f, DEFAULT_CRITERIA).forEach(({u0,u1,hingeU}, index) => {
    const sign = hingeU === u0 ? 1 : -1, width = u1-u0;
    const pivot = new THREE.Group();
    pivot.position.set(m(hingeU-W/2), 0, m(D/2));
    pivot.add(box(width-.5,H-.5,t,body,sign*width/2,.25,-t/2,.5));
    pivot.add(box(Math.min(2,width*.1),H*.21,t,0x48585c,sign*width*.86,H*.42,t/2,.3));
    if (fridge) {
      pivot.add(box(width-.5,1,.35,0x778789,sign*width/2,H*.32,.1));
      for (const level of [.38,.66]) pivot.add(box(width*.76,4,4,0xb6d1d7,sign*width/2,H*level,-t-2));
    }
    g.add(pivot);
    panels.push({ key, action:actionId('wardrobeDoor',f.id,index), t:0, target:0,
      apply: v => { pivot.rotation.y = -sign * v * Math.PI/2; } });
  });
}

export function furnitureModel(f: Furniture, finish: Finish, panels: Panel[] = []): THREE.Group {
  const g = new THREE.Group();
  const tone = f.tone && TONES[f.tone];
  const hex = (value: string) => parseInt(value.slice(1), 16);
  const fin = tone ? { wood: hex(tone.wood), woodDark: hex(tone.dark), body: hex(tone.wood), fabric: hex(tone.fabric) } : FINISH[finish];
  if (f.kind === 'bed') bed(g, f.width, f.depth, fin);
  else if (f.kind === 'desk') desk(g, f.width, f.depth, fin);
  else if (hasFurnitureDoors(f)) cabinet(g, f, fin, panels);
  else if (isExtra(f.kind)) {
    const base = finish === 'oak' ? undefined : TONES[finish === 'white' ? 'cream' : 'walnut'];
    for (const p of partsFor({ ...f, kind: f.kind }, base)) {
      const geo = p.radius
        ? new RoundedBoxGeometry(m(p.w), m(p.h), m(p.d), 2, m(p.radius))
        : new THREE.BoxGeometry(m(p.w), m(p.h), m(p.d));
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: p.color, roughness: .84 }));
      mesh.position.set(m(p.x + (p.w - f.width)/2), m(p.y + p.h/2), m(p.z + (p.d - f.depth)/2));
      g.add(mesh);
    }
  }
  const r = footprint(f);
  g.position.set(m(r.x + r.w / 2), 0, m(r.y + r.h / 2));
  g.rotation.y = -f.rotation * Math.PI / 180;
  g.userData = { label: `${furnitureName(f)} ${f.width}×${f.depth}cm`, id: f.id, door: hasFurnitureDoors(f) ? cabinetKey(f) : undefined };
  g.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

function disposeTree(o: THREE.Object3D): void {
  o.traverse(c => {
    const mesh = c as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = (mesh as { material?: THREE.Material | THREE.Material[] }).material;
    for (const mm of Array.isArray(mat) ? mat : mat ? [mat] : []) {
      const map = (mm as THREE.MeshStandardMaterial).map;
      map?.dispose();
      mm.dispose();
    }
  });
}

export function buildScene(room: Room): WalkScene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe8edf2);
  const W = room.width, D = room.depth;

  // 빛: 하늘빛 + 창가 햇빛 + 천장 등
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd8cbb8, 1.5));
  const win = room.windows?.[0];
  const sun = new THREE.DirectionalLight(0xfff3e0, 1.6);
  if (win) {
    const p = wallPoint(room, win.wall, win.offset + win.length / 2, -300);
    sun.position.set(m(p.x), 3.2, m(p.y));
  } else sun.position.set(m(-200), 4, m(-150));
  sun.target.position.set(m(W / 2), 0, m(D / 2));
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const ext = m(Math.max(W, D)) + 1;
  Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 0.1, far: 20 });
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  const decor = palette(room.interior);
  const lampColor = decor.lamp;
  const lamp = new THREE.PointLight(lampColor, decor.brightness * .1, 0, 2);
  lamp.position.set(m(W / 2), m(ROOM_H - 15), m(D / 2));
  scene.add(lamp);
  const lampMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.04, 32), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: lampColor, emissiveIntensity: decor.brightness / 60 }));
  lampMesh.position.set(m(W / 2), m(ROOM_H - 2), m(D / 2));
  scene.add(lampMesh);

  // 바닥·바깥 바닥·천장
  const wood = woodTexture(room.interior ? decor.floor : undefined);
  wood.repeat.set(W / 160, D / 160);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(m(W), m(D)), new THREE.MeshStandardMaterial({ map: wood, roughness: 0.75 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(m(W / 2), 0, m(D / 2));
  floor.receiveShadow = true;
  scene.add(floor);
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0xd6d2ca, roughness: 1 }));
  outside.rotation.x = -Math.PI / 2;
  outside.position.set(m(W / 2), -0.005, m(D / 2));
  scene.add(outside);
  const base = box(W+2*WALL_T, 10, D+2*WALL_T, 0xb9916c, W/2,-10.2,D/2);
  base.visible = false;
  scene.add(base);
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(m(W + 2 * WALL_T), m(D + 2 * WALL_T)), new THREE.MeshStandardMaterial({ color: 0xfbfaf7, roughness: 1 }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(m(W / 2), m(ROOM_H), m(D / 2));
  scene.add(ceiling);

  // 벽(문·창 구멍을 뚫어서)
  const wallMat = new THREE.MeshStandardMaterial({ color: decor.wall, roughness: 0.95 });
  const baseMat = new THREE.MeshStandardMaterial({ color: 0xe1dbcf, roughness: 0.8 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xfaf9f6, roughness: 0.6 });
  const blockedMat = new THREE.MeshStandardMaterial({ color: 0xd9d4cb, roughness: 0.9 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xdfeefa, transparent: true, opacity: 0.25, roughness: 0.05, transmission: 0 });
  const sky = new THREE.MeshBasicMaterial({ color: 0xd7eaf7 });
  const walls = new THREE.Group();
  const walls4: Wall[] = ['top', 'bottom', 'left', 'right'];
  for (const wall of walls4) {
    const len = wallLen(room, wall);
    const ext0 = wall === 'top' || wall === 'bottom' ? -WALL_T : 0;
    const ext1 = wall === 'top' || wall === 'bottom' ? len + WALL_T : len;
    const holes: { s0: number; s1: number; h0: number; h1: number }[] = [
      ...room.doors.filter(d => d.wall === wall).map(d => ({ s0: d.offset, s1: d.offset + d.length, h0: 0, h1: DOOR_H })),
      ...(room.windows ?? []).filter(w => w.wall === wall).map(w => ({ s0: w.offset, s1: w.offset + w.length, h0: w.sill ?? SILL, h1: WIN_TOP })),
    ].sort((a, b) => a.s0 - b.s0);
    let s = ext0;
    for (const h of holes) {
      if (h.s0 > s) walls.add(wallBox(room, wall, s, h.s0, 0, ROOM_H, -WALL_T, 0, wallMat));
      if (h.h0 > 0) walls.add(wallBox(room, wall, h.s0, h.s1, 0, h.h0, -WALL_T, 0, wallMat));
      if (h.h1 < ROOM_H) walls.add(wallBox(room, wall, h.s0, h.s1, h.h1, ROOM_H, -WALL_T, 0, wallMat));
      s = Math.max(s, h.s1);
    }
    if (s < ext1) walls.add(wallBox(room, wall, s, ext1, 0, ROOM_H, -WALL_T, 0, wallMat));
    // 걸레받이(문 자리는 비운다)
    let b = 0;
    for (const d of room.doors.filter(x => x.wall === wall).sort((p, q) => p.offset - q.offset)) {
      if (d.offset > b) walls.add(wallBox(room, wall, b, d.offset, 0, 8, 0, 1.2, baseMat));
      b = Math.max(b, d.offset + d.length);
    }
    if (b < len) walls.add(wallBox(room, wall, b, len, 0, 8, 0, 1.2, baseMat));
  }
  // 창문: 틀, 유리, 바깥 하늘
  for (const w of room.windows ?? []) {
    const { wall, offset: s0, length, sill = SILL } = w;
    const s1 = s0 + length;
    if (sill > 0) walls.add(wallBox(room, wall, s0 - 5, s1 + 5, Math.max(0, sill - 4), sill, 0, 4, frameMat));
    walls.add(wallBox(room, wall, s0 - 5, s1 + 5, WIN_TOP, WIN_TOP + 5, 0, 2, frameMat));
    walls.add(wallBox(room, wall, s0 - 5, s0, sill, WIN_TOP, 0, 2, frameMat));
    walls.add(wallBox(room, wall, s1, s1 + 5, sill, WIN_TOP, 0, 2, frameMat));
    walls.add(wallBox(room, wall, s0 + length / 2 - 2, s0 + length / 2 + 2, sill, WIN_TOP, -7, -5, frameMat));
    walls.add(wallBox(room, wall, s0, s1, sill, WIN_TOP, -6.5, -5.5, glass));
    walls.add(wallBox(room, wall, s0 - 60, s1 + 60, sill - 80, WIN_TOP + 80, -80, -79, sky));
  }
  if (room.outlets?.length) {
    const socket = new THREE.MeshStandardMaterial({ color: 0x51463c });
    for (const { wall, offset, length, height } of room.outlets) {
      walls.add(wallBox(room, wall, offset, offset + length, height - 4, height + 4, 0, 1.6, frameMat));
      const center = offset + length / 2;
      for (const x of [center - 1.2, center + 1.2]) {
        walls.add(wallBox(room, wall, x - .45, x + .45, height - .6, height + .6, 1.6, 1.8, socket));
      }
    }
  }
  // 비울 곳은 낮은 회색 덮개로 표시한다.
  for (const bw of room.blockedWalls ?? []) {
    walls.add(wallBox(room, bw.wall, bw.offset, bw.offset + bw.length, 8, 70, 0, 10, blockedMat));
  }
  // 붙박이 고정 요소
  for (const fx of room.fixtures ?? []) {
    const height = fx.height ?? 220;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(m(fx.width), m(height), m(fx.depth)),
      new THREE.MeshStandardMaterial({ color: fx.kind === 'closet' ? 0xccad8e : decor.wall, roughness: 0.8 }));
    if (fx.kind === 'closet') {
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({color:0x825a3e}));
      mesh.add(edges);
      mesh.add(new THREE.Mesh(new THREE.BoxGeometry(.012,m(height),m(fx.depth)+.004),new THREE.MeshStandardMaterial({color:0x825a3e})));
    }
    mesh.position.set(m(fx.x + fx.width / 2), m(height/2), m(fx.y + fx.depth / 2));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData = { label: fx.name };
    walls.add(mesh);
  }
  walls.traverse(o => { if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material !== sky && (o as THREE.Mesh).material !== glass) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(walls);

  // 방문: 문틀 + 경첩에서 도는 문짝
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xf6f4ef, roughness: 0.55 });
  const knobMat = new THREE.MeshStandardMaterial({ color: 0xb9b2a5, metalness: 0.6, roughness: 0.35 });
  const panels: Panel[] = [];
  for (const d of room.doors) {
    const s0 = d.offset, s1 = d.offset + d.length;
    walls.add(wallBox(room, d.wall, s0 - 6, s0, 0, DOOR_H + 6, 0, 1.5, frameMat));
    walls.add(wallBox(room, d.wall, s1, s1 + 6, 0, DOOR_H + 6, 0, 1.5, frameMat));
    walls.add(wallBox(room, d.wall, s0 - 6, s1 + 6, DOOR_H, DOOR_H + 6, 0, 1.5, frameMat));
    const hingeS = d.hinge === 'start' ? s0 : s1;
    const hp = wallPoint(room, d.wall, hingeS, -2);
    const pivot = new THREE.Group();
    pivot.position.set(m(hp.x), 0, m(hp.y));
    const leafLen = d.length - 2;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(m(leafLen), m(DOOR_H - 2), m(4)), leafMat);
    leaf.position.set(m(leafLen / 2 + 1), m((DOOR_H - 2) / 2), 0);
    leaf.castShadow = leaf.receiveShadow = true;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(m(3), 16, 12), knobMat);
    knob.position.set(m(leafLen - 6), m(100), m(4));
    const knob2 = knob.clone();
    knob2.position.z = -m(4);
    pivot.add(leaf, knob, knob2);
    pivot.userData = { wall:d.wall, door:roomKey(d.id), label:'방문' };
    walls.add(pivot);
    const { along, inward } = (() => {
      const a = wallPoint(room, d.wall, 1, 0), o = wallPoint(room, d.wall, 0, 0), i = wallPoint(room, d.wall, 0, 1);
      return { along: { x: a.x - o.x, y: a.y - o.y }, inward: { x: i.x - o.x, y: i.y - o.y } };
    })();
    const dirClosed = d.hinge === 'start' ? along : { x: -along.x, y: -along.y };
    const dirOpen = d.swing === 'in' ? inward : { x: -inward.x, y: -inward.y };
    // pivot.rotation.y = φ 이면 문짝(+x)이 (cos φ, -sin φ) 방향(엔진 x, y)을 본다.
    const closed = Math.atan2(-dirClosed.y, dirClosed.x);
    const open = Math.atan2(-dirOpen.y, dirOpen.x);
    let delta = open - closed;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta < -Math.PI) delta += 2 * Math.PI;
    // 끝까지 열면 벽에 붙도록 거의 90°. 실제 열리는 각도는 target(0~1, 판정과 같은 doorOpening)으로 정한다.
    delta *= 0.985;
    pivot.rotation.y = closed;
    panels.push({key:roomKey(d.id), action:d.swing === 'in' ? roomKey(d.id) : undefined,
      t:0, target:0, apply: v => { pivot.rotation.y = closed + delta * v; }});
  }

  // Group all trim, glass, outlets and door leaves by wall. Fixtures remain visible.
  const sides = {top:new THREE.Group(), bottom:new THREE.Group(), left:new THREE.Group(), right:new THREE.Group()};
  const skyBoards: THREE.Object3D[] = [];
  for (const obj of [...walls.children]) {
    const wall = obj.userData.wall as Wall | undefined;
    if (wall) sides[wall].add(obj);
    if ((obj as THREE.Mesh).material === sky) skyBoards.push(obj);
  }
  walls.add(...Object.values(sides));
  const furniture = new THREE.Group();
  scene.add(furniture);
  const narrow = new THREE.Group();
  scene.add(narrow);
  const roomPanels = [...panels];
  // Keep just the two layouts for the active finish. Comparing does not recreate meshes.
  const cache = new Map<Layout, {group:THREE.Group; leaves:Panel[]}>();
  let lastFinish: Finish | undefined;
  function clearCache() {
    furniture.clear();
    for (const entry of cache.values()) disposeTree(entry.group);
    cache.clear();
  }

  return {
    scene, furniture, panels,
    setCutaway(camera) {
      outside.visible = lampMesh.visible = ceiling.visible = !camera;
      base.visible = !!camera;
      for (const obj of skyBoards) obj.visible = !camera;
      sides.top.visible = !camera || camera.z >= 0;
      sides.bottom.visible = !camera || camera.z <= m(D);
      sides.left.visible = !camera || camera.x >= 0;
      sides.right.visible = !camera || camera.x <= m(W);
    },
    pick(ray) {
      // Raycaster normally still hits objects whose parents were hidden for the cutaway.
      const meshes: THREE.Object3D[] = [];
      for (const root of [walls, furniture]) root.traverseVisible(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
      const hit = ray.intersectObjects(meshes, false)[0];
      if (!hit) return null;
      let o: THREE.Object3D | null = hit.object;
      while (o && !o.userData.label) o = o.parent;
      if (!o) return null;
      const { label, id, door } = o.userData;
      return { label, id, door, distance:hit.distance };
    },
    setLayout(layout, finish) {
      const previous = opened(panels);
      if (lastFinish !== finish) clearCache();
      lastFinish = finish;
      let entry = cache.get(layout);
      if (!entry) {
        entry = {group:new THREE.Group(), leaves:[]};
        for (const f of layout.furniture) entry.group.add(furnitureModel(f, finish, entry.leaves));
        cache.set(layout,entry);
      }
      furniture.clear();
      furniture.add(entry.group);
      panels.splice(0, panels.length, ...roomPanels, ...entry.leaves);
      // Same open/closed intent, with the clearance recomputed for this placement.
      for (const p of panels) p.target = 0;
      for (const key of previous) togglePanels(room, layout, panels, key);
      animatePanels(panels, 0, true);
    },
    setNarrow(spots) {
      for (const c of [...narrow.children]) { narrow.remove(c); disposeTree(c); }
      const mat = new THREE.MeshBasicMaterial({ color: 0xffc928 });
      for (const n of spots) {
        const dx = n.to.x - n.from.x, dy = n.to.y - n.from.y;
        const len = Math.hypot(dx, dy);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(m(len), m(0.6), m(5)), mat.clone());
        strip.position.set(m((n.from.x + n.to.x) / 2), m(0.5), m((n.from.y + n.to.y) / 2));
        strip.rotation.y = -Math.atan2(dy, dx);
        narrow.add(strip);
        for (const p of [n.from, n.to]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(m(1.4), m(1.4), m(90), 10), mat.clone());
          post.position.set(m(p.x), m(45), m(p.y));
          narrow.add(post);
        }
        const label = textSprite(`좁은 곳 ${n.width}cm`);
        label.position.set(m((n.from.x + n.to.x) / 2), m(105), m((n.from.y + n.to.y) / 2));
        narrow.add(label);
      }
      mat.dispose();
    },
    tick(dt, reduce) {
      animatePanels(panels, dt, reduce);
    },
    dispose() {
      clearCache();
      sun.shadow.dispose();
      disposeTree(scene);
      wood.dispose();
    },
  };
}
