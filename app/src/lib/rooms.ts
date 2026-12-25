import { ApiError, api } from './api';
import { fromV1, isRoomDoc, previewOf, type RoomDoc, type RoomPreview } from './doc';

export interface RoomMeta {
  id: string;
  name: string;
  preview: RoomPreview | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface RoomFull extends RoomMeta {
  data: RoomDoc;
}

/** 다른 곳(다른 기기·탭)에서 먼저 저장했다. current가 지금 저장된 내용. */
export class ConflictError extends Error {
  constructor(readonly current: RoomFull) {
    super('다른 곳에서 먼저 바뀌었어요');
    this.name = 'ConflictError';
  }
}

export interface RoomStore {
  readonly kind: 'remote' | 'local';
  list(): Promise<RoomMeta[]>;
  get(id: string): Promise<RoomFull>;
  create(name: string, data: RoomDoc): Promise<RoomFull>;
  /** version이 지금 저장된 것과 다르면 ConflictError. */
  save(id: string, data: RoomDoc, version: number): Promise<RoomFull>;
  rename(id: string, name: string): Promise<RoomMeta>;
  duplicate(id: string): Promise<RoomMeta>;
  remove(id: string): Promise<void>;
}

// ── 서버 ──────────────────────────────────────────────────────────

interface ServerRoom {
  id: number;
  name: string;
  preview?: RoomPreview | null;
  data?: unknown;
  version: number;
  createdAt: string;
  updatedAt: string;
}

function meta(r: ServerRoom): RoomMeta {
  return { id: String(r.id), name: r.name, preview: r.preview ?? null, version: r.version, createdAt: r.createdAt, updatedAt: r.updatedAt };
}

function full(r: ServerRoom): RoomFull {
  if (!isRoomDoc(r.data)) throw new ApiError(500, 'BAD_ROOM', '방 내용을 읽을 수 없어요');
  return { ...meta(r), data: r.data };
}

export const remoteRooms: RoomStore = {
  kind: 'remote',
  async list() { return (await api<ServerRoom[]>('/api/rooms')).map(meta); },
  async get(id) { return full(await api<ServerRoom>(`/api/rooms/${encodeURIComponent(id)}`)); },
  async create(name, data) {
    return full(await api<ServerRoom>('/api/rooms', { method: 'POST', body: { name, data, preview: previewOf(data) } }));
  },
  async save(id, data, version) {
    try {
      return full(await api<ServerRoom>(`/api/rooms/${encodeURIComponent(id)}`, { method: 'PUT', body: { data, preview: previewOf(data), version } }));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VERSION_CONFLICT' && e.extra) throw new ConflictError(full(e.extra as ServerRoom));
      throw e;
    }
  },
  async rename(id, name) { return meta(await api<ServerRoom>(`/api/rooms/${encodeURIComponent(id)}`, { method: 'PATCH', body: { name } })); },
  async duplicate(id) { return meta(await api<ServerRoom>(`/api/rooms/${encodeURIComponent(id)}/duplicate`, { method: 'POST' })); },
  async remove(id) { await api(`/api/rooms/${encodeURIComponent(id)}`, { method: 'DELETE' }); },
};

// ── 이 기기(로그인 없이 둘러보기) ─────────────────────────────────
//
// 기획서 10-1·10-3: 방 문서는 IndexedDB에 저장하고, 한 번의 저장은 한 트랜잭션이다.
// 트랜잭션이 끝나야(complete) 저장된 것으로 본다. 실패하면 promise가 거부되어 화면은 ‘저장됨’을 띄우지 않는다.
// IndexedDB를 쓸 수 없는 브라우저(일부 사생활 보호 모드)에서는 예전처럼 localStorage에 둔다.
// 예전 localStorage 자료는 처음 열 때 한 번 옮기고, 옮긴 트랜잭션이 끝난 뒤에만 지운다.

const KEY = 'noahbom.rooms.v2';
const V1_KEY = 'noahbom.project.v1';
/** 방 개수 거울(동기 count용). 실제 자료는 IndexedDB에 있다. */
const COUNT_KEY = 'noahbom.rooms.count';
const IDB_NAME = 'noahbom';
const IDB_VERSION = 1;
export const LOCAL_LIMIT = 20;

interface LocalDb { next: number; rooms: RoomFull[] }

function loadLs(): LocalDb {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const db = JSON.parse(raw) as LocalDb;
      if (Array.isArray(db.rooms)) return db;
    }
  } catch { /* 깨진 저장은 새로 시작 */ }
  const db: LocalDb = { next: 1, rooms: [] };
  // 예전 버전(방 하나)을 옮긴다.
  try {
    const old = localStorage.getItem(V1_KEY);
    if (old) {
      const p = JSON.parse(old);
      if (p?.v === 1 && p.room) {
        const now = new Date().toISOString();
        const data = fromV1(p);
        db.rooms.push({ id: `local-${db.next++}`, name: '내 방', data, preview: previewOf(data), version: 0, createdAt: now, updatedAt: now });
      }
      localStorage.removeItem(V1_KEY);
      persistLs(db);
    }
  } catch { /* 옮기지 못하면 그대로 둔다 */ }
  return db;
}

