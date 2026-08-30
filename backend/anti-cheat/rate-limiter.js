/**
 * Rate limits — Redis-backed when KV available, in-memory fallback locally.
 */

const storage = require('../storage');

const buckets = new Map();

function getRedis() {
  return storage.getRedis();
}

const DEFAULT_LIMITS = {
  '/api/battle/pve': { windowMs: 60_000, max: 30 },
  '/api/battle/pve-preview': { windowMs: 60_000, max: 40 },
  // Докупка боёв за кристаллы: трата валюты, жёстче обычных боевых роутов.
  '/api/battle/buy-energy': { windowMs: 60_000, max: 10 },
  // Превью арены создаёт KV-сессию и сохраняет профиль на каждый вызов.
  '/api/battle/pvp-preview/:userId': { windowMs: 60_000, max: 30 },
  // Список соперников арены: полный KV-скан игроков + heroPower для каждого —
  // самый дорогой read-only роут, без лимита его дёшево абьюзить в цикле.
  '/api/battle/pvp-opponents/:userId': { windowMs: 60_000, max: 10 },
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
  '/api/shop/buy-crystals': { windowMs: 60_000, max: 5 },
  '/api/real-shop/orders': { windowMs: 60_000, max: 15 },
  '/api/real-shop/orders/:orderId/confirm': { windowMs: 60_000, max: 10 },
  // Заказы за Telegram Stars — создание инвойса, жёстче обычных заказов.
  '/api/real-shop/orders/stars': { windowMs: 60_000, max: 5 },
  '/api/real-shop/simulate': { windowMs: 60_000, max: 10 },
  // Фоновый on-chain reconcile: RPC-скан подписей на каждый вызов, 3/мин
  // с запасом покрывает штатное восстановление после оплаты.
  '/api/real-shop/reconcile': { windowMs: 60_000, max: 3 },
  '/api/real-shop/buy-crystals': { windowMs: 60_000, max: 20 },
  '/api/guild/create': { windowMs: 60_000, max: 3 },
  '/api/guild/join': { windowMs: 60_000, max: 10 },
  '/api/guild/boss/attack': { windowMs: 60_000, max: 15 },
  '/api/alliance/treasury/donate': { windowMs: 60_000, max: 20 },
  '/api/alliance/building/upgrade': { windowMs: 60_000, max: 15 },
  '/api/alliance/tech/upgrade': { windowMs: 60_000, max: 15 },
  '/api/alliance/forts/attack': { windowMs: 60_000, max: 10 },
  '/api/alliance/chest/claim': { windowMs: 60_000, max: 20 },
  '/api/alliance/help/click': { windowMs: 60_000, max: 40 },
  '/api/alliance/war/declare': { windowMs: 60_000, max: 5 },
  // 1.8.0: войны v2 — бой с целью, союзники, состояние войны.
  '/api/alliance/war/attack': { windowMs: 60_000, max: 15 },
  '/api/alliance/war/assist': { windowMs: 60_000, max: 5 },
  '/api/alliance/war/state/:userId': { windowMs: 60_000, max: 30 },
  '/api/alliance/chat/send': { windowMs: 60_000, max: 30 },
  // Кросс-инстансовый анти-спам чатов: per-instance cooldown (1.5с world / 0.7с dm)
  // в routes/social.js не держится между serverless-инстансами — KV-лимит закрывает
  // разгон спама ротацией инстансов. Потолок выше штатной скорости переписки.
  '/api/world-chat/send': { windowMs: 60_000, max: 20 },
  '/api/dm/send': { windowMs: 60_000, max: 30 },
  // Обменник — трата/конвертация валюты, в стиле shop/buy-crystals.
  '/api/exchange/swap': { windowMs: 60_000, max: 10 },
  '/api/exchange/card': { windowMs: 60_000, max: 10 },
  // Продажа экипировки — в стиле chest/open.
  '/api/equipment/sell': { windowMs: 60_000, max: 20 },
  // Казна замка накапливается часами, штатно забирают изредка — жёсткий потолок.
  '/api/castle/treasury/claim': { windowMs: 60_000, max: 5 },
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
  // Восстановление пароля: письмо с кодом + смена пароля по коду. 10/час по IP
  // против перебора 6-значных кодов и почтового флуда жертвы.
  '/api/auth/request-reset': { windowMs: 3_600_000, max: 10 },
  '/api/auth/reset-password': { windowMs: 3_600_000, max: 10 },
  // /api/init — вход в игру без обязательной сессии (гость), поэтому лимит по IP.
  // 60/мин — запас ×2 над e2e-трафиком (каждый e2e-тест делает init пару раз).
  '/api/init': { windowMs: 60_000, max: 60 },
  // RPC-прокси Solana: web3.js ходит БЕЗ нашей сессии → лимит по IP (не по юзеру,
  // иначе DEFAULT_LIMITS отклонял бы каждый анонимный запрос). 150/мин с запасом
  // покрывает blockhash+ATA+send+confirm одной покупки, но защищает квоту Helius.
  '/api/real-shop/rpc': { windowMs: 60_000, max: 150 },
  // Брутфорс ADMIN_API_KEY: 5 попыток в минуту по IP. Лимит применяется
  // route-level в anti-cheat/index.js (роут регистрируется ДО глобального
  // authRateLimitMiddleware — глобальный его никогда не видит).
  '/api/admin/login': { windowMs: 60_000, max: 5 },
};

