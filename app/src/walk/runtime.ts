import * as THREE from 'three';
import { wallPoint, type Furniture, type Layout, type Point, type Room } from '@noahbom/engine';
import { getPrefs, reducedMotion } from '../lib/prefs';
import { track } from '../lib/events';
import { opened, roomKey, togglePanels } from './doors';
import { createPerson } from './person';
import { bindInput } from './input';
import { RAD, seatKinds, Tour, type View } from './navigation';
import { buildScene, type Finish, type WalkScene } from './scene';

export type Focus = NonNullable<ReturnType<WalkScene['pick']>>;
interface Controls {
  paused: boolean;
  eye: number;
  joy: Point;
  say(text: string): void;
  compare(): void;
  onLock(value: boolean): void;
  onFocus(target: Focus | null): void;
  onOpen(value: Set<string>): void;
  onView(mode: View, seat: Furniture | null): void;
}

export function mountWalk(host: HTMLDivElement, marker: SVGGElement, title: string, room: Room,
  initial: Layout, controls: Controls) {
  const canvas = document.createElement('canvas');
  canvas.className = 'walk-canvas';
  canvas.setAttribute('aria-label', title + ' 3D 화면. 상하좌우로 끌어 둘러보세요.');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias:true, powerPreference:'high-performance' });
  host.appendChild(canvas);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = buildScene(room);
  let layout = initial;
  const tour = new Tour(room,layout);
  const person = createPerson();
  const goal = new THREE.Mesh(new THREE.RingGeometry(.09,.13,40),
    new THREE.MeshBasicMaterial({color:0x237868,depthWrite:false}));
  goal.rotation.x = -Math.PI/2;
  person.root.visible = goal.visible = false;
  scene.scene.add(person.root,goal);
  const floorPlane = new THREE.Plane(new THREE.Vector3(0,1,0),0);
  const camera = new THREE.PerspectiveCamera(getPrefs().fov,1,.035,150);
  let dirty = true;
  const resize = () => {
    dirty = true;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w,h,false);
    camera.aspect = w/h;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  function pick(x = 0, y = 0) {
    ray.setFromCamera(pointer.set(x,y),camera);
    return scene.pick(ray);
  }
  const doors = room.doors.map((d,i) => ({
    door:roomKey(d.id), label:room.doors.length > 1 ? '방문 '+(i+1) : '방문',
    ...wallPoint(room,d.wall,d.offset+d.length/2,0),
  }));
  function centerTarget() {
    if (tour.mode === 'overview') return null;
    const hit = pick();
    if (hit?.door || (hit?.id && seatFor(hit))) return hit;
    if (tour.mode === 'walk') {
      let best: Focus | undefined;
      for (const door of doors) {
        const distance = Math.hypot(tour.pose.x-door.x,tour.pose.y-door.y)/100;
        if (distance < (best?.distance ?? 1.4)) best = {...door,distance};
      }
      if (best && (!hit || hit.distance > best.distance)) return best;
    }
    return hit;
  }
  function seatFor(hit: Focus) {
    return layout.furniture.find(f => f.id === hit.id && seatKinds.has(f.kind));
  }
  let lastFocus: Focus | null = null;
  function focus(hit: Focus | null) {
    if (hit?.label !== lastFocus?.label || hit?.id !== lastFocus?.id || hit?.door !== lastFocus?.door ||
      hit?.distance.toFixed(1) !== lastFocus?.distance.toFixed(1)) {
      lastFocus = hit;
      controls.onFocus(hit);
    }
  }
  function changed(message = '', animate = true) {
    dirty = true;
    controls.joy = {x:0,y:0};
    controls.onView(tour.mode,tour.mode === 'seat' ? tour.seatItem : null);
    focus(null);
    if (message) controls.say(message);
    // A short dissolve avoids flying the camera through walls and furniture.
    if (animate && !reducedMotion()) canvas.animate?.([{opacity:.4},{opacity:1}],{duration:220,easing:'ease-out'});
  }
  function toggle(key: string) {
    dirty = true;
    const result = togglePanels(room,layout,scene.panels,key);
    const open = opened(scene.panels);
    controls.onOpen(open);
    const moved = tour.doorsChanged(scene.panels);
    if (moved) changed(moved,false);
    else if (result.message) controls.say(result.message);
    track('walk_door',{open:open.has(key),angle:result.angle});
  }
  function sit(f: Furniture) {
    const message = tour.sit(f);
    changed(message,!message);
  }
  function interact(hit: Focus | null) {
    if (!hit) return;
    if (hit.door) return toggle(hit.door);
    const seat = seatFor(hit);
    if (seat) return sit(seat);
    controls.say(hit.label);
  }
  const reset = () => { tour.reset(); changed(); };
  const input = bindInput(canvas,tour,{
    paused: () => controls.paused,
    sensitivity: () => getPrefs().lookSensitivity/100,
    compare: () => controls.compare(),
    onLock: controls.onLock,
    tap: (x,y) => {
      const hit = pick(x,y);
      if (hit || tour.mode !== 'overview') return interact(hit);
      const point = ray.ray.intersectPlane(floorPlane,new THREE.Vector3());
      if (!point || point.x<0 || point.z<0 || point.x>room.width/100 || point.z>room.depth/100) return;
      dirty = true;
      const message = tour.goTo({x:point.x*100,y:point.z*100});
      if (message) controls.say(message);
    },
    interact: () => interact(centerTarget()),
    reset,
  });

  let walked = 0, frame = 0, raf = 0;
  const openedAt = performance.now();
  let last = openedAt, settleUntil = 0;
  let previousHeight = 0, previousEye = 0, previousFov = 0, previousZoom = 0;
  let previousYaw = 0, previousPitch = 0, wasPaused = true;
  // Only draw while the scene changes. Leave a moment at the end of each step
  // for the limbs to settle, then let the GPU rest until the next input.
  const restore = () => { dirty = true; };
  canvas.addEventListener('webglcontextrestored',restore);
  const loop = (now: number) => {
    const dt = Math.min(.05,Math.max(0,(now-last)/1000));
    last = now;
    const prefs = getPrefs();
    const distance = input.update(dt,controls.joy,prefs.walkSpeed);
    walked += distance;
    if (distance) settleUntil = now + 350;
    const {yaw,pitch} = tour.angles;
    const needsFrame = dirty || now <= settleUntil || wasPaused !== controls.paused ||
      yaw !== previousYaw || pitch !== previousPitch || tour.orbit.zoom !== previousZoom ||
      prefs.personHeight !== previousHeight || controls.eye !== previousEye ||
      prefs.fov !== previousFov || scene.panels.some(p => p.target !== p.t);
    raf = requestAnimationFrame(loop);
    if (!needsFrame) return;
    dirty = false;
    previousHeight = prefs.personHeight;
    previousEye = controls.eye;
    previousFov = prefs.fov;
    previousZoom = tour.orbit.zoom;
    previousYaw = yaw;
    previousPitch = pitch;
    wasPaused = controls.paused;
    const reduce = reducedMotion();
    const showPerson = tour.mode === 'overview' && tour.canStand;
    if (showPerson) person.update(tour.standing,prefs.personHeight,distance,dt,reduce);
    person.root.visible = showPerson;
    const destination = tour.destination;
    goal.visible = showPerson && !!destination;
    if (destination) goal.position.set(destination.x/100,.01,destination.y/100);
    tour.placeCamera(camera,controls.eye,prefs.fov);
    scene.setCutaway(tour.mode === 'overview' ? camera.position : null);
    scene.tick(dt,reduce);
    renderer.render(scene.scene,camera);
    if (++frame % 4 === 1 || !distance) {
      const p = tour.pose;
      marker.setAttribute('transform', 'translate('+p.x+' '+p.y+') rotate('+(-90-p.yaw/RAD)+')');
      if (!controls.paused) focus(centerTarget());
    }
  };
  raf = requestAnimationFrame(loop);
  changed('',false);

  return {
    setLayout(next: Layout, finish: Finish) {
      dirty = true;
      scene.setLayout(next,finish);
      controls.onOpen(opened(scene.panels));
      if (layout !== next) {
        layout = next;
        changed(tour.compare(next,scene.panels),false);
      }
    },
    setNarrow(spots: Parameters<WalkScene['setNarrow']>[0]) { dirty = true; scene.setNarrow(spots); },
    walk() { changed(tour.walk()); },
    overview() { changed(tour.overview()); },
    sit, toggle, reset,
    turn(degrees:number) { tour.look(0,degrees*RAD); },
    zoom(factor:number) { tour.zoom(factor); },
    teleport(p: Point) {
      if (!tour.teleport(p)) return controls.say('평면도에서 가구가 없는 자리를 눌러 주세요.');
      changed();
      track('walk_teleport');
    },
    async lock() {
      if (!await input.lock()) controls.say('마우스를 누른 채 끌어서 둘러보세요.');
    },
    dispose() {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('webglcontextrestored',restore);
      observer.disconnect();
      input.dispose();
      track('walk_close',{seconds:Math.round((performance.now()-openedAt)/1000),walkedCm:Math.round(walked)});
      scene.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
