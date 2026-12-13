// Browser hanya mengenal endpoint /api/gas. URL Apps Script disimpan di server (.env).
import { store } from './utils.js';

const ENDPOINT = '/api/gas';
const SESSION_KEY = 'nobar_session';

let token = store.get(SESSION_KEY)?.token || '';
let onUnauthorized = () => {};

export const hasToken = () => Boolean(token);

export function setToken(value) {
  token = value || '';
  store.set(SESSION_KEY, token ? { token } : null);
}

export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler;
}

export class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

export async function api(action, payload = {}) {
  let data;
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, action, token }),
      signal: AbortSignal.timeout(30000)
    });
    data = await res.json();
  } catch {
    throw new ApiError('Koneksi ke server bermasalah.', 'NETWORK');
  }
  if (!data.ok) {
    if (data.code === 'UNAUTHORIZED') onUnauthorized(data.error);
    throw new ApiError(data.error || 'Permintaan gagal.', data.code);
  }
  return data;
}

/**
 * Mengambil file subtitle lewat server (untuk link yang tidak mengizinkan CORS).
 * Hanya dipakai sebagai cadangan setelah fetch langsung gagal.
 */
export async function fetchSubtitleViaServer(url) {
  let data;
  try {
    const res = await fetch('/api/sub', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, token }),
      signal: AbortSignal.timeout(20000)
    });
    data = await res.json();
  } catch {
    throw new ApiError('Koneksi ke server bermasalah.', 'NETWORK');
  }
  if (!data.ok) throw new ApiError(data.error || 'Subtitle gagal diambil.');
  return data.text;
}
