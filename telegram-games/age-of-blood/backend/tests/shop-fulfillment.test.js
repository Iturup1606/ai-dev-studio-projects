const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const {
  fulfillRealShopOrder,
  ensureRealShopUserFields,
  isOrderGranted,
} = require('../shop-fulfillment');
const { getRealShopProduct } = require('../shop-catalog');
const { backpackCount } = require('../backpack');
const { purchaseDestination, describeGranted } = require('../shop-destination');

// Minimal anti-cheat stub — resource grants mutate the user like production.
function makeAc() {
  return {
    applyResourceChange(user, delta) {
      for (const [k, v] of Object.entries(delta)) user[k] = (user[k] || 0) + v;
    },
    recordClaim() {},
    assertNotClaimed() { return { ok: true }; },
    chargeResources() { return { ok: true }; },
  };
}

function makeOrder(productId, over = {}) {
  return {
    orderId: `ord_${productId}_${over.n || 1}`,
    userId: 'u_test',
    provider: 'solana',
    currency: 'USDC',
    productId,
    productName: getRealShopProduct(productId)?.name,
    category: getRealShopProduct(productId)?.category,
    amount: 4,
    transactionSignature: 'sigTEST',
    ...over,
  };
}

describe('real shop fulfillment — reward delivery', () => {
  it('1. cards purchase grants summon cards (Altar)', () => {
    const user = {};
    const product = getRealShopProduct('starter_summon_10');
    const r = fulfillRealShopOrder(user, makeOrder('starter_summon_10'), product, makeAc(), 'req', {});
    assert.equal(r.ok, true);
    assert.equal(user.summonCards, 10);
    assert.equal(r.granted.summonCards, 10);
    assert.equal(purchaseDestination(product.reward).area, 'altar');
  });

  it('2. chest purchase lands in the backpack', () => {
    const user = {};
    const product = getRealShopProduct('chest_epic');
    const r = fulfillRealShopOrder(user, makeOrder('chest_epic'), product, makeAc(), 'req', {});
    assert.equal(r.ok, true);
    assert.equal(backpackCount(user, 'chest', 'boss_epic_chest'), 1);
    assert.equal(purchaseDestination(product.reward).area, 'backpack');
  });

  it('3. diamonds purchase credits crystals (balance)', () => {
    const user = {};
    const product = getRealShopProduct('diamonds_1000');
    const r = fulfillRealShopOrder(user, makeOrder('diamonds_1000'), product, makeAc(), 'req', {});
    assert.equal(r.ok, true);
    assert.equal(user.crystals, 1000);
    assert.equal(purchaseDestination(product.reward).area, 'balance');
  });

  it('4. battle pass purchase activates premium (Battle Pass)', () => {
    const user = {};
    const product = getRealShopProduct('battle_pass_premium');
    const r = fulfillRealShopOrder(user, makeOrder('battle_pass_premium'), product, makeAc(), 'req', {});
    assert.equal(r.ok, true);
    assert.ok(r.granted.battlePassPremium);
    assert.equal(purchaseDestination(product.reward).area, 'battlepass');
  });

  it('materials purchase routes to the backpack', () => {
    const product = getRealShopProduct('resources_starter');
    assert.equal(purchaseDestination(product.reward).area, 'backpack');
    assert.match(describeGranted({}, product.reward), /золота/);
  });

  it('14. never grants the same order twice (idempotent reconcile-safe)', () => {
    const user = {};
    const product = getRealShopProduct('diamonds_1000');
    const order = makeOrder('diamonds_1000');
    const first = fulfillRealShopOrder(user, order, product, makeAc(), 'req', {});
    assert.equal(first.ok, true);
    assert.equal(user.crystals, 1000);
    assert.equal(isOrderGranted(user, order.orderId), true);

    // Second attempt (a reconcile / retry) must NOT double-grant.
    const second = fulfillRealShopOrder(user, order, product, makeAc(), 'req', {});
    assert.equal(second.ok, true);
    assert.equal(second.alreadyGranted, true);
    assert.equal(user.crystals, 1000); // unchanged
    assert.equal(user.fulfilledOrderIds.filter((id) => id === order.orderId).length, 1);
  });

  it('records a persisted purchase-notification (survives reload / re-login)', () => {
    const user = {};
    const product = getRealShopProduct('starter_summon_10');
    fulfillRealShopOrder(user, makeOrder('starter_summon_10'), product, makeAc(), 'req', {});
    const entry = user.purchaseHistory.find((p) => p.productId === 'starter_summon_10');
    assert.ok(entry, 'purchase recorded');
    assert.equal(entry.status, 'fulfilled');
    assert.equal(entry.notified, false); // shown once, then marked seen
    assert.equal(entry.destination.area, 'altar');
    assert.match(entry.grantedText, /карт призыва/);
  });

  it('ensureRealShopUserFields sets fulfilledOrderIds without touching old orders', () => {
    const user = { purchaseHistory: [{ orderId: 'old_ord', notified: true }] };
    ensureRealShopUserFields(user);
    assert.ok(Array.isArray(user.fulfilledOrderIds));
    // old confirmed purchases are untouched
    assert.equal(user.purchaseHistory[0].orderId, 'old_ord');
  });
});

