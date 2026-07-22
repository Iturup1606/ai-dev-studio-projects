/**
 * Rate limits — Redis-backed when KV available, in-memory fallback locally.
 */

const storage = require('../storage');

const buckets = new Map();
let redisClient = null;

function getRedis() {
  if (!storage.useKv) return null;
  if (!redisClient) {
    try {
      const { Redis } = require('@upstash/redis');
      const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
      const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
      if (url && token) redisClient = new Redis({ url, token });
    } catch { /* ignore */ }
  }
  return redisClient;
}

const DEFAULT_LIMITS = {
  '/api/battle/pve': { windowMs: 60_000, max: 30 },
  '/api/battle/pve-preview': { windowMs: 60_000, max: 40 },
  '/api/battle/waves-preview': { windowMs: 60_000, max: 20 },
  '/api/battle/waves': { windowMs: 60_000, max: 20 },
  '/api/battle/pvp': { windowMs: 60_000, max: 20 },
  '/api/tower/fight': { windowMs: 60_000, max: 30 },
  '/api/token/claim': { windowMs: 60_000, max: 5 },
  '/api/reward/claim': { windowMs: 60_000, max: 10 },
  '/api/daily/claim': { windowMs: 60_000, max: 3 },
  '/api/rank/claim': { windowMs: 60_000, max: 10 },
  '/api/chest/open': { windowMs: 60_000, max: 20 },
  '/api/hero/levelup': { windowMs: 60_000, max: 40 },
  '/api/hero/skill/upgrade': { windowMs: 60_000, max: 40 },
  '/api/hero/team/update': { windowMs: 60_000, max: 40 },
  '/api/hero/star-up': { windowMs: 60_000, max: 20 },
  '/api/upgrade': { windowMs: 60_000, max: 30 },
  '/api/building/upgrade': { windowMs: 60_000, max: 20 },
  '/api/wallet/connect': { windowMs: 60_000, max: 10 },
  '/api/wallet/verify-signature': { windowMs: 60_000, max: 10 },
  '/api/solana/wallet/link': { windowMs: 60_000, max: 10 },
  '/api/solana/claim': { windowMs: 60_000, max: 3 },
  '/api/quests/claim': { windowMs: 60_000, max: 15 },
  '/api/wheel/spin': { windowMs: 60_000, max: 5 },
  '/api/summon': { windowMs: 60_000, max: 15 },
  '/api/shop/buy-pack': { windowMs: 60_000, max: 10 },
  '/api/shop/buy-crystals': { windowMs: 60_000, max: 5 },
  '/api/real-shop/orders': { windowMs: 60_000, max: 15 },
  '/api/real-shop/orders/:orderId/confirm': { windowMs: 60_000, max: 10 },
  '/api/real-shop/buy-crystals': { windowMs: 60_000, max: 20 },
  '/api/guild/create': { windowMs: 60_000, max: 3 },
  '/api/guild/join': { windowMs: 60_000, max: 10 },
  '/api/guild/boss/attack': { windowMs: 60_000, max: 15 },
  '/api/alliance/donate-glory': { windowMs: 60_000, max: 20 },
  '/api/alliance/treasury/donate': { windowMs: 60_000, max: 20 },
  '/api/alliance/building/upgrade': { windowMs: 60_000, max: 15 },
  '/api/alliance/tech/upgrade': { windowMs: 60_000, max: 15 },
  '/api/alliance/forts/attack': { windowMs: 60_000, max: 10 },
  '/api/alliance/chest/claim': { windowMs: 60_000, max: 20 },
  '/api/alliance/help/click': { windowMs: 60_000, max: 40 },
  '/api/alliance/war/declare': { windowMs: 60_000, max: 5 },
  '/api/alliance/war/raid': { windowMs: 60_000, max: 15 },
  '/api/alliance/chat/send': { windowMs: 60_000, max: 30 },
  '/api/research/claim': { windowMs: 60_000, max: 20 },
  '/api/expedition/claim': { windowMs: 60_000, max: 5 },
  '/api/shards/claim-boss': { windowMs: 60_000, max: 5 },
  '/api/territory/attack': { windowMs: 60_000, max: 20 },
  '/api/territory/attack-preview': { windowMs: 60_000, max: 25 },
  '/api/territory/collect': { windowMs: 60_000, max: 40 },
  '/api/territory/collect-all': { windowMs: 60_000, max: 15 },
  '/api/expedition/start': { windowMs: 60_000, max: 5 },
  // Симулятор боевого отчёта — тяжёлый прогон combat-engine без наград:
  // дёшево абьюзить в цикле, поэтому жёстче обычных боевых роутов.
  '/api/battle/combat-report/simulate': { windowMs: 60_000, max: 10 },
  // Поиск игроков — полный скан карты пользователей на каждый запрос.
  '/api/players/search': { windowMs: 60_000, max: 20 },
};

