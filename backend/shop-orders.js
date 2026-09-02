/**
 * Real shop order persistence — separate from BLOOD devnet.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getRealShopConfig } = require('./shop-config');
const { getRealShopProduct, isCryptoProduct, supportsStars, CATALOG_VERSION } = require('./shop-catalog');
const { currentSeasonInfo } = require('./pvp-season');
const {
  loadShopOrder, saveShopOrder, claimTxSignature, loadOrderIdByTxSignature,
  claimPaymentRef, loadOrderIdByPaymentRef,
} = require('./storage');
const { buildQuote, computeFinalPriceUsd, getStarsPrice } = require('./shop-pricing');
const { getSolUsdPrice } = require('./sol-price-service');
const { isPassUpgrade } = require('./shop-fulfillment');

const ORDERS_FILE = path.join(__dirname, 'shop-orders-data.json');
const ordersById = new Map();
let loaded = false;

function buildOrderMemo(orderId) {
  return `Age of Blood|order:${orderId}`;
}

function parseMemoOrderId(memo) {
  if (!memo || typeof memo !== 'string') return null;
  const match = memo.match(/order:([a-zA-Z0-9_-]+)/);
  return match ? match[1] : null;
}

function usdcToRaw(amount, decimals = 6) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return '0';
  return BigInt(Math.round(n * 10 ** decimals)).toString();
}

function solToLamports(sol) {
  const n = Number(sol);
  if (!Number.isFinite(n) || n <= 0) return '0';
  return BigInt(Math.round(n * 1e9)).toString();
}

function createOrderId() {
  return `ord_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function loadOrdersFromDisk() {
  if (loaded) return;
  loaded = true;
  try {
    if (!fs.existsSync(ORDERS_FILE)) return;
    const parsed = JSON.parse(fs.readFileSync(ORDERS_FILE, 'utf8'));
    const list = parsed?.orders || [];
    list.forEach((o) => { if (o?.orderId) ordersById.set(o.orderId, o); });
  } catch (e) {
    console.warn('[shop-orders] load failed:', e.message);
  }
}

function persistOrdersToDisk() {
  try {
    const orders = [...ordersById.values()].slice(-5000);
    fs.writeFileSync(ORDERS_FILE, JSON.stringify({ orders, savedAt: Date.now() }, null, 0));
  } catch (e) {
    console.warn('[shop-orders] save failed:', e.message);
  }
}

/**
 * `fresh` mirrors findUser(userId, {fresh}) in server.js: the per-instance
 * `ordersById` cache never expires on its own, so a warm instance that cached
 * an order BEFORE another instance/request confirmed or fulfilled it would
 * otherwise keep handing out that stale snapshot forever. That is exactly what
 * let a heavy-recovery bookkeeping write (noteRecoveryAttempt) clobber a Stars
 * order's already-'confirmed' state back to a stale 'pending' copy in
 * production (see fix/order-consistency-guards). Orders carry no version
 * counter (unlike user profiles' _storageVersion), so there is no gate to
 * apply beyond "always re-read" — callers about to overwrite the WHOLE object
 * must pass {fresh:true} first.
 */
async function getOrder(orderId, { fresh = false } = {}) {
  loadOrdersFromDisk();
  if (!fresh && ordersById.has(orderId)) return ordersById.get(orderId);
  // Cross-instance / cold-start recovery: orders live in KV (one key per order).
  const kvOrder = await loadShopOrder(orderId);
  if (kvOrder) {
    ordersById.set(orderId, kvOrder);
    return kvOrder;
  }
  // KV has nothing (local/file mode, or a genuinely unknown id) — fall back to
  // whatever this instance already cached rather than reporting a real order missing.
  if (fresh && ordersById.has(orderId)) return ordersById.get(orderId);
  return null;
}

/**
 * Which order owns an on-chain signature. Backed by the KV index (`aob:shop:txsig:*`)
 * so it keeps working after a serverless cold start — the old in-memory scan of
 * `ordersById` was empty on every fresh lambda, making the "signature already used
 * by another order" guard silently useless in production.
 * @returns {Promise<string|null>} owning orderId
 */
