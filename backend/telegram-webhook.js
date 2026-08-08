/**
 * Telegram Bot API webhook — Stars payments (public route, no player session).
 *
 * Auth: X-Telegram-Bot-Api-Secret-Token header vs TELEGRAM_WEBHOOK_SECRET env
 * (set via setWebhook secret_token). The path is in PUBLIC_API_PATHS, so the
 * player auth middleware skips it; the secret header is the only gate.
 *
 * Update types:
 *  - pre_checkout_query   → validate the order, answerPreCheckoutQuery within
 *                           Telegram's 10 s window (Bot API call timeout is 5 s).
 *  - message.successful_payment → dedup by telegram_payment_charge_id
 *                           (claimPaymentRef 'tgcharge'), confirm, grant via the
 *                           same grantPersistVerify pipeline as the crypto flow.
 *
 * The route ALWAYS answers 200 (even on internal failure): a non-200 makes
 * Telegram retry the update forever. A paid-but-undelivered order is marked
 * recoveryStatus 'needs_review' — same manual-recovery lane as crypto orders.
 */
const { getRealShopProduct } = require('./shop-catalog');
const {
  getOrder,
  markStarsOrderConfirmed,
  markOrderFulfilled,
  markOrderNeedsReview,
  bindPaymentRef,
} = require('./shop-orders');
const { answerPreCheckoutQuery } = require('./telegram-stars');
const { grantPersistVerify } = require('./shop-routes');
const storage = require('./storage');

function registerTelegramWebhook(app, deps) {
  // Точки инъекции для тестов.
  const answerPreCheckout = deps.answerPreCheckout || answerPreCheckoutQuery;
  const claimRef = deps.claimPaymentRef || bindPaymentRef;
  const grant = deps.grantPersistVerify || grantPersistVerify;

  async function handlePreCheckout(q) {
    const botToken = process.env.TELEGRAM_BOT_TOKEN || '';
    const order = await getOrder(q.invoice_payload);
    let ok = false;
    let errorMessage = 'Заказ не найден — создайте его заново в магазине';
    if (order && order.provider === 'telegram_stars') {
      if (order.status !== 'pending') {
        errorMessage = 'Заказ уже обработан или истёк';
      } else if (q.currency !== 'XTR' || Number(q.total_amount) !== Number(order.amount)) {
        errorMessage = 'Сумма платежа не совпадает с заказом';
      } else {
        ok = true;
      }
    }
    const r = await answerPreCheckout({ botToken, queryId: q.id, ok, errorMessage });
    if (!r.ok) console.error('[telegram-webhook] answerPreCheckoutQuery failed:', r.error);
  }

  async function handleSuccessfulPayment(message) {
    const sp = message.successful_payment;
    const order = await getOrder(sp.invoice_payload);
    if (!order) return; // чужой/просроченный payload — 200 и забыли

    // Повторная доставка уже выданного платежа — Telegram ретраит апдейты.
    if (order.status === 'fulfilled') return;

    // Анти-реплей по charge id: один платёж — один заказ (SET NX в KV).
    // Конфликт = charge уже привязан к ДРУГОМУ заказу → не трогаем ничего.
    const chargeId = sp.telegram_payment_charge_id;
    if (chargeId) {
      const claim = await claimRef('tgcharge', chargeId, order.orderId);
      if (!claim.ok && claim.conflict) return;
    }

    // Сумма сверяется с заказом, а не с payload платежа вслепую.
    if (sp.currency !== 'XTR' || Number(sp.total_amount) !== Number(order.amount)) {
      await markOrderNeedsReview(order.orderId, 'STARS_AMOUNT_MISMATCH');
      return;
    }

    const conf = await markStarsOrderConfirmed(order.orderId, {
      chargeId, receivedAmount: sp.total_amount, buyerTgUserId: message.from?.id,
    });
    if (!conf.ok) return; // например заказ уже confirmed параллельной доставкой

    // Профиль вне запроса игрока: findUser(fresh) — тот же фикс race, что в
    // /api/init (KV новее in-memory на serverless), иначе storage.loadUser.
    let user = deps.users[order.userId] || null;
    if (!user && deps.findUser) user = await deps.findUser(order.userId, { fresh: true });
    if (!user) user = await storage.loadUser(order.userId);
    if (!user) {
      await markOrderNeedsReview(order.orderId, 'STARS_USER_NOT_FOUND');
      return;
    }
    deps.users[order.userId] = user;

    const product = getRealShopProduct(order.productId);
    if (!product) {
      await markOrderNeedsReview(order.orderId, 'STARS_PRODUCT_GONE');
      return;
    }

    // Та же выдача, что в крипто-контуре: fulfill (exactly-once по
    // fulfilledOrderIds) + реф-комиссия + persist с read-back проверкой.
    const done = await grant(order, product, user, deps, {});
    if (!done.ok) {
      // Деньги ПОЛУЧЕНЫ (status confirmed) — заказ не failed, а в ручной разбор.
      await markOrderNeedsReview(order.orderId, done.code || 'STARS_GRANT_FAILED');
      return;
    }
    await markOrderFulfilled(order.orderId);
  }

  app.post('/api/telegram/webhook', async (req, res) => {
    // Секрет проверяется ДО любой обработки тела апдейта.
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET || '';
    const header = req.headers['x-telegram-bot-api-secret-token'] || '';
    if (!secret || header !== secret) {
      return res.status(401).json({ ok: false });
    }

    const update = req.body || {};
    try {
      if (update.pre_checkout_query) {
        await handlePreCheckout(update.pre_checkout_query);
      } else if (update.message && update.message.successful_payment) {
        await handleSuccessfulPayment(update.message);
      }
      // Прочие типы апдейтов игнорируем — боту нужны только платёжные.
    } catch (e) {
      // Токенов/секретов в сообщении нет — это наша внутренняя ошибка.
      console.error('[telegram-webhook]', e.message);
    }
    // Всегда 200: иначе Telegram будет ретраить апдейт бесконечно.
    res.json({ ok: true });
  });
}

module.exports = { registerTelegramWebhook };
