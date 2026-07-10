/**
 * Anti-cheat registration — middleware, admin API, shared helpers.
 */

const crypto = require('crypto');
const { rejectUntrustedClientFields } = require('./client-guard');
const { rateLimitMiddleware } = require('./rate-limiter');
const { ensureGameSecurity, logSuspiciousEvent, extractRequestMeta } = require('./suspicious-log');
const { ensureSecurityProfile, setSoftLock, isSoftLocked } = require('./security-profile');
const { applyResourceChange, chargeResources, snapshotResources } = require('./resource-ledger');
const { makeRequestId, assertNotClaimed, recordClaim, releaseClaim, wasClaimed } = require('./idempotency');
const { runAntiAbuseChecks, assertActionAllowed } = require('./anti-abuse');
const {
  createPveBattleSession,
  consumePveBattleSession,
  createPvpSession,
  consumePvpSession,
} = require('./battle-sessions');
const { canStartPvp, recordPvpBattle } = require('./pvp-guard');

const ADMIN_KEY = process.env.ADMIN_API_KEY || process.env.ANTI_CHEAT_ADMIN_KEY || '';

function attachRequestContext(req, _res, next) {
  req.securityContext = {
    requestId: req.headers['x-request-id'] || makeRequestId(),
    startedAt: Date.now(),
  };
  next();
}

function adminAuth(req, res, next) {
  if (!ADMIN_KEY) {
    return res.status(503).json({ error: 'Admin API disabled — set ADMIN_API_KEY' });
  }
  const key = req.headers['x-admin-key'];
  if (!key || typeof key !== 'string') {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    const a = Buffer.from(key);
    const b = Buffer.from(ADMIN_KEY);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
  } catch {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  return next();
}

function registerAntiCheat(app, deps) {
  const { gameSecurity, users } = deps;
  ensureGameSecurity(gameSecurity);

  app.use(attachRequestContext);
  app.use(rejectUntrustedClientFields);
  app.use(rateLimitMiddleware());

  // Block debug cheats in production unless admin key present
  app.use('/api/debug', (req, res, next) => {
    if (process.env.NODE_ENV === 'production' && !ADMIN_KEY) {
      return res.status(404).json({ error: 'not found' });
    }
    if (process.env.NODE_ENV === 'production') {
      return adminAuth(req, res, next);
    }
    return next();
  });

  // ── Admin: suspicious events & player moderation ──
  app.get('/api/admin/security/events', adminAuth, (req, res) => {
    const limit = Math.min(500, parseInt(req.query.limit || '100', 10));
    const userId = req.query.userId;
    let events = gameSecurity.suspiciousEvents || [];
    if (userId) events = events.filter((e) => e.userId === userId);
    res.json({ events: events.slice(0, limit), total: events.length });
  });

  app.get('/api/admin/security/user/:userId', adminAuth, (req, res) => {
    const user = users[req.params.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    const s = ensureSecurityProfile(user);
    res.json({
      userId: user.id,
      security: {
        softLocks: s.softLocks,
        suspicious: s.suspicious,
        suspiciousScore: s.suspiciousScore,
        walletBanned: s.walletBanned,
        dailyCounters: s.dailyCounters,
        resourcesLog: s.resourcesLog.slice(0, 50),
        pvpLog: s.pvpLog.slice(0, 30),
        battleLog: s.battleLog.slice(0, 30),
        claimsCount: Object.keys(s.claims).length,
      },
      resources: snapshotResources(user),
    });
  });

  app.post('/api/admin/security/soft-lock', adminAuth, (req, res) => {
    const { userId, area, enabled, reason } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    if (!area) return res.status(400).json({ error: 'area required' });
    setSoftLock(user, area, enabled !== false);
    logSuspiciousEvent(gameSecurity, {
      userId: user.id,
      action: 'admin_soft_lock',
      reason: reason || `soft-lock ${area}=${enabled !== false}`,
      severity: 'info',
      meta: { area, enabled: enabled !== false },
    });
    deps.saveDataToDisk();
    res.json({ ok: true, softLocks: ensureSecurityProfile(user).softLocks });
  });

  app.post('/api/admin/security/mark-suspicious', adminAuth, (req, res) => {
    const { userId, suspicious, walletBanned } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    const s = ensureSecurityProfile(user);
    if (suspicious !== undefined) s.suspicious = !!suspicious;
    if (walletBanned !== undefined) s.walletBanned = !!walletBanned;
    deps.saveDataToDisk();
    res.json({ ok: true, suspicious: s.suspicious, walletBanned: s.walletBanned });
  });

  return {
    applyResourceChange: (user, deltas, ctx) => applyResourceChange(user, deltas, {
      ...ctx,
      requestId: ctx.requestId || makeRequestId(),
    }, gameSecurity),
    chargeResources: (user, cost, ctx) => chargeResources(user, cost, {
      ...ctx,
      requestId: ctx.requestId || makeRequestId(),
    }, gameSecurity),
    makeRequestId,
    assertNotClaimed,
    recordClaim,
    releaseClaim,
    wasClaimed,
    runAntiAbuseChecks: (user, action, req, meta) => runAntiAbuseChecks(deps, user, action, req, meta),
    assertActionAllowed,
    ensureSecurityProfile,
    isSoftLocked,
    createPveBattleSession,
    consumePveBattleSession,
    createPvpSession,
    consumePvpSession,
    canStartPvp,
    recordPvpBattle,
    logSuspicious: (event) => logSuspiciousEvent(gameSecurity, event),
    extractRequestMeta,
  };
}

function createGameSecurityState() {
  return {
    suspiciousEvents: [],
    globalResourceLog: [],
    version: 1,
  };
}

module.exports = {
  registerAntiCheat,
  createGameSecurityState,
  ADMIN_KEY,
};
