// feat/tg-stars-full-catalog: starsPrice расширен с diamond-паков на весь
// каталог (17 товаров). Контракты: каждый появляется в listStarsCatalog() с
// точной ценой из решения владельца, createStarsOrder резолвит её же (не
// формулу), diamond-паки не задеты, а oneTime-лимит по-прежнему общий на
// productId — куплено за Stars, значит недоступно и за крипту (осознанно,
// см. shop-fulfillment.canPurchaseProduct).
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('fs');
const path = require('path');

const { getRealShopProduct, listStarsCatalog } = require('../shop-catalog');
const { getStarsPrice } = require('../shop-pricing');
const { getOrder } = require('../shop-orders');
const { registerRealShopRoutes } = require('../shop-routes');
const { fulfillRealShopOrder, canPurchaseProduct } = require('../shop-fulfillment');
const { ensureSeasonPassUser } = require('../season-pass');

// productId → ожидаемый starsPrice, ровно как в задаче владельца.
const NEW_STARS_PRICES = {
  resources_starter: 300,
  starter_summon_10: 400,
  chest_epic: 600,
  chest_rare_pack: 700,
  blood_rubies_pack: 700,
  season_pass_gold: 750,
  starter_epic_bundle: 900,
  craft_master_pack: 900,
  resources_war_chest: 900,
  battle_pass_premium: 1400,
  season_pass_diamond: 2300,
  resources_vault: 2300,
};

// Сняты с продажи (2.0.22, решение владельца): цена в каталоге остаётся, чтобы
// резолвились старые заказы и история покупок, но в витринах их больше нет.
const RETIRED_STARS_PRICES = {
  cosmetic_arena_crown: 450,
  cosmetic_exclusive_frame: 600,
  season_pass_standard: 750,
  vip_bundle: 1550,
  founder_pack: 3100,
};

// Не должны были быть тронуты этой веткой — уже имели starsPrice.
const DIAMOND_STARS_PRICES = {
  diamonds_100: 100,
  diamonds_1000: 770,
  diamonds_2000: 1540,
  diamonds_5000: 3850,
};

describe('shop-catalog — starsPrice на весь каталог', () => {
  it('каждый товар несёт точную Stars-цену из каталога', () => {
    for (const [productId, expected] of Object.entries({ ...NEW_STARS_PRICES, ...RETIRED_STARS_PRICES })) {
      const product = getRealShopProduct(productId);
      assert.ok(product, `${productId} должен резолвиться`);
      assert.equal(product.starsPrice, expected, `${productId} starsPrice`);
      assert.equal(getStarsPrice(product), expected, `${productId} через getStarsPrice`);
    }
  });

  it('каждый продающийся товар появляется в listStarsCatalog() с той же ценой', () => {
    const byId = new Map(listStarsCatalog().map((p) => [p.productId, p]));
    for (const [productId, expected] of Object.entries(NEW_STARS_PRICES)) {
      const p = byId.get(productId);
      assert.ok(p, `${productId} должен быть в listStarsCatalog()`);
      assert.equal(p.starsPrice, expected, `${productId} в витрине Stars`);
    }
    for (const productId of Object.keys(RETIRED_STARS_PRICES)) {
      assert.equal(byId.has(productId), false, `${productId} снят с продажи — в витрине его быть не должно`);
    }
  });

  it('регрессия: diamond-паки не задеты (цены прежние)', () => {
    for (const [productId, expected] of Object.entries(DIAMOND_STARS_PRICES)) {
      const product = getRealShopProduct(productId);
      assert.equal(product.starsPrice, expected, `${productId} — цена не должна была измениться`);
    }
  });

  it('starter_summon_10 — цена от финальной (скидочной) суммы $5, не от номинала $10', () => {
    const product = getRealShopProduct('starter_summon_10');
    assert.equal(product.priceUsd, 10);
    assert.equal(product.discountPercent, 50);
    assert.equal(product.starsPrice, 400, '$5 × 80 = 400, решение владельца — не по формуле ×77 от номинала');
  });
});

