/**
 * Telegram Bot API — исходящие сообщения бота (backend-only).
 *
 * Дисциплина токена та же, что в telegram-stars.js: TELEGRAM_BOT_TOKEN виден
 * только в URL запроса, наружу (логи/ошибки/ответ) не просачивается.
 */

const DEFAULT_TIMEOUT_MS = 5000;

/**
 * @param {object} args
 * @param {string} args.botToken
 * @param {number|string} args.chatId
 * @param {string} args.photo        file_id ИЛИ прямой http(s) URL — Bot API
 *                                    сам определяет тип по значению поля.
 * @param {string} [args.caption]
 * @param {object} [args.replyMarkup] передаётся как обычный объект — тело
 *                                    запроса целиком JSON, вложенный объект
 *                                    сериализуется вместе с ним.
 * @returns {Promise<{ok:boolean, fileId?:string|null, error?:string, code?:string}>}
 *          fileId — file_id самого большого варианта присланной картинки
 *          (result.photo — массив размеров по возрастанию, берём последний),
 *          чтобы вызывающий мог закэшировать его для следующих отправок.
 */
async function sendPhoto({
  botToken, chatId, photo, caption, replyMarkup,
  fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (!botToken) return { ok: false, error: 'TELEGRAM_BOT_TOKEN не задан', code: 'BOT_NOT_CONFIGURED' };
  if (!chatId || !photo) return { ok: false, error: 'chatId/photo обязательны', code: 'SEND_PHOTO_INVALID_ARGS' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendPhoto`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        photo,
        ...(caption ? { caption } : {}),
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) {
      return { ok: false, error: data?.description || `HTTP ${resp.status}`, code: 'SEND_PHOTO_FAILED' };
    }
    const sizes = data.result?.photo || [];
    const fileId = sizes.length ? sizes[sizes.length - 1].file_id : null;
    return { ok: true, fileId };
  } catch (e) {
    const isTimeout = e?.name === 'AbortError';
    return { ok: false, error: isTimeout ? 'timeout' : String(e.message), code: 'SEND_PHOTO_FAILED' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Текстовый fallback — используется, когда отправка картинки (ни сохранённым
 * file_id, ни прямым URL) не удалась: /start не должен остаться совсем без
 * ответа бота.
 *
 * @param {object} args
 * @param {string} args.botToken
 * @param {number|string} args.chatId
 * @param {string} args.text
 * @param {object} [args.replyMarkup]
 */
async function sendMessage({
  botToken, chatId, text, replyMarkup,
  fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (!botToken) return { ok: false, error: 'TELEGRAM_BOT_TOKEN не задан', code: 'BOT_NOT_CONFIGURED' };
  if (!chatId || !text) return { ok: false, error: 'chatId/text обязательны', code: 'SEND_MESSAGE_INVALID_ARGS' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) {
      return { ok: false, error: data?.description || `HTTP ${resp.status}`, code: 'SEND_MESSAGE_FAILED' };
    }
    return { ok: true };
  } catch (e) {
    const isTimeout = e?.name === 'AbortError';
    return { ok: false, error: isTimeout ? 'timeout' : String(e.message), code: 'SEND_MESSAGE_FAILED' };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { sendPhoto, sendMessage };
