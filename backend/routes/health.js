const storage = require('../storage');
const { isSolanaRuntimeLoaded, getTreasuryStatusSafe } = require('../solana-loader');
const { getSolanaProductionReadiness } = require('../solana-config');
const { CRITICAL_API_ROUTES } = require('../api-routes-manifest');
const { getAuthMode } = require('../env-guard');
const { getPreregReadiness } = require('../preregister');
// Версия API — из package.json (единый источник), с возможностью переопределения через env.
const API_VERSION = process.env.APP_VERSION || require('../package.json').version;

async function buildHealthPayload(deps) {
  const { users, guildsRef, IS_VERCEL } = deps;
  const info = storage.getStorageInfo();
  let ping = { ok: false };
  try {
    ping = await storage.pingStorage();
  } catch (e) {
    ping = { ok: false, error: e.message };
  }

  const storageReady = !!(info.persistent && ping.ok);
  const storageBlocked = info.vercel && !storageReady;
  const storageWarning = storageBlocked
    ? 'KV не настроен — прогресс не сохраняется между инвокациями. Подключите Vercel KV и передеплойте.'
    : null;

  let solana = { enabled: false, runtimeLoaded: isSolanaRuntimeLoaded() };
  try {
    const readiness = getSolanaProductionReadiness();
    const treasury = await getTreasuryStatusSafe();
    solana = {
      enabled: readiness.checks.tokenMintConfigured,
      runtimeLoaded: isSolanaRuntimeLoaded(),
      productionReady: readiness.ready,
      network: readiness.network,
      payoutsEnabled: readiness.checks.payoutsEnabled,
      treasuryOk: treasury.ok,
      // Точный баланс казны — бизнес-чувствительные данные, не отдаём в публичный /health.
      optional: !readiness.checks.tokenMintConfigured,
    };
  } catch (e) {
    solana = { enabled: false, runtimeLoaded: isSolanaRuntimeLoaded(), error: e.message, optional: true };
  }

  const authMode = getAuthMode();
  const auth = {
    mode: authMode,
    telegramConfigured: !!process.env.TELEGRAM_BOT_TOKEN,
    guestAllowed: authMode === 'guest' || authMode === 'hybrid',
    productionReady: authMode !== 'none',
  };

  let preregEmail = { ready: false };
  try {
    preregEmail = getPreregReadiness();
  } catch (e) {
    preregEmail = { ready: false, error: e.message };
  }

  return {
    ok: !storageBlocked,
    service: 'age-of-blood-api',
    version: API_VERSION,
    stage: 'web3-production',
    storage: {
      ...info,
      ping,
      ready: storageReady,
      warning: storageWarning,
    },
    auth,
    solana,
    preregEmail,
    // Точные счётчики игроков/гильдий (популяция) — разведданные, не отдаём публично.
    timestamp: Date.now(),
  };
}

function healthStatusCode(payload) {
  if (payload?.storage?.requiresKvOnVercel && !payload?.storage?.ready) return 503;
  return payload?.ok === false ? 503 : 200;
}

function registerHealthRoutes(app, deps) {
  app.get('/api/health', async (req, res) => {
    try {
      const payload = await buildHealthPayload(deps);
      res.status(healthStatusCode(payload)).json(payload);
    } catch (e) {
      res.status(500).json({ ok: false, service: 'age-of-blood-api', error: e.message });
    }
  });

  app.get('/health', async (req, res) => {
    try {
      const payload = await buildHealthPayload(deps);
      res.status(healthStatusCode(payload)).json(payload);
    } catch (e) {
      res.status(500).json({ ok: false, service: 'age-of-blood-api', error: e.message });
    }
  });

  app.get('/api/health/routes', (_req, res) => {
    res.json({
      ok: true,
      count: CRITICAL_API_ROUTES.length,
      routes: CRITICAL_API_ROUTES.map((r) => ({ method: r.method, path: r.path })),
      hint: 'npm run smoke:api — проверка после деплоя',
      timestamp: Date.now(),
    });
  });
}

module.exports = { registerHealthRoutes, buildHealthPayload, healthStatusCode };
