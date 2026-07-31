/**
 * Одноразовый аудит реф-комиссий (1.9.4).
 *
 * До фикса 1.9.4 комиссия 5% рефереру не начислялась: профиль реферера
 * искался только в памяти serverless-инстанса. Этот роут находит оплаченные
 * заказы приглашённых игроков без пометки commissionPaid и позволяет
 * доначислить комиссию задним числом.
 *
 * Два шага (оба под adminAuth):
 *   GET  /api/admin/referral-commissions/audit    — dry-run отчёт: сколько
 *         заказов, на какую сумму, по каким реферерам. Ничего не меняет.
 *   POST /api/admin/referral-commissions/backfill — доначисление. Только с
 *         { "confirm": "BACKFILL" } в теле — защита от случайного вызова.
 *
 * Начисление идемпотентно: applyReferralCommission маркирует orderId в
 * журнале реферера, заказ помечается commissionPaid — повторный запуск
 * безопасен.
 */
const storage = require('./storage');
const { referralCommissionCrystals } = require('./limited-offer');
const { applyReferralCommission } = require('./shop-routes');

const PAID_STATUSES = new Set(['confirmed', 'fulfilled']);

function registerAdminReferralCommissionRoutes(app, { adminAuth, users, saveSecondaryUser }) {
  /** Собрать оплаченные заказы приглашённых без выплаченной комиссии. */
  async function collectUnpaid({ maxOrders = 2000 } = {}) {
    const ids = await storage.scanShopOrderIds({ max: maxOrders });
    const unpaid = [];
    for (const orderId of ids) {
      let order = null;
      try { order = await storage.loadShopOrder(orderId); } catch { continue; }
      if (!order || !PAID_STATUSES.has(order.status)) continue;
      if (order.commissionPaid) continue; // комиссия уже выплачена (или заказ новый, после фикса)
      const priceUsd = Number(order.finalPriceUsd ?? order.priceUsd ?? 0);
      if (!(priceUsd > 0)) continue;
      const buyer = users[order.userId] || await storage.loadUser(order.userId).catch(() => null);
      if (!buyer?.referredBy || buyer.referredBy === order.userId) continue;
      const bonus = referralCommissionCrystals(priceUsd);
      if (bonus <= 0) continue;
      unpaid.push({
        orderId,
        userId: order.userId,
        referrerId: buyer.referredBy,
        priceUsd,
        bonus,
        status: order.status,
        createdAt: order.createdAt || null,
      });
    }
    return unpaid;
  }

  app.get('/api/admin/referral-commissions/audit', adminAuth, async (_req, res) => {
    try {
      if (!storage.useKv) return res.status(400).json({ error: 'KV не настроен — аудит возможен только на проде' });
      const unpaid = await collectUnpaid();
      const byReferrer = {};
      for (const u of unpaid) {
        const row = byReferrer[u.referrerId] = byReferrer[u.referrerId] || { orders: 0, crystals: 0 };
        row.orders += 1;
        row.crystals += u.bonus;
      }
      res.json({
        dryRun: true,
        unpaidOrders: unpaid.length,
        totalCrystals: unpaid.reduce((s, u) => s + u.bonus, 0),
        referrers: Object.keys(byReferrer).length,
        byReferrer,
        // Полный список для сверки (ограничен первой сотней — заказов немного).
        orders: unpaid.slice(0, 100),
      });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/admin/referral-commissions/backfill', adminAuth, async (req, res) => {
    try {
      if (!storage.useKv) return res.status(400).json({ error: 'KV не настроен — бэкфилл возможен только на проде' });
      if (req.body?.confirm !== 'BACKFILL') {
        return res.status(400).json({
          error: 'Требуется явное подтверждение',
          hint: 'Сначала GET /api/admin/referral-commissions/audit (dry-run), затем POST с {"confirm":"BACKFILL"}',
        });
      }
      const unpaid = await collectUnpaid();
      const result = { credited: 0, crystals: 0, referrers: new Set(), failed: [] };
      for (const u of unpaid) {
        try {
          const referrer = users[u.referrerId] || await storage.loadUser(u.referrerId);
          if (!referrer) {
            result.failed.push({ orderId: u.orderId, referrerId: u.referrerId, reason: 'referrer_not_found' });
            continue;
          }
          users[referrer.id] = referrer;
          // Идемпотентно: журнал реферера маркируется orderId, повтор не задваивает.
          if (!applyReferralCommission(referrer, u.orderId, u.bonus)) continue;
          if (typeof saveSecondaryUser === 'function') {
            const saved = await saveSecondaryUser(referrer.id,
              (fresh) => applyReferralCommission(fresh, u.orderId, u.bonus));
            if (saved && saved.ok === false) {
              result.failed.push({ orderId: u.orderId, referrerId: u.referrerId, reason: 'save_failed' });
              continue;
            }
          } else {
            await storage.saveUser(referrer.id, referrer);
          }
          // Помечаем заказ — аудит больше не считает его невыплаченным.
          const order = await storage.loadShopOrder(u.orderId);
          if (order) {
            order.commissionPaid = u.bonus;
            await storage.saveShopOrder(order);
          }
          result.credited += 1;
          result.crystals += u.bonus;
          result.referrers.add(u.referrerId);
        } catch (e) {
          result.failed.push({ orderId: u.orderId, referrerId: u.referrerId, reason: e.message });
        }
      }
      res.json({
        dryRun: false,
        credited: result.credited,
        crystals: result.crystals,
        referrers: result.referrers.size,
        failed: result.failed,
      });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
}

module.exports = { registerAdminReferralCommissionRoutes };
