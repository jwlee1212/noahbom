/**
 * 서버 API 호출. 쿠키 세션을 쓰고, 상태를 바꾸는 요청에는 XSRF-TOKEN 쿠키 값을 X-XSRF-TOKEN 헤더로 보낸다.
 * 오류는 서버가 준 해요체 문장을 그대로 담은 ApiError로 던진다.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
    readonly extra?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
  get offline(): boolean { return this.status === 0; }
}

export const OFFLINE_MESSAGE = '서버에 닿지 않아요. 인터넷 연결을 확인해 주세요';

type Listener = (e: ApiError) => void;
const unauthorizedListeners = new Set<Listener>();

/** 401을 받으면 알린다(로그인 상태를 지우고 다시 로그인을 안내하는 데 쓴다). */
export function onUnauthorized(fn: Listener): () => void {
  unauthorizedListeners.add(fn);
  return () => unauthorizedListeners.delete(fn);
}

function readCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]!) : null;
}

let priming: Promise<void> | null = null;
/** CSRF 쿠키가 없으면 한 번 받아 온다. */
function primeCsrf(): Promise<void> {
  priming ??= fetch('/api/auth/me', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
    .then(() => undefined, () => undefined)
    .finally(() => { priming = null; });
  return priming;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  /** 페이지를 떠날 때도 끝까지 보낸다(실험 기록). */
  keepalive?: boolean;
  /** 401이어도 로그인 상태를 지우지 않는다(로그인 화면 자체의 요청 등). */
  quiet401?: boolean;
}

async function send(path: string, opts: RequestOptions): Promise<Response> {
  const method = opts.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') {
    if (!readCookie('XSRF-TOKEN')) await primeCsrf();
    const t = readCookie('XSRF-TOKEN');
    if (t) headers['X-XSRF-TOKEN'] = t;
  }
  try {
    return await fetch(path, {
      method, headers, credentials: 'same-origin',
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
      ...(opts.keepalive ? { keepalive: true } : {}),
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'OFFLINE', OFFLINE_MESSAGE);
  }
}

function parse(text: string): Record<string, unknown> | null {
  try { return JSON.parse(text) as Record<string, unknown>; } catch { return null; }
}

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  let res = await send(path, opts);
  // CSRF 토큰이 바뀐 직후(로그인·로그아웃)라면 한 번 새로 받아 다시 보낸다.
  if (res.status === 403 && (opts.method ?? 'GET') !== 'GET') {
    await primeCsrf();
    res = await send(path, opts);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const json = text ? parse(text) : null;
  if (!res.ok) {
    // 서버는 오류를 늘 JSON으로 준다. JSON 없는 5xx는 중간(개발 서버 프록시·게이트웨이)에서 서버에 닿지 못한 것이다.
    if (!json && res.status >= 500) throw new ApiError(0, 'OFFLINE', OFFLINE_MESSAGE);
    const err = new ApiError(
      res.status,
      typeof json?.code === 'string' ? json.code : res.status === 401 ? 'UNAUTHORIZED' : 'SERVER_ERROR',
      typeof json?.message === 'string' ? json.message : '잠시 문제가 생겼어요. 조금 뒤에 다시 해 주세요',
      (json?.fields as Record<string, string> | undefined) ?? undefined,
      json?.extra,
    );
    if (res.status === 401 && !opts.quiet401) unauthorizedListeners.forEach(l => l(err));
    throw err;
  }
  if (!json && text) throw new ApiError(res.status, 'BAD_RESPONSE', '서버 응답을 읽을 수 없어요');
  return json as T;
}

/** 파일로 받는 응답(내 데이터 내려받기). */
export async function download(path: string, fallbackName: string): Promise<void> {
  const res = await send(path, {});
  if (!res.ok) {
    const json = parse(await res.text());
    throw new ApiError(res.status, String(json?.code ?? 'SERVER_ERROR'), String(json?.message ?? '내려받지 못했어요'));
  }
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') ?? '';
  const name = /filename="?([^";]+)"?/.exec(cd)?.[1] ?? fallbackName;
  saveBlob(blob, name);
}

export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return '잠시 문제가 생겼어요. 조금 뒤에 다시 해 주세요';
}