function persistLs(db: LocalDb): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    throw new ApiError(507, 'STORAGE_FULL', '이 기기 저장 공간이 모자라요. 쓰지 않는 방을 지워 주세요');
  }
}

function strip({ data: _data, ...m }: RoomFull): RoomMeta {
  return m;
}

const notFound = () => new ApiError(404, 'NOT_FOUND', '방을 찾을 수 없어요');
const limitError = () => new ApiError(409, 'ROOM_LIMIT', `이 기기에는 방을 ${LOCAL_LIMIT}개까지 만들 수 있어요`);
const writeError = (e: unknown) => {
  const name = (e as DOMException | null)?.name;
  return name === 'QuotaExceededError'
    ? new ApiError(507, 'STORAGE_FULL', '이 기기 저장 공간이 모자라요. 쓰지 않는 방을 지워 주세요')
    : new ApiError(500, 'STORAGE_FAILED', '이 기기에 저장하지 못했어요. 다시 시도해 주세요');
};

function setCountMirror(n: number): void {
  try { localStorage.setItem(COUNT_KEY, String(n)); } catch { /* 거울은 없어도 된다 */ }
}

// IndexedDB ─────────────────────────────────────────────────────────

type Stores = { rooms: IDBObjectStore; meta: IDBObjectStore };

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

/** 처음 한 번 열고, 예전 localStorage 방을 옮긴다. 쓸 수 없으면 null(localStorage로 대신). */
function idb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>(resolve => {
    let open: IDBOpenDBRequest;
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      open = indexedDB.open(IDB_NAME, IDB_VERSION);
    } catch { resolve(null); return; }
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains('rooms')) db.createObjectStore('rooms', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => resolve(null);
    open.onblocked = () => resolve(null);
  }).then(async db => {
    if (!db) return null;
    try { await migrateFromLs(db); } catch { /* 옮기지 못하면 다음에 다시 */ }
    return db;
  });
  return dbPromise;
}

/** 한 트랜잭션. fn이 끝나고 트랜잭션이 complete되어야 결과를 돌려준다. */
async function tx<T>(mode: IDBTransactionMode, fn: (s: Stores) => Promise<T>): Promise<T> {
  const db = await idb();
  if (!db) throw new Error('no idb');
  const t = db.transaction(['rooms', 'meta'], mode);
  const done = new Promise<void>((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onabort = () => reject(t.error ?? new Error('abort'));
    t.onerror = () => reject(t.error ?? new Error('error'));
  });
  let out: T;
  try {
    out = await fn({ rooms: t.objectStore('rooms'), meta: t.objectStore('meta') });
  } catch (e) {
    try { t.abort(); } catch { /* 이미 끝남 */ }
    await done.catch(() => undefined);
    throw e;
  }
  try { await done; } catch (e) { throw writeError(e); }
  return out;
}

async function migrateFromLs(db: IDBDatabase): Promise<void> {
  const hasOld = localStorage.getItem(KEY) !== null || localStorage.getItem(V1_KEY) !== null;
  const t = db.transaction(['rooms', 'meta'], 'readwrite');
  const rooms = t.objectStore('rooms'), meta = t.objectStore('meta');
  const done = new Promise<void>((resolve, reject) => { t.oncomplete = () => resolve(); t.onabort = t.onerror = () => reject(t.error); });
  let n = await req(rooms.count());
  let moved = false;
  if (hasOld && n === 0) {
    const old = loadLs();
    for (const r of old.rooms) rooms.put(r);
    meta.put(old.next, 'next');
    n = old.rooms.length;
    moved = true;
  }
  await done;
  // 옮긴 트랜잭션이 끝난 뒤에만 예전 자료를 지운다.
  if (moved) localStorage.removeItem(KEY);
  setCountMirror(n);
}

