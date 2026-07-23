const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('fs');
const path = require('path');

const {
  toUiOrderStatus, shortTxSignature, publicMyOrder, PENDING_EXPIRE_MS,
} = require('../shop-my-orders');

const ORDERS_FILE = path.join(__dirname, '..', 'shop-orders-data.json');
const ENV_KEYS = [
  'REAL_SHOP_ENABLED', 'REAL_SHOP_NETWORK', 'REAL_SHOP_RPC_URL',
  'REAL_SHOP_TREASURY_ADDRESS', 'REAL_SHOP_USDC_ENABLED', 'REAL_SHOP_SOL_ENABLED',
  'REAL_SHOP_HALT',
];

describe('my-orders — UI-статусы заказа', () => {
  const now = Date.now();

  it('pending → awaiting_payment', () => {
    assert.equal(toUiOrderStatus({ status: 'pending', createdAt: now }, now), 'awaiting_payment');
  });

  it('pending старше 30 минут → expired', () => {
    const old = now - PENDING_EXPIRE_MS - 60 * 1000;
    assert.equal(toUiOrderStatus({ status: 'pending', createdAt: old }, now), 'expired');
  });

  it('pending младше 30 минут → awaiting_payment (граница)', () => {
    const fresh = now - PENDING_EXPIRE_MS + 60 * 1000;
    assert.equal(toUiOrderStatus({ status: 'pending', createdAt: fresh }, now), 'awaiting_payment');
  });

  it('confirmed → verifying', () => {
    assert.equal(toUiOrderStatus({ status: 'confirmed', createdAt: now }, now), 'verifying');
  });

  it('pending с подписью транзакции → verifying', () => {
    assert.equal(toUiOrderStatus({ status: 'pending', createdAt: now, txSignature: 'sig' }, now), 'verifying');
  });

  it('recoveryStatus searching → verifying', () => {
    assert.equal(toUiOrderStatus({ status: 'pending', createdAt: now, recoveryStatus: 'searching' }, now), 'verifying');
  });

  it('needs_review → under_review', () => {
    assert.equal(toUiOrderStatus({ status: 'pending', createdAt: now, recoveryStatus: 'needs_review' }, now), 'under_review');
  });

  it('fulfilled → delivered (приоритет над needs_review)', () => {
    assert.equal(toUiOrderStatus({ status: 'fulfilled', recoveryStatus: 'needs_review' }, now), 'delivered');
  });

  it('expired/failed → expired', () => {
    assert.equal(toUiOrderStatus({ status: 'expired', createdAt: now }, now), 'expired');
    assert.equal(toUiOrderStatus({ status: 'failed', createdAt: now }, now), 'expired');
  });

  it('shortTxSignature — первые 8 символов + ...', () => {
    assert.equal(shortTxSignature('ABCDEFGH12345678'), 'ABCDEFGH...');
    assert.equal(shortTxSignature(''), null);
    assert.equal(shortTxSignature(null), null);
  });

  it('publicMyOrder не отдаёт служебные поля', () => {
    const p = publicMyOrder({
      orderId: 'ord_1', productId: 'diamonds_1000', productName: 'Алмазы',
      category: 'diamonds', currency: 'USDC', amount: 10, status: 'pending',
      createdAt: now, catalogVersion: 3, rewardSnapshot: { crystals: 1000 },
      amountRaw: '10000000', memo: 'secret-memo', recipientAddress: 'addr',
      expectedAmount: '10000000',
    }, now);
    assert.equal(p.status, 'awaiting_payment');
    assert.equal(p.transactionSignature, null);
    assert.equal(p.amountRaw, undefined);
    assert.equal(p.memo, undefined);
    assert.equal(p.recipientAddress, undefined);
    assert.equal(p.expectedAmount, undefined);
  });
});

