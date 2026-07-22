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

const BASE_SECRET = process.env.SESSION_SECRET
  || process.env.TELEGRAM_BOT_TOKEN
  || 'dev-session-secret-change-in-production';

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

function issueAdminSession() {
  const exp = Date.now() + TTL_MS;
  const csrf = crypto.randomBytes(18).toString('base64url');
  const payload = `admin.${exp}.${csrf}`;
  return { token: `${payload}.${sign(payload)}`, csrf, exp };
}

function verifyAdminSession(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [tag, expRaw, csrf, sig] = parts;
  if (tag !== 'admin') return null;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || Date.now() > exp) return null;
  if (!safeEqual(sign(`admin.${expRaw}.${csrf}`), sig)) return null;
  return { csrf, exp };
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
  return { ok: true };
}

module.exports = {
  issueAdminSession,
  verifyAdminSession,
  checkAdminRequest,
  sessionCookies,
  clearCookies,
  readCookie,
  COOKIE_SESSION,
  COOKIE_CSRF,
  TTL_MS,
};