async function findOrderIdByTxSignature(signature) {
  if (!signature) return null;
  const fromKv = await loadOrderIdByTxSignature(signature);
  if (fromKv) return fromKv;
  // Local/file mode fallback (no KV configured).
  loadOrdersFromDisk();
  for (const o of ordersById.values()) {
    if (o.txSignature === signature) return o.orderId;
  }
  return null;
}

/**
 * Bind a signature to an order atomically. Fails only when another order already
 * owns it; re-claiming for the SAME order is safe (confirm/reconcile retries).
 */
async function bindTxSignature(signature, orderId) {
  return claimTxSignature(signature, orderId);
}

/**
 * Generic payment-reference binding, namespaced by prefix ('txsig' for crypto,
 * 'tgcharge' for Telegram Stars telegram_payment_charge_id). Same SET NX
 * semantics as bindTxSignature — one payment reference, one order, ever.
 */
async function bindPaymentRef(prefix, ref, orderId) {
  return claimPaymentRef(prefix, ref, orderId);
}

/** Which order owns a payment reference (KV first, local fallback). */
async function findOrderIdByPaymentRef(prefix, ref) {
  if (!ref) return null;
  const fromKv = await loadOrderIdByPaymentRef(prefix, ref);
  if (fromKv) return fromKv;
  loadOrdersFromDisk();
  for (const o of ordersById.values()) {
    if (prefix === 'txsig' && o.txSignature === ref) return o.orderId;
    if (prefix === 'tgcharge' && o.telegramPaymentChargeId === ref) return o.orderId;
  }
  return null;
}

/** Backoff schedule for automatic heavy recovery attempts. */
const RECOVERY_BACKOFF_MS = [60 * 1000, 5 * 60 * 1000, 30 * 60 * 1000];
const RECOVERY_MAX_AUTO_ATTEMPTS = 3;

/**
 * Record a heavy-recovery attempt on the order and schedule the next one with
 * backoff. After RECOVERY_MAX_AUTO_ATTEMPTS the order stops being retried on every
 * login and is flagged `needs_review` — NOT lost: admin recovery still works, and a
 * payment that is found is always granted regardless of the attempt count.
 */
async function noteRecoveryAttempt(order, errorCode, now = Date.now()) {
  if (!order?.orderId) return;
  // Freshness gate: this is a full-object overwrite (saveShopOrder replaces the
  // whole KV record) — re-confirm against KV first so a status written by a
  // different instance/request in the meantime (e.g. a webhook that just
  // confirmed the same order) is never clobbered by this bookkeeping write.
  const current = await getOrder(order.orderId, { fresh: true }) || order;
  current.reconcileAttempts = (current.reconcileAttempts || 0) + 1;
  current.lastReconcileAt = now;
  current.lastReconcileErrorCode = errorCode || null;
  const idx = Math.min(current.reconcileAttempts - 1, RECOVERY_BACKOFF_MS.length - 1);
  current.nextReconcileAt = now + RECOVERY_BACKOFF_MS[idx];
  current.recoveryStatus = current.reconcileAttempts >= RECOVERY_MAX_AUTO_ATTEMPTS
    ? 'needs_review'
    : 'searching';
  ordersById.set(current.orderId, current);
  persistOrdersToDisk();
  await saveShopOrder(current);
  // Keep the caller's reference in sync — recoverPendingOrders reads
  // order.reconcileAttempts/recoveryStatus off the same object right after this call.
  if (current !== order) Object.assign(order, current);
}

/**
 * Игрок сам нажал «проверить платёж» по этому заказу (1.9.41).
 *
 * Без этой отметки заказ, брошенный на экране оплаты, и заказ, по которому
 * игрок настаивает, что заплатил, неотличимы: заказ заводится в момент
 * нажатия «купить», ДО оплаты, а фоновое восстановление гоняется по всем
 * pending-заказам при каждом открытии магазина. Три пустых поиска — и
 * брошенная корзина получала needs_review наравне с реальным спором.
 */
