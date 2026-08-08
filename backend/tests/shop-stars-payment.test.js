const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { fulfillRealShopOrder } = require('../shop-fulfillment');
const { getRealShopProduct } = require('../shop-catalog');
const { applyResourceChange } = require('../anti-cheat/resource-ledger');
const { shopPaymentRefKey, claimTxSignature, claimPaymentRef } = require('../storage');
const { bindPaymentRef, findOrderIdByPaymentRef } = require('../shop-orders');

// Продакшн-леджер нужен для paidCrystals → purchasedCrystalsBalance (как в
// shop-fulfillment.test.js «3b»), остальное — минимальный стаб.
function makeLedgerAc() {
  return {
    applyResourceChange,
    recordClaim() {},
    assertNotClaimed() { return { ok: true }; },
    chargeResources() { return { ok: true }; },
  };
}

function starsOrder(productId, over = {}) {
  const product = getRealShopProduct(productId);
  return {
    orderId: `ord_stars_${productId}_1`,
    userId: 'u_stars',
    provider: 'telegram_stars',
    currency: 'XTR',
    productId,
    productName: product.name,
    category: product.category,
    amount: product.starsPrice,
    telegramPaymentChargeId: 'tgcharge_test_1',
    rewardSnapshot: JSON.parse(JSON.stringify(product.reward || {})),
    ...over,
  };
}

describe('telegram_stars / XTR — real money в fulfillment', () => {
  it('Stars-заказ даёт покупные алмазы и двигает lifetimeCrystalsPurchased', () => {
    const user = { id: 'u_stars' };
    const product = getRealShopProduct('diamonds_1000');
    const r = fulfillRealShopOrder(user, starsOrder('diamonds_1000'), product, makeLedgerAc(), 'req', {});
    assert.equal(r.ok, true);
    assert.equal(user.resources.crystals, 1000, 'алмазы на балансе');
    assert.equal(user.purchasedCrystalsBalance, 1000, 'Stars — покупные алмазы, не фармленые');
    assert.equal(user.lifetimeCrystalsPurchased, 1000, 'VIP-лестница работает');
  });

  it('Stars-заказ товара без алмазов не трогает purchasedCrystalsBalance', () => {
    const user = { id: 'u_stars2' };
    const product = getRealShopProduct('starter_summon_10');
    const r = fulfillRealShopOrder(user, starsOrder('starter_summon_10'), product, makeLedgerAc(), 'req', {});
    assert.equal(r.ok, true);
    assert.ok(!user.purchasedCrystalsBalance);
    assert.ok(!user.lifetimeCrystalsPurchased);
  });

  it('регрессия: solana/USDC по-прежнему real money, CRYSTALS — нет', () => {
    const cryptoUser = { id: 'u_crypto' };
    const product = getRealShopProduct('diamonds_1000');
    const cryptoOrder = {
      orderId: 'ord_crypto_regression_1', userId: 'u_crypto',
      provider: 'solana', currency: 'USDC', productId: 'diamonds_1000',
      rewardSnapshot: { crystals: 1000 },
    };
    const r1 = fulfillRealShopOrder(cryptoUser, cryptoOrder, product, makeLedgerAc(), 'req', {});
    assert.equal(r1.ok, true);
    assert.equal(cryptoUser.purchasedCrystalsBalance, 1000);
    assert.equal(cryptoUser.lifetimeCrystalsPurchased, 1000);

    const crystalUser = { id: 'u_crystal', crystals: 0 };
    const pseudoOrder = {
      orderId: 'crystals_req1_diamonds_1000', userId: 'u_crystal',
      productId: 'diamonds_1000', currency: 'CRYSTALS', amount: 1000,
      rewardSnapshot: { crystals: 1000 },
    };
    const r2 = fulfillRealShopOrder(crystalUser, pseudoOrder, product, makeLedgerAc(), 'req', {});
    assert.equal(r2.ok, true);
    assert.ok(!crystalUser.lifetimeCrystalsPurchased, 'покупка за 💎 не двигает VIP');
  });
});

describe('claimPaymentRef — обобщённый анти-реплей по префиксам', () => {
  it('префиксы независимы: один ref под txsig и tgcharge — разные ключи', () => {
    const txKey = shopPaymentRefKey('txsig', 'same_ref_123');
    const tgKey = shopPaymentRefKey('tgcharge', 'same_ref_123');
    assert.notEqual(txKey, tgKey);
    assert.equal(tgKey, 'aob:shop:tgcharge:same_ref_123');
  });

  it('регрессия: claimTxSignature мапится на прежний ключ aob:shop:txsig:*', () => {
    // Крипто-индекс в KV живёт по этим ключам — смена префикса ослепила бы
    // findOrderIdByTxSignature после деплоя.
    assert.equal(shopPaymentRefKey('txsig', 'sigABC'), 'aob:shop:txsig:sigABC');
  });

  it('SET NX семантика дедуплицирует по каждому префиксу независимо', async () => {
    // В тестах KV не настроен → claimPaymentRef уходит в degraded. Семантику
    // SET NX проверяем эмуляцией (как shop-recovery-load.test.js), но ключи
    // строит реальный shopPaymentRefKey.
    const kv = {};
    const claim = async (prefix, ref, orderId) => {
      const key = shopPaymentRefKey(prefix, ref);
      if (kv[key] == null) { kv[key] = orderId; return { ok: true, orderId }; }
      if (kv[key] === orderId) return { ok: true, orderId, alreadyOurs: true };
      return { ok: false, conflict: true, orderId: kv[key] };
    };
    assert.deepEqual(await claim('tgcharge', 'chg_1', 'ord_s1'), { ok: true, orderId: 'ord_s1' });
    assert.equal((await claim('tgcharge', 'chg_1', 'ord_s1')).alreadyOurs, true, 'повтор своего заказа безопасен');
    const conflict = await claim('tgcharge', 'chg_1', 'ord_s2');
    assert.equal(conflict.ok, false, 'charge id нельзя потратить на два заказа');
    assert.equal(conflict.orderId, 'ord_s1');
    // Тот же ref под другим префиксом — независимое пространство имён.
    assert.deepEqual(await claim('txsig', 'chg_1', 'ord_c1'), { ok: true, orderId: 'ord_c1' });
  });

  it('без KV — degraded-режим (крипто-контур вёл себя так же)', async () => {
    const storage = require('../storage');
    if (storage.useKv) return; // в CI с KV этот кейс неприменим
    const r = await claimPaymentRef('tgcharge', 'chg_x', 'ord_x');
    assert.equal(r.ok, true);
    assert.equal(r.degraded, true);
    const legacy = await claimTxSignature('sig_x', 'ord_x');
    assert.equal(legacy.ok, true);
    assert.equal(legacy.degraded, true);
  });

  it('shop-orders экспортирует bindPaymentRef / findOrderIdByPaymentRef', async () => {
    const r = await bindPaymentRef('tgcharge', 'chg_y', 'ord_y');
    assert.equal(r.ok, true);
    assert.equal(await findOrderIdByPaymentRef('tgcharge', null), null);
    assert.equal(await findOrderIdByPaymentRef('tgcharge', 'chg_unknown'), null);
  });
});
