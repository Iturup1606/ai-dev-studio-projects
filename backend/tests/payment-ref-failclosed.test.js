const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

// WAVE 2-2: claimPaymentRef обязан быть fail-closed при сбое Redis.
// Прежнее поведение (degraded: ok=true при ошибке) молча отключало SET NX-дедуп
// платёжных ссылок: одну tx signature / Telegram charge id можно было потратить
// на два заказа, если в момент подтверждения KV был недоступен.
//
// KV эмулируется HTTP-стабом, отвечающим 500 на любую команду: клиент
// @upstash/redis падает сразу (ретраи только на сетевые ошибки fetch, не на
// HTTP-ошибки), поэтому тест быстрый.

const ENV_KEYS = ['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'];

let stub = null;
const savedEnv = {};
let storage;

before(async () => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  stub = http.createServer((_req, res) => {
    res.statusCode = 500;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: 'stubbed KV outage' }));
  });
  await new Promise((r) => { stub.listen(0, '127.0.0.1', r); });
  // env выставляем ДО require('../storage'): useKv фиксируется при загрузке модуля.
  process.env.KV_REST_API_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KV_REST_API_TOKEN = 'stub-token';
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  storage = require('../storage');
  assert.equal(storage.useKv, true, 'тесту нужен KV-режим (стаб вместо Redis)');
});

after(() => new Promise((r) => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  return stub ? stub.close(r) : r();
}));

describe('claimPaymentRef — fail-closed при сбое Redis', () => {
  it('ошибка Redis → отказ (не пропуск), с маркером storageError', async () => {
    const r = await storage.claimPaymentRef('txsig', 'sig_dead_kv', 'ord_1');
    assert.equal(r.ok, false, 'при упавшем Redis платёжная ссылка НЕ должна приниматься');
    assert.equal(r.storageError, true);
    assert.equal(r.code, 'PAYMENT_REF_STORAGE_UNAVAILABLE');
    // Существующие вызовы проверяют `!claim.ok && claim.conflict` — обязаны
    // отклонить операцию даже без отдельной ветки под storageError.
    assert.equal(r.conflict, true, 'совместимость с вызовами `!ok && conflict`');
    assert.equal(r.orderId, null, 'владельца при сбое не знаем — не подставляем свой orderId');
  });

  it('claimTxSignature (обёртка txsig) тоже fail-closed', async () => {
    const r = await storage.claimTxSignature('sig_dead_kv_2', 'ord_2');
    assert.equal(r.ok, false);
    assert.equal(r.storageError, true);
    assert.equal(r.code, 'PAYMENT_REF_STORAGE_UNAVAILABLE');
  });

  it('fail-closed касается ТОЛЬКО ошибки Redis, не отсутствия KV', () => {
    // File-mode (без KV env) — отдельный процесс и отдельный контракт
    // (degraded-ok), он проверен в shop-stars-payment.test.js. Здесь фиксируем,
    // что этот файл действительно в KV-режиме, иначе тесты выше пустые.
    assert.equal(storage.useKv, true);
  });
});