describe('my-orders — HTTP роуты', () => {
  let server; let base;
  let orders = {};
  const realLog = console.log;
  const savedEnv = {};

  const { createOrder, markOrderConfirmed, markOrderFulfilled } = require('../shop-orders');
  const { registerRealShopRoutes } = require('../shop-routes');

  const users = {
    guest_a: { id: 'guest_a', lordLevel: 10, resources: {} },
    guest_b: { id: 'guest_b', lordLevel: 10, resources: {} },
    guest_c: { id: 'guest_c', lordLevel: 10, resources: {} },
    guest_d: { id: 'guest_d', lordLevel: 10, resources: {} },
  };

  before(async () => {
    console.log = () => {};
    for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
    process.env.REAL_SHOP_ENABLED = '1';
    process.env.REAL_SHOP_NETWORK = 'mainnet-beta';
    // RPC намеренно мёртв — тяжёлый путь без сети всё равно не стартует
    // (без KV per-user индекс пуст, recover no-op).
    process.env.REAL_SHOP_RPC_URL = 'http://127.0.0.1:1';
    process.env.REAL_SHOP_TREASURY_ADDRESS = '11111111111111111111111111111111';
    process.env.REAL_SHOP_USDC_ENABLED = '1';
    process.env.REAL_SHOP_SOL_ENABLED = '0';
    process.env.REAL_SHOP_HALT = '0';

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      const u = users[req.headers['x-test-user']] || null;
      if (u) req.authenticatedUserId = u.id;
      next();
    });
    registerRealShopRoutes(app, {
      users,
      saveDataToDisk: async () => {},
      publicState: (u) => ({ id: u.id }),
      antiCheat: { recordClaim: () => {}, assertNotClaimed: () => ({ ok: true }) },
      getVipProgress: () => null,
    });
    await new Promise((r) => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;

    // Два заказа игрока A: один pending, один подтверждённый с длинной подписью.
    const a1 = await createOrder({ userId: 'guest_a', productId: 'diamonds_1000', currency: 'USDC', lordLevel: 10 });
    await new Promise((r) => setTimeout(r, 5));
    const a2 = await createOrder({ userId: 'guest_a', productId: 'diamonds_1000', currency: 'USDC', lordLevel: 10 });
    await markOrderConfirmed(a2.order.orderId, {
      txSignature: 'S'.repeat(88), walletAddress: null, receivedAmount: a2.order.expectedAmount,
    });
    // Чужой заказ (B), pending для recheck (C), fulfilled (D).
    const b1 = await createOrder({ userId: 'guest_b', productId: 'diamonds_1000', currency: 'USDC', lordLevel: 10 });
    const c1 = await createOrder({ userId: 'guest_c', productId: 'diamonds_1000', currency: 'USDC', lordLevel: 10 });
    const d1 = await createOrder({ userId: 'guest_d', productId: 'diamonds_1000', currency: 'USDC', lordLevel: 10 });
    await markOrderConfirmed(d1.order.orderId, {
      txSignature: 'F'.repeat(88), walletAddress: null, receivedAmount: d1.order.expectedAmount,
    });
    await markOrderFulfilled(d1.order.orderId);
    orders = {
      a1: a1.order.orderId, a2: a2.order.orderId,
      b1: b1.order.orderId, c1: c1.order.orderId, d1: d1.order.orderId,
    };
  });

  after(() => new Promise((r) => {
    console.log = realLog;
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    // Тестовые заказы — временный gitignored файл, не оставляем за собой.
    try { fs.rmSync(ORDERS_FILE, { force: true }); } catch { /* ignore */ }
    return server ? server.close(r) : r();
  }));

  const get = (p, asUser) => fetch(`${base}${p}`, {
    headers: asUser ? { 'x-test-user': asUser } : {},
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

  const post = (p, body, asUser) => fetch(`${base}${p}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(asUser ? { 'x-test-user': asUser } : {}) },
    body: JSON.stringify(body || {}),
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

  it('отдаёт только заказы владельца сессии, новые сверху', async () => {
    const { status, body } = await get('/api/real-shop/my-orders', 'guest_a');
    assert.equal(status, 200);
    assert.equal(body.orders.length, 2);
    const ids = body.orders.map((o) => o.orderId);
    assert.deepEqual(ids, [orders.a2, orders.a1]); // desc по createdAt
    assert.ok(!ids.includes(orders.b1), 'чужой заказ утёк в my-orders');
    // Поля по ТЗ
    const o = body.orders[0];
    for (const k of ['orderId', 'productName', 'category', 'currency', 'amount', 'status', 'recoveryStatus', 'createdAt', 'catalogVersion']) {
      assert.ok(k in o, `нет поля ${k}`);
    }
  });

  it('userId из query/body игнорируется — только сессия (IDOR-guard)', async () => {
    // Подстановка чужого userId в query не отдаёт чужие заказы.
    const q = await get('/api/real-shop/my-orders?userId=guest_b', 'guest_a');
    assert.equal(q.status, 200);
    assert.equal(q.body.orders.length, 2);
    assert.ok(q.body.orders.every((o) => [orders.a1, orders.a2].includes(o.orderId)));

    // Подстановка чужого userId в body recheck не влияет на проверку владельца:
    // свой заказ проходит (а не 403 «чужой»), т.к. владелец сверяется с сессией.
    const r = await post(`/api/real-shop/my-orders/${orders.a1}/recheck`, { userId: 'guest_b' }, 'guest_a');
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
  });

  it('подпись транзакции укорочена, служебных полей нет', async () => {
    const { body } = await get('/api/real-shop/my-orders', 'guest_a');
    const confirmed = body.orders.find((o) => o.orderId === orders.a2);
    assert.equal(confirmed.transactionSignature, `${'S'.repeat(8)}...`);
    assert.equal(confirmed.status, 'verifying');
    const pending = body.orders.find((o) => o.orderId === orders.a1);
    assert.equal(pending.transactionSignature, null);
    assert.equal(pending.status, 'awaiting_payment');
    for (const o of body.orders) {
      assert.equal(o.txSignature, undefined);
      assert.equal(o.amountRaw, undefined);
      assert.equal(o.memo, undefined);
    }
  });

  it('без сессии → 401', async () => {
    const { status } = await get('/api/real-shop/my-orders');
    assert.equal(status, 401);
  });

  it('recheck чужого заказа → 403', async () => {
    const { status } = await post(`/api/real-shop/my-orders/${orders.b1}/recheck`, {}, 'guest_a');
    assert.equal(status, 403);
  });

  it('recheck fulfilled-заказа не запускает reconcile', async () => {
    const { status, body } = await post(`/api/real-shop/my-orders/${orders.d1}/recheck`, {}, 'guest_d');
    assert.equal(status, 200);
    assert.equal(body.skipped, 'fulfilled');
    assert.equal(body.order.status, 'delivered');
    assert.equal(body.recovered, undefined, 'reconcile не должен был запускаться');
  });

  it('recheck rate limit → 429 с retryAfter при повторе раньше 60 сек', async () => {
    const first = await post(`/api/real-shop/my-orders/${orders.c1}/recheck`, {}, 'guest_c');
    assert.equal(first.status, 200);
    assert.equal(first.body.ok, true);
    assert.ok(['awaiting_payment', 'verifying'].includes(first.body.order.status));

    const second = await post(`/api/real-shop/my-orders/${orders.c1}/recheck`, {}, 'guest_c');
    assert.equal(second.status, 429);
    assert.equal(second.body.code, 'RECHECK_COOLDOWN');
    assert.ok(second.body.retryAfter > 0 && second.body.retryAfter <= 60, `retryAfter=${second.body.retryAfter}`);
  });

  it('recheck несуществующего заказа → 404', async () => {
    const { status } = await post('/api/real-shop/my-orders/ord_missing/recheck', {}, 'guest_a');
    assert.equal(status, 404);
  });

  it('1.5.2: создание заказа НЕ отдаёт приватный rpcUrl в payment payload', async () => {
    // Приватный RPC (ключ Helius) не должен покидать сервер — фронт ходит
    // через публичный mainnet RPC (solanaPay.js fallback).
    // Тест последний в describe: создаёт лишний заказ guest_a, не ломая
    // проверки количества заказов выше.
    const { status, body } = await post(
      '/api/real-shop/orders',
      { userId: 'guest_a', productId: 'diamonds_1000', currency: 'USDC' },
      'guest_a',
    );
    assert.equal(status, 200, JSON.stringify(body).slice(0, 200));
    assert.ok(body.payment, 'есть payment payload');
    assert.equal('rpcUrl' in body.payment, false, 'приватный RPC утёк клиенту');
    assert.equal(body.payment.recipientAddress, '11111111111111111111111111111111');
    assert.ok(body.payment.memo, 'memo на месте');
  });
});
