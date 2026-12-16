import { SlidersHorizontal, X, ArrowLeft } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  DEFAULT_CRITERIA, analyzePassage, doorOpening, footprint, pointRectDistance, wallPoint,
  type Layout, type NarrowSpot, type Point, type Rect, type Room,
} from '@noahbom/engine';
import { ApiError, errorText } from '../lib/api';
import { track } from '../lib/events';
import { reducedMotion, usePrefs } from '../lib/prefs';
import { isLocalId, localRooms, remoteRooms } from '../lib/rooms';
import { Link } from '../lib/router';
import { shares } from '../lib/shares';
import { svgPoint } from '../geom';
import { TONES } from '../furnitureDesign';
import { buildScene, m, type Finish } from '../walk/scene';
import { NotFound } from './NotFound';

export type WalkSource = { kind: 'room'; id: string } | { kind: 'share'; token: string };

interface WalkData {
  title: string;
  room: Room;
  original: Layout;
  working: Layout;
  originalLabel: string;
  workingLabel: string;
  back: string;
  backLabel: string;
}

const RADIUS = 20; // 사람 반지름(cm)

function narrowSpots(room: Room, layout: Layout): NarrowSpot[] {
  if (!layout.furniture.length) return [];
  const p = analyzePassage(room, layout, DEFAULT_CRITERIA, { detail: true });
  return p.perFurniture
    .filter(x => x.status !== 'ok' && x.narrow)
    .map(x => x.narrow!)
    .filter((n, i, arr) => arr.findIndex(o => Math.hypot(o.at.x - n.at.x, o.at.y - n.at.y) < 15) === i);
}