async function nextId(meta: IDBObjectStore): Promise<string> {
  const next = ((await req(meta.get('next'))) as number | undefined) ?? 1;
  meta.put(next + 1, 'next');
  return `local-${next}`;
}

// localStorage 대신(IndexedDB 없음) ─────────────────────────────────

const lsRooms = {
  count() { return loadLs().rooms.length; },
  async clear() { localStorage.removeItem(KEY); },
  async list() { return loadLs().rooms.map(strip).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); },
  async get(id: string) {
    const r = loadLs().rooms.find(x => x.id === id);
    if (!r) throw notFound();
    return structuredClone(r);
  },
  async create(name: string, data: RoomDoc) {
    const db = loadLs();
    const existing = data.scan && db.rooms.find(r => r.data.scan?.scanId === data.scan?.scanId);
    if (existing) return structuredClone(existing);
    if (db.rooms.length >= LOCAL_LIMIT) throw limitError();
    const now = new Date().toISOString();
    const r: RoomFull = { id: `local-${db.next++}`, name, data, preview: previewOf(data), version: 0, createdAt: now, updatedAt: now };
    db.rooms.push(r);
    persistLs(db);
    return structuredClone(r);
  },
  async save(id: string, data: RoomDoc, version: number) {
    const db = loadLs();
    const r = db.rooms.find(x => x.id === id);
    if (!r) throw notFound();
    if (r.version !== version) throw new ConflictError(structuredClone(r));
    r.data = data;
    r.preview = previewOf(data);
    r.version += 1;
    r.updatedAt = new Date().toISOString();
    persistLs(db);
    return structuredClone(r);
  },
  async rename(id: string, name: string) {
    const db = loadLs();
    const r = db.rooms.find(x => x.id === id);
    if (!r) throw notFound();
    r.name = name;
    r.updatedAt = new Date().toISOString();
    persistLs(db);
    return strip(structuredClone(r));
  },
  async duplicate(id: string) {
    const db = loadLs();
    const r = db.rooms.find(x => x.id === id);
    if (!r) throw notFound();
    if (db.rooms.length >= LOCAL_LIMIT) throw limitError();
    const now = new Date().toISOString();
    const copy: RoomFull = { ...structuredClone(r), id: `local-${db.next++}`, name: `${r.name} 사본`.slice(0, 40), version: 0, createdAt: now, updatedAt: now };
    db.rooms.push(copy);
    persistLs(db);
    return strip(copy);
  },
  async remove(id: string) {
    const db = loadLs();
    db.rooms = db.rooms.filter(x => x.id !== id);
    persistLs(db);
  },
};

/** IndexedDB를 쓸 수 있으면 그쪽, 아니면 localStorage. */
async function useIdb(): Promise<boolean> {
  return (await idb()) !== null;
}