async function markPlayerClaimed(order, now = Date.now()) {
  if (!order?.orderId) return;
  const current = await getOrder(order.orderId, { fresh: true }) || order;
  if (current.playerClaimedAt) {
    if (current !== order) Object.assign(order, current);
    return;
  }
  current.playerClaimedAt = now;
  ordersById.set(current.orderId, current);
  persistOrdersToDisk();
  await saveShopOrder(current);
  if (current !== order) Object.assign(order, current);
}

/** True when an order is due for another automatic heavy recovery attempt. */
function isRecoveryDue(order, now = Date.now()) {
  if (!order) return false;
  if (order.recoveryStatus === 'needs_review') return false;
  if (order.nextReconcileAt && now < order.nextReconcileAt) return false;
  return true;
}

async function createOrder({ userId, productId, currency, lordLevel, isUpgrade = false }) {
  loadOrdersFromDisk();
  const cfg = getRealShopConfig();
  if (!cfg.paymentsReady) {
    return { ok: false, error: 'Real shop не настроен на сервере', code: 'REAL_SHOP_DISABLED' };
  }
  // Level gate — real (SOL/USDC) purchases unlock at cfg.minLordLevel. The level
  // is passed in by the route from the SERVER-SIDE persisted profile (never the
  // request body), so a client cannot spoof it. No order/orderId is created for
  // players below the threshold.
  const currentLevel = Number.isFinite(Number(lordLevel)) ? Number(lordLevel) : 1;
  if (currentLevel < cfg.minLordLevel) {
    return {
      ok: false,
      code: 'SHOP_LEVEL_REQUIRED',
      requiredLevel: cfg.minLordLevel,
      currentLevel,
      error: `Реальные покупки открываются с ${cfg.minLordLevel}-го уровня. Пройдите обучение и улучшите героя.`,
    };
  }
  // Guard before creating an order (single source of truth = REAL_SHOP_TREASURY_ADDRESS):
  // payments only on mainnet-beta, never devnet, and treasury must be a valid pubkey.
  if (cfg.network !== 'mainnet-beta') {
    return { ok: false, error: 'Оплата доступна только в сети mainnet-beta', code: 'REAL_SHOP_NETWORK_INVALID' };
  }
  if (!cfg.treasuryValid || !cfg.treasuryAddress) {
    return { ok: false, error: 'Treasury-адрес магазина не настроен', code: 'REAL_SHOP_TREASURY_INVALID' };
  }

  const product = getRealShopProduct(productId);
  if (!product) return { ok: false, error: 'Товар не найден' };
  if (!isCryptoProduct(product)) {
    return { ok: false, error: 'Товар покупается за алмазы' };
  }
  // starsOnly-товары резолвятся (для Stars-контура и истории), но крипто-заказ
  // на них создавать нельзя — иначе прямой POST обошёл бы скрытие из витрины.
  if (product.starsOnly) {
    return { ok: false, error: 'Товар доступен только за Telegram Stars', code: 'STARS_ONLY' };
  }
  if (!cfg.usdcEnabled && currency === 'USDC') return { ok: false, error: 'USDC отключён' };
  if (!cfg.solEnabled && currency === 'SOL') return { ok: false, error: 'SOL отключён' };

  // Single source of truth = priceUsd. For SOL we fetch a LIVE SOL/USD rate here
  // (never a hardcoded catalog value, never a client-supplied amount) and lock
  // it into the order. The discount is baked into finalPriceUsd exactly once by
  // buildQuote and never re-applied after currency conversion.
  let solUsdPrice = null;
  if (currency === 'SOL') {
    try {
      const q = await getSolUsdPrice();
      solUsdPrice = q.price;
    } catch (e) {
      return {
        ok: false,
        error: 'Курс SOL/USD временно недоступен — попробуйте позже или оплатите USDC',
        code: 'SOL_PRICE_UNAVAILABLE',
      };
    }
  }

  const now = Date.now();
  // SOL quote is locked for a short window (rate risk); USDC has no rate risk.
  const quoteTtlMs = currency === 'SOL' ? cfg.solQuoteTtlMs : cfg.orderTtlMs;
  // Upgrade pricing is decided SERVER-side from the player's profile; the client
  // can never ask for the cheaper upgrade price.
  const priceUsdOverride = isUpgrade && product.upgradePriceUsd ? product.upgradePriceUsd : null;
  const quoted = buildQuote(product, currency, {
    solUsdPrice,
    usdcDecimals: cfg.usdcDecimals,
    quoteTtlMs,
    now,
    priceUsdOverride,
  });
  if (!quoted.ok) return { ok: false, error: quoted.error };
  const q = quoted.quote;

  const orderId = createOrderId();
  // expectedAmount/amountRaw are computed server-side from priceUsd for this
  // orderId — never taken from the frontend.
  const expectedAmount = q.amountRaw;
  const order = {
    orderId,
    userId,
    productId,
    productName: product.name,
    category: product.category,
    // Payment provider is always Solana for real-money orders.
    provider: 'solana',
    currency,
    network: cfg.network,
    // Human-readable charge in the paid currency (USDC dollars or SOL amount).
    amount: q.displayAmount,
    // --- USD single-source-of-truth quote (snapshotted + audited) ---
    priceUsd: q.priceUsd,
    finalPriceUsd: q.finalPriceUsd,
    discountPercent: q.discountPercent,
    solUsdPrice: q.solUsdPrice,
    solAmount: q.solAmount,
    amountLamports: q.amountLamports,
    quotedAt: q.quotedAt,
    quoteExpiresAt: q.expiresAt,
    // Explicit audit fields. amountRaw/recipientAddress/txSignature are kept as
    // internal aliases used by the payment verifier and the frontend payload.
    expectedAmount,
    amountRaw: expectedAmount,
    receivedAmount: null,
    treasuryAddress: cfg.treasuryAddress,
    recipientAddress: cfg.treasuryAddress,
    transactionSignature: null,
    txSignature: null,
    // Buyer wallet is captured from the verified on-chain transaction.
    buyerWallet: null,
    seasonId: currentSeasonInfo().seasonId,
    usdcMint: currency === 'USDC' ? cfg.usdcMint : null,
    memo: buildOrderMemo(orderId),
    status: 'pending',
    walletAddress: null,
    createdAt: now,
    // A SOL order expires when its locked quote lapses so a stale-rate payment
    // can't be submitted; the player simply re-orders to get a fresh quote.
    expiresAt: now + quoteTtlMs,
    confirmedAt: null,
    fulfilledAt: null,
    // Immutable snapshot of what was SOLD. Fulfillment reads rewardSnapshot, so a
    // later catalog/price change never rewrites an existing order's reward.
    catalogVersion: CATALOG_VERSION,
    rewardSnapshot: JSON.parse(JSON.stringify(product.reward || {})),
    isUpgrade: !!isUpgrade,
    reward: product.reward,
    oneTime: !!product.oneTime,
  };

  // The orderId must be recoverable from the memo — it is the only link between
  // the on-chain payment and this order. A memo that can't round-trip is an order
  // CREATION failure, never a confirm-time surprise.
  if (parseMemoOrderId(order.memo) !== orderId) {
    console.error('[shop-createOrder] memo does not round-trip', JSON.stringify({ orderId, memo: order.memo }));
    return { ok: false, error: 'Ошибка создания платежа: не удалось сформировать memo заказа', code: 'MEMO_BUILD_FAILED' };
  }

  ordersById.set(orderId, order);
  persistOrdersToDisk();
  await saveShopOrder(order);
  console.log('[shop-createOrder]', JSON.stringify({
    orderId,
    userIdShort: `${String(userId).slice(0, 5)}…${String(userId).slice(-3)}`,
    productId, currency, memo: order.memo,
    expectedAmount: order.expectedAmount,
    recipientShort: `${cfg.treasuryAddress.slice(0, 4)}…${cfg.treasuryAddress.slice(-4)}`,
  }));
  return { ok: true, order };
}

