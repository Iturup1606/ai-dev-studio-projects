/**
 * Live-ops: что происходит в игре ПРЯМО СЕЙЧАС + автоматические алерты.
 *
 * Панель показывала только историю (регистрации, воронка, отчёты) — понять
 * «сколько людей в игре сейчас и всё ли работает» было нечем.
 *
 * Важно про serverless: счётчики запросов/ошибок живут в памяти инстанса, а
 * инстансов на Vercel несколько. Поэтому они помечены как per-instance —
 * это индикатор здоровья текущего инстанса, а не глобальный трафик.
 * «Онлайн» и алерты по данным игроков считаются из KV и потому глобальны.
 */

// Скользящее окно счётчиков: по минуте на ведро, храним час.
const BUCKET_MS = 60 * 1000;
const BUCKETS = 60;

function makeCounters() {
  return { requests: new Map(), errors: new Map(), startedAt: Date.now() };
}

const counters = makeCounters();

function bucketKey(now = Date.now()) {
  return Math.floor(now / BUCKET_MS);
}

function bump(map, now = Date.now()) {
  const key = bucketKey(now);
  map.set(key, (map.get(key) || 0) + 1);
  // Чистим старые вёдра, чтобы карта не росла бесконечно.
  const cutoff = key - BUCKETS;
  for (const k of map.keys()) if (k < cutoff) map.delete(k);
}

function sumLast(map, minutes, now = Date.now()) {
  const key = bucketKey(now);
  let total = 0;
  for (let i = 0; i < minutes; i += 1) total += map.get(key - i) || 0;
  return total;
}

/** Middleware: считает запросы и ответы 5xx. Ставится рано в цепочке. */
function liveopsMiddleware() {
  return function liveops(req, res, next) {
    if (String(req.path || '').startsWith('/api/')) {
      bump(counters.requests);
      res.on('finish', () => {
        if (res.statusCode >= 500) bump(counters.errors);
      });
    }
    next();
  };
}

/** Онлайн = игроки с активностью за последние N минут (по данным профиля). */
function countOnline(usersMap, minutes = 5, now = Date.now()) {
  const threshold = now - minutes * 60 * 1000;
  let online = 0;
  for (const u of Object.values(usersMap || {})) {
    const seen = Number(u?.lastUpdate || u?.updatedAt || 0);
    if (seen >= threshold) online += 1;
  }
  return online;
}

/**
 * Алерты: то, что требует ручного вмешательства.
 *  - оплаченный, но невыданный заказ (игрок заплатил и ничего не получил);
 *  - всплеск 5xx на инстансе;
 *  - забаненные за последние сутки (справочно, не ошибка).
 */
function buildAlerts(usersMap, now = Date.now()) {
  const alerts = [];

  const unfulfilled = [];
  for (const u of Object.values(usersMap || {})) {
    for (const p of u?.purchaseHistory || []) {
      const status = String(p?.status || '');
      if (status && status !== 'fulfilled') {
        unfulfilled.push({
          userId: u.id,
          orderId: p.orderId || null,
          productId: p.productId || null,
          status,
          usd: Number(p.finalPriceUsd ?? p.priceUsd) || 0,
          at: p.at || p.confirmedAt || null,
        });
      }
    }
  }
  if (unfulfilled.length) {
    alerts.push({
      level: 'danger',
      code: 'PAYMENT_NOT_FULFILLED',
      title: 'Оплата прошла, награда не выдана',
      count: unfulfilled.length,
      hint: 'Раздел «Платежи» → сверка заказа или принудительная выдача.',
      items: unfulfilled.slice(0, 20),
    });
  }

  const errors5m = sumLast(counters.errors, 5, now);
  if (errors5m >= 5) {
    alerts.push({
      level: 'danger',
      code: 'ERROR_SPIKE',
      title: 'Всплеск ошибок сервера (5xx)',
      count: errors5m,
      hint: 'За последние 5 минут на этом инстансе. Смотри логи Vercel.',
      items: [],
    });
  }

  const dayAgo = now - 24 * 3600 * 1000;
  // Поле плоское: user.security.adminBanAt (см. anti-cheat/security-profile.js).
  const bannedToday = Object.values(usersMap || {})
    .filter((u) => Number(u?.security?.adminBanAt || 0) >= dayAgo)
    .map((u) => ({ userId: u.id, reason: u?.security?.adminBanReason || '' }));
  if (bannedToday.length) {
    alerts.push({
      level: 'info',
      code: 'BANNED_TODAY',
      title: 'Блокировки за сутки',
      count: bannedToday.length,
      hint: 'Справочно — проверь журнал действий.',
      items: bannedToday.slice(0, 20),
    });
  }

  return alerts;
}

/** Полная сводка для раздела Live-ops. */
async function buildLiveops(usersMap, { storage = null, now = Date.now() } = {}) {
  let kv = null;
  if (storage && typeof storage.pingStorage === 'function') {
    try { kv = await storage.pingStorage(); } catch (e) { kv = { ok: false, error: e.message }; }
  }
  const total = Object.keys(usersMap || {}).length;
  return {
    now,
    online5m: countOnline(usersMap, 5, now),
    online30m: countOnline(usersMap, 30, now),
    activeDay: countOnline(usersMap, 60 * 24, now),
    totalPlayers: total,
    // per-instance: на serverless инстансов несколько, это здоровье текущего.
    instance: {
      requests1m: sumLast(counters.requests, 1, now),
      requests5m: sumLast(counters.requests, 5, now),
      errors5m: sumLast(counters.errors, 5, now),
      errors60m: sumLast(counters.errors, 60, now),
      uptimeSec: Math.round((now - counters.startedAt) / 1000),
    },
    kv,
    alerts: buildAlerts(usersMap, now),
  };
}

module.exports = {
  liveopsMiddleware,
  buildLiveops,
  buildAlerts,
  countOnline,
  // для тестов
  _counters: counters,
  _bump: bump,
};
