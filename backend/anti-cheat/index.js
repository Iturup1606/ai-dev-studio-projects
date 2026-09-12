/**
 * Anti-cheat registration — middleware, admin API, shared helpers.
 */

const crypto = require('crypto');
const { rejectUntrustedClientFields } = require('./client-guard');
const {
  ensureGameSecurity, logSuspiciousEvent, extractRequestMeta, SECURITY_BLOB_VERSION,
} = require('./suspicious-log');
const { ensureSecurityProfile, setSoftLock, isSoftLocked } = require('./security-profile');
const { applyResourceChange, chargeResources, snapshotResources } = require('./resource-ledger');
const { makeRequestId, assertNotClaimed, recordClaim, wasClaimed } = require('./idempotency');
const { runAntiAbuseChecks, assertActionAllowed } = require('./anti-abuse');
const {
  createPveBattleSession,
  consumePveBattleSession,
  releasePveBattleSession,
  createPvpSession,
  consumePvpSession,
} = require('./battle-sessions');
const { canStartPvp, recordPvpBattle, sameOpponentCooldownLeft } = require('./pvp-guard');

const {
  issueAdminSession, verifyAdminSession, checkAdminRequest,
  sessionCookies, clearCookies, readCookie, COOKIE_SESSION,
  ROLES, roleAtLeast,
} = require('../auth/admin-session');
const { authRateLimitMiddleware } = require('./rate-limiter');

const ADMIN_KEY = process.env.ADMIN_API_KEY || process.env.ANTI_CHEAT_ADMIN_KEY || '';
// Отдельные ключи для ролей: саппорт работает с игроками, аналитик — только
// читает. Не заданы — вход только владельцем (прежнее поведение).
const SUPPORT_KEY = process.env.ADMIN_SUPPORT_KEY || '';
const ANALYST_KEY = process.env.ADMIN_ANALYST_KEY || '';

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
function sameKey(candidate, expected) {
  if (!candidate || typeof candidate !== 'string' || !expected) return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function keyMatches(candidate) {
  return sameKey(candidate, ADMIN_KEY);
}

/** Какая роль стоит за введённым ключом (null — ключ не подошёл). */
function roleForKey(candidate) {
  if (sameKey(candidate, ADMIN_KEY)) return ROLES.OWNER;
  if (sameKey(candidate, SUPPORT_KEY)) return ROLES.SUPPORT;
  if (sameKey(candidate, ANALYST_KEY)) return ROLES.ANALYST;
  return null;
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
  // CLI/автоматизация по заголовку — роль определяем по самому ключу.
  const headerRole = roleForKey(req.headers['x-admin-key']);
  if (headerRole) { req.adminRole = headerRole; return next(); }

  const verdict = checkAdminRequest(req);
  if (verdict.ok) { req.adminRole = verdict.role || ROLES.OWNER; return next(); }
  return res.status(verdict.status).json({ error: verdict.error, code: verdict.code });
}

/**
 * Гейт по роли для опасных операций. Ставится ПОСЛЕ adminAuth:
 *   app.post('/api/admin/players/wipe-all', adminAuth, requireRole(ROLES.OWNER), ...)
 * Аналитик не должен ничего менять, саппорт — сносить сезон и всех игроков.
 */
function requireRole(minimum) {
  return function roleGate(req, res, next) {
    if (roleAtLeast(req.adminRole || ROLES.OWNER, minimum)) return next();
    return res.status(403).json({
      error: `Недостаточно прав: нужна роль «${minimum}» или выше`,
      code: 'ADMIN_ROLE_FORBIDDEN',
      role: req.adminRole || null,
      required: minimum,
    });
  };
}

/** Login/logout/session probe. Mounted before the guarded routes. */
function registerAdminAuthRoutes(app) {
  // Роут регистрируется раньше глобального authRateLimitMiddleware (server.js),
  // поэтому лимит вешаем route-level: 5 попыток/мин по IP против брутфорса
  // ADMIN_API_KEY (правило '/api/admin/login' в AUTH_LIMITS).
  app.post('/api/admin/login', authRateLimitMiddleware(), (req, res) => {
    if (!ADMIN_KEY) return res.status(503).json({ error: 'Admin API disabled — set ADMIN_API_KEY' });
    const role = roleForKey(req.body?.key);
    if (!role) {
      return res.status(401).json({ error: 'Неверный ключ', code: 'ADMIN_KEY_INVALID' });
    }
    const session = issueAdminSession(role);
    res.setHeader('Set-Cookie', sessionCookies(session));
    return res.json({ ok: true, expiresAt: session.exp, role: session.role });
  });

  app.post('/api/admin/logout', (req, res) => {
    res.setHeader('Set-Cookie', clearCookies());
    return res.json({ ok: true });
  });

  // Lets the panel survive a reload without holding anything itself.
  app.get('/api/admin/session', (req, res) => {
    const session = verifyAdminSession(readCookie(req, COOKIE_SESSION));
    if (!session) return res.status(401).json({ ok: false, code: 'ADMIN_SESSION_REQUIRED' });
    return res.json({ ok: true, expiresAt: session.exp, role: session.role });
  });
}

function registerAntiCheat(app, deps) {
  const { gameSecurity, users, storage = null } = deps;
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

  // Глобальный журнал ресурсов. Живёт в KV-списке (RPUSH + LTRIM), а не в
  // блобе безопасности — раньше он раздувал блоб до 5 МБ на КАЖДУЮ запись.
  // Читается только отсюда и только последними N записями.
  app.get('/api/admin/security/resource-log', adminAuth, async (req, res) => {
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit || '100', 10)));
    const userId = req.query.userId ? String(req.query.userId) : null;
    if (!storage || typeof storage.loadResourceLog !== 'function') {
      return res.json({ entries: [], total: 0, available: false });
    }
    try {
      const entries = await storage.loadResourceLog({ limit, userId });
      return res.json({ entries, total: entries.length, available: true });
    } catch (e) {
      console.error('⚠️  resource-log read:', e.message);
      return res.status(503).json({ error: 'resource log unavailable', code: 'RESOURCE_LOG_UNAVAILABLE' });
    }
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
    releasePveBattleSession,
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
    // Журнал ресурсов больше не живёт в блобе — только буфер текущего запроса,
    // который сливается в KV-список (см. suspicious-log.js).
    pendingResourceLog: [],
    version: 1,
    securityBlobVersion: SECURITY_BLOB_VERSION,
  };
}

module.exports = {
  registerAdminAuthRoutes,
  registerAntiCheat,
  createGameSecurityState,
  adminAuth,
  requireRole,
  ROLES,
  sanitizeRequestId,
  ADMIN_KEY,
};
