import type { DiagramVersion } from './types';

const TOKEN_KEY = 'adminToken';
export const getAdminToken = (): string => {
  try { return sessionStorage.getItem(TOKEN_KEY) ?? ''; } catch { return ''; }
};
export const setAdminToken = (t: string) => {
  try { sessionStorage.setItem(TOKEN_KEY, t); } catch { /* storage unavailable */ }
};

const authHeaders = (): Record<string, string> => {
  const t = getAdminToken();
  return t ? { authorization: `Bearer ${t}` } : {};
};

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json()).error ?? msg; } catch { /* not json */ }
    throw new ApiError(msg, res.status);
  }
  return res.json() as Promise<T>;
}

export const listFixtures = () => fetch('/api/fixtures', { headers: authHeaders() }).then((r) => json<{ files: string[] }>(r));

export const startReplay = (file: string, speed: number) =>
  fetch('/api/sessions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ source: { type: 'replay', file, speed } }),
  }).then((r) => json<{ id: string; viewerUrl: string }>(r));

export const stopSession = (id: string) =>
  fetch(`/api/sessions/${id}/stop`, { method: 'POST', headers: authHeaders() }).then((r) => json<{ ok: boolean }>(r));

export const getVersion = (id: string, n: number) => fetch(`/api/sessions/${id}/versions/${n}`).then((r) => json<DiagramVersion>(r));