/**
 * Telegram Stars order — same persistence and audit discipline as createOrder,
 * but no chain/memo: the payment↔order link is invoicePayload (= orderId),
 * which goes into createInvoiceLink and comes back in
 * successful_payment.invoice_payload. The Stars amount is taken from the
 * catalog (starsPrice), never from the client. XTR has no decimals.
 */
async function createStarsOrder({ userId, productId, user = null, now = Date.now() }) {
  loadOrdersFromDisk();
  const cfg = getRealShopConfig();
  const product = getRealShopProduct(productId);
  if (!product) return { ok: false, error: 'Товар не найден' };
  const fullStarsPrice = getStarsPrice(product);
  if (!supportsStars(product) || !fullStarsPrice) {
    return { ok: false, error: 'Товар не продаётся за Telegram Stars', code: 'NOT_STARS_PRODUCT' };
  }
  // Апгрейд пасса (Gold→Diamond): владелец Gold доплачивает только разницу,
  // как и в крипто-контуре (priceUsdOverride). Решение — только на сервере,
  // по профилю игрока; клиент цену не присылает. Без user (старые вызовы)
  // считаем по полной цене.
  const isUpgrade = user ? isPassUpgrade(user, product) : false;
  const starsPrice = isUpgrade && Number(product.upgradeStarsPrice) > 0
    ? Math.round(Number(product.upgradeStarsPrice))
    : fullStarsPrice;
  const { priceUsd, finalPriceUsd, discountPercent } = computeFinalPriceUsd(product);
  const orderId = createOrderId();
  const order = {
    orderId,
    userId,
    productId,
    productName: product.name,
    category: product.category,
    provider: 'telegram_stars',
    currency: 'XTR',
    network: null,
    // Human-readable charge in Stars (whole units).
    amount: starsPrice,
    // USD fields kept for the revenue audit trail only — not charged.
    priceUsd,
    finalPriceUsd,
    discountPercent,
    solUsdPrice: null,
    solAmount: null,
    amountLamports: null,
    quotedAt: now,
    quoteExpiresAt: null,
    expectedAmount: String(starsPrice),
    amountRaw: String(starsPrice),
    receivedAmount: null,
    treasuryAddress: null,
    recipientAddress: null,
    transactionSignature: null,
    txSignature: null,
    telegramPaymentChargeId: null,
    buyerWallet: null,
    seasonId: currentSeasonInfo().seasonId,
    usdcMint: null,
    memo: null,
    invoicePayload: orderId,
    status: 'pending',
    walletAddress: null,
    createdAt: now,
    expiresAt: now + cfg.orderTtlMs,
    confirmedAt: null,
    fulfilledAt: null,
    // Immutable snapshot of what was SOLD (same contract as crypto orders).
    catalogVersion: CATALOG_VERSION,
    rewardSnapshot: JSON.parse(JSON.stringify(product.reward || {})),
    isUpgrade: !!isUpgrade,
    reward: product.reward,
    oneTime: !!product.oneTime,
  };

  ordersById.set(orderId, order);
  persistOrdersToDisk();
  await saveShopOrder(order);
  console.log('[shop-createStarsOrder]', JSON.stringify({
    orderId,
    userIdShort: `${String(userId).slice(0, 5)}…${String(userId).slice(-3)}`,
    productId, starsPrice,
  }));
  return { ok: true, order };
}

