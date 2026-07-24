// Серверный RPC-прокси (регрессия аудита 1.5.2): whitelist методов, валидация
// батчей и поведение хендлера (503 без ключа, 403 на запрещённый метод,
// форвард разрешённого в upstream с ключом на сервере).
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validateRpcBody,
  isAllowedRpcCall,
  MAX_BATCH,
  createRpcProxyHandler,
} = require('../rpc-proxy');

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    status(c) { this.statusCode = c; return this; },
    set(k, v) { this.headers[String(k).toLowerCase()] = v; return this; },
    json(o) { this.body = o; return this; },
    send(t) { this.body = t; return this; },
  };
}

test('whitelist: разрешает нужные оплате методы, блокирует прочие', () => {
  assert.equal(isAllowedRpcCall({ jsonrpc: '2.0', method: 'getLatestBlockhash' }), true);
  assert.equal(isAllowedRpcCall({ jsonrpc: '2.0', method: 'sendTransaction' }), true);
  assert.equal(isAllowedRpcCall({ jsonrpc: '2.0', method: 'getAccountInfo' }), true);
  // Опасные / ненужные — заблокированы
  assert.equal(isAllowedRpcCall({ jsonrpc: '2.0', method: 'requestAirdrop' }), false);
  assert.equal(isAllowedRpcCall({ jsonrpc: '2.0', method: 'getProgramAccounts' }), false);
  // Кривой jsonrpc
  assert.equal(isAllowedRpcCall({ method: 'getLatestBlockhash' }), false);
});

test('validateRpcBody: одиночный и батч', () => {
  assert.deepEqual(validateRpcBody({ jsonrpc: '2.0', id: 1, method: 'getBalance' }), { ok: true });
  const bad = validateRpcBody({ jsonrpc: '2.0', id: 1, method: 'getProgramAccounts' });
  assert.equal(bad.ok, false);
  assert.equal(bad.blockedMethod, 'getProgramAccounts');

  const okBatch = [
    { jsonrpc: '2.0', id: 1, method: 'getLatestBlockhash' },
    { jsonrpc: '2.0', id: 2, method: 'getSignatureStatuses' },
  ];
  assert.equal(validateRpcBody(okBatch).ok, true);

  const mixed = [{ jsonrpc: '2.0', id: 1, method: 'getBalance' }, { jsonrpc: '2.0', id: 2, method: 'requestAirdrop' }];
  assert.equal(validateRpcBody(mixed).ok, false);

  assert.equal(validateRpcBody([]).ok, false, 'пустой батч');
  const huge = Array.from({ length: MAX_BATCH + 1 }, (_, i) => ({ jsonrpc: '2.0', id: i, method: 'getBalance' }));
  assert.equal(validateRpcBody(huge).ok, false, 'слишком большой батч');
});

test('handler: 503 когда RPC не настроен', async () => {
  const h = createRpcProxyHandler({ getRpcUrl: () => '' });
  const res = mockRes();
  await h({ body: { jsonrpc: '2.0', id: 1, method: 'getLatestBlockhash' } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'RPC_NOT_CONFIGURED');
});

test('handler: 403 на запрещённый метод, upstream НЕ вызывается', async () => {
  let called = false;
  const h = createRpcProxyHandler({
    getRpcUrl: () => 'https://helius.example/?api-key=secret',
    fetchImpl: async () => { called = true; return { status: 200, headers: { get: () => 'application/json' }, text: async () => '{}' }; },
  });
  const res = mockRes();
  await h({ body: { jsonrpc: '2.0', id: 1, method: 'requestAirdrop' } }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'RPC_METHOD_BLOCKED');
  assert.equal(called, false, 'запрос к Helius не должен уходить');
});

test('handler: разрешённый метод форвардится в upstream (ключ на сервере)', async () => {
  let sentUrl = null; let sentBody = null;
  const h = createRpcProxyHandler({
    getRpcUrl: () => 'https://mainnet.helius-rpc.com/?api-key=SECRET',
    fetchImpl: async (url, opts) => {
      sentUrl = url; sentBody = JSON.parse(opts.body);
      return { status: 200, headers: { get: () => 'application/json' }, text: async () => '{"jsonrpc":"2.0","id":1,"result":{"value":{"blockhash":"abc"}}}' };
    },
  });
  const res = mockRes();
  await h({ body: { jsonrpc: '2.0', id: 1, method: 'getLatestBlockhash', params: [] } }, res);
  assert.equal(res.statusCode, 200);
  assert.match(String(res.body), /blockhash/);
  assert.match(sentUrl, /helius-rpc\.com/); // ключ ушёл только на upstream
  assert.equal(sentBody.method, 'getLatestBlockhash');
});

test('handler: 502 при сбое upstream', async () => {
  const h = createRpcProxyHandler({
    getRpcUrl: () => 'https://helius.example/?api-key=secret',
    fetchImpl: async () => { throw new Error('network down'); },
  });
  const res = mockRes();
  await h({ body: { jsonrpc: '2.0', id: 1, method: 'getBalance' } }, res);
  assert.equal(res.statusCode, 502);
  assert.equal(res.body.code, 'RPC_UPSTREAM_FAILED');
});
