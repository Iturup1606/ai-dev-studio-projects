/**
 * Lightweight HMAC session tokens (no external JWT dependency).
 *
 * Tokens are versioned so they can be REVOKED without a server-side session store:
 * the token embeds the account's sessionVersion, and bumping user.sessionVersion
 * (on logout / password change / delete) instantly invalidates every older token.
 *
 * Format (current):  userId.ver.exp.sig      sig = HMAC(userId.ver.exp)
 * Format (legacy):   userId.exp.sig          sig = HMAC(userId.exp)   → treated as ver 0
 * Legacy tokens stay valid until they expire so a deploy never logs anyone out.
 */
const crypto = require('crypto');

// Секрет подписи — ТОЛЬКО process.env.SESSION_SECRET. Фолбэка на
// TELEGRAM_BOT_TOKEN больше нет: токен бота ходит в Bot API и не должен
// быть ключом подписи сессий. В production без SESSION_SECRET подписывать
// нельзя вовсе (env-guard не даёт серверу стартовать, здесь — вторая линия);
// локально допустим dev-фолбэк с предупреждением.
function resolveSessionSecret() {
  const secret = process.env.SESSION_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') return null;
  console.warn('⚠️  [auth] SESSION_SECRET не задан — dev-фолбэк, только для локальной разработки');
  return 'dev-session-secret-change-in-production';
}

const SESSION_SECRET = resolveSessionSecret();

const SESSION_TTL_MS = parseInt(process.env.SESSION_TTL_MS || String(7 * 24 * 3600 * 1000), 10);

function hmac(payload) {
  if (!SESSION_SECRET) {
    throw new Error('[auth] SESSION_SECRET не задан — подпись и проверка сессий невозможны');
  }
  return crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
}

function safeEqual(sig, expected) {
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/** Current session version of a user (accounts without the field are version 0). */
function sessionVersionOf(user) {
  const v = Number(user && user.sessionVersion);
  return Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0;
}

/**
 * @param {string} userId
 * @param {number} [sessionVersion=0] the account's current sessionVersion — embed it
 *        so a later bump revokes this token.
 */
function signSession(userId, sessionVersion = 0) {
  const exp = Date.now() + SESSION_TTL_MS;
  const ver = Number.isFinite(+sessionVersion) && +sessionVersion > 0 ? Math.trunc(+sessionVersion) : 0;
  const payload = `${userId}.${ver}.${exp}`;
  return `${payload}.${hmac(payload)}`;
}

/**
 * @returns {{userId:string, ver:number}|null} the verified id + embedded version,
 *          or null if the token is malformed / tampered / expired.
 */
function verifySession(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');

  // Current versioned token: userId.ver.exp.sig
  if (parts.length === 4) {
    const [userId, verStr, expStr, sig] = parts;
    const exp = parseInt(expStr, 10);
    const ver = parseInt(verStr, 10);
    if (!userId || !Number.isFinite(exp) || !Number.isFinite(ver) || Date.now() > exp) return null;
    if (!safeEqual(sig, hmac(`${userId}.${verStr}.${expStr}`))) return null;
    return { userId, ver };
  }

  // Legacy token: userId.exp.sig — grandfathered, counts as version 0.
  if (parts.length === 3) {
    const [userId, expStr, sig] = parts;
    const exp = parseInt(expStr, 10);
    if (!userId || !Number.isFinite(exp) || Date.now() > exp) return null;
    if (!safeEqual(sig, hmac(`${userId}.${expStr}`))) return null;
    return { userId, ver: 0 };
  }

  return null;
}

/**
 * Decide whether a session-authenticated request must be rejected.
 * Only applies to requests proven by a session token (authSource === 'session').
 * @returns {'ACCOUNT_NOT_FOUND'|'SESSION_REVOKED'|null}
 */
function sessionRejection(authSource, sessionVer, user) {
  if (authSource !== 'session') return null;
  if (!user) return 'ACCOUNT_NOT_FOUND'; // deleted / wiped — never resurrect
  if (typeof sessionVer === 'number' && sessionVer !== sessionVersionOf(user)) {
    return 'SESSION_REVOKED'; // token predates a logout / password change
  }
  return null;
}

module.exports = { signSession, verifySession, sessionVersionOf, sessionRejection, SESSION_TTL_MS };
