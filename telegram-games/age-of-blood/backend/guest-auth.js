/**
 * Guest account protection — secret issued on first /api/init, required thereafter.
 */
const crypto = require('crypto');

const GUEST_PREFIX = 'guest_';

function isGuestUserId(userId) {
  return String(userId || '').startsWith(GUEST_PREFIX);
}

function makeGuestSecret() {
  return crypto.randomBytes(24).toString('base64url');
}

function ensureGuestSecret(user) {
  if (!user || !isGuestUserId(user.id)) return null;
  if (!user.guestSecret) user.guestSecret = makeGuestSecret();
  return user.guestSecret;
}

function verifyGuestSecret(user, provided) {
  if (!user || !isGuestUserId(user.id)) return { ok: true };
  if (!user.guestSecret) return { ok: true };
  const token = String(provided || '').trim();
  if (!token) {
    return {
      ok: false,
      code: 'GUEST_SECRET_REQUIRED',
      error: 'Требуется ключ гостевого аккаунта — обновите страницу',
    };
  }
  try {
    const a = Buffer.from(token);
    const b = Buffer.from(user.guestSecret);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, code: 'GUEST_SECRET_INVALID', error: 'Неверный ключ гостевого аккаунта' };
    }
  } catch {
    return { ok: false, code: 'GUEST_SECRET_INVALID', error: 'Неверный ключ гостевого аккаунта' };
  }
  return { ok: true };
}

module.exports = {
  isGuestUserId,
  makeGuestSecret,
  ensureGuestSecret,
  verifyGuestSecret,
};
