const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('fs');
const path = require('path');

// WAVE 2-2: claimPaymentRef стал fail-closed — при сбое Redis возвращает
// { ok: false, storageError: true }. Проверяем, что оба вызывающих контура
// отклоняют операцию, а не молчат/не выдают:
//  - telegram-webhook (Stars): заказ помечается needs_review, выдачи нет
//    (вебхук всегда отвечает 200 — ретрая от Telegram не будет);
//  - shop-orders.markOrderConfirmed (крипто): ветка storageError стоит ДО
//    ветки conflict, чтобы сбой KV не маскировался под «подпись занята».

const ORDERS_FILE = path.join(__dirname, '..', 'shop-orders-data.json');

const { createStarsOrder, getOrder } = require('../shop-orders');
const { registerTelegramWebhook } = require('../telegram-webhook');
const { grantPersistVerify } = require('../shop-routes');
const { applyResourceChange } = require('../anti-cheat/resource-ledger');

const SECRET = 'test-webhook-secret-sre';

describe('telegram-webhook — claimPaymentRef storageError (fail-closed)', () => {
  let server;
  let base;
  const realLog = console.log;
  const realErr = console.error;
  const savedEnv = {};

  const users = { guest_sre: { id: 'guest_sre', lordLevel: 10, resources: {} } };
  let grantCalls = 0;

  async function postWebhook(update) {
    const resp = await fetch(`${base}/api/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': SECRET,
      },
      body: JSON.stringify(update),
    });
    return { status: resp.status, body: await resp.json() };
  }

  before(async () => {
    console.log = () => {};
    console.error = () => {};
    for (const k of ['TELEGRAM_WEBHOOK_SECRET', 'TELEGRAM_BOT_TOKEN']) {
      savedEnv[k] = process.env[k];
    }
    process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;
    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';

    const app = express();
    app.use(express.json());
    registerTelegramWebhook(app, {
      users,
      saveDataToDisk: async () => {},
      publicState: (u) => ({ id: u.id }),
      antiCheat: {
        applyResourceChange,
        recordClaim() {},
        assertNotClaimed() { return { ok: true }; },
      },
      getVipProgress: () => null,
      rewardDeps: {},
      saveSecondaryUser: async () => {},
      findUser: async (id) => users[id] || null,
      answerPreCheckout: async () => ({ ok: true }),
      // KV «упал»: claimPaymentRef fail-closed.
      claimPaymentRef: async () => ({
        ok: false,
        conflict: true,
        orderId: null,
        storageError: true,
        code: 'PAYMENT_REF_STORAGE_UNAVAILABLE',
      }),
      grantPersistVerify: (...args) => { grantCalls += 1; return grantPersistVerify(...args); },
    });
    await new Promise((r) => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((r) => {
    console.log = realLog;
    console.error = realErr;
    for (const k of Object.keys(savedEnv)) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    try { fs.rmSync(ORDERS_FILE, { force: true }); } catch { /* ignore */ }
    return server ? server.close(r) : r();
  }));

  it('сбой KV при анти-реплее charge id → needs_review, выдачи нет, заказ не confirmed', async () => {
    const created = await createStarsOrder({ userId: 'guest_sre', productId: 'diamonds_100' });
    assert.equal(created.ok, true);
    const order = created.order;

    const { status } = await postWebhook({
      message: {
        from: { id: 555 },
        successful_payment: {
          currency: 'XTR',
          total_amount: order.amount,
          invoice_payload: order.orderId,
          telegram_payment_charge_id: 'chg_dead_kv',
        },
      },
    });
    assert.equal(status, 200, 'вебхук всегда 200 (ретрая от Telegram не будет)');
    assert.equal(grantCalls, 0, 'при сбое KV выдача запрещена — дубль charge id не проверить');

    const after1 = await getOrder(order.orderId, { fresh: true });
    assert.equal(after1.status, 'pending', 'заказ не подтверждён');
    assert.equal(after1.recoveryStatus, 'needs_review', 'заказ помечен для сверки — платёж не потерян молча');
    assert.equal(after1.lastReconcileErrorCode, 'PAYMENT_REF_STORAGE_UNAVAILABLE');
  });

  it('markOrderConfirmed (крипто-контур): ветка storageError стоит ДО ветки conflict', () => {
    // Source-guard (паттерн solana-health.test.js): иначе сбой KV маскируется
    // под «Транзакция уже использована» и recovery уйдёт по ложному следу.
    const src = fs.readFileSync(path.join(__dirname, '..', 'shop-orders.js'), 'utf8');
    const iErr = src.indexOf('bind.storageError');
    const iConflict = src.indexOf('TX_SIGNATURE_TAKEN');
    assert.ok(iErr > -1, 'markOrderConfirmed обязан различать storageError');
    assert.ok(iErr < iConflict, 'ветка storageError обязана идти раньше conflict');
  });
});
