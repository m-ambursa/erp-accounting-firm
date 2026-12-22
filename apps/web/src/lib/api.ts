import type { ApiErrorBody, PageMeta } from '@ap/types';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: { path: string; message: string }[], readonly requestId?: string) { super(message); }
}
export interface Page<T> { data: T[]; meta: PageMeta }
export type Params = Record<string, string | number | boolean | undefined | null>;

const BASE = '/api/v1';
const UI = { 'x-requested-with': 'ap-web' };
// Kept in memory only. The refresh token lives in a cookie scripts cannot read.
let token: string | null = null;
let refreshing: Promise<boolean> | null = null;
let onEnded = () => {};
let onSetup = () => {};

export const setToken = (t: string | null) => { token = t; };
export const onSessionEnded = (f: () => void) => { onEnded = f; };
export const onSetupNeeded = (f: () => void) => { onSetup = f; };
export const query = (p?: Params) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(p ?? {})) if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  const q = s.toString();
  return q ? `?${q}` : '';
};

async function toError(r: Response) {
  const b = (await r.json().catch(() => null)) as ApiErrorBody | null;
  const e = b?.error;
  const details = Array.isArray(e?.details) ? (e.details as { path: string; message: string }[]) : undefined;
  const fallback = r.status >= 500 ? 'The server could not complete this. Try again in a moment.' : 'The request was refused.';
  return new ApiError(r.status, e?.code ?? 'ERROR', e?.message ?? fallback, details, e?.requestId);
}

/** Gets a new access token. Calls made at the same time share one request. */
export function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    for (let i = 0; i < 3; i++) {
      const r = await fetch(`${BASE}/auth/refresh`, { method: 'POST', headers: UI, credentials: 'same-origin' });
      if (r.ok) { token = ((await r.json()) as { data: { accessToken: string } }).data.accessToken; return true; }
      if (r.status !== 409) return false; // 409: another tab refreshed first and the new cookie is on its way
      await new Promise((ok) => setTimeout(ok, 150 * (i + 1)));
    }
    return false;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const form = body instanceof FormData;
  const go = async () => {
    try {
      return await fetch(BASE + path, { method, credentials: 'same-origin', headers: { ...UI, ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined && !form ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : form ? body : JSON.stringify(body) });
    } catch { throw new ApiError(0, 'NETWORK', 'Could not reach the server. Check your connection and try again.'); }
  };
  let r = await go();
  if (r.status === 401 && !path.startsWith('/auth/login')) {
    if (await refresh().catch(() => false)) r = await go();
    else { token = null; onEnded(); }
  }
  if (!r.ok) { const e = await toError(r); if (e.code === 'TWO_FACTOR_SETUP_REQUIRED') onSetup(); throw e; }
  return r;
}

const json = async <T>(r: Response) => (r.status === 204 ? undefined : await r.json()) as T;
export const api = {
  get: async <T>(path: string, p?: Params) => (await json<{ data: T }>(await send('GET', path + query(p)))).data,
  page: async <T>(path: string, p?: Params) => json<Page<T>>(await send('GET', path + query(p))),
  send: async <T>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown) => (await json<{ data: T } | undefined>(await send(method, path, body)))?.data as T,
  blob: async (path: string) => {
    const r = await send('GET', path);
    const name = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'download';
    return { blob: await r.blob(), name };
  },
};
export async function download(path: string) {
  const { blob, name } = await api.blob(path);
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