export function Walk({ source }: { source: WalkSource }) {
  const [data, setData] = useState<WalkData | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const sourceKey = source.kind === 'share' ? `s:${source.token}` : `r:${source.id}`;

  useEffect(() => {
    let alive = true;
    const fail = (e: unknown) => { if (alive) setError(e instanceof ApiError ? e : new ApiError(500, 'ERROR', errorText(e))); };
    if (source.kind === 'share') {
      shares.open(source.token).then(s => {
        if (!alive) return;
        const sn = s.snapshot;
        const empty = sn.original.furniture.length === 0;
        setData({
          title: s.title, room: sn.room, original: sn.original, working: sn.working,
          originalLabel: empty ? '빈방' : '원래 방', workingLabel: sn.label,
          back: `/s/${source.token}`, backLabel: '공유 화면으로',
        });
      }, fail);
    } else {
      const store = isLocalId(source.id) ? localRooms : remoteRooms;
      store.get(source.id).then(r => {
        if (!alive) return;
        const d = r.data;
        const original = d.phase === 'edit' && d.session ? d.session.original : { furniture: [] };
        const working = d.phase === 'edit' && d.session ? d.session.working : d.phase === 'furniture' && d.setup ? d.setup.working : { furniture: [] };
        setData({
          title: r.name, room: d.room, original, working,
          originalLabel: original.furniture.length ? '원래 방' : '빈방', workingLabel: d.phase === 'edit' ? '바꿔본 방' : '지금 놓은 방',
          back: `/rooms/${source.id}`, backLabel: '편집으로',
        });
      }, fail);
    }
    return () => { alive = false; };
  }, [sourceKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) {
    if (error.status === 404 || error.status === 400 || error.status === 403) return <NotFound message={source.kind === 'share' ? '열 수 없는 링크예요' : '방을 찾을 수 없어요'} />;
    return (
      <main className="page narrow center">
        <h1>방을 불러오지 못했어요</h1>
        <p className="muted">{error.message}</p>
        <button className="btn primary" type="button" onClick={() => location.reload()}>다시 시도</button>
      </main>
    );
  }
  if (!data) return <main className="splash" aria-busy="true"><p className="brand">놓아봄</p></main>;
  return <WalkView data={data} source={source.kind} />;
}

interface Engine {
  setLayout: (l: Layout, finish: Finish) => void;
  setNarrow: (n: NarrowSpot[]) => void;
  toggleDoor: (i: number) => void;
  setFov: (fov: number) => void;
  teleport: (p: Point) => boolean;
  lock: () => void;
}

function WalkView({ data, source }: { data: WalkData; source: 'room' | 'share' }) {
  const prefs = usePrefs();
  const { room } = data;
  const hasOriginal = data.original.furniture.length > 0 || data.working.furniture.length > 0;
  const hostRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<SVGGElement>(null);
  const mapRef = useRef<SVGSVGElement>(null);
  const engine = useRef<Engine | null>(null);
  const [which, setWhich] = useState<'working' | 'original'>('working');
  const [showNarrow, setShowNarrow] = useState(true);
  const [finish, setFinish] = useState<Finish>('oak');
  const [controls, setControls] = useState(false);
  const [eye, setEye] = useState(160);
  const [locked, setLocked] = useState(false);
  const [started, setStarted] = useState(false);
  const [looking, setLooking] = useState<{ label: string; id: string | null } | null>(null);
  const [nearDoor, setNearDoor] = useState<number | null>(null);
  const [glError, setGlError] = useState(false);
  const touch = useMemo(() => window.matchMedia?.('(pointer: coarse)').matches ?? false, []);

  const layout = which === 'working' ? data.working : data.original;
  const obstacles = useMemo<Rect[]>(() => [
    ...layout.furniture.map(footprint),
    ...(room.fixtures ?? []).map(fx => ({ x: fx.x, y: fx.y, w: fx.width, h: fx.depth })),
  ], [layout, room]);
  const narrow = useMemo(() => narrowSpots(room, layout), [room, layout]);

  const [note, setNote] = useState<{ text: string; n: number } | null>(null);
  const say = (text: string) => setNote(x => ({ text, n: (x?.n ?? 0) + 1 }));
  useEffect(() => {
    if (!note) return;
    const h = setTimeout(() => setNote(null), 3200);
    return () => clearTimeout(h);
  }, [note]);
  const live = useRef({ obstacles, eye, walkSpeed: prefs.walkSpeed, joy: { x: 0, y: 0 }, layout, say });
  live.current.obstacles = obstacles;
  live.current.layout = layout;
  live.current.say = say;
  live.current.eye = eye;
  live.current.walkSpeed = prefs.walkSpeed;

  // 장면은 한 번만 만든다.
  useEffect(() => {
    // 마운트마다 새 캔버스를 만든다(한 번 잃은 WebGL 문맥은 같은 캔버스에서 다시 얻을 수 없다).
    const host = hostRef.current!;
    const canvas = document.createElement('canvas');
    canvas.className = 'walk-canvas';
    canvas.setAttribute('aria-label', `${data.title} 안을 눈높이에서 둘러보는 3D 화면`);
    host.appendChild(canvas);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    } catch (e) {
      console.warn('WebGL을 열지 못했어요', e);
      canvas.remove();
      setGlError(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.NeutralToneMapping;
    const walk = buildScene(room);
    const camera = new THREE.PerspectiveCamera(prefs.fov, 1, 0.05, 60);
    camera.rotation.order = 'YXZ';

    const W = room.width, D = room.depth;
    const blocked = (x: number, y: number) => x < RADIUS || y < RADIUS || x > W - RADIUS || y > D - RADIUS
      || live.current.obstacles.some(r => pointRectDistance({ x, y }, r) < RADIUS);
    const freeSpot = (p: Point): Point => {
      if (!blocked(p.x, p.y)) return p;
      for (let r = 10; r < Math.max(W, D); r += 10) {
        for (let a = 0; a < 360; a += 15) {
          const q = { x: p.x + Math.cos(a * Math.PI / 180) * r, y: p.y + Math.sin(a * Math.PI / 180) * r };
          if (!blocked(q.x, q.y)) return q;
        }
      }
      return { x: W / 2, y: D / 2 };
    };

    // 첫 방문 안쪽에서 방 가운데를 보며 시작
    const door = room.doors[0];
    const entrance: Point = door ? wallPoint(room, door.wall, door.offset + door.length / 2, 55) : { x: W / 2, y: D - 60 };
    let pos: Point = freeSpot(entrance);
    let yaw = Math.atan2(-(W / 2 - pos.x), -(D / 2 - pos.y));
    let pitch = -0.08;
    let walked = 0;
    const openedAt = performance.now();
    const keys = new Set<string>();

    // 설정의 시야각은 가로 화면의 세로 시야각. 세로 화면에서는 가로 시야가 그만큼 나오도록 넓힌다.
    let fovSetting = prefs.fov;
    const applyFov = () => {
      const a = camera.aspect;
      camera.fov = a >= 1 ? fovSetting : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fovSetting) / 2) / a));
      camera.updateProjectionMatrix();
    };
    const resize = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      applyFov();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    const isField = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA');
    const nearestDoor = (): number | null => {
      let best: number | null = null, bd = 160;
      walk.doors.forEach((r, i) => {
        const d = Math.hypot(r.center.x - pos.x, r.center.y - pos.y);
        if (d < bd) { bd = d; best = i; }
      });
      return best;
    };
    const toggleDoor = (i: number) => {
      const r = walk.doors[i];
      if (!r) return;
      if (r.target) { r.target = 0; track('walk_door', { open: false }); return; }
      // 평면의 문 누르기와 같은 함수로 열리는 각도를 정한다(기획서 4-4).
      if (r.door.swing === 'in') {
        const o = doorOpening(room, live.current.layout, `roomDoor:${r.door.id}`, {}, DEFAULT_CRITERIA);
        r.target = Math.max(0.02, o.angle / 90);
        if (o.angle < 90) live.current.say(o.message);
        track('walk_door', { open: true, angle: o.angle });
      } else {
        r.target = 1;
        track('walk_door', { open: true, angle: 90 });
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isField(e.target)) return;
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.code === 'KeyE') { const n = nearestDoor(); if (n !== null) toggleDoor(n); return; }
      keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
    const onBlur = () => keys.clear();

    // 마우스: 포인터 잠금이면 movementX/Y, 아니면 끌어서 둘러보기
    let drag: { id: number; x: number; y: number; moved: number } | null = null;
    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return;
      yaw -= e.movementX * 0.0022;
      pitch = Math.max(-1.3, Math.min(1.3, pitch - e.movementY * 0.0022));
    };
    const onPointerDown = (e: PointerEvent) => {
      if (document.pointerLockElement === canvas) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
      canvas.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
      const k = e.pointerType === 'touch' ? 0.006 : 0.004;
      yaw += dx * k;
      pitch = Math.max(-1.3, Math.min(1.3, pitch + dy * k));
    };
    const lock = () => {
      if (touch) return;
      try {
        const r = canvas.requestPointerLock() as unknown;
        if (r instanceof Promise) r.catch(() => undefined);
      } catch { /* 잠금을 못 하면 끌어서 둘러보기 */ }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const click = drag.moved < 5;
      drag = null;
      if (click && e.pointerType === 'mouse') lock();
    };
    const onLockChange = () => setLocked(document.pointerLockElement === canvas);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('pointerlockchange', onLockChange);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);

    const raycaster = new THREE.Raycaster();
    const center = new THREE.Vector2(0, 0);
    let lastLook: string | null = null;
    let lastDoor: number | null = null;
    let frame = 0;
    let last = performance.now();
    let raf = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const L = live.current;
      const turn = (keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0);
      yaw += turn * 1.8 * dt;
      const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - L.joy.y;
      const str = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0) + L.joy.x;
      const len = Math.hypot(fwd, str);
      if (len > 0.02) {
        const speed = (L.walkSpeed === 'slow' ? 80 : 130) * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1.6 : 1);
        const k = speed * dt / Math.max(1, len);
        const fx = -Math.sin(yaw), fy = -Math.cos(yaw);
        const rx = Math.cos(yaw), ry = -Math.sin(yaw);
        const dx = (fx * fwd + rx * str) * k, dy = (fy * fwd + ry * str) * k;
        const bx = pos.x, by = pos.y;
        if (!blocked(pos.x + dx, pos.y)) pos = { x: pos.x + dx, y: pos.y };
        if (!blocked(pos.x, pos.y + dy)) pos = { x: pos.x, y: pos.y + dy };
        walked += Math.hypot(pos.x - bx, pos.y - by);
      }
      camera.position.set(m(pos.x), m(L.eye), m(pos.y));
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      walk.tick(dt, reducedMotion());
      renderer.render(walk.scene, camera);

      const mk = markerRef.current;
      if (mk) mk.setAttribute('transform', `translate(${pos.x.toFixed(1)} ${pos.y.toFixed(1)}) rotate(${(Math.atan2(-Math.cos(yaw), -Math.sin(yaw)) * 180 / Math.PI).toFixed(1)})`);

      if (++frame % 6 === 0) {
        raycaster.setFromCamera(center, camera);
        const hit = raycaster.intersectObjects(walk.furniture.children, true)[0];
        let label: string | null = null, lookId: string | null = null;
        if (hit && hit.distance < 6) {
          let o: THREE.Object3D | null = hit.object;
          while (o && !o.userData.label) o = o.parent;
          if (o) { label = `${o.userData.label as string} · ${hit.distance.toFixed(1)}m 앞`; lookId = (o.userData.id as string | undefined) ?? null; }
        }
        if (label !== lastLook) { lastLook = label; setLooking(label ? { label, id: lookId } : null); }
        const nd = nearestDoor();
        if (nd !== lastDoor) { lastDoor = nd; setNearDoor(nd); }
      }
    };
    raf = requestAnimationFrame(loop);

    engine.current = {
      setLayout: (l, f) => {
        walk.setLayout(l, f);
        // 바뀐 방에서 서 있던 자리가 막히면 입구로 옮기고 알린다(기획서 10-3).
        if (blocked(pos.x, pos.y)) { pos = freeSpot(entrance); live.current.say('서 있던 자리에 가구가 있어 입구로 옮겼어요'); }
        // 이미 연 방문은 바뀐 방 기준으로 다시 연다.
        for (const r of walk.doors) {
          if (!r.target || r.door.swing !== 'in') continue;
          r.target = Math.max(0.02, doorOpening(room, l, `roomDoor:${r.door.id}`, {}, DEFAULT_CRITERIA).angle / 90);
        }
      },
      setNarrow: n => walk.setNarrow(n),
      toggleDoor,
      setFov: fov => { fovSetting = fov; applyFov(); },
      teleport: p => { if (blocked(p.x, p.y)) return false; pos = p; return true; },
      lock,
    };
    track('walk_open', { source });

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('pointerlockchange', onLockChange);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      track('walk_close', { seconds: Math.round((performance.now() - openedAt) / 1000), walkedCm: Math.round(walked) });
      engine.current = null;
      walk.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
  }, [room]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { engine.current?.setLayout(layout, finish); }, [layout, finish]);
  useEffect(() => { engine.current?.setNarrow(showNarrow ? narrow : []); }, [narrow, showNarrow]);
  useEffect(() => { engine.current?.setFov(prefs.fov); }, [prefs.fov]);

  if (glError) {
    return (
      <main className="page narrow center">
        <h1>이 기기에서는 들어가 보기를 열 수 없어요</h1>
        <p className="muted">브라우저가 3D 그리기(WebGL)를 지원하지 않아요. 평면도로 확인해 주세요.</p>
        <Link className="btn primary" to={data.back}><ArrowLeft size={17}/>{data.backLabel}</Link>
      </main>
    );
  }

  const W = room.width, D = room.depth;
  const start = () => { setStarted(true); engine.current?.lock(); };

  return (
    <div className="walk">
      <div ref={hostRef} className="walk-host" />
      <div className="walk-top" data-controls={controls}>
        <Link className="btn small" to={data.back}><ArrowLeft size={17}/>{data.backLabel}</Link>
        <b className="walk-title">{data.title}</b>
        {hasOriginal && data.original !== data.working && (
          <div className="seg small" role="group" aria-label="어느 방">
            <button type="button" aria-pressed={which === 'original'} onClick={() => { setWhich('original'); track('walk_toggle', { to: 'original' }); }}>{data.originalLabel}</button>
            <button type="button" aria-pressed={which === 'working'} onClick={() => { setWhich('working'); track('walk_toggle', { to: 'working' }); }}>{data.workingLabel}</button>
          </div>
        )}
        <button className="btn icon phone" aria-label="체험 설정" aria-expanded={controls} onClick={() => setControls(!controls)}>
          {controls ? <X size={18}/> : <SlidersHorizontal size={18}/>}
        </button>
        <label className="check small"><input type="checkbox" checked={showNarrow} onChange={e => setShowNarrow(e.target.checked)} />좁은 곳{narrow.length ? ` ${narrow.length}` : ''}</label>
        <label className="mini-select">눈높이
          <select value={eye} onChange={e => setEye(Number(e.target.value))}>
            {[140, 150, 160, 170, 180].map(v => <option key={v} value={v}>{v}cm</option>)}
          </select>
        </label>
        <label className="mini-select">기본 가구 색
          <select value={finish} onChange={e => setFinish(e.target.value as Finish)}>
            <option value="oak">밝은 나무</option>
            <option value="white">흰색</option>
            <option value="walnut">어두운 나무</option>
          </select>
        </label>
      </div>

      {!started && (
        <div className="walk-start" role="dialog" aria-label="둘러보기 안내">
          <div className="walk-start-card">
            <h2>{data.workingLabel}에 들어가 볼까요?</h2>
            {touch ? (
              <ul className="keys-help">
                <li>왼쪽 아래 동그라미를 밀면 걸어요</li>
                <li>화면을 끌면 고개를 돌려요</li>
                <li>문 가까이 가면 ‘문 열기’ 단추가 나와요</li>
              </ul>
            ) : (
              <ul className="keys-help">
                <li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 걷기 · <kbd>←</kbd><kbd>→</kbd> 돌기 · <kbd>Shift</kbd> 빠르게</li>
                <li>마우스로 둘러보기 · <kbd>E</kbd> 문 열고 닫기 · <kbd>Esc</kbd> 마우스 풀기</li>
                <li>오른쪽 아래 평면도를 누르면 그 자리로 가요</li>
              </ul>
            )}
            <p className="help">가구는 단순한 모양과 고른 색으로 그려요. 크기와 거리는 입력한 치수 그대로예요.</p>
            <button className="btn primary big" type="button" onClick={start}>들어가기</button>
          </div>
        </div>
      )}
      {started && !locked && !touch && <p className="walk-hint">화면을 누르면 마우스로 둘러봐요 · 끌어서 돌려 볼 수도 있어요</p>}
      {locked && <div className="walk-cross" aria-hidden />}
      {looking && started && (
        <div className="walk-look" role="status">
          {looking.label}
          {looking.id && source === 'room' && (
            <Link className="link" to={`${data.back}?select=${encodeURIComponent(looking.id)}`} onClick={() => track('walk_to_plan')}> · 평면에서 보기</Link>
          )}
        </div>
      )}
      {note && <div className="toast" key={note.n} role="status">{note.text}</div>}
      {nearDoor !== null && started && (
        <button className="btn walk-door" type="button" onClick={() => engine.current?.toggleDoor(nearDoor)}>{touch ? '문 열기·닫기' : 'E · 문 열기·닫기'}</button>
      )}

      <svg ref={mapRef} className="walk-map" viewBox={`${-16} ${-16} ${W + 32} ${D + 32}`} role="img" aria-label="평면도. 누르면 그 자리로 가요"
        onClick={e => {
          if (!mapRef.current) return;
          const p = svgPoint(mapRef.current, e.clientX, e.clientY);
          if (engine.current?.teleport(p)) track('walk_teleport');
        }}>
        <rect x={-8} y={-8} width={W + 16} height={D + 16} rx={4} className="map-wall" />
        <rect x={0} y={0} width={W} height={D} className="map-floor" />
        {room.doors.map(d => {
          const a = wallPoint(room, d.wall, d.offset, -8), b = wallPoint(room, d.wall, d.offset + d.length, 0);
          return <rect key={d.id} x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(a.x - b.x) || 8} height={Math.abs(a.y - b.y) || 8} className="map-door" />;
        })}
        {(room.windows ?? []).map((w, i) => {
          const a = wallPoint(room, w.wall, w.offset, -4), b = wallPoint(room, w.wall, w.offset + w.length, -4);
          return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="map-window" />;
        })}
        {room.outlets?.map((o, i) => {
          const p = wallPoint(room, o.wall, o.offset + o.length / 2, -4);
          return <circle key={i} cx={p.x} cy={p.y} r={8} fill="#ffdf85" stroke="#75451c" strokeWidth={2}/>;
        })}
        {layout.furniture.map(f => {
          const r = footprint(f);
          return <rect key={f.id} x={r.x} y={r.y} width={r.w} height={r.h} rx={3} className={`map-furn ${f.kind}`}
            style={f.tone && TONES[f.tone] ? { fill: TONES[f.tone].wood } : undefined} />;
        })}
        {showNarrow && narrow.map((n, i) => <line key={i} x1={n.from.x} y1={n.from.y} x2={n.to.x} y2={n.to.y} className="map-narrow" />)}
        <g ref={markerRef} className="map-me">
          <path d="M0 0 L46 -26 A53 53 0 0 1 46 26 Z" className="map-cone" />
          <circle r={RADIUS} />
        </g>
      </svg>

      {touch && started && <Joystick onMove={(x, y) => { live.current.joy = { x, y }; }} />}
    </div>
  );
}

function Joystick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const id = useRef<number | null>(null);
  const R = 46;
  const update = (e: React.PointerEvent) => {
    const el = base.current;
    if (!el) return;
    const b = el.getBoundingClientRect();
    let x = e.clientX - (b.left + b.width / 2), y = e.clientY - (b.top + b.height / 2);
    const len = Math.hypot(x, y);
    if (len > R) { x = x / len * R; y = y / len * R; }
    setKnob({ x, y });
    onMove(x / R, y / R);
  };
  const end = () => { id.current = null; setKnob({ x: 0, y: 0 }); onMove(0, 0); };
  return (
    <div ref={base} className="joystick" aria-label="걷기 조이스틱"
      onPointerDown={e => { id.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); update(e); }}
      onPointerMove={e => { if (id.current === e.pointerId) update(e); }}
      onPointerUp={end} onPointerCancel={end}>
      <div className="joystick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}
