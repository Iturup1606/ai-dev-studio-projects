/**
 * Production env checks — fail fast before accepting traffic.
 */
const storage = require('./storage');

const WEAK_SECRETS = new Set([
  '',
  'dev-session-secret-change-in-production',
]);

function getSessionSecret() {
  return process.env.SESSION_SECRET || process.env.TELEGRAM_BOT_TOKEN || '';
}

function isWeakSessionSecret(secret) {
  if (!secret || secret.length < 32) return true;
  if (WEAK_SECRETS.has(secret)) return true;
  return false;
}

function getAuthMode() {
  const allowGuest = process.env.AUTH_ALLOW_GUEST === '1';
  const hasTelegram = !!process.env.TELEGRAM_BOT_TOKEN;
  if (hasTelegram && allowGuest) return 'hybrid';
  if (hasTelegram) return 'telegram';
  if (allowGuest) return 'guest';
  return 'none';
}

function assertProductionEnv() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) return { ok: true, mode: 'development' };

  const secret = getSessionSecret();
  if (isWeakSessionSecret(secret)) {
    console.error(
      '❌ FATAL: В production задайте SESSION_SECRET (случайная строка ≥32 символов). См. DEPLOY.md',
    );
    process.exit(1);
  }

  if (process.env.VERCEL && !storage.useKv) {
    console.error(
      '❌ FATAL: На Vercel нужен KV (KV_REST_API_URL + KV_REST_API_TOKEN). См. DEPLOY.md',
    );
    process.exit(1);
  }

  const authMode = getAuthMode();
  if (authMode === 'none') {
    console.error(
      '❌ FATAL: В production нужен TELEGRAM_BOT_TOKEN и/или AUTH_ALLOW_GUEST=1. См. DEPLOY.md',
    );
    process.exit(1);
  }

  if (authMode === 'guest') {
    console.warn(
      '⚠️  Production auth=guest only (AUTH_ALLOW_GUEST=1, без TELEGRAM_BOT_TOKEN). Ок для браузерного релиза.',
    );
  }

  if (authMode === 'hybrid') {
    console.warn(
      '⚠️  AUTH_ALLOW_GUEST=1 и TELEGRAM_BOT_TOKEN заданы одновременно — доступны оба режима входа',
    );
  }

  return { ok: true, mode: 'production', authMode };
}

module.exports = {
  assertProductionEnv,
  isWeakSessionSecret,
  getSessionSecret,
  getAuthMode,
};
