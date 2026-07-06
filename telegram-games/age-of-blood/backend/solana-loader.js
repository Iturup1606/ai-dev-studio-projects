/**
 * Optional Solana runtime — lazy load so serverless boot never crashes
 * when ESM-only deps or missing env would break require() at startup.
 */
const { getSolanaConfig, getSolanaProductionReadiness } = require('./solana-config');

let serviceMod = undefined; // undefined = not tried, null = failed

function getSolanaService() {
  if (serviceMod === undefined) {
    try {
      serviceMod = require('./solana-service');
    } catch (err) {
      console.warn('[solana-loader] Solana service unavailable:', err.message);
      serviceMod = null;
    }
  }
  return serviceMod;
}

function isSolanaRuntimeLoaded() {
  return getSolanaService() !== null;
}

function publicSolanaConfigSafe() {
  const svc = getSolanaService();
  if (svc) return svc.publicSolanaConfig();
  const cfg = getSolanaConfig();
  const { ready, checks } = getSolanaProductionReadiness();
  return {
    enabled: false,
    payoutsEnabled: false,
    network: cfg.network,
    isMainnet: cfg.isMainnet,
    productionReady: ready,
    productionChecks: checks,
    tokenMint: null,
    tokenSymbol: cfg.tokenSymbol,
    tokenName: cfg.tokenName,
    tokenDecimals: cfg.tokenDecimals,
    maxClaimUi: cfg.maxClaimUi,
    rpcUrl: cfg.rpcUrl,
    runtimeLoaded: false,
  };
}

async function getTreasuryStatusSafe() {
  const svc = getSolanaService();
  if (!svc) {
    return {
      ok: false,
      configured: false,
      runtimeLoaded: false,
      reason: 'solana_runtime_unavailable',
    };
  }
  try {
    return await svc.getTreasuryStatus();
  } catch (e) {
    return { ok: false, configured: true, error: e.message };
  }
}

function callSolana(fnName, ...args) {
  const svc = getSolanaService();
  if (!svc || typeof svc[fnName] !== 'function') {
    return { ok: false, error: 'Solana runtime not available' };
  }
  return svc[fnName](...args);
}

function registerSolanaRoutesSafe(app, deps) {
  if (!getSolanaService()) {
    app.get('/api/solana/config', (_req, res) => {
      res.json({ config: publicSolanaConfigSafe(), runtimeLoaded: false });
    });
    app.get('/api/solana/health', async (_req, res) => {
      const readiness = getSolanaProductionReadiness();
      res.status(200).json({
        ok: true,
        enabled: false,
        runtimeLoaded: false,
        readiness,
        note: 'Solana optional — модуль не загружен (env не задан или ESM deps)',
        timestamp: Date.now(),
      });
    });
    app.post('/api/wallet/connect', (_req, res) => {
      res.status(503).json({ error: 'Solana integration not available on this deployment' });
    });
    app.post('/api/wallet/verify-signature', (_req, res) => {
      res.status(503).json({ error: 'Solana integration not available on this deployment' });
    });
    app.get('/api/wallet/balance', (_req, res) => {
      res.status(503).json({ error: 'Solana integration not available on this deployment' });
    });
    app.post('/api/token/claim', (_req, res) => {
      res.status(503).json({ error: 'Solana integration not available on this deployment' });
    });
    app.get('/api/token/history', (_req, res) => {
      res.status(503).json({ error: 'Solana integration not available on this deployment' });
    });
    app.post('/api/wallet/disconnect', (_req, res) => {
      res.status(503).json({ error: 'Solana integration not available on this deployment' });
    });
    return false;
  }

  const { registerSolanaRoutes } = require('./solana-routes');
  registerSolanaRoutes(app, deps);
  return true;
}

module.exports = {
  getSolanaService,
  isSolanaRuntimeLoaded,
  publicSolanaConfigSafe,
  getTreasuryStatusSafe,
  callSolana,
  registerSolanaRoutesSafe,
};
