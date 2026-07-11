const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

describe('real shop catalog', () => {
  const { getRealShopProduct, listPublicCatalog } = require('../shop-catalog');
  const { getRealShopConfig } = require('../shop-config');

  it('includes starter packs', () => {
    const epic = getRealShopProduct('starter_epic_bundle');
    const cards = getRealShopProduct('starter_summon_10');
    assert.ok(epic.reward.epicHero);
    assert.ok(epic.reward.epicEquipment);
    assert.equal(cards.prices.USDC, 5);
    assert.equal(cards.originalPrice.USDC, 10);
    assert.equal(cards.discountPercent, 50);
    assert.equal(cards.oneTime, true);
  });

  it('includes diamond tiers with discounts', () => {
    assert.equal(getRealShopProduct('diamonds_1000').prices.USDC, 10);
    assert.equal(getRealShopProduct('diamonds_2000').prices.USDC, 18);
    assert.equal(getRealShopProduct('diamonds_2000').discountPercent, 10);
    assert.equal(getRealShopProduct('diamonds_5000').prices.USDC, 42.5);
    assert.equal(getRealShopProduct('diamonds_5000').discountPercent, 15);
  });

  it('public catalog respects currency flags', () => {
    const cfg = { usdcEnabled: true, solEnabled: false };
    const list = listPublicCatalog(cfg);
    const d = list.find((x) => x.productId === 'diamonds_1000');
    assert.ok(d.prices.USDC);
    assert.equal(d.prices.SOL, undefined);
    assert.equal(d.paymentType, 'crypto');
  });

  it('non-starter/diamond items use crystal prices', () => {
    const cfg = { usdcEnabled: true, solEnabled: true };
    const list = listPublicCatalog(cfg);
    const chest = list.find((x) => x.productId === 'chest_epic');
    assert.equal(chest.paymentType, 'crystals');
    assert.equal(chest.crystalPrice, 400);
    assert.equal(chest.prices, undefined);
  });
});

describe('real shop orders', () => {
  const {
    createOrder,
    getOrder,
    buildOrderMemo,
    parseMemoOrderId,
    usdcToRaw,
    solToLamports,
  } = require('../shop-orders');

  it('builds and parses order memo', () => {
    const memo = buildOrderMemo('ord_test123');
    assert.match(memo, /order:ord_test123/);
    assert.equal(parseMemoOrderId(memo), 'ord_test123');
  });

  it('converts USDC and SOL amounts to raw', () => {
    assert.equal(usdcToRaw(10, 6), '10000000');
    assert.equal(solToLamports(0.075), '75000000');
  });

  it('createOrder fails when shop disabled', () => {
    const prev = process.env.REAL_SHOP_ENABLED;
    process.env.REAL_SHOP_ENABLED = '0';
    const result = createOrder({ userId: 'guest_x', productId: 'diamonds_1000', currency: 'USDC' });
    if (prev === undefined) delete process.env.REAL_SHOP_ENABLED;
    else process.env.REAL_SHOP_ENABLED = prev;
    assert.equal(result.ok, false);
  });
});

describe('real shop fulfillment eligibility', () => {
  const { canPurchaseProduct } = require('../shop-fulfillment');
  const { getRealShopProduct } = require('../shop-catalog');

  it('blocks duplicate founder pack', () => {
    const product = getRealShopProduct('founder_pack');
    const user = { founderBadge: true, ownedCosmetics: [], realShopPurchases: [], battlePass: {} };
    const r = canPurchaseProduct(user, product);
    assert.equal(r.ok, false);
  });
});
