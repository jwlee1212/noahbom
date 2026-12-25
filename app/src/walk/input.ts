import type { Tour } from './navigation';
import type { Point } from '@noahbom/engine';

interface Controls {
  paused(): boolean;
  sensitivity(): number;
  tap(x: number, y: number): void;
  interact(): void;
  compare(): void;
  reset(): void;
  onLock(locked: boolean): void;
}

/** Coordinates are CSS pixels until a tap is projected into the 3D scene. */
export function bindInput(canvas: HTMLCanvasElement, tour: Tour, controls: Controls) {
  const keys = new Set<string>();
  const pointers = new Map<number,Point>();
  const abort = new AbortController();
  const opts = {signal:abort.signal};
  const locked = () => document.pointerLockElement === canvas;
  const clear = () => { keys.clear(); pointers.clear(); };
  const delta = (a: string, b: string) => Number(keys.has(a))-Number(keys.has(b));
  const movement = ['KeyW','KeyA','KeyS','KeyD','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','ShiftLeft','ShiftRight'];
  window.addEventListener('keydown', e => {
    if (controls.paused() || e.ctrlKey || e.metaKey || e.altKey ||
      (e.target instanceof HTMLElement && e.target.matches('input,select,textarea,[contenteditable]'))) return;
    if (movement.includes(e.code)) {
      if (e.code.startsWith('Arrow')) e.preventDefault();
      keys.add(e.code);
    }
    if (e.repeat) return;
    if (e.code === 'KeyE') controls.interact();
    if (e.code === 'KeyC') controls.compare();
    if (e.code === 'KeyR') controls.reset();
    if (tour.mode === 'overview') {
      if (e.code === 'Equal') tour.zoom(1.15);
      if (e.code === 'Minus') tour.zoom(1/1.15);
    }
  },opts);
  window.addEventListener('keyup', e => keys.delete(e.code),opts);
  window.addEventListener('blur',clear,opts);
  document.addEventListener('pointerlockchange', () => { clear(); controls.onLock(locked()); },opts);
  document.addEventListener('mousemove', e => {
    if (!locked() || controls.paused()) return;
    const k = .0028 * controls.sensitivity();
    tour.look(-e.movementX*k,-e.movementY*k);
  },opts);

  let travel = 0;
  const span = () => {
    const [a,b] = pointers.values();
    return a && b ? Math.hypot(a.x-b.x,a.y-b.y) : 0;
  };
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || controls.paused()) return;
    if (locked()) { controls.interact(); return; }
    if (pointers.size >= 2) return;
    canvas.setPointerCapture(e.pointerId);
    travel = pointers.size ? Infinity : 0;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  },opts);
  canvas.addEventListener('pointermove', e => {
    const previous = pointers.get(e.pointerId);
    if (!previous || controls.paused()) return;
    const dx = e.clientX-previous.x, dy = e.clientY-previous.y;
    const before = span();
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    travel += Math.hypot(dx,dy);
    if (pointers.size === 2) {
      if (tour.mode === 'overview' && before > 4) tour.zoom(span()/before);
      return;
    }
    const sensitivity = controls.sensitivity() * (e.pointerType === 'touch' ? .0075 : .005);
    const k = tour.mode === 'overview' ? sensitivity : -sensitivity;
    tour.look(dx*k,dy*k);
  },opts);
  canvas.addEventListener('pointerup', e => {
    if (!pointers.delete(e.pointerId) || controls.paused() || travel >= 6) return;
    const rect = canvas.getBoundingClientRect();
    controls.tap(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height);
  },opts);
  canvas.addEventListener('lostpointercapture', e => pointers.delete(e.pointerId),opts);
  canvas.addEventListener('pointercancel', e => pointers.delete(e.pointerId),opts);
  canvas.addEventListener('wheel', e => {
    if (controls.paused() || tour.mode !== 'overview') return;
    e.preventDefault();
    tour.zoom(Math.exp(-e.deltaY * (e.deltaMode === 1 ? .04 : .0014)));
  },{...opts,passive:false});

  return {
    update(dt: number, joy: Point, speed: Parameters<Tour['move']>[3]) {
      if (controls.paused()) { clear(); return 0; }
      const step = dt*2.3*controls.sensitivity();
      tour.look(step*delta('ArrowLeft','ArrowRight'),step*delta('ArrowUp','ArrowDown'));
      return tour.move(delta('KeyW','KeyS')-joy.y,delta('KeyD','KeyA')+joy.x,dt,speed,
        keys.has('ShiftLeft') || keys.has('ShiftRight'));
    },
    async lock() {
      try { await canvas.requestPointerLock(); }
      catch { controls.onLock(false); return false; }
      return true;
    },
    dispose() {
      abort.abort();
      if (locked()) document.exitPointerLock();
    },
  };
}
