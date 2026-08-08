const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('fs');
const path = require('path');

const ORDERS_FILE = path.join(__dirname, '..', 'shop-orders-data.json');

const { getOrder } = require('../shop-orders');
const { registerRealShopRoutes } = require('../shop-routes');

describe('POST /api/real-shop/orders/stars', () => {
  let server;
  let base;
  const realLog = console.log;
  const prevToken = process.env.TELEGRAM_BOT_TOKEN;

  // Фейк Bot API: захватывает аргументы, отдаёт валидный invoice link.
  const invoiceCalls = [];
  let invoiceResult = { ok: true, link: 'https://t.me/invoice/test123' };
  const fakeInvoiceLink = async (args) => {
    invoiceCalls.push(args);
    return invoiceResult;
  };

  const users = {
    guest_s: { id: 'guest_s', lordLevel: 10, resources: {} },
  };

  async function post(productId, extra = {}) {
    const resp = await fetch(`${base}/api/real-shop/orders/stars`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: 'guest_s', productId, ...extra }),
    });
    return { status: resp.status, body: await resp.json() };
  }

  before(async () => {
    console.log = () => {};
    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
    const app = express();
    app.use(express.json());
    registerRealShopRoutes(app, {
      users,
      saveDataToDisk: async () => {},
      publicState: (u) => ({ id: u.id }),
      antiCheat: { recordClaim: () => {}, assertNotClaimed: () => ({ ok: true }) },
      getVipProgress: () => null,
      createInvoiceLink: fakeInvoiceLink,
    });
    await new Promise((r) => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((r) => {
    console.log = realLog;
    if (prevToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = prevToken;
    try { fs.rmSync(ORDERS_FILE, { force: true }); } catch { /* ignore */ }
    return server ? server.close(r) : r();
  }));

  it('отклоняет неизвестный товар (400)', async () => {
    const { status, body } = await post('no_such_product');
    assert.equal(status, 400);
    assert.equal(body.error, 'Товар не найден');
  });

  it('отклоняет товар без Stars-цены (400 NOT_STARS_PRODUCT)', async () => {
    const { status, body } = await post('special_offer_starter');
    assert.equal(status, 400);
    assert.equal(body.code, 'NOT_STARS_PRODUCT');
  });

  it('создаёт заказ: сумма из каталога, XTR, pending, payload = orderId', async () => {
    // Клиент прислал поддельную цену — она должна быть проигнорирована.
    const { status, body } = await post('diamonds_100', { starsPrice: 99999 });
    assert.equal(status, 200);
    assert.equal(body.ok, true);
    assert.ok(body.orderId);
    assert.equal(body.invoiceLink, 'https://t.me/invoice/test123');

    const order = await getOrder(body.orderId);
    assert.equal(order.provider, 'telegram_stars');
    assert.equal(order.currency, 'XTR');
    assert.equal(order.amount, 100, 'сумма — starsPrice из каталога, не от клиента');
    assert.equal(order.expectedAmount, '100');
    assert.equal(order.solUsdPrice, null);
    assert.equal(order.solAmount, null);
    assert.equal(order.amountLamports, null);
    assert.equal(order.status, 'pending');
    assert.equal(order.invoicePayload, order.orderId);
    assert.deepEqual(order.rewardSnapshot, { crystals: 130 });

    const call = invoiceCalls[invoiceCalls.length - 1];
    assert.equal(call.payload, body.orderId, 'payload инвойса = orderId (связь платёж↔заказ)');
    assert.equal(call.starsPrice, 100);
    assert.equal(call.botToken, 'test-bot-token');
  });

  it('для обычного diamond-пака сумма тоже из каталога', async () => {
    const { status, body } = await post('diamonds_1000');
    assert.equal(status, 200);
    const order = await getOrder(body.orderId);
    assert.equal(order.amount, 770);
  });

  it('ошибка Bot API → 502 и заказ помечен failed', async () => {
    invoiceResult = { ok: false, error: 'Bad Request', code: 'STARS_INVOICE_FAILED' };
    const { status, body } = await post('diamonds_100');
    invoiceResult = { ok: true, link: 'https://t.me/invoice/test123' };
    assert.equal(status, 502);
    assert.equal(body.code, 'STARS_INVOICE_FAILED');
    // Заказ не возвращается клиенту; invoice не вызван с orderId — но заказ
    // создан до вызова Bot API и должен быть помечен failed, а не висеть pending.
    const failedCallOrder = invoiceCalls[invoiceCalls.length - 1];
    const order = await getOrder(failedCallOrder.payload);
    assert.equal(order.status, 'failed');
  });

  it('без TELEGRAM_BOT_TOKEN → 503 STARS_NOT_CONFIGURED', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    try {
      const { status, body } = await post('diamonds_100');
      assert.equal(status, 503);
      assert.equal(body.code, 'STARS_NOT_CONFIGURED');
    } finally {
      process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
    }
  });
});
