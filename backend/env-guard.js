/**
 * Production env checks — fail fast before accepting traffic.
 */
const storage = require('./storage');

const WEAK_SECRETS = new Set([
  '',
  'dev-session-secret-change-in-production',
]);

function getSessionSecret() {
  // Только SESSION_SECRET: TELEGRAM_BOT_TOKEN не материал для подписи сессий.
  return process.env.SESSION_SECRET || '';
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

  // Без CRON_SECRET cron-роут /api/cron/world-boss-day открыт для любого:
  // смену суток и разбор рейтинга может дёрнуть кто угодно. В production это
  // недопустимо — не стартуем, пока секрет не задан (роут без секрета закрыт).
  if (!process.env.CRON_SECRET) {
    console.error(
      '❌ FATAL: В production задайте CRON_SECRET (openssl rand -hex 32) — без него cron-роуты закрыты. См. DEPLOY.md',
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

  // A real-money mainnet shop must never actually run in DRY RUN — that would let
  // clients claim goods without paying. In production this is already neutralised:
  // getRealShopConfig() force-clears dryRun when NODE_ENV=production, and the
  // confirm route refuses the dry-run branch on mainnet-beta. So a stray
  // REAL_SHOP_DRY_RUN env var no longer opens the exploit — we must NOT crash the
  // whole server over it (that takes the site down). Warn loudly instead.
  if (process.env.REAL_SHOP_ENABLED === '1') {
    const { getRealShopConfig } = require('./shop-config');
    const shop = getRealShopConfig();
    const dryRunRequested = !!process.env.REAL_SHOP_DRY_RUN
      && process.env.REAL_SHOP_DRY_RUN !== '0';
    if (shop.network === 'mainnet-beta' && shop.treasuryValid && dryRunRequested) {
      console.warn(
        '⚠️  REAL_SHOP_DRY_RUN задан на mainnet-beta с настроенной казной. '
          + 'В production он игнорируется (dry-run принудительно отключён, оплата проверяется on-chain). '
          + 'Уберите REAL_SHOP_DRY_RUN из окружения. См. DEPLOY.md',
      );
    }
  }

  return { ok: true, mode: 'production', authMode };
}

function warnRealShopConfig() {
  if (process.env.REAL_SHOP_ENABLED !== '1') return;
  const { getRealShopConfig } = require('./shop-config');
  const cfg = getRealShopConfig();
  if (!cfg.treasuryValid) {
    console.warn(
      `⚠️  Real Shop: ${cfg.treasuryError || 'задайте REAL_SHOP_TREASURY_ADDRESS (pubkey кошелька для USDC/SOL)'}`,
    );
  } else if (cfg.dryRun) {
    console.warn(
      `⚠️  Real Shop DRY RUN — treasury ${cfg.treasuryAddressShort}, on-chain оплата отключена`,
    );
  } else if (cfg.paymentsReady) {
    console.log(
      `✅ Real Shop Mainnet ready — treasury ${cfg.treasuryAddressShort}`,
    );
  }
}

module.exports = {
  assertProductionEnv,
  warnRealShopConfig,
  isWeakSessionSecret,
  getSessionSecret,
  getAuthMode,
};
