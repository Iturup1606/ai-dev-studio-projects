/**
 * «Мои заказы» real-магазина — UI-статусы заказа и безопасная сериализация
 * для игрока. Чистые функции без express — юнит-тестируются напрямую.
 *
 * UI-статусы (понятные игроку, маппятся из внутренних):
 * - awaiting_payment — заказ создан, оплаты ещё нет
 * - verifying        — платёж найден/подтверждён, идёт проверка и выдача
 * - delivered        — товар выдан
 * - under_review     — платёж ищется по истории кошелька, награда не потеряна
 * - expired          — заказ истёк без оплаты
 */
const storage = require('./storage');

/** Повторная проверка заказа — не чаще одного раза в 60 секунд на игрока. */
const RECHECK_COOLDOWN_MS = 60 * 1000;
/** Pending без оплаты старше 30 минут считается истёкшим для игрока. */
const PENDING_EXPIRE_MS = 30 * 60 * 1000;

const RECHECK_KEY_PREFIX = 'aob:shop:recheck:';
// Локальный fallback, когда KV не настроен (dev/тесты).
const memoryCooldown = new Map();

/**
 * Внутренние поля заказа → UI-статус.
 * Приоритет: delivered > under_review > verifying > expired > awaiting_payment.
 */
function toUiOrderStatus(order, now = Date.now()) {
  if (!order) return 'expired';
  if (order.status === 'fulfilled') return 'delivered';
  if (order.recoveryStatus === 'needs_review') return 'under_review';
  // Оплачен (подтверждён или подпись уже известна), но награда ещё не выдана.
  const paid = order.status === 'confirmed' || !!(order.txSignature || order.transactionSignature);
  if (paid) return 'verifying';
  // Авто-восстановление уже ищет платёж on-chain.
  if (order.recoveryStatus === 'searching') return 'verifying';
  if (order.status === 'expired' || order.status === 'failed') return 'expired';
  if (order.status === 'pending' && now - (order.createdAt || 0) > PENDING_EXPIRE_MS) return 'expired';
  return 'awaiting_payment';
}

/** Только первые 8 символов подписи — полная подпись игроку не нужна. */
function shortTxSignature(sig) {
  const s = String(sig || '');
  return s ? `${s.slice(0, 8)}...` : null;
}

/**
 * Безопасный payload заказа для «Моих заказов»: никаких служебных полей
 * (amountRaw, memo, treasury, expectedAmount) и полных подписей транзакций.
 */
function publicMyOrder(order, now = Date.now()) {
  return {
    orderId: order.orderId,
    productId: order.productId || null,
    productName: order.productName || null,
    category: order.category || null,
    currency: order.currency || null,
    amount: order.amount ?? null,
    status: toUiOrderStatus(order, now),
    recoveryStatus: order.recoveryStatus || null,
    createdAt: order.createdAt || null,
    transactionSignature: shortTxSignature(order.transactionSignature || order.txSignature),
    catalogVersion: order.catalogVersion || null,
    // Что начислено — для экрана деталей у статуса «Выдано».
    rewardSnapshot: order.rewardSnapshot || null,
  };
}

let redisClient = null;
function getRedis() {
  if (!storage.useKv) return null;
  if (!redisClient) {
    try {
      const { Redis } = require('@upstash/redis');
      const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
      const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
      if (url && token) redisClient = new Redis({ url, token });
    } catch { /* fallback на память */ }
  }
  return redisClient;
}

/**
 * Фиксирует попытку recheck. Возвращает { ok: true }, если проверку можно
 * запускать, иначе { ok: false, retryAfterMs }. KV: SET NX PX — атомарно
 * между serverless-инстансами; без KV — per-instance память (деградация
 * приемлема: тяжёлый путь и так строго ограничен бюджетами RPC).
 */
async function checkRecheckCooldown(userId) {
  const key = `${RECHECK_KEY_PREFIX}${String(userId)}`;
  const redis = getRedis();
  if (redis) {
    try {
      const set = await redis.set(key, '1', { nx: true, px: RECHECK_COOLDOWN_MS });
      if (set === 'OK') return { ok: true };
      const ttl = await redis.pttl(key);
      return { ok: false, retryAfterMs: ttl > 0 ? ttl : RECHECK_COOLDOWN_MS };
    } catch { /* KV недоступен — ниже fallback на память */ }
  }
  const now = Date.now();
  const last = memoryCooldown.get(String(userId)) || 0;
  if (now - last < RECHECK_COOLDOWN_MS) {
    return { ok: false, retryAfterMs: RECHECK_COOLDOWN_MS - (now - last) };
  }
  memoryCooldown.set(String(userId), now);
  return { ok: true };
}

/** Сброс in-memory cooldown (тесты). */
function resetRecheckCooldownMemory(userId) {
  if (userId == null) memoryCooldown.clear();
  else memoryCooldown.delete(String(userId));
}

module.exports = {
  RECHECK_COOLDOWN_MS,
  PENDING_EXPIRE_MS,
  toUiOrderStatus,
  shortTxSignature,
  publicMyOrder,
  checkRecheckCooldown,
  resetRecheckCooldownMemory,
};
