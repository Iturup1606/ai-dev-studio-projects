/**
 * Admin: Telegram Stars refunds (POST /api/admin/shop/refund).
 *
 * Product decision: refund is REFUSED when the player can't cover the full
 * clawback — balances never go negative (no partial refunds, no minus).
 *
 * Order of operations is strict:
 *   1. validate order (fulfilled Stars order with telegramPaymentChargeId)
 *   2. load the player (findUser fresh — same race fix as /api/init)
 *   3. sufficiency check FIRST — nothing is mutated when it fails (409)
 *   4. deduct crystals, purchased bucket (purchasedCrystalsBalance) FIRST
 *   5. roll back lifetimeCrystalsPurchased (VIP ladder), clamped at 0
 *   6. order → 'refunded'
 *   7. persist — and ONLY after a durable save:
 *   8. refundStarPayment via Bot API
 *   9. Bot API failure after a successful clawback → 'refund_pending':
 *      crystals are already deducted, the money is refunded manually.
 */
const { getRealShopProduct } = require('./shop-catalog');
const { getOrder, markOrderRefunded, markOrderRefundPending } = require('./shop-orders');
const { refundStarPayment } = require('./telegram-stars');
const storage = require('./storage');

function registerAdminShopRefundRoute(app, deps) {
  const { users, saveDataToDisk, adminAuth } = deps;
  // Точка инъекции для тестов.
  const refundCall = deps.refundStarPayment || refundStarPayment;
  const persistError = deps.respondPersistError
    || ((res, e) => res.status(500).json({ error: e.message, code: e.code || 'PERSIST_ERROR' }));

  app.post('/api/admin/shop/refund', adminAuth, async (req, res) => {
    try {
      const { orderId } = req.body || {};
      const order = await getOrder(String(orderId || ''));
      if (!order) return res.status(404).json({ error: 'Заказ не найден' });
      if (order.provider !== 'telegram_stars') {
        return res.status(400).json({
          error: 'Возврат поддерживается только для Stars-заказов',
          code: 'REFUND_NOT_SUPPORTED',
          provider: order.provider,
        });
      }
      if (order.status === 'refunded' || order.status === 'refund_pending') {
        return res.status(409).json({
          error: 'По заказу уже оформлен возврат',
          code: 'ALREADY_REFUNDED',
          status: order.status,
        });
      }
      if (order.status !== 'fulfilled') {
        return res.status(409).json({
          error: `Заказ в статусе ${order.status} — возвращать нечего`,
          code: 'NOT_FULFILLED',
          status: order.status,
        });
      }
      if (!order.telegramPaymentChargeId) {
        return res.status(400).json({ error: 'У заказа нет telegramPaymentChargeId', code: 'NO_CHARGE_ID' });
      }

      // Возвращаем столько алмазов, сколько ВЫДАЛИ (rewardSnapshot), а не
      // сколько товар стоит сейчас в каталоге.
      const amount = Math.max(0, Math.floor(Number(order.rewardSnapshot?.crystals) || 0));
      if (!amount) {
        return res.status(400).json({
          error: 'Возврат поддерживается только для паков алмазов',
          code: 'REFUND_NOT_SUPPORTED',
        });
      }

      let user = users[order.userId] || null;
      if (!user && deps.findUser) user = await deps.findUser(order.userId, { fresh: true });
      if (!user) user = await storage.loadUser(order.userId);
      if (!user) return res.status(404).json({ error: 'Игрок не найден' });
      users[order.userId] = user;

      // Достаточность — ДО любой мутации: полный возврат или отказ.
      user.resources = user.resources || {};
      const balance = Math.max(0, user.resources.crystals || 0);
      if (balance < amount) {
        return res.status(409).json({
          error: 'Недостаточно алмазов для полного возврата — баланс в минус не уводим',
          code: 'INSUFFICIENT_BALANCE',
          balance,
          required: amount,
        });
      }

      // Списание: СНАЧАЛА покупные (purchasedCrystalsBalance), потом заработанные.
      const paidBefore = Math.max(0, user.purchasedCrystalsBalance || 0);
      const fromPaid = Math.min(paidBefore, amount);
      user.purchasedCrystalsBalance = paidBefore - fromPaid;
      user.resources.crystals = balance - amount;
      // VIP-лестница: откат на сумму заказа, не ниже нуля.
      user.lifetimeCrystalsPurchased = Math.max(0, (user.lifetimeCrystalsPurchased || 0) - amount);

      await markOrderRefunded(order.orderId);
      // persist ДО Bot API: бросок (CAS-конфликт и т.п.) → refundStarPayment не вызываем.
      await saveDataToDisk(order.userId);

      // Telegram user id плательщика: из вебхука (message.from.id); для
      // telegram-аккаунтов внутренний userId и есть tg id. Без него Bot API
      // возврат сделать не может — только вручную.
      const tgUserId = order.buyerTgUserId
        || (/^\d+$/.test(String(order.userId)) ? String(order.userId) : null);
      const botToken = process.env.TELEGRAM_BOT_TOKEN || '';
      if (!tgUserId) {
        await markOrderRefundPending(order.orderId, 'NO_TG_USER_ID');
        return res.status(502).json({
          ok: false,
          code: 'REFUND_PENDING',
          status: 'refund_pending',
          error: 'Алмазы списаны, но не найден Telegram user id покупателя — верните Stars вручную (refundStarPayment)',
          orderId: order.orderId,
          refundedCrystals: amount,
        });
      }
      const r = await refundCall({ botToken, userId: tgUserId, chargeId: order.telegramPaymentChargeId });
      if (!r.ok) {
        await markOrderRefundPending(order.orderId, r.code || 'STARS_REFUND_FAILED');
        return res.status(502).json({
          ok: false,
          code: 'REFUND_PENDING',
          status: 'refund_pending',
          error: `Алмазы списаны, но Bot API отклонил возврат (${r.error}) — верните Stars вручную`,
          orderId: order.orderId,
          refundedCrystals: amount,
        });
      }

      res.json({
        ok: true,
        orderId: order.orderId,
        status: 'refunded',
        refundedCrystals: amount,
        fromPurchased: fromPaid,
        fromEarned: amount - fromPaid,
        lifetimeCrystalsPurchased: user.lifetimeCrystalsPurchased,
      });
    } catch (e) {
      persistError(res, e);
    }
  });
}

module.exports = { registerAdminShopRefundRoute };
