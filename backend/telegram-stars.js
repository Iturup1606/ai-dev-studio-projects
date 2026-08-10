/**
 * Telegram Bot API — Stars invoicing (backend-only).
 *
 * The bot token is read from TELEGRAM_BOT_TOKEN by the caller and used ONLY in
 * the request URL; it never appears in logs, errors or responses — failures
 * carry just the Telegram API description (same discipline as Helius RPC key).
 */

const DEFAULT_TIMEOUT_MS = 5000;

/**
 * @param {object} args
 * @param {string} args.botToken
 * @param {string} args.title        invoice title (Telegram limit: 32 chars)
 * @param {string} [args.description]
 * @param {string} args.payload      invoice payload — the orderId, the only
 *                                   payment↔order link (memo analogue in crypto)
 * @param {number} args.starsPrice   whole Stars (XTR has no decimals)
 * @param {Function} [args.fetchImpl] injected in tests
 * @param {number} [args.timeoutMs]
 * @returns {Promise<{ok:boolean, link?:string, error?:string, code?:string}>}
 */
async function createStarsInvoiceLink({
  botToken, title, description, payload, starsPrice,
  fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (!botToken) {
    return { ok: false, error: 'TELEGRAM_BOT_TOKEN не задан', code: 'STARS_NOT_CONFIGURED' };
  }
  const amount = Math.round(Number(starsPrice));
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'Некорректная цена в Stars', code: 'STARS_PRICE_INVALID' };
  }
  const label = String(title).slice(0, 32);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(`https://api.telegram.org/bot${botToken}/createInvoiceLink`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: label,
        description: String(description || title).slice(0, 255),
        payload: String(payload),
        currency: 'XTR',
        prices: [{ label, amount }],
      }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok || typeof data.result !== 'string') {
      return { ok: false, error: data?.description || `HTTP ${resp.status}`, code: 'STARS_INVOICE_FAILED' };
    }
    return { ok: true, link: data.result };
  } catch (e) {
    const isTimeout = e?.name === 'AbortError';
    return { ok: false, error: isTimeout ? 'timeout' : String(e.message), code: 'STARS_INVOICE_FAILED' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * answerPreCheckoutQuery — Telegram requires the answer within 10 seconds of
 * the pre_checkout_query or the payment is cancelled; our timeout stays well
 * below that. Token discipline: same as createStarsInvoiceLink.
 *
 * @param {object} args
 * @param {string} args.botToken
 * @param {string} args.queryId      pre_checkout_query.id
 * @param {boolean} args.ok
 * @param {string} [args.errorMessage] required by Telegram when ok=false
 */
async function answerPreCheckoutQuery({
  botToken, queryId, ok, errorMessage,
  fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (!botToken) return { ok: false, error: 'TELEGRAM_BOT_TOKEN не задан', code: 'STARS_NOT_CONFIGURED' };
  const body = ok
    ? { pre_checkout_query_id: String(queryId), ok: true }
    : { pre_checkout_query_id: String(queryId), ok: false, error_message: String(errorMessage || 'Платёж отклонён') };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(`https://api.telegram.org/bot${botToken}/answerPreCheckoutQuery`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) {
      return { ok: false, error: data?.description || `HTTP ${resp.status}`, code: 'STARS_PRECHECKOUT_FAILED' };
    }
    return { ok: true };
  } catch (e) {
    const isTimeout = e?.name === 'AbortError';
    return { ok: false, error: isTimeout ? 'timeout' : String(e.message), code: 'STARS_PRECHECKOUT_FAILED' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * refundStarPayment — seller-initiated Stars refund (Bot API has NO incoming
 * refund update; the seller calls this). user_id is the TELEGRAM id of the
 * buyer (message.from.id at payment time), not our internal userId.
 * Token discipline: same as the other Bot API calls here.
 */
async function refundStarPayment({
  botToken, userId, chargeId,
  fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (!botToken) return { ok: false, error: 'TELEGRAM_BOT_TOKEN не задан', code: 'STARS_NOT_CONFIGURED' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(`https://api.telegram.org/bot${botToken}/refundStarPayment`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        user_id: Number(userId),
        telegram_payment_charge_id: String(chargeId),
      }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) {
      return { ok: false, error: data?.description || `HTTP ${resp.status}`, code: 'STARS_REFUND_FAILED' };
    }
    return { ok: true };
  } catch (e) {
    const isTimeout = e?.name === 'AbortError';
    return { ok: false, error: isTimeout ? 'timeout' : String(e.message), code: 'STARS_REFUND_FAILED' };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { createStarsInvoiceLink, answerPreCheckoutQuery, refundStarPayment };
