/**
 * Admin transport. The raw ADMIN_API_KEY is used exactly once — posted to
 * /api/admin/login — and is never held in state, storage or a URL afterwards.
 * Auth then rides on an HttpOnly cookie the browser attaches by itself.
 */
import { API_URL } from './api';

const CSRF_COOKIE = 'aob_admin_csrf';

/** The session cookie is HttpOnly and invisible here — this one is not, by design. */
function csrfToken() {
  const raw = typeof document === 'undefined' ? '' : document.cookie || '';
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === CSRF_COOKIE) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return '';
}

export class AdminAuthError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AdminAuthError';
  }
}

async function call(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (method !== 'GET' && method !== 'HEAD') headers['X-CSRF-Token'] = csrfToken();
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    credentials: 'include', // send the admin cookie; same-origin in production
    body: body != null && method !== 'GET' && method !== 'HEAD' ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 || response.status === 403) {
    throw new AdminAuthError(data.error || 'Сессия истекла');
  }
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

/** The only place the raw key is ever touched. It is not returned or retained. */
export async function adminLogin(key) {
  const response = await fetch(`${API_URL}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ key }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

export function adminLogout() {
  return call('/api/admin/logout', { method: 'POST' }).catch(() => ({ ok: true }));
}

/** Resolves only when a valid cookie session exists — this is what survives reload. */
export function adminSession() {
  return call('/api/admin/session');
}

export const adminGet = (path) => call(path);
export const adminPost = (path, body) => call(path, { method: 'POST', body });
export const adminSend = (path, body, method) => call(path, { method: method || 'POST', body });
