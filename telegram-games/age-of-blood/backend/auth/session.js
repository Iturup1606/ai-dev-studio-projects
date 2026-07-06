/**
 * Lightweight HMAC session tokens (no external JWT dependency).
 */
const crypto = require('crypto');

const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  process.env.TELEGRAM_BOT_TOKEN ||
  'dev-session-secret-change-in-production';

const SESSION_TTL_MS = parseInt(process.env.SESSION_TTL_MS || String(7 * 24 * 3600 * 1000), 10);

function signSession(userId) {
  const exp = Date.now() + SESSION_TTL_MS;
  const payload = `${userId}.${exp}`;
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySession(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [userId, expStr, sig] = parts;
  const exp = parseInt(expStr, 10);
  if (!userId || !Number.isFinite(exp) || Date.now() > exp) return null;

  const payload = `${userId}.${expStr}`;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');

  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }

  return userId;
}

module.exports = { signSession, verifySession, SESSION_TTL_MS };
