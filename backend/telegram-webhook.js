/**
 * Telegram Bot API webhook — Stars payments + /start (public route, no player
 * session).
 *
 * Auth: X-Telegram-Bot-Api-Secret-Token header vs TELEGRAM_WEBHOOK_SECRET env
 * (set via setWebhook secret_token). The path is in PUBLIC_API_PATHS, so the
 * player auth middleware skips it; the secret header is the only gate.
 *
 * Two bots, one URL: prod bot and preview's DevBot both point setWebhook at
 * this same path, each with its OWN secret_token — TELEGRAM_WEBHOOK_SECRET /
 * TELEGRAM_BOT_TOKEN for prod, _DEV variants for DevBot. An update carries no
 * field naming which bot received it, so the secret header IS the bot
 * selector: whichever pair's secret matches picks the token every handler
 * replies with. On prod the _DEV vars are unset and the pair list collapses
 * to one — behaviour unchanged from before this existed.
 *
 * Update types:
 *  - pre_checkout_query   → validate the order, answerPreCheckoutQuery within
 *                           Telegram's 10 s window (Bot API call timeout is 5 s).
 *  - message.successful_payment → dedup by telegram_payment_charge_id
 *                           (claimPaymentRef 'tgcharge'), confirm, grant via the
 *                           same grantPersistVerify pipeline as the crypto flow.
 *  - message.text === '/start' → greeting photo + caption + "Играть" web_app
 *                           button. Photo source is hybrid: a KV-cached file_id
 *                           if we already have one, else TELEGRAM_START_PHOTO_URL
 *                           (Telegram fetches it once and hands back a file_id,
 *                           which we cache for every /start after); if even the
 *                           URL send fails, falls back to a plain text message
 *                           so /start is never silent. See handleStartCommand.
 *
 * The route ALWAYS answers 200 (even on internal failure): a non-200 makes
 * Telegram retry the update forever. A paid-but-undelivered order is marked
 * recoveryStatus 'needs_review' — same manual-recovery lane as crypto orders.
 */
const crypto = require('crypto');
const { getRealShopProduct } = require('./shop-catalog');
const {
  getOrder,
  markStarsOrderConfirmed,
  markOrderFulfilled,
  markOrderNeedsReview,
  bindPaymentRef,
} = require('./shop-orders');
const { answerPreCheckoutQuery } = require('./telegram-stars');
const { sendPhoto: sendPhotoApi, sendMessage: sendMessageApi } = require('./telegram-bot');
const { grantPersistVerify } = require('./shop-routes');
const storage = require('./storage');

// ?v=2 — cache-bust: первая попытка sendPhoto ушла ДО того, как файл стал
// доступен на проде (HTML вместо JPG), и Telegram закэшировал этот URL как
// "не изображение" на своей стороне — с тех пор переспрашивать его отказывался
// даже после того, как файл стал валиден. Новый query делает URL для Telegram
// незнакомым, обходя этот кэш неудачных попыток.
const DEFAULT_START_PHOTO_URL = 'https://ageofblood.net/images/start-banner.jpg?v=2';

const START_CAPTION = `⚔️ Age of Blood

Darkness has consumed Eradon. Gather heroes, build your castle,
wage war for territories, and fight world bosses with your clan.

The gates are open — enter the realm.`;

const START_REPLY_MARKUP = {
  inline_keyboard: [[{ text: '▶️ Play', web_app: { url: 'https://ageofblood.net' } }]],
};

/**
 * Сравнение secret_token вебхука без утечки по времени. Длины сторон могут
 * отличаться (заголовок присылает кто угодно), поэтому сначала хэшируем обе
 * стороны sha256 — timingSafeEqual требует равной длины буферов.
 */
function webhookSecretEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function registerTelegramWebhook(app, deps) {
  // Точки инъекции для тестов.
  const answerPreCheckout = deps.answerPreCheckout || answerPreCheckoutQuery;
  const claimRef = deps.claimPaymentRef || bindPaymentRef;
  const grant = deps.grantPersistVerify || grantPersistVerify;
  const sendPhoto = deps.sendPhoto || sendPhotoApi;
  const sendMessage = deps.sendMessage || sendMessageApi;
  const getStartPhotoFileId = deps.getStartPhotoFileId || storage.getStartPhotoFileId;
  const setStartPhotoFileId = deps.setStartPhotoFileId || storage.setStartPhotoFileId;

  /**
   * /start — гибридная доставка картинки: сохранённый file_id (быстро, без
   * похода на наш сайт) → прямой URL (Telegram сам скачает и вернёт свой
   * file_id, кэшируем его на будущее) → голый текст с той же подписью и
   * кнопкой, если и URL не удалось отправить. Каждая ступень падает на
   * следующую, а не молчит: /start не должен оставлять бота немым.
   *
   * @param {string} botToken — токен ТОГО бота, что прислал апдейт (боевой
   *   или dev), выбирается в роуте по совпавшему secret_token — см. ниже.
   */
  async function handleStartCommand(message, botToken) {
    const chatId = message.chat?.id;
    if (!botToken || !chatId) return;

    const savedFileId = await getStartPhotoFileId().catch((e) => {
      console.error('[telegram-webhook] /start: чтение сохранённого file_id упало:', e.message);
      return null;
    });
    if (savedFileId) {
      const byFileId = await sendPhoto({
        botToken, chatId, photo: savedFileId, caption: START_CAPTION, replyMarkup: START_REPLY_MARKUP,
      });
      if (byFileId.ok) return;
      // Сохранённый file_id мог протухнуть (картинку удалили на стороне
      // Telegram) — не сдаёмся, пробуем URL как для первого раза.
      console.error('[telegram-webhook] /start: sendPhoto по file_id не удался, пробуем URL:', byFileId.error);
    }

    const photoUrl = process.env.TELEGRAM_START_PHOTO_URL || DEFAULT_START_PHOTO_URL;
    const byUrl = await sendPhoto({
      botToken, chatId, photo: photoUrl, caption: START_CAPTION, replyMarkup: START_REPLY_MARKUP,
    });
    if (byUrl.ok) {
      if (byUrl.fileId) {
        await setStartPhotoFileId(byUrl.fileId).catch((e) => {
          console.error('[telegram-webhook] /start: не удалось сохранить file_id:', e.message);
        });
      }
      return;
    }
    console.error('[telegram-webhook] /start: sendPhoto по URL не удался, отправляем текст без картинки:', byUrl.error);

    const byText = await sendMessage({ botToken, chatId, text: START_CAPTION, replyMarkup: START_REPLY_MARKUP });
    if (!byText.ok) {
      console.error('[telegram-webhook] /start: текстовый fallback тоже не удался:', byText.error);
    }
  }

  // botToken — тот бот, что прислал апдейт (боевой или dev); выбирается в роуте
  // по совпавшему secret_token (см. комментарий над app.post ниже).
  async function handlePreCheckout(q, botToken) {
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

  // botToken не используется этим хендлером сегодня (выдача идёт через grant(),
  // не через Bot API), но принимается для симметрии с остальными хендлерами —
  // если когда-нибудь понадобится ответить покупателю сообщением (чек и т.п.),
  // источник токена уже прокинут, а не читается заново из process.env.
  async function handleSuccessfulPayment(message, botToken) {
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
      if (!claim.ok && claim.storageError) {
        // claimPaymentRef fail-closed: KV недоступен — дубль charge id не
        // проверить. Не выдаём и не молчим (вебхук всегда отвечает 200, ретрая
        // от Telegram не будет): помечаем заказ для сверки — деньги списаны.
        await markOrderNeedsReview(order.orderId, 'PAYMENT_REF_STORAGE_UNAVAILABLE');
        return;
      }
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
    if (!conf.ok) {
      // ORDER_CONFIRM_SAVE_FAILED — деньги списаны (мы дошли до этой точки),
      // но сама запись подтверждения в KV не устояла: заказ иначе молча остаётся
      // 'pending', неотличимым от невыполненной оплаты. Остальные !ok-случаи
      // (заказ уже в другом статусе и т.п.) — доставленный повторно апдейт,
      // ничего делать не нужно.
      if (conf.code === 'ORDER_CONFIRM_SAVE_FAILED') {
        await markOrderNeedsReview(order.orderId, conf.code);
      }
      return;
    }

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
    // Секрет проверяется ДО любой обработки тела апдейта. Preview обслуживает
    // два бота (боевой и DevBot) на ОДНОМ URL вебхука: каждый настроен через
    // свой secret_token (см. setWebhook), поэтому по совпавшему заголовку сразу
    // известно, каким токеном отвечать — апдейт сам по себе бота не называет
    // (в отличие от initData, там роль этого различителя играет hash). На проде
    // DEV-пара не задана — filter(Boolean) схлопывает список к одной паре,
    // поведение то же, что было до этой правки.
    const header = req.headers['x-telegram-bot-api-secret-token'] || '';
    const botPairs = [
      [process.env.TELEGRAM_WEBHOOK_SECRET || '', process.env.TELEGRAM_BOT_TOKEN || ''],
      [process.env.TELEGRAM_WEBHOOK_SECRET_DEV || '', process.env.TELEGRAM_BOT_TOKEN_DEV || ''],
    ].filter(([s, t]) => s && t);
    const matched = header ? botPairs.find(([s]) => webhookSecretEqual(s, header)) : null;
    if (!matched) {
      return res.status(401).json({ ok: false });
    }
    const botToken = matched[1];

    const update = req.body || {};
    try {
      if (update.pre_checkout_query) {
        await handlePreCheckout(update.pre_checkout_query, botToken);
      } else if (update.message && update.message.successful_payment) {
        await handleSuccessfulPayment(update.message, botToken);
      } else if (update.message && typeof update.message.text === 'string' && update.message.text.trim() === '/start') {
        await handleStartCommand(update.message, botToken);
      }
      // Прочие типы апдейтов игнорируем — боту нужны только платёжные и /start.
    } catch (e) {
      // Токенов/секретов в сообщении нет — это наша внутренняя ошибка.
      console.error('[telegram-webhook]', e.message);
    }
    // Всегда 200: иначе Telegram будет ретраить апдейт бесконечно.
    res.json({ ok: true });
  });
}

module.exports = { registerTelegramWebhook };