// Публичные auth-роуты не имеют авторизованного пользователя — их лимитируем ПО IP,
// иначе перебор паролей / массовая регистрация проходят без тротлинга.
const AUTH_LIMITS = {
  '/api/auth/login': { windowMs: 60_000, max: 8 },
  '/api/auth/register': { windowMs: 60_000, max: 5 },
  '/api/auth/verify': { windowMs: 60_000, max: 12 },
  '/api/auth/resend-code': { windowMs: 60_000, max: 4 },
  // /api/init — вход в игру без обязательной сессии (гость), поэтому лимит по IP.
  // 60/мин — запас ×2 над e2e-трафиком (каждый e2e-тест делает init пару раз).
  '/api/init': { windowMs: 60_000, max: 60 },
};

function clientIp(req) {
  return req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'noip';
}

function bucketKey(userId, path, ip) {
  return `rl:${userId || 'anon'}:${ip || 'noip'}:${path}`;
}

function checkRateLimitMemory(userId, path, limits = DEFAULT_LIMITS) {
  const rule = limits[path];
  if (!rule || !userId) return { ok: true };

  const key = `${userId}:${path}`;
  const now = Date.now();
  let entry = buckets.get(key);
  if (!entry || now - entry.windowStart > rule.windowMs) {
    entry = { windowStart: now, count: 0 };
    buckets.set(key, entry);
  }
  entry.count += 1;
  if (entry.count > rule.max) {
    return {
      ok: false,
      retryAfterMs: Math.max(1000, rule.windowMs - (now - entry.windowStart)),
      limit: rule.max,
    };
  }
  return { ok: true, remaining: rule.max - entry.count };
}

async function checkRateLimitRedis(userId, path, ip, limits = DEFAULT_LIMITS) {
  const rule = limits[path];
  if (!rule || !userId) return { ok: true };

  const redis = getRedis();
  if (!redis) return checkRateLimitMemory(userId, path, limits);

  const key = bucketKey(userId, path, ip);
  const windowSec = Math.ceil(rule.windowMs / 1000);

  try {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, windowSec);
    if (count > rule.max) {
      const ttl = await redis.ttl(key);
      return { ok: false, retryAfterMs: Math.max(1000, ttl * 1000), limit: rule.max };
    }
    return { ok: true, remaining: rule.max - count };
  } catch {
    return checkRateLimitMemory(userId, path, limits);
  }
}

function rateLimitMiddleware(limits = DEFAULT_LIMITS) {
  return async (req, res, next) => {
    const path = req.path || req.url?.split('?')[0] || '';
    const rule = limits[path];
    if (!rule) return next();

    // Key strictly on the authenticated user id — never client-supplied body/query
    // userId (which could be spoofed to spread abuse across buckets). Requests with
    // no resolved authenticated user are rejected rather than passed through.
    const userId = req.authenticatedUserId;
    if (!userId) {
      return res.status(429).json({
        error: 'Слишком много запросов — подождите',
        code: 'RATE_LIMITED',
        retryAfterMs: rule.windowMs,
      });
    }
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || '';

    const result = await checkRateLimitRedis(userId, path, ip, limits);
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

/** IP-keyed limiter for public auth endpoints (login/register/verify/resend). */
function authRateLimitMiddleware(limits = AUTH_LIMITS) {
  return async (req, res, next) => {
    const path = req.path || req.url?.split('?')[0] || '';
    const rule = limits[path];
    if (!rule) return next();
    const ip = clientIp(req);
    // Ключ = IP (эти маршруты без авторизованного пользователя).
    const result = await checkRateLimitRedis(ip, path, ip, limits);
    if (!result.ok) {
      return res.status(429).json({
        error: 'Слишком много попыток — подождите минуту',
        code: 'RATE_LIMITED',
        retryAfterMs: result.retryAfterMs,
      });
    }
    return next();
  };
}

module.exports = {
  DEFAULT_LIMITS,
  AUTH_LIMITS,
  checkRateLimit: checkRateLimitRedis,
  rateLimitMiddleware,
  authRateLimitMiddleware,
};
