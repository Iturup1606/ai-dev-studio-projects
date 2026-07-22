/**
 * Telegram WebApp initData validation (HMAC-SHA256).
 * @see https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
const crypto = require('crypto');

const INIT_DATA_MAX_AGE_SEC = parseInt(process.env.TELEGRAM_INIT_DATA_MAX_AGE_SEC || '86400', 10);

function validateTelegramInitData(initData, botToken) {
  if (!initData || !botToken) {
    return { ok: false, error: 'missing initData or TELEGRAM_BOT_TOKEN' };
  }

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return { ok: false, error: 'initData has no hash' };

  params.delete('hash');
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calculated = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const hashBuf = Buffer.from(hash, 'hex');
  const calcBuf = Buffer.from(calculated, 'hex');
  if (hashBuf.length !== calcBuf.length || !crypto.timingSafeEqual(hashBuf, calcBuf)) {
    return { ok: false, error: 'invalid initData signature' };
  }

  const authDate = parseInt(params.get('auth_date') || '0', 10);
  if (!Number.isFinite(authDate) || authDate <= 0) {
    // Missing/invalid auth_date means we cannot verify freshness — treat as invalid.
    return { ok: false, error: 'initData has no valid auth_date' };
  }
  if (Date.now() / 1000 - authDate > INIT_DATA_MAX_AGE_SEC) {
    return { ok: false, error: 'initData expired' };
  }

  let user = null;
  const userStr = params.get('user');
  if (userStr) {
    try { user = JSON.parse(userStr); } catch { /* ignore */ }
  }

  return {
    ok: true,
    user,
    startParam: params.get('start_param') || null,
    authDate,
  };
}

module.exports = { validateTelegramInitData };
