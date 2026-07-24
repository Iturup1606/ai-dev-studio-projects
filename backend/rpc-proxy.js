/**
 * Серверный JSON-RPC прокси для Solana (Real Shop).
 *
 * Контекст (регрессия аудита 1.5.0/1.5.2): приватный RPC-ключ Helius раньше
 * отдавался фронту в payload заказа и клиент ходил в блокчейн напрямую. Дыру
 * закрыли — ключ убрали из публичного ответа, но фронт остался без рабочего
 * RPC и свалился на публичный узел api.mainnet-beta.solana.com, который отдаёт
 * «403 Access forbidden» → любая покупка падала на getLatestBlockhash.
 *
 * Решение: браузерный @solana/web3.js Connection теперь указывает на этот
 * прокси. Прокси форвардит JSON-RPC в Helius с ключом НА СЕРВЕРЕ (ключ никогда
 * не попадает во фронт), пропуская только whitelist методов, нужных оплате.
 */

// Только методы, которые реально дёргает платёжный флоу браузера
// (frontend/src/utils/solanaPay.js) + служебные read-only, которые web3.js
// Connection может вызвать при сборке/подтверждении транзакции. sendTransaction
// — единственный «пишущий», и он требует уже подписанную клиентом транзакцию.
const RPC_METHOD_WHITELIST = new Set([
  'getLatestBlockhash',
  'isBlockhashValid',
  'getAccountInfo',
  'getMultipleAccounts',
  'getBalance',
  'getTokenAccountBalance',
  'getMinimumBalanceForRentExemption',
  'getFeeForMessage',
  'getSignatureStatuses',
  'getSignatureStatus',
  'getBlockHeight',
  'getSlot',
  'getEpochInfo',
  'getVersion',
  'getGenesisHash',
  'sendTransaction',
]);

const MAX_BATCH = 10; // защита от abuse: не форвардим гигантские батчи

/** Один элемент JSON-RPC валиден и метод разрешён? */
function isAllowedRpcCall(call) {
  return !!call
    && call.jsonrpc === '2.0'
    && typeof call.method === 'string'
    && RPC_METHOD_WHITELIST.has(call.method);
}

/**
 * Проверка тела запроса. Возвращает { ok, reason?, blockedMethod? }.
 * Поддерживает одиночный вызов и батч (массив), как это делает web3.js.
 */
function validateRpcBody(body) {
  if (Array.isArray(body)) {
    if (body.length === 0) return { ok: false, reason: 'empty batch' };
    if (body.length > MAX_BATCH) return { ok: false, reason: 'batch too large' };
    for (const call of body) {
      if (!isAllowedRpcCall(call)) {
        return { ok: false, reason: 'method not allowed', blockedMethod: call && call.method };
      }
    }
    return { ok: true };
  }
  if (!isAllowedRpcCall(body)) {
    return { ok: false, reason: 'method not allowed', blockedMethod: body && body.method };
  }
  return { ok: true };
}

/**
 * Express-хендлер прокси.
 * @param {() => string} getRpcUrl — вернуть текущий приватный RPC-URL (Helius) или ''.
 * @param {typeof fetch} [fetchImpl] — для тестов.
 */
function createRpcProxyHandler({ getRpcUrl, fetchImpl } = {}) {
  const doFetch = fetchImpl || fetch;
  return async function rpcProxyHandler(req, res) {
    const rpcUrl = (typeof getRpcUrl === 'function' ? getRpcUrl() : '') || '';
    if (!rpcUrl) {
      // Payments не настроены (нет REAL_SHOP_RPC_URL) — не палим детали.
      return res.status(503).json({ error: 'RPC unavailable', code: 'RPC_NOT_CONFIGURED' });
    }

    const body = req.body;
    if (body == null || typeof body !== 'object') {
      return res.status(400).json({ error: 'Invalid JSON-RPC body', code: 'RPC_BAD_BODY' });
    }

    const check = validateRpcBody(body);
    if (!check.ok) {
      // Логируем попытку неразрешённого метода (потенциальный abuse квоты).
      console.warn('[rpc-proxy] blocked:', check.reason, check.blockedMethod || '');
      return res.status(403).json({
        error: 'RPC method not allowed',
        code: 'RPC_METHOD_BLOCKED',
        method: check.blockedMethod || null,
      });
    }

    try {
      const upstream = await doFetch(rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const text = await upstream.text();
      // Проксируем ответ Helius как есть (JSON-RPC), сохраняя статус.
      res.status(upstream.status);
      res.set('content-type', upstream.headers.get('content-type') || 'application/json');
      return res.send(text);
    } catch (err) {
      console.error('[rpc-proxy] upstream error:', err && err.message);
      return res.status(502).json({ error: 'RPC upstream error', code: 'RPC_UPSTREAM_FAILED' });
    }
  };
}

module.exports = {
  RPC_METHOD_WHITELIST,
  MAX_BATCH,
  isAllowedRpcCall,
  validateRpcBody,
  createRpcProxyHandler,
};
