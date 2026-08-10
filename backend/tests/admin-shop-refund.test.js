const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('fs');
const path = require('path');

const ORDERS_FILE = path.join(__dirname, '..', 'shop-orders-data.json');

const {
  createOrder, createStarsOrder, getOrder,
  markStarsOrderConfirmed, markOrderFulfilled,
} = require('../shop-orders');
const { registerAdminShopRefundRoute } = require('../admin-shop-refund');

const TREASURY = '4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9kg2A';
const ENV_KEYS = [
  'TELEGRAM_BOT_TOKEN', 'REAL_SHOP_ENABLED', 'REAL_SHOP_RPC_URL',
  'REAL_SHOP_TREASURY_ADDRESS', 'REAL_SHOP_HALT',
];

describe('POST /api/admin/shop/refund', () => {
  let server;
  let base;
  const realLog = console.log;
  const savedEnv = {};

  // Telegram-стиль userId (числовой) — refundStarPayment уйдёт с ним напрямую.
  const users = {
    777001: {
      id: '777001', lordLevel: 10,
      resources: { crystals: 500 },
      purchasedCrystalsBalance: 200,
      lifetimeCrystalsPurchased: 600,
    },
    guest_low: {
      id: 'guest_low', lordLevel: 10,
      resources: { crystals: 50 },
      purchasedCrystalsBalance: 50,
      lifetimeCrystalsPurchased: 50,
    },
  };

  const refundCalls = [];
  let refundResult = { ok: true };
  let failPersist = false;

  async function post(orderId) {
    const resp = await fetch(`${base}/api/admin/shop/refund`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderId }),
    });
    return { status: resp.status, body: await resp.json() };
  }

  async function fulfilledStarsOrder(userId, chargeId) {
    const r = await createStarsOrder({ userId, productId: 'diamonds_100' });
    assert.equal(r.ok, true);
    await markStarsOrderConfirmed(r.order.orderId, { chargeId, receivedAmount: 100 });
    await markOrderFulfilled(r.order.orderId);
    return r.order;
  }

  before(async () => {
    console.log = () => {};
    for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
    process.env.REAL_SHOP_ENABLED = '1';
    process.env.REAL_SHOP_RPC_URL = 'http://127.0.0.1:1';
    process.env.REAL_SHOP_TREASURY_ADDRESS = TREASURY;
    process.env.REAL_SHOP_HALT = '0';

    const app = express();
    app.use(express.json());
    registerAdminShopRefundRoute(app, {
      users,
      adminAuth: (req, _res, next) => next(), // сам adminAuth покрыт admin-session.test.js
      saveDataToDisk: async () => {
        if (failPersist) {
          const e = new Error('cas conflict');
          e.code = 'STORAGE_CONFLICT';
          throw e;
        }
      },
      respondPersistError: (res, e) => res.status(503).json({ error: e.message, code: e.code || 'ERR' }),
      findUser: async (id) => users[id] || null,
      refundStarPayment: async (args) => { refundCalls.push(args); return refundResult; },
    });
    await new Promise((r) => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((r) => {
    console.log = realLog;
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    try { fs.rmSync(ORDERS_FILE, { force: true }); } catch { /* ignore */ }
    return server ? server.close(r) : r();
  }));

  it('отказ при недостатке баланса: 409, состояние не изменилось', async () => {
    const order = await fulfilledStarsOrder('guest_low', 'chg_low_1');
    const before = refundCalls.length;
    const { status, body } = await post(order.orderId);
    assert.equal(status, 409);
    assert.equal(body.code, 'INSUFFICIENT_BALANCE');
    assert.equal(body.balance, 50);
    assert.equal(body.required, 130);

    const user = users.guest_low;
    assert.equal(user.resources.crystals, 50, 'алмазы не тронуты');
    assert.equal(user.purchasedCrystalsBalance, 50, 'покупные не тронуты');
    assert.equal(user.lifetimeCrystalsPurchased, 50, 'VIP не тронут');
    const stored = await getOrder(order.orderId);
    assert.equal(stored.status, 'fulfilled', 'заказ не изменён');
    assert.equal(refundCalls.length, before, 'Bot API не вызывался');
  });

  it('успешный возврат: списание purchased-first, VIP откачен, статус refunded', async () => {
    const order = await fulfilledStarsOrder('777001', 'chg_ok_1');
    const { status, body } = await post(order.orderId);
    assert.equal(status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.status, 'refunded');
    assert.equal(body.refundedCrystals, 130);
    assert.equal(body.fromPurchased, 130, 'вся сумма — из покупных (200 ≥ 130)');
    assert.equal(body.fromEarned, 0);

    const user = users['777001'];
    assert.equal(user.resources.crystals, 370);
    assert.equal(user.purchasedCrystalsBalance, 70);
    assert.equal(user.lifetimeCrystalsPurchased, 470, 'VIP откачен на 130');

    const stored = await getOrder(order.orderId);
    assert.equal(stored.status, 'refunded');
    assert.ok(stored.refundedAt);

    const call = refundCalls[refundCalls.length - 1];
    assert.equal(call.userId, '777001', 'tg user id взят из числового userId');
    assert.equal(call.chargeId, 'chg_ok_1');
    assert.equal(call.botToken, 'test-bot-token');
  });

  it('повторный возврат того же заказа → 409', async () => {
    const order = await fulfilledStarsOrder('777001', 'chg_ok_2');
    const r1 = await post(order.orderId);
    assert.equal(r1.status, 200);
    const before = refundCalls.length;
    const r2 = await post(order.orderId);
    assert.equal(r2.status, 409);
    assert.equal(r2.body.code, 'ALREADY_REFUNDED');
    assert.equal(refundCalls.length, before, 'Bot API повторно не вызывался');
  });

  it('pending-заказ → 409 NOT_FULFILLED', async () => {
    const r = await createStarsOrder({ userId: '777001', productId: 'diamonds_100' });
    const { status, body } = await post(r.order.orderId);
    assert.equal(status, 409);
    assert.equal(body.code, 'NOT_FULFILLED');
  });

  it('возврат крипто-заказа → 400 REFUND_NOT_SUPPORTED', async () => {
    const created = await createOrder({ userId: '777001', productId: 'diamonds_1000', currency: 'USDC', lordLevel: 10 });
    assert.equal(created.ok, true);
    const { status, body } = await post(created.order.orderId);
    assert.equal(status, 400);
    assert.equal(body.code, 'REFUND_NOT_SUPPORTED');
    assert.equal(body.provider, 'solana');
  });

  it('persist упал → refundStarPayment НЕ вызывается', async () => {
    const user = users['777001'];
    const beforeCrystals = user.resources.crystals;
    const order = await fulfilledStarsOrder('777001', 'chg_cas_1');
    failPersist = true;
    const before = refundCalls.length;
    try {
      const { status } = await post(order.orderId);
      assert.equal(status, 503);
    } finally {
      failPersist = false;
    }
    assert.equal(refundCalls.length, before, 'Bot API не вызывался без durable save');
    // In-memory списание произошло до броска — откатываем, чтобы не влиять на
    // остальные тесты (в проде при CAS-конфликте stale-копия выбрасывается).
    user.resources.crystals = beforeCrystals;
  });

  it('Bot API отклонил возврат → 502 REFUND_PENDING, алмазы уже списаны', async () => {
    const order = await fulfilledStarsOrder('777001', 'chg_botapi_1');
    const beforeCrystals = users['777001'].resources.crystals;
    refundResult = { ok: false, error: 'Bad Request: CHARGE_NOT_FOUND', code: 'STARS_REFUND_FAILED' };
    let r;
    try {
      r = await post(order.orderId);
    } finally {
      refundResult = { ok: true };
    }
    assert.equal(r.status, 502);
    assert.equal(r.body.code, 'REFUND_PENDING');
    assert.equal(r.body.status, 'refund_pending');
    assert.equal(r.body.refundedCrystals, 130);
    assert.ok(r.body.error.includes('вручную'), 'в ответе явно про ручной возврат');

    assert.equal(users['777001'].resources.crystals, beforeCrystals - 130, 'алмазы списаны');
    const stored = await getOrder(order.orderId);
    assert.equal(stored.status, 'refund_pending');
    assert.equal(stored.lastReconcileErrorCode, 'STARS_REFUND_FAILED');
  });
});