async function markOrderConfirmed(orderId, { txSignature, walletAddress, receivedAmount, force = false }) {
  const order = await getOrder(orderId, { fresh: true });
  if (!order) return { ok: false, error: 'Заказ не найден' };
  if (order.status === 'confirmed') return { ok: true, order, alreadyConfirmed: true };
  // Recovery (force) confirms a genuine paid order even if 'expired'/'failed' —
  // the payment is verified on-chain (memo + exact amount + recipient) upstream.
  if (!force && order.status !== 'pending') return { ok: false, error: `Заказ в статусе ${order.status}` };
  if (!force && Date.now() > order.expiresAt) {
    order.status = 'expired';
    persistOrdersToDisk();
    await saveShopOrder(order);
    return { ok: false, error: 'Срок заказа истёк — создайте новый' };
  }

  // Bind the signature to THIS order in KV before confirming — survives cold
  // starts and blocks the same payment being spent on a second order.
  const bind = await bindTxSignature(txSignature, orderId);
  if (!bind.ok && bind.storageError) {
    // claimPaymentRef fail-closed: KV недоступен — дубль подписи не проверить.
    // Платёж on-chain не теряется: игрок повторит confirm или доберёт recovery.
    return { ok: false, error: 'Хранилище платёжных ссылок недоступно — повторите попытку', code: 'PAYMENT_REF_STORAGE_UNAVAILABLE' };
  }
  if (!bind.ok && bind.conflict) {
    return { ok: false, error: 'Транзакция уже использована для другого заказа', code: 'TX_SIGNATURE_TAKEN' };
  }

  order.status = 'confirmed';
  order.txSignature = txSignature;
  order.transactionSignature = txSignature;
  order.recoveryStatus = 'confirmed';
  // receivedAmount is the amount actually observed on the Mainnet transaction,
  // not a value supplied by the client.
  order.receivedAmount = receivedAmount != null ? String(receivedAmount) : order.expectedAmount;
  order.walletAddress = walletAddress;
  order.buyerWallet = walletAddress;
  order.confirmedAt = Date.now();
  ordersById.set(orderId, order);
  persistOrdersToDisk();
  await saveShopOrder(order);
  return { ok: true, order };
}