describe('POST /api/real-shop/orders/stars — резолвит цену для всех 17 новых товаров', () => {
  let server;
  let base;
  const realLog = console.log;
  const prevToken = process.env.TELEGRAM_BOT_TOKEN;

  const users = {
    guest_full: { id: 'guest_full', lordLevel: 50, resources: {} },
  };

  async function post(productId) {
    const resp = await fetch(`${base}/api/real-shop/orders/stars`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: 'guest_full', productId }),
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
      createInvoiceLink: async (args) => ({ ok: true, link: 'https://t.me/invoice/full-catalog', args }),
    });
    await new Promise((r) => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((r) => {
    console.log = realLog;
    if (prevToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = prevToken;
    try { fs.rmSync(path.join(__dirname, '..', 'shop-orders-data.json'), { force: true }); } catch { /* ignore */ }
    return server ? server.close(r) : r();
  }));

  for (const [productId, expected] of Object.entries(NEW_STARS_PRICES)) {
    it(`${productId} → заказ на ${expected}⭐`, async () => {
      const { status, body } = await post(productId);
      assert.equal(status, 200, `${productId}: ${JSON.stringify(body)}`);
      assert.equal(body.ok, true);
      const order = await getOrder(body.orderId);
      assert.equal(order.amount, expected, `${productId} order.amount`);
      assert.equal(order.expectedAmount, String(expected));
      assert.equal(order.provider, 'telegram_stars');
      assert.equal(order.currency, 'XTR');
    });
  }
});

describe('oneTime-лимит остаётся общим между Stars и крипто (осознанно)', () => {
  function makeOrder(productId, provider, currency) {
    return {
      orderId: `ord_${productId}_${provider}`,
      userId: 'u_cross_currency',
      provider,
      currency,
      productId,
      productName: getRealShopProduct(productId)?.name,
      category: getRealShopProduct(productId)?.category,
      amount: 10,
      transactionSignature: provider === 'solana' ? 'sigCROSS' : undefined,
      telegramPaymentChargeId: provider === 'telegram_stars' ? 'tgChargeCROSS' : undefined,
    };
  }

  function makeAc() {
    return {
      applyResourceChange(user, delta) {
        user.resources = user.resources || {};
        for (const [k, v] of Object.entries(delta)) user.resources[k] = (user.resources[k] || 0) + v;
      },
      recordClaim() {},
    };
  }

  it('season_pass_gold куплен за Stars → повторная покупка за крипту отклонена', () => {
    const user = ensureSeasonPassUser({});
    const product = getRealShopProduct('season_pass_gold');

    const starsResult = fulfillRealShopOrder(
      user,
      makeOrder('season_pass_gold', 'telegram_stars', 'XTR'),
      product,
      makeAc(),
      'req',
      {},
    );
    assert.equal(starsResult.ok, true);
    assert.equal(user.seasonPass.tier, 'gold');

    // Тот же товар, теперь за крипту (без учёта provider — лимит завязан
    // только на productId/состояние аккаунта, см. canPurchaseProduct).
    const cryptoAttempt = canPurchaseProduct(user, product);
    assert.equal(cryptoAttempt.ok, false, 'лимит общий: Stars исчерпывает его и для крипты');
  });

  it('cosmetic_exclusive_frame куплен за Stars → повторная покупка (любой валютой) отклонена', () => {
    const user = {};
    const product = getRealShopProduct('cosmetic_exclusive_frame');

    const starsResult = fulfillRealShopOrder(
      user,
      makeOrder('cosmetic_exclusive_frame', 'telegram_stars', 'XTR'),
      product,
      makeAc(),
      'req',
      {},
    );
    assert.equal(starsResult.ok, true);
    assert.ok((user.ownedCosmetics || []).includes('founder_frame'));

    const again = canPurchaseProduct(user, product);
    assert.equal(again.ok, false);
    // С 2.0.22 рамка снята с продажи, и отказ приходит раньше проверки владения:
    // выданная косметика при этом остаётся у игрока (проверено выше).
    assert.equal(again.error, 'Товар больше не продаётся');
  });
});
