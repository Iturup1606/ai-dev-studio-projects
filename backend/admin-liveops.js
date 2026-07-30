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

// Live-ops работает с КАРТОЧКАМИ игроков (~800 Б) либо с профилями (85-300 КБ) —
// дашборд обновляется часто, читать всю базу профилями для него слишком дорого.
// Всё, что нужно панели, посчитано в карточке при записи; у профиля считается
// как раньше. Паритет обоих путей закреплён тестом liveops-card-parity.
const isCardShape = (u) => !!u && u.__card === true;

/** Незавершённые оплаты игрока: [{orderId, productId, status, usd, at}]. */
function pendingPurchasesOf(u) {
  if (isCardShape(u)) return Array.isArray(u.pendingPurchases) ? u.pendingPurchases : [];
  return (u?.purchaseHistory || [])
    .filter((p) => {
      const status = String(p?.status || '');
      return status && status !== 'fulfilled';
    })
    .map((p) => ({
      orderId: p.orderId || null,
      productId: p.productId || null,
      status: String(p.status || ''),
      usd: Number(p.finalPriceUsd ?? p.priceUsd) || 0,
      at: p.at || p.confirmedAt || null,
    }));
}

/** ТОЧНОЕ число незавершённых оплат (в карточке детали урезаны, счётчик — нет). */
function pendingPurchasesCountOf(u) {
  if (isCardShape(u)) return Number(u.pendingPurchasesCount || 0);
  return pendingPurchasesOf(u).length;
}

/** Момент выдачи админ-бана (поля модели плоские: security.adminBanAt). */
function bannedAtOf(u) {
  return isCardShape(u) ? Number(u.bannedAt || 0) : Number(u?.security?.adminBanAt || 0);
}

// Причина бана режется одинаково для карточки и профиля — иначе паритет
// разъедется (в карточке она уже урезана, см. BAN_REASON_MAX в player-cards).
function banReasonOf(u) {
  const { BAN_REASON_MAX } = require('./player-cards');
  const raw = (isCardShape(u) ? u.banReason : u?.security?.adminBanReason) || '';
  return String(raw).slice(0, BAN_REASON_MAX);
}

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
  let unfulfilledCount = 0;
  for (const u of Object.values(usersMap || {})) {
    unfulfilledCount += pendingPurchasesCountOf(u);
    for (const p of pendingPurchasesOf(u)) {
      unfulfilled.push({ userId: u.id, ...p });
    }
  }
  if (unfulfilledCount) {
    alerts.push({
      level: 'danger',
      code: 'PAYMENT_NOT_FULFILLED',
      title: 'Оплата прошла, награда не выдана',
      // Счётчик точный даже на карточках (в них урезаны только ДЕТАЛИ, до 3 на
      // игрока), а список алерт и так показывает не длиннее 20.
      count: unfulfilledCount,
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
    .filter((u) => bannedAtOf(u) >= dayAgo)
    .map((u) => ({ userId: u.id, reason: banReasonOf(u) }));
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
