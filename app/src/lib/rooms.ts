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

const KEY = 'noahbom.rooms.v2';
const V1_KEY = 'noahbom.project.v1';
export const LOCAL_LIMIT = 20;

interface LocalDb { next: number; rooms: RoomFull[] }

function load(): LocalDb {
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
      persist(db);
    }
  } catch { /* 옮기지 못하면 그대로 둔다 */ }
  return db;
}

function persist(db: LocalDb): void {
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

export const localRooms: RoomStore & { count(): number; clear(): void } = {
  kind: 'local',
  count() { return load().rooms.length; },
  clear() { localStorage.removeItem(KEY); },
  async list() { return load().rooms.map(strip).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); },
  async get(id) {
    const r = load().rooms.find(x => x.id === id);
    if (!r) throw notFound();
    return structuredClone(r);
  },
  async create(name, data) {
    const db = load();
    if (db.rooms.length >= LOCAL_LIMIT) throw new ApiError(409, 'ROOM_LIMIT', `이 기기에는 방을 ${LOCAL_LIMIT}개까지 만들 수 있어요`);
    const now = new Date().toISOString();
    const r: RoomFull = { id: `local-${db.next++}`, name, data, preview: previewOf(data), version: 0, createdAt: now, updatedAt: now };
    db.rooms.push(r);
    persist(db);
    return structuredClone(r);
  },
  async save(id, data, version) {
    const db = load();
    const r = db.rooms.find(x => x.id === id);
    if (!r) throw notFound();
    if (r.version !== version) throw new ConflictError(structuredClone(r));
    r.data = data;
    r.preview = previewOf(data);
    r.version += 1;
    r.updatedAt = new Date().toISOString();
    persist(db);
    return structuredClone(r);
  },
  async rename(id, name) {
    const db = load();
    const r = db.rooms.find(x => x.id === id);
    if (!r) throw notFound();
    r.name = name;
    r.updatedAt = new Date().toISOString();
    persist(db);
    return strip(structuredClone(r));
  },
  async duplicate(id) {
    const db = load();
    const r = db.rooms.find(x => x.id === id);
    if (!r) throw notFound();
    if (db.rooms.length >= LOCAL_LIMIT) throw new ApiError(409, 'ROOM_LIMIT', `이 기기에는 방을 ${LOCAL_LIMIT}개까지 만들 수 있어요`);
    const now = new Date().toISOString();
    const copy: RoomFull = { ...structuredClone(r), id: `local-${db.next++}`, name: `${r.name} 사본`.slice(0, 40), version: 0, createdAt: now, updatedAt: now };
    db.rooms.push(copy);
    persist(db);
    return strip(copy);
  },
  async remove(id) {
    const db = load();
    db.rooms = db.rooms.filter(x => x.id !== id);
    persist(db);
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

/** 다음 기본 방 이름: 내 방, 새 방 2, 새 방 3… */
export function nextRoomName(existing: RoomMeta[]): string {
  if (!existing.length) return '내 방';
  const names = new Set(existing.map(r => r.name));
  for (let i = existing.length + 1; ; i++) {
    const n = `새 방 ${i}`;
    if (!names.has(n)) return n;
  }
}