async function markOrderFulfilled(orderId) {
  const order = await getOrder(orderId, { fresh: true });
  if (!order) return;
  order.status = 'fulfilled';
  order.fulfilledAt = Date.now();
  ordersById.set(orderId, order);
  persistOrdersToDisk();
  await saveShopOrder(order);
}

/**
 * Stars-аналог markOrderConfirmed: без on-chain верификации платёж доказан
 * Telegram (successful_payment), charge id лежит в telegramPaymentChargeId,
 * анти-реплей — claimPaymentRef('tgcharge', …) в вебхуке, а не bindTxSignature.
 */
async function markStarsOrderConfirmed(orderId, { chargeId, receivedAmount, buyerTgUserId }) {
  const order = await getOrder(orderId, { fresh: true });
  if (!order) return { ok: false, error: 'Заказ не найден' };
  if (order.status === 'confirmed') return { ok: true, order, alreadyConfirmed: true };
  if (order.status !== 'pending') return { ok: false, error: `Заказ в статусе ${order.status}` };
  order.status = 'confirmed';
  order.telegramPaymentChargeId = chargeId || null;
  // Telegram user id плательщика (message.from.id) — нужен для refundStarPayment:
  // внутренний userId совпадает с tg id только у telegram-аккаунтов, не у гостей.
  if (buyerTgUserId) order.buyerTgUserId = String(buyerTgUserId);
  order.receivedAmount = receivedAmount != null ? String(receivedAmount) : order.expectedAmount;
  order.recoveryStatus = 'confirmed';
  order.confirmedAt = Date.now();
  ordersById.set(orderId, order);
  persistOrdersToDisk();
  // Результат ОБЯЗАТЕЛЬНО проверяется: раньше он молча отбрасывался, вызывающий
  // код (handleSuccessfulPayment) считал подтверждение устойчивым и шёл дальше
  // к выдаче, хотя в KV по факту могла остаться прежняя ('pending') запись —
  // ровно так застрял реальный заказ (см. fix/order-consistency-guards).
  //
  // saveShopOrder возвращает {ok:false} БЕЗ поля error и когда KV просто не
  // настроен (локальный режим — источник истины там persistOrdersToDisk() выше,
  // это штатно, не сбой) — эскалируем только genuine-ошибку записи (поле error
  // ставится исключительно в catch-ветке saveShopOrder).
  const saved = await saveShopOrder(order);
  if (!saved.ok && saved.error) {
    console.error('⚠️  markStarsOrderConfirmed: saveShopOrder failed', JSON.stringify({
      orderId, error: saved.error,
    }));
    return { ok: false, error: 'Не удалось сохранить подтверждение заказа', code: 'ORDER_CONFIRM_SAVE_FAILED' };
  }
  return { ok: true, order };
}

/**
 * Платёж подтверждён, но выдача не удалась — как recoveryStatus в крипто-контуре:
 * заказ НЕ failed (деньги получены), а помечен для ручного разбора/добивки.
 */
