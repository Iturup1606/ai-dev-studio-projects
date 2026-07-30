/** Admin overview stats: registrations + real-shop revenue (read-only, cached). */

const { loadAdminCards, dataQuality } = require('./admin-users-source');

const DAY_MS = 86400000;
// Один тяжёлый скан (все игроки + все заказы) кэшируем на минуту: панель
// дёргает обзор при каждом открытии/обновлении, а KV-скан стоит дорого.
const OVERVIEW_CACHE_TTL_MS = 60_000;
// Заказы грузим батчами — как и рассылку, чтобы не ударить в KV всем сразу.
const ORDER_LOAD_BATCH = 25;
// Защитный потолок скана заказов (scanShopOrderIds и так bounded).
const ORDER_SCAN_MAX = 5000;

/**
 * Сводка по игрокам и оплаченным заказам магазина.
 * «Месяц» — скользящие 30 дней (как registeredMonth), не календарный.
 */
function buildOverviewStats(users, orders, now = Date.now()) {
  const rows = Object.values(users || {}).filter((user) => user?.id);
  const dayAgo = now - DAY_MS;
  const weekAgo = now - 7 * DAY_MS;
  const monthAgo = now - 30 * DAY_MS;

  let registeredDay = 0;
  let registeredWeek = 0;
  let registeredMonth = 0;
  for (const user of rows) {
    // createdAt ставится при создании профиля и бэкфиллится миграцией
    // (server.js); у совсем старых профилей может отсутствовать — не считаем.
    const created = Number(user.createdAt || 0);
    if (!created) continue;
    if (created >= dayAgo) registeredDay += 1;
    if (created >= weekAgo) registeredWeek += 1;
    if (created >= monthAgo) registeredMonth += 1;
  }

  let revenueUsdTotal = 0;
  let revenueUsdMonth = 0;
  let ordersPaidCount = 0;
  for (const order of orders || []) {
    // Оплаченным считаем только доведённый до выдачи заказ: деньги подтверждены
    // on-chain И товар выдан (pending/confirmed без fulfill — не выручка).
    if (!order || order.status !== 'fulfilled') continue;
    const usd = Number(order.finalPriceUsd ?? order.priceUsd) || 0;
    ordersPaidCount += 1;
    revenueUsdTotal += usd;
    const paidAt = Number(order.fulfilledAt || order.confirmedAt || order.createdAt || 0);
    if (paidAt >= monthAgo) revenueUsdMonth += usd;
  }

  return {
    generatedAt: now,
    registeredDay,
    registeredWeek,
    registeredMonth,
    totalUsers: rows.length,
    revenueUsdTotal: Math.round(revenueUsdTotal * 100) / 100,
    revenueUsdMonth: Math.round(revenueUsdMonth * 100) / 100,
    ordersPaidCount,
  };
}

function registerAdminStatsRoutes(app, { users, adminAuth, storage = null }) {
  let cache = null;
  let cacheAt = 0;

  app.get('/api/admin/stats/overview', adminAuth, async (_req, res) => {
    try {
      const now = Date.now();
      if (cache && now - cacheAt < OVERVIEW_CACHE_TTL_MS) {
        return res.json({ stats: cache, cached: true });
      }

      // Игроки — из KV (на serverless in-memory карта неполная), фолбэк на
      // in-memory локально/при недоступном KV. У loadAllUsers свой кэш 25с.
      // Обзору нужен только createdAt по игрокам (выручка считается из заказов
      // отдельным сканом) — карточек достаточно.
      const src = await loadAdminCards(storage, users, 'stats.overview');
      const all = src.map;

      // Заказы — bounded SCAN по aob:shop:order:* + батч-загрузка.
      let orders = [];
      if (storage?.useKv && typeof storage.scanShopOrderIds === 'function') {
        const ids = await storage.scanShopOrderIds({ max: ORDER_SCAN_MAX });
        for (let i = 0; i < ids.length; i += ORDER_LOAD_BATCH) {
          const chunk = await Promise.all(
            ids.slice(i, i + ORDER_LOAD_BATCH).map((id) => storage.loadShopOrder(id)),
          );
          orders.push(...chunk.filter(Boolean));
        }
      }

      cache = buildOverviewStats(all, orders, now);
      cacheAt = now;
      return res.json({ stats: cache, cached: false, dataQuality: dataQuality(src) });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  });
}

module.exports = {
  OVERVIEW_CACHE_TTL_MS,
  buildOverviewStats,
  registerAdminStatsRoutes,
};
