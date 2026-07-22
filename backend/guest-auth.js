/**
 * Guest account protection — secret issued on first /api/init, required thereafter.
 */
const crypto = require('crypto');

const GUEST_PREFIX = 'guest_';
const GUEST_ID_PATTERN = /^guest_[a-zA-Z0-9_-]{8,80}$/;

function isGuestUserId(userId) {
  return String(userId || '').startsWith(GUEST_PREFIX);
}

// Accounts created by smoke/verify/audit/e2e scripts (not real players). Matched
// by id marker so they can be filtered out of leaderboards and the admin views.
const TEST_ID_RE = /(^|_)(smoke|verify|audit|e2e|qa|bench|test)(_|$)|^guest_(pve|beta|test|qa|e2e)_/i;
function isTestAccount(userId) {
  return TEST_ID_RE.test(String(userId || ''));
}

function isValidGuestUserId(userId) {
  return GUEST_ID_PATTERN.test(String(userId || ''));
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
  if (!user.guestSecret) {
    return {
      ok: false,
      code: 'GUEST_SECRET_REQUIRED',
      error: 'Требуется ключ гостевого аккаунта — обновите страницу',
    };
  }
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

/** Init-only: migrate legacy guests without secret, then require secret on next init. */
function verifyGuestInitAccess(user, provided, { deviceId } = {}) {
  if (!user || !isGuestUserId(user.id)) return { ok: true };
  if (!user.guestSecret) {
    const device = String(deviceId || '').trim();
    if (!device) {
      return {
        ok: false,
        code: 'GUEST_DEVICE_REQUIRED',
        error: 'Требуется идентификатор устройства — обновите страницу',
      };
    }
    if (user.guestDeviceId && user.guestDeviceId !== device) {
      return {
        ok: false,
        code: 'GUEST_DEVICE_MISMATCH',
        error: 'Аккаунт привязан к другому устройству',
      };
    }
    user.guestDeviceId = device;
    ensureGuestSecret(user);
    return { ok: true, migrated: true };
  }
  return verifyGuestSecret(user, provided);
}

module.exports = {
  isGuestUserId,
  isValidGuestUserId,
  isTestAccount,
  makeGuestSecret,
  ensureGuestSecret,
  verifyGuestSecret,
  verifyGuestInitAccess,
};