export const localRooms: RoomStore & { count(): number; clear(): Promise<void>; backend(): Promise<'indexeddb' | 'localstorage'> } = {
  kind: 'local',
  /** 동기 개수(가입·탈퇴 안내용). IndexedDB면 마지막 트랜잭션 뒤 거울 값. */
  count() {
    const mirror = localStorage.getItem(COUNT_KEY);
    if (mirror !== null && localStorage.getItem(KEY) === null) return Number(mirror) || 0;
    return lsRooms.count();
  },
  async backend() { return (await useIdb()) ? 'indexeddb' : 'localstorage'; },
  async clear() {
    if (!(await useIdb())) { await lsRooms.clear(); return; }
    await tx('readwrite', async s => { s.rooms.clear(); });
    setCountMirror(0);
  },
  async list() {
    if (!(await useIdb())) return lsRooms.list();
    const all = await tx('readonly', s => req(s.rooms.getAll() as IDBRequest<RoomFull[]>));
    return all.map(strip).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async get(id) {
    if (!(await useIdb())) return lsRooms.get(id);
    const r = await tx('readonly', s => req(s.rooms.get(id) as IDBRequest<RoomFull | undefined>));
    if (!r) throw notFound();
    return r;
  },
  async create(name, data) {
    if (!(await useIdb())) return lsRooms.create(name, data);
    const { room, n } = await tx('readwrite', async s => {
      const n = await req(s.rooms.count());
      // 재전송과 최초 수신이 겹쳐도 조회와 생성을 같은 쓰기 트랜잭션에서 처리한다.
      if (data.scan) {
        const rooms = await req(s.rooms.getAll() as IDBRequest<RoomFull[]>);
        const existing = rooms.find(r => r.data.scan?.scanId === data.scan?.scanId);
        if (existing) return { room: existing, n };
      }
      if (n >= LOCAL_LIMIT) throw limitError();
      const now = new Date().toISOString();
      const room: RoomFull = { id: await nextId(s.meta), name, data, preview: previewOf(data), version: 0, createdAt: now, updatedAt: now };
      s.rooms.put(room);
      return { room, n: n + 1 };
    });
    setCountMirror(n);
    return structuredClone(room);
  },
  async save(id, data, version) {
    if (!(await useIdb())) return lsRooms.save(id, data, version);
    return tx('readwrite', async s => {
      const r = await req(s.rooms.get(id) as IDBRequest<RoomFull | undefined>);
      if (!r) throw notFound();
      if (r.version !== version) throw new ConflictError(r);
      const next: RoomFull = { ...r, data, preview: previewOf(data), version: r.version + 1, updatedAt: new Date().toISOString() };
      s.rooms.put(next);
      return next;
    });
  },
  async rename(id, name) {
    if (!(await useIdb())) return lsRooms.rename(id, name);
    return tx('readwrite', async s => {
      const r = await req(s.rooms.get(id) as IDBRequest<RoomFull | undefined>);
      if (!r) throw notFound();
      const next = { ...r, name, updatedAt: new Date().toISOString() };
      s.rooms.put(next);
      return strip(next);
    });
  },
  async duplicate(id) {
    if (!(await useIdb())) return lsRooms.duplicate(id);
    const { copy, n } = await tx('readwrite', async s => {
      const r = await req(s.rooms.get(id) as IDBRequest<RoomFull | undefined>);
      if (!r) throw notFound();
      const n = await req(s.rooms.count());
      if (n >= LOCAL_LIMIT) throw limitError();
      const now = new Date().toISOString();
      const copy: RoomFull = { ...r, id: await nextId(s.meta), name: `${r.name} 사본`.slice(0, 40), version: 0, createdAt: now, updatedAt: now };
      s.rooms.put(copy);
      return { copy, n: n + 1 };
    });
    setCountMirror(n);
    return strip(copy);
  },
  async remove(id) {
    if (!(await useIdb())) return lsRooms.remove(id);
    const n = await tx('readwrite', async s => {
      await req(s.rooms.delete(id));
      return req(s.rooms.count());
    });
    setCountMirror(n);
  },
};

export function isLocalId(id: string): boolean {
  return id.startsWith('local-');
}

/** 저장하지 못한 편집(세션 만료·연결 끊김)을 잠시 이 기기에 둔다. */
const PENDING = 'noahbom.pending.';
export function keepPending(id: string, data: RoomDoc): void {
  try { localStorage.setItem(PENDING + id, JSON.stringify({ data, at: Date.now() })); } catch { /* 공간 없음 */ }
}
export function takePending(id: string): { data: RoomDoc; at: number } | null {
  try {
    const raw = localStorage.getItem(PENDING + id);
    if (!raw) return null;
    const p = JSON.parse(raw) as { data: unknown; at: number };
    return isRoomDoc(p.data) && typeof p.at === 'number' ? { data: p.data, at: p.at } : null;
  } catch {
    return null;
  }
}
export function dropPending(id: string): void {
  localStorage.removeItem(PENDING + id);
}

/**
 * 같은 스캔(scanId)으로 이미 만든 방(기획서 10-3: 같은 ID를 다시 받아도 방이 중복되지 않게).
 * 목록 미리보기에 scanId가 있으면 그것으로 찾고, 이 기기 저장소는 예전 방까지 문서를 열어 확인한다.
 */
export async function findScanRoom(store: RoomStore, scanId: string): Promise<RoomMeta | null> {
  const list = await store.list();
  const hit = list.find(r => r.preview?.scanId === scanId);
  if (hit || store.kind !== 'local') return hit ?? null;
  for (const m of list) {
    if (m.preview?.scanId) continue;
    const r = await store.get(m.id).catch(() => null);
    if (r?.data.scan?.scanId === scanId) return m;
  }
  return null;
}

/** 다음 기본 방 이름: 내 방, 새 방 2, 새 방 3… */
export function nextRoomName(existing: RoomMeta[]): string {
  if (!existing.length) return '내 방';
  const names = new Set(existing.map(r => r.name));
  for (let i = existing.length + 1; ; i++) {
    const n = `새 방 ${i}`;
    if (!names.has(n)) return n;
  }
}
