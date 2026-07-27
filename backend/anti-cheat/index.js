/**
 * Anti-cheat registration — middleware, admin API, shared helpers.
 */

const crypto = require('crypto');
const { rejectUntrustedClientFields } = require('./client-guard');
const { ensureGameSecurity, logSuspiciousEvent, extractRequestMeta } = require('./suspicious-log');
const { ensureSecurityProfile, setSoftLock, isSoftLocked } = require('./security-profile');
const { applyResourceChange, chargeResources, snapshotResources } = require('./resource-ledger');
const { makeRequestId, assertNotClaimed, recordClaim, wasClaimed } = require('./idempotency');
const { runAntiAbuseChecks, assertActionAllowed } = require('./anti-abuse');
const {
  createPveBattleSession,
  consumePveBattleSession,
  createPvpSession,
  consumePvpSession,
} = require('./battle-sessions');
const { canStartPvp, recordPvpBattle, sameOpponentCooldownLeft } = require('./pvp-guard');

const {
  issueAdminSession, verifyAdminSession, checkAdminRequest,
  sessionCookies, clearCookies, readCookie, COOKIE_SESSION,
} = require('../auth/admin-session');
const { authRateLimitMiddleware } = require('./rate-limiter');

const ADMIN_KEY = process.env.ADMIN_API_KEY || process.env.ANTI_CHEAT_ADMIN_KEY || '';

// Клиентский x-request-id принимаем только в безопасной форме: он нужен для
// идемпотентности ретраев (один UUID на логическое действие), но без валидации
// мусор/гигантские строки раздувают claims в профиле и ключи дедупа.
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function sanitizeRequestId(clientId) {
  return (typeof clientId === 'string' && REQUEST_ID_PATTERN.test(clientId))
    ? clientId
    : makeRequestId();
}

function attachRequestContext(req, _res, next) {
  req.securityContext = {
    requestId: sanitizeRequestId(req.headers['x-request-id']),
    startedAt: Date.now(),
  };
  next();
}

/** Constant-time and length-blind: hashing first hides the key's length. */
function keyMatches(candidate) {
  if (!candidate || typeof candidate !== 'string' || !ADMIN_KEY) return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(ADMIN_KEY).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Two ways in, by design:
 *  - the admin session cookie, which is what the browser panel uses (the raw key
 *    is typed once on /admin/login and never stored client-side);
 *  - the x-admin-key header, kept for CLI/automation that has no cookie jar.
 * A browser never sends the header, so the key cannot leak through the UI.
 */
function adminAuth(req, res, next) {
  if (!ADMIN_KEY) {
    return res.status(503).json({ error: 'Admin API disabled — set ADMIN_API_KEY' });
  }
  if (keyMatches(req.headers['x-admin-key'])) return next();

  const verdict = checkAdminRequest(req);
  if (verdict.ok) return next();
  return res.status(verdict.status).json({ error: verdict.error, code: verdict.code });
}

/** Login/logout/session probe. Mounted before the guarded routes. */
function registerAdminAuthRoutes(app) {
  // Роут регистрируется раньше глобального authRateLimitMiddleware (server.js),
  // поэтому лимит вешаем route-level: 5 попыток/мин по IP против брутфорса
  // ADMIN_API_KEY (правило '/api/admin/login' в AUTH_LIMITS).
  app.post('/api/admin/login', authRateLimitMiddleware(), (req, res) => {
    if (!ADMIN_KEY) return res.status(503).json({ error: 'Admin API disabled — set ADMIN_API_KEY' });
    if (!keyMatches(req.body?.key)) {
      return res.status(401).json({ error: 'Неверный ключ', code: 'ADMIN_KEY_INVALID' });
    }
    const session = issueAdminSession();
    res.setHeader('Set-Cookie', sessionCookies(session));
    return res.json({ ok: true, expiresAt: session.exp });
  });

  app.post('/api/admin/logout', (req, res) => {
    res.setHeader('Set-Cookie', clearCookies());
    return res.json({ ok: true });
  });

  // Lets the panel survive a reload without holding anything itself.
  app.get('/api/admin/session', (req, res) => {
    const session = verifyAdminSession(readCookie(req, COOKIE_SESSION));
    if (!session) return res.status(401).json({ ok: false, code: 'ADMIN_SESSION_REQUIRED' });
    return res.json({ ok: true, expiresAt: session.exp });
  });
}

function registerAntiCheat(app, deps) {
  const { gameSecurity, users } = deps;
  ensureGameSecurity(gameSecurity);

  registerAdminAuthRoutes(app);

  app.use(attachRequestContext);
  app.use(rejectUntrustedClientFields);
  // NB: rate limiting is mounted in server.js AFTER authMiddleware so it can key
  // strictly on the resolved req.authenticatedUserId (never client-supplied ids).

  // Debug/dev faucets always require the admin key (fail closed) — mounted before
  // authMiddleware so an admin key alone (no user session) is sufficient.
  app.use('/api/debug', adminAuth);
  app.use('/api/dev', adminAuth);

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
    sameOpponentCooldownLeft,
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
  registerAdminAuthRoutes,
  registerAntiCheat,
  createGameSecurityState,
  adminAuth,
  sanitizeRequestId,
  ADMIN_KEY,
};
