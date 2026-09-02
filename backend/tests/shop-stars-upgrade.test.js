// Апгрейд Season Pass Gold→Diamond через Telegram Stars: владелец Gold платит
// только разницу (upgradeStarsPrice 1500), а не полные 2300 — паритет с
// крипто-контуром (priceUsdOverride в createOrder). Без Gold — полная цена.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('fs');
const path = require('path');

const ORDERS_FILE = path.join(__dirname, '..', 'shop-orders-data.json');

const { getOrder } = require('../shop-orders');
const { registerRealShopRoutes } = require('../shop-routes');
const { ensureSeasonPassUser } = require('../season-pass');

describe('POST /api/real-shop/orders/stars — апгрейд Gold→Diamond', () => {
  let server;
  let base;
  const realLog = console.log;
  const prevToken = process.env.TELEGRAM_BOT_TOKEN;

  // Фейк Bot API: захватывает аргументы, отдаёт валидный invoice link.
  const invoiceCalls = [];
  const fakeInvoiceLink = async (args) => {
    invoiceCalls.push(args);
    return { ok: true, link: 'https://t.me/invoice/test123' };
  };

  const users = {};

  async function post(userId, productId) {
    const resp = await fetch(`${base}/api/real-shop/orders/stars`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId, productId }),
    });
    return { status: resp.status, body: await resp.json() };
  }

  before(async () => {
    console.log = () => {};
    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
    // Владелец Gold в текущем сезоне: ensureSeasonPassUser привязывает
    // seasonId к актуальному игровому сезону, дальше просто поднимаем тир.
    users.guest_upg = ensureSeasonPassUser({ id: 'guest_upg', lordLevel: 10, resources: {} });
    users.guest_upg.seasonPass.tier = 'gold';
    users.guest_free = { id: 'guest_free', lordLevel: 10, resources: {} };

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

  it('владелец Gold платит за Diamond только разницу (1500, не 2300)', async () => {
    const { status, body } = await post('guest_upg', 'season_pass_diamond');
    assert.equal(status, 200);
    assert.equal(body.ok, true);

    const order = await getOrder(body.orderId);
    assert.equal(order.amount, 1500, 'сумма заказа — upgradeStarsPrice из каталога');
    assert.equal(order.expectedAmount, '1500');
    assert.equal(order.amountRaw, '1500');
    assert.equal(order.isUpgrade, true);
    assert.equal(order.status, 'pending');

    const call = invoiceCalls[invoiceCalls.length - 1];
    assert.equal(call.starsPrice, 1500, 'инвойс выставлен на разницу, а не на полную цену');
  });

  it('без Gold Diamond продаётся за полные 2300', async () => {
    const { status, body } = await post('guest_free', 'season_pass_diamond');
    assert.equal(status, 200);

    const order = await getOrder(body.orderId);
    assert.equal(order.amount, 2300, 'полная starsPrice без апгрейда');
    assert.equal(order.expectedAmount, '2300');
    assert.equal(order.isUpgrade, false);

    const call = invoiceCalls[invoiceCalls.length - 1];
    assert.equal(call.starsPrice, 2300);
  });

  it('владельцу Diamond повторная покупка отклонена (400)', async () => {
    users.guest_upg.seasonPass.tier = 'diamond';
    try {
      const { status } = await post('guest_upg', 'season_pass_diamond');
      assert.equal(status, 400);
    } finally {
      users.guest_upg.seasonPass.tier = 'gold';
    }
  });
});
