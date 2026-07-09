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

  if (!process.env.TELEGRAM_BOT_TOKEN) {
    console.error(
      '❌ FATAL: В production задайте TELEGRAM_BOT_TOKEN. См. DEPLOY.md',
    );
    process.exit(1);
  }

  if (process.env.AUTH_ALLOW_GUEST === '1') {
    console.error(
      '❌ FATAL: AUTH_ALLOW_GUEST=1 запрещён в production — отключите гостевой режим',
    );
    process.exit(1);
  }

  return { ok: true, mode: 'production' };
}

module.exports = {
  assertProductionEnv,
  isWeakSessionSecret,
  getSessionSecret,
};
