/**
 * Admin session — the operator types ADMIN_API_KEY once on /admin/login and gets
 * a short-lived cookie instead. The raw key never reaches the browser, is never
 * stored client-side, and never travels in a URL.
 *
 * Token: admin.<exp>.<csrf>.<sig>, signed with a key derived from SESSION_SECRET
 * but domain-separated, so a player token can never be verified as an admin one
 * (and vice versa) even though both use the same underlying secret material.
 *
 * The CSRF nonce is signed INTO the token. The cookie carrying it is readable by
 * JS while the session cookie is HttpOnly, so a cross-site request can send the
 * session (cookies are ambient) but cannot read the nonce to echo it back in the
 * X-CSRF-Token header — and swapping in a nonce of the attacker's choosing fails
 * the signature. That is what makes the double-submit binding worth anything.
 */
const crypto = require('crypto');

// Тот же hardening, что в auth/session.js: только SESSION_SECRET, без
// фолбэка на TELEGRAM_BOT_TOKEN и без молчаливого дефолта. В production без
// секрета — отказ при загрузке модуля (сервер не стартует; env-guard дублирует
// этот отказ на своём уровне). Локально — dev-фолбэк с предупреждением.
function resolveBaseSecret() {
  const secret = process.env.SESSION_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') return null;
  console.warn('⚠️  [auth] SESSION_SECRET не задан — dev-фолбэк, только для локальной разработки');
  return 'dev-session-secret-change-in-production';
}

const BASE_SECRET = resolveBaseSecret();
if (!BASE_SECRET) {
  throw new Error('[admin-session] SESSION_SECRET не задан — admin-сессии в production невозможны');
}

/** Domain separation: an admin token and a player token share no signing key. */
const ADMIN_SECRET = crypto.createHmac('sha256', BASE_SECRET).update('aob-admin-session-v1').digest();

const TTL_MS = parseInt(process.env.ADMIN_SESSION_TTL_MS || String(8 * 60 * 60 * 1000), 10);

const COOKIE_SESSION = 'aob_admin';
const COOKIE_CSRF = 'aob_admin_csrf';

function sign(payload) {
  return crypto.createHmac('sha256', ADMIN_SECRET).update(payload).digest('base64url');
}

/** Constant-time compare that does not leak length. */
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Роли доступа. owner — всё; support — работа с игроками (выдача/бан/почта),
 * без разрушающих операций; analyst — только чтение.
 * Роль подписана В ТОКЕНЕ: подменить её в браузере нельзя.
 */
const ROLES = Object.freeze({ OWNER: 'owner', SUPPORT: 'support', ANALYST: 'analyst' });
const KNOWN_ROLES = new Set(Object.values(ROLES));

function issueAdminSession(role = ROLES.OWNER) {
  const exp = Date.now() + TTL_MS;
  const csrf = crypto.randomBytes(18).toString('base64url');
  const safeRole = KNOWN_ROLES.has(role) ? role : ROLES.OWNER;
  const payload = `admin.${exp}.${csrf}.${safeRole}`;
  return { token: `${payload}.${sign(payload)}`, csrf, exp, role: safeRole };
}

function verifyAdminSession(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  // 5 частей — токен с ролью; 4 — токен прежнего формата (выданные до ролей
  // сессии не рвём, считаем их владельцем до истечения TTL).
  if (parts.length !== 5 && parts.length !== 4) return null;
  const withRole = parts.length === 5;
  const [tag, expRaw, csrf] = parts;
  const role = withRole ? parts[3] : ROLES.OWNER;
  const sig = withRole ? parts[4] : parts[3];
  if (tag !== 'admin') return null;
  if (withRole && !KNOWN_ROLES.has(role)) return null;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || Date.now() > exp) return null;
  const payload = withRole ? `admin.${expRaw}.${csrf}.${role}` : `admin.${expRaw}.${csrf}`;
  if (!safeEqual(sign(payload), sig)) return null;
  return { csrf, exp, role };
}

/** Minimal cookie reader — Express ships no parser and we need exactly two names. */
function readCookie(req, name) {
  const raw = req.headers?.cookie;
  if (!raw || typeof raw !== 'string') return null;
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return null;
}

/** Secure requires HTTPS; localhost dev is plain http and would silently drop it. */
const isProd = () => !!(process.env.VERCEL || process.env.NODE_ENV === 'production');

function sessionCookies({ token, csrf, exp }) {
  const maxAge = Math.max(0, Math.floor((exp - Date.now()) / 1000));
  const secure = isProd() ? ' Secure;' : '';
  return [
    `${COOKIE_SESSION}=${token}; Path=/; HttpOnly;${secure} SameSite=Strict; Max-Age=${maxAge}`,
    // Readable by JS on purpose — the panel echoes it back in X-CSRF-Token.
    `${COOKIE_CSRF}=${csrf}; Path=/;${secure} SameSite=Strict; Max-Age=${maxAge}`,
  ];
}

function clearCookies() {
  const secure = isProd() ? ' Secure;' : '';
  return [
    `${COOKIE_SESSION}=; Path=/; HttpOnly;${secure} SameSite=Strict; Max-Age=0`,
    `${COOKIE_CSRF}=; Path=/;${secure} SameSite=Strict; Max-Age=0`,
  ];
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * @returns {{ok: true}|{ok: false, status: number, error: string, code: string}}
 */
function checkAdminRequest(req) {
  const session = verifyAdminSession(readCookie(req, COOKIE_SESSION));
  if (!session) return { ok: false, status: 401, error: 'Admin session required', code: 'ADMIN_SESSION_REQUIRED' };
  if (UNSAFE.has(req.method)) {
    const sent = req.headers['x-csrf-token'];
    if (!sent || typeof sent !== 'string' || !safeEqual(sent, session.csrf)) {
      return { ok: false, status: 403, error: 'CSRF token mismatch', code: 'ADMIN_CSRF_INVALID' };
    }
  }
  return { ok: true, role: session.role };
}

/** Что разрешено роли: analyst — только чтение, support — без разрушающего. */
const ROLE_RANK = { [ROLES.ANALYST]: 1, [ROLES.SUPPORT]: 2, [ROLES.OWNER]: 3 };
function roleAtLeast(role, minimum) {
  return (ROLE_RANK[role] || 0) >= (ROLE_RANK[minimum] || 99);
}

module.exports = {
  issueAdminSession,
  verifyAdminSession,
  checkAdminRequest,
  sessionCookies,
  clearCookies,
  readCookie,
  ROLES,
  roleAtLeast,
  COOKIE_SESSION,
  COOKIE_CSRF,
  TTL_MS,
};