describe('real shop level gate (Lord level 3)', () => {
  const { createOrder } = require('../shop-orders');
  const { getRealShopConfig } = require('../shop-config');
  const TREASURY = '4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9kg2A';
  let prev = {};

  beforeEach(() => {
    prev = {
      en: process.env.REAL_SHOP_ENABLED,
      rpc: process.env.REAL_SHOP_RPC_URL,
      tr: process.env.REAL_SHOP_TREASURY_ADDRESS,
    };
    process.env.REAL_SHOP_ENABLED = '1';
    process.env.REAL_SHOP_RPC_URL = 'https://api.mainnet-beta.solana.com';
    process.env.REAL_SHOP_TREASURY_ADDRESS = TREASURY;
  });
  afterEach(() => {
    process.env.REAL_SHOP_ENABLED = prev.en;
    process.env.REAL_SHOP_RPC_URL = prev.rpc;
    process.env.REAL_SHOP_TREASURY_ADDRESS = prev.tr;
  });

  it('config requires Lord level 3 by default', () => {
    assert.equal(getRealShopConfig().minLordLevel, 3);
  });

  it('level 1 player cannot create an order', async () => {
    const r = await createOrder({ userId: 'u1', productId: 'diamonds_1000', currency: 'USDC', lordLevel: 1 });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'SHOP_LEVEL_REQUIRED');
    assert.equal(r.requiredLevel, 3);
    assert.equal(r.currentLevel, 1);
  });

  it('level 2 player cannot create an order', async () => {
    const r = await createOrder({ userId: 'u2', productId: 'diamonds_1000', currency: 'USDC', lordLevel: 2 });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'SHOP_LEVEL_REQUIRED');
    assert.equal(r.currentLevel, 2);
  });

  it('missing/spoofed level defaults to 1 and is blocked', async () => {
    const r = await createOrder({ userId: 'u3', productId: 'diamonds_1000', currency: 'USDC' });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'SHOP_LEVEL_REQUIRED');
  });

  it('level 3 player passes the gate', async () => {
    const r = await createOrder({ userId: 'u4', productId: 'diamonds_1000', currency: 'USDC', lordLevel: 3 });
    assert.notEqual(r.code, 'SHOP_LEVEL_REQUIRED');
    assert.equal(r.ok, true);
  });

  it('after reaching level 3 the gate no longer blocks (unlock)', async () => {
    const blocked = await createOrder({ userId: 'u5', productId: 'diamonds_1000', currency: 'USDC', lordLevel: 2 });
    assert.equal(blocked.code, 'SHOP_LEVEL_REQUIRED');
    const unlocked = await createOrder({ userId: 'u5', productId: 'diamonds_1000', currency: 'USDC', lordLevel: 3 });
    assert.equal(unlocked.ok, true);
  });
});
