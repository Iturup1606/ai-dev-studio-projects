/**
 * In-memory per-user rate limits (per serverless instance on Vercel).
 */

const buckets = new Map();

const DEFAULT_LIMITS = {
  '/api/battle/pve': { windowMs: 60_000, max: 30 },
  '/api/battle/pve-auto': { windowMs: 60_000, max: 8 },
  '/api/battle/pvp': { windowMs: 60_000, max: 20 },
  '/api/tower/fight': { windowMs: 60_000, max: 30 },
  '/api/token/claim': { windowMs: 60_000, max: 5 },
  '/api/reward/claim': { windowMs: 60_000, max: 10 },
  '/api/daily/claim': { windowMs: 60_000, max: 3 },
  '/api/rank/claim': { windowMs: 60_000, max: 10 },
  '/api/chest/open': { windowMs: 60_000, max: 20 },
  '/api/hero/levelup': { windowMs: 60_000, max: 40 },
  '/api/hero/skill/upgrade': { windowMs: 60_000, max: 40 },
  '/api/hero/star-up': { windowMs: 60_000, max: 20 },
  '/api/upgrade': { windowMs: 60_000, max: 30 },
  '/api/building/upgrade': { windowMs: 60_000, max: 20 },
  '/api/wallet/connect': { windowMs: 60_000, max: 10 },
  '/api/wallet/verify-signature': { windowMs: 60_000, max: 10 },
  '/api/quests/claim': { windowMs: 60_000, max: 15 },
  '/api/wheel/spin': { windowMs: 60_000, max: 5 },
  '/api/expedition/claim': { windowMs: 60_000, max: 5 },
};

function bucketKey(userId, path) {
  return `${userId || 'anon'}:${path}`;
}

function checkRateLimit(userId, path, limits = DEFAULT_LIMITS) {
  const rule = limits[path];
  if (!rule || !userId) return { ok: true };

  const key = bucketKey(userId, path);
  const now = Date.now();
  let entry = buckets.get(key);
  if (!entry || now - entry.windowStart > rule.windowMs) {
    entry = { windowStart: now, count: 0 };
    buckets.set(key, entry);
  }
  entry.count += 1;
  if (entry.count > rule.max) {
    const retryAfterMs = rule.windowMs - (now - entry.windowStart);
    return {
      ok: false,
      retryAfterMs: Math.max(1000, retryAfterMs),
      limit: rule.max,
      windowMs: rule.windowMs,
    };
  }
  return { ok: true, remaining: rule.max - entry.count };
}

function rateLimitMiddleware(limits = DEFAULT_LIMITS) {
  return (req, res, next) => {
    const path = req.path || req.url?.split('?')[0] || '';
    if (!limits[path]) return next();

    const userId = req.body?.userId || req.query?.userId || req.params?.userId;
    const result = checkRateLimit(userId, path, limits);
    if (!result.ok) {
      return res.status(429).json({
        error: 'Слишком много запросов — подождите',
        code: 'RATE_LIMITED',
        retryAfterMs: result.retryAfterMs,
      });
    }
    return next();
  };
}

module.exports = {
  DEFAULT_LIMITS,
  checkRateLimit,
  rateLimitMiddleware,
};