function clientIp(req) {
  return req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'noip';
}

// Правила с ':param' (например /api/real-shop/orders/:orderId/confirm) никогда не
// матчатся точным сравнением limits[path] — реальный путь содержит конкретный id.
// Компилируем такие ключи в регэкспы по образцу ROUTE_FIELD_ALLOWLIST_PATTERNS
// из client-guard.js и возвращаем КЛЮЧ правила, чтобы бакет был один на роут,
// а не отдельный на каждый orderId.
const patternCache = new Map();
function resolveLimit(limits, path) {
  const exact = limits[path];
  if (exact) return { key: path, rule: exact };
  for (const key of Object.keys(limits)) {
    if (!key.includes(':')) continue;
    let re = patternCache.get(key);
    if (!re) {
      const source = key
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/:[^/]+/g, '[^/]+');
      re = new RegExp(`^${source}$`);
      patternCache.set(key, re);
    }
    if (re.test(path)) return { key, rule: limits[key] };
  }
  return null;
}

// IP в ключ per-user бакета НЕ включаем: ротация IP не должна обходить лимит
// пользователя. IP-лимиты auth-роутов ключуются самим IP как userId.
function bucketKey(userId, path) {
  return `rl:${userId || 'anon'}:${path}`;
}

function checkRateLimitMemory(userId, path, limits = DEFAULT_LIMITS) {
  const found = resolveLimit(limits, path);
  if (!found || !userId) return { ok: true };
  const { key: ruleKey, rule } = found;

  const key = `${userId}:${ruleKey}`;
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

// INCR + выставление TTL одним Lua-скриптом. Раньше EXPIRE шёл отдельной командой
// после INCR: при падении/таймауте между ними ключ оставался без TTL — игрок
// получал вечный 429 до истечения... ничего. PEXPIRE с флагом NX на всякий случай
// не перезапишет TTL, если ключ уже имеет срок (ветка count == 1 и так гарантирует
// первый запрос окна).
const INCR_WINDOW_LUA = `local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1], 'NX')
end
return count`;

async function checkRateLimitRedis(userId, path, ip, limits = DEFAULT_LIMITS) {
  const found = resolveLimit(limits, path);
  if (!found || !userId) return { ok: true };
  const { key: ruleKey, rule } = found;

  const redis = getRedis();
  if (!redis) return checkRateLimitMemory(userId, path, limits);

  const key = bucketKey(userId, ruleKey);

  try {
    const count = await redis.eval(INCR_WINDOW_LUA, [key], [String(rule.windowMs)]);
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
    const found = resolveLimit(limits, path);
    if (!found) return next();
    const { key: ruleKey, rule } = found;

    // Key strictly on the authenticated user id — never client-supplied body/query
    // userId (which could be spoofed to spread abuse across buckets). Requests with
    // no resolved authenticated user are rejected rather than passed through.
    // IP в ключ не входит: per-user лимит не должен обходиться ротацией IP.
    const userId = req.authenticatedUserId;
    if (!userId) {
      return res.status(429).json({
        error: 'Слишком много запросов — подождите',
        code: 'RATE_LIMITED',
        retryAfterMs: rule.windowMs,
      });
    }
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || '';

    const result = await checkRateLimitRedis(userId, ruleKey, ip, limits);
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
  INCR_WINDOW_LUA,
  checkRateLimit: checkRateLimitRedis,
  rateLimitMiddleware,
  authRateLimitMiddleware,
};
