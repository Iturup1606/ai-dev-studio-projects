const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const {
  getRealShopProduct, listPublicCatalog, supportsStars,
} = require('../shop-catalog');
const { getStarsPrice } = require('../shop-pricing');

describe('starsOnly — diamonds_100 скрыт из крипто-витрины', () => {
  it('absent from listPublicCatalog but resolvable via getRealShopProduct', () => {
    // По образцу retired season_pass_elite: не продаётся в витрине, но резолвится.
    assert.equal(listPublicCatalog().find((p) => p.productId === 'diamonds_100'), undefined);
    const p = getRealShopProduct('diamonds_100');
    assert.ok(p, 'still resolvable for the Stars flow / history');
    assert.equal(p.starsOnly, true);
    assert.equal(p.starsPrice, 100);
    assert.equal(p.reward.crystals, 130);
  });

  it('supportsStars: true for diamond packs, false elsewhere', () => {
    for (const id of ['diamonds_100', 'diamonds_1000', 'diamonds_2000', 'diamonds_5000']) {
      assert.equal(supportsStars(getRealShopProduct(id)), true, id);
    }
    assert.equal(supportsStars(getRealShopProduct('special_offer_starter')), false);
    assert.equal(supportsStars(null), false);
    // Согласовано с getStarsPrice из shop-pricing.
    assert.equal(getStarsPrice(getRealShopProduct('diamonds_100')), 100);
  });

  it('regular diamond packs stay in the public catalog', () => {
    const ids = listPublicCatalog().map((p) => p.productId);
    for (const id of ['diamonds_1000', 'diamonds_2000', 'diamonds_5000']) {
      assert.ok(ids.includes(id), `${id} must stay in the crypto storefront`);
    }
  });
});

describe('starsOnly — createOrder отклоняет крипто-заказ (STARS_ONLY)', () => {
  const { createOrder } = require('../shop-orders');
  const TREASURY = '4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9kg2A';
  let prev = {};

  beforeEach(() => {
    prev = {
      en: process.env.REAL_SHOP_ENABLED,
      rpc: process.env.REAL_SHOP_RPC_URL,
      tr: process.env.REAL_SHOP_TREASURY_ADDRESS,
      halt: process.env.REAL_SHOP_HALT,
    };
    process.env.REAL_SHOP_ENABLED = '1';
    process.env.REAL_SHOP_RPC_URL = 'https://api.mainnet-beta.solana.com';
    process.env.REAL_SHOP_TREASURY_ADDRESS = TREASURY;
    process.env.REAL_SHOP_HALT = '0';
  });
  afterEach(() => {
    process.env.REAL_SHOP_ENABLED = prev.en;
    process.env.REAL_SHOP_RPC_URL = prev.rpc;
    process.env.REAL_SHOP_TREASURY_ADDRESS = prev.tr;
    if (prev.halt === undefined) delete process.env.REAL_SHOP_HALT;
    else process.env.REAL_SHOP_HALT = prev.halt;
  });

  it('rejects a direct crypto order for diamonds_100 (USDC)', async () => {
    const r = await createOrder({ userId: 'u_stars', productId: 'diamonds_100', currency: 'USDC', lordLevel: 10 });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'STARS_ONLY');
  });

  it('rejects a direct crypto order for diamonds_100 (SOL)', async () => {
    const r = await createOrder({ userId: 'u_stars', productId: 'diamonds_100', currency: 'SOL', lordLevel: 10 });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'STARS_ONLY');
  });

  it('still allows a crypto order for a regular pack', async () => {
    const r = await createOrder({ userId: 'u_stars', productId: 'diamonds_1000', currency: 'USDC', lordLevel: 10 });
    assert.equal(r.ok, true);
  });
});
