/**
 * Optional Solana runtime — lazy load so serverless boot never crashes
 * when ESM-only deps or missing env would break require() at startup.
 */
const { getSolanaConfig, getSolanaProductionReadiness } = require('./solana-config');

let serviceMod = undefined; // undefined = not tried, null = failed
let serviceLoadError = null;

function safeImportError(moduleName, err) {
  const detail = {
    module: moduleName,
    code: err?.code || 'UNKNOWN',
    message: String(err?.message || err || 'Unknown import error').replace(/\s+/g, ' ').slice(0, 1000),
  };
  console.error(
    `[solana-loader] import failed module=${detail.module} code=${detail.code} message=${detail.message}`,
  );
  return detail;
}

function loadRuntimeDependencies() {
  const dependencies = [
    ['@solana/web3.js', () => require('@solana/web3.js')],
    ['@solana/spl-token', () => require('@solana/spl-token')],
    ['bs58', () => require('bs58')],
  ];

  for (const [moduleName, load] of dependencies) {
    try {
      load();
    } catch (err) {
      serviceLoadError = safeImportError(moduleName, err);
      return false;
    }
  }
  return true;
}

function getSolanaService() {
  if (serviceMod === undefined) {
    if (!loadRuntimeDependencies()) {
      serviceMod = null;
      return serviceMod;
    }
    try {
      serviceMod = require('./solana-service');
      serviceLoadError = null;
    } catch (err) {
      serviceLoadError = safeImportError('./solana-service', err);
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
    enabled: cfg.enabled,
    payoutsEnabled: cfg.payoutsEnabled,
    network: cfg.network,
    isMainnet: cfg.isMainnet,
    productionReady: ready,
    productionChecks: checks,
    tokenMint: cfg.enabled ? cfg.tokenMint : null,
    tokenSymbol: cfg.tokenSymbol,
    tokenName: cfg.tokenName,
    tokenDecimals: cfg.tokenDecimals,
    maxClaimUi: cfg.maxClaimUi,
    rpcUrl: cfg.rpcUrl,
    runtimeLoaded: false,
    runtimeReady: false,
  };
}

async function getTreasuryStatusSafe() {
  const svc = getSolanaService();
  if (!svc) {
    return {
      ok: false,
      configured: false,
      runtimeLoaded: false,
      runtimeReady: false,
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
  function buildUnavailablePayload(endpoint) {
    const cfg = getSolanaConfig();
    const readiness = getSolanaProductionReadiness();
    let reason = 'solana_runtime_unavailable';
    let hint = 'Solana SDK не загружен на deployment — проверьте backend зависимости и redeploy.';

    if (!cfg.tokenMint) {
      reason = 'missing_SOLANA_TOKEN_MINT';
      hint = 'Добавьте SOLANA_TOKEN_MINT в Vercel Environment Variables и сделайте redeploy.';
    } else if (!cfg.treasurySecret) {
      reason = 'missing_SOLANA_TREASURY_SECRET_KEY';
      hint = 'Добавьте SOLANA_TREASURY_SECRET_KEY в Vercel Environment Variables и сделайте redeploy.';
    } else if (!cfg.rpcUrl) {
      reason = 'missing_SOLANA_RPC_URL';
      hint = 'Добавьте SOLANA_RPC_URL в Vercel Environment Variables и сделайте redeploy.';
    } else if (serviceLoadError && /Cannot find module|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND/i.test(
      `${serviceLoadError.code} ${serviceLoadError.message}`,
    )) {
      reason = 'solana_dependency_missing';
      hint = 'Backend не смог загрузить Solana SDK. Проверьте package.json/package-lock и redeploy.';
    }

    return {
      ok: false,
      error: 'Solana integration not available on this deployment',
      code: 'SOLANA_UNAVAILABLE',
      reason,
      hint,
      endpoint,
      runtimeLoaded: false,
      runtimeReady: false,
      runtimeError: serviceLoadError || null,
      network: cfg.network,
      tokenMint: cfg.tokenMint || null,
      symbol: cfg.tokenSymbol,
      payoutsEnabled: cfg.payoutsEnabled,
      readiness,
      claimEndpointEnabled: false,
    };
  }

  if (!getSolanaService()) {
    app.get('/api/solana/config', (_req, res) => {
      res.json({
        config: publicSolanaConfigSafe(),
        runtimeLoaded: false,
        runtimeReady: false,
        availability: buildUnavailablePayload('/api/solana/config'),
      });
    });
    app.get('/api/solana/health', async (_req, res) => {
      const cfg = getSolanaConfig();
      if (!cfg.tokenMint) {
        return res.status(503).json({
          ok: false,
          configured: false,
          runtimeLoaded: false,
          runtimeReady: false,
          error: 'SOLANA_TOKEN_MINT не задан',
          hint: 'Локально: backend/.env из .env.example',
          network: cfg.network,
          tokenMint: null,
        });
      }
      const payload = buildUnavailablePayload('/api/solana/health');
      res.status(503).json({
        ...payload,
        configured: true,
        enabled: cfg.enabled,
        timestamp: Date.now(),
      });
    });
    app.post('/api/wallet/connect', (_req, res) => {
      res.status(503).json(buildUnavailablePayload('/api/wallet/connect'));
    });
    app.post('/api/solana/wallet/link', (_req, res) => {
      res.status(503).json(buildUnavailablePayload('/api/solana/wallet/link'));
    });
    app.post('/api/wallet/verify-signature', (_req, res) => {
      res.status(503).json(buildUnavailablePayload('/api/wallet/verify-signature'));
    });
    app.get('/api/wallet/balance', (_req, res) => {
      res.status(503).json(buildUnavailablePayload('/api/wallet/balance'));
    });
    app.get('/api/solana/balance/:wallet', (_req, res) => {
      res.status(503).json(buildUnavailablePayload('/api/solana/balance/:wallet'));
    });
    app.post('/api/token/claim', (_req, res) => {
      res.status(503).json(buildUnavailablePayload('/api/token/claim'));
    });
    app.post('/api/solana/rewards/claim', (_req, res) => {
      res.status(503).json(buildUnavailablePayload('/api/solana/rewards/claim'));
    });
    app.post('/api/solana/claim', (_req, res) => {
      res.status(503).json(buildUnavailablePayload('/api/solana/claim'));
    });
    app.get('/api/token/history', (_req, res) => {
      res.status(503).json(buildUnavailablePayload('/api/token/history'));
    });
    app.post('/api/wallet/disconnect', (_req, res) => {
      res.status(503).json(buildUnavailablePayload('/api/wallet/disconnect'));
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
  loadRuntimeDependencies,
};