async function markOrderNeedsReview(orderId, code) {
  const order = await getOrder(orderId, { fresh: true });
  if (!order) return;
  order.recoveryStatus = 'needs_review';
  order.lastReconcileErrorCode = code || null;
  order.needsReviewAt = Date.now();
  ordersById.set(orderId, order);
  persistOrdersToDisk();
  await saveShopOrder(order);
}

/** Возврат завершён: алмазы списаны, Bot API принял refundStarPayment. */
async function markOrderRefunded(orderId) {
  const order = await getOrder(orderId, { fresh: true });
  if (!order) return;
  order.status = 'refunded';
  order.refundedAt = Date.now();
  ordersById.set(orderId, order);
  persistOrdersToDisk();
  await saveShopOrder(order);
}

/**
 * Алмазы уже списаны, но Bot API возврат не принял (или нет tg user id) —
 * деньги возвращаются вручную. Заказ НЕ refunded: саппорт должен его видеть.
 */
async function markOrderRefundPending(orderId, reason) {
  const order = await getOrder(orderId, { fresh: true });
  if (!order) return;
  order.status = 'refund_pending';
  order.refundPendingAt = Date.now();
  order.lastReconcileErrorCode = reason || null;
  ordersById.set(orderId, order);
  persistOrdersToDisk();
  await saveShopOrder(order);
}

async function markOrderFailed(orderId, reason) {
  const order = await getOrder(orderId, { fresh: true });
  if (!order) return;
  order.status = 'failed';
  order.failReason = reason;
  ordersById.set(orderId, order);
  persistOrdersToDisk();
  await saveShopOrder(order);
}

function listUserOrders(userId, limit = 20) {
  loadOrdersFromDisk();
  return [...ordersById.values()]
    .filter((o) => o.userId === userId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit)
    .map((o) => ({
      orderId: o.orderId,
      productId: o.productId,
      productName: o.productName,
      currency: o.currency,
      amount: o.amount,
      status: o.status,
      createdAt: o.createdAt,
      txSignature: o.txSignature,
    }));
}

function publicOrderPayload(order) {
  return {
    orderId: order.orderId,
    productId: order.productId,
    productName: order.productName,
    provider: order.provider || 'solana',
    currency: order.currency,
    network: order.network,
    amount: order.amount,
    // USD single-source-of-truth quote — lets the UI show the same USD price,
    // final price, converted amount and SOL/USD rate everywhere.
    priceUsd: order.priceUsd ?? null,
    finalPriceUsd: order.finalPriceUsd ?? null,
    discountPercent: order.discountPercent ?? null,
    solUsdPrice: order.solUsdPrice ?? null,
    solAmount: order.solAmount ?? null,
    amountLamports: order.amountLamports ?? null,
    quotedAt: order.quotedAt ?? null,
    quoteExpiresAt: order.quoteExpiresAt ?? null,
    expectedAmount: order.expectedAmount,
    receivedAmount: order.receivedAmount,
    amountRaw: order.amountRaw,
    treasuryAddress: order.treasuryAddress,
    recipientAddress: order.recipientAddress,
    buyerWallet: order.buyerWallet,
    seasonId: order.seasonId,
    usdcMint: order.usdcMint,
    memo: order.memo,
    status: order.status,
    transactionSignature: order.transactionSignature,
    expiresAt: order.expiresAt,
    createdAt: order.createdAt,
    confirmedAt: order.confirmedAt,
    fulfilledAt: order.fulfilledAt,
  };
}

module.exports = {
  buildOrderMemo,
  parseMemoOrderId,
  usdcToRaw,
  solToLamports,
  createOrder,
  createStarsOrder,
  getOrder,
  findOrderIdByTxSignature,
  bindTxSignature,
  findOrderIdByPaymentRef,
  bindPaymentRef,
  noteRecoveryAttempt,
  markPlayerClaimed,
  isRecoveryDue,
  RECOVERY_BACKOFF_MS,
  RECOVERY_MAX_AUTO_ATTEMPTS,
  markOrderConfirmed,
  markOrderFulfilled,
  markOrderFailed,
  markStarsOrderConfirmed,
  markOrderNeedsReview,
  markOrderRefunded,
  markOrderRefundPending,
  listUserOrders,
  publicOrderPayload,
};
