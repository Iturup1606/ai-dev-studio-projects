// 1.6.0: дневной сезонный пропуск (season_pass_gold/diamond) покупается за
// реальные деньги в Real Shop. Контракты: фулфилл тира, апгрейд Gold→Diamond
// за разницу ($20), повторная покупка в сезоне отклонена, vipCredit идёт в
// VIP-лестницу, реф-комиссия считается от фактически оплаченной цены.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const {
  fulfillRealShopOrder,
  canPurchaseProduct,
  isPassUpgrade,
  isOrderGranted,
} = require('../shop-fulfillment');
const { getRealShopProduct } = require('../shop-catalog');
const { ensureSeasonPassUser } = require('../season-pass');

function makeAc() {
  return {
    applyResourceChange(user, delta) {
      user.resources = user.resources || {};
      for (const [k, v] of Object.entries(delta)) user.resources[k] = (user.resources[k] || 0) + v;
    },
    recordClaim() {},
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
    amount: 10,
    transactionSignature: 'sigTEST',
    ...over,
  };
}

describe('season_pass_gold/diamond — каталог', () => {
  it('цены в USD, апгрейд Gold→Diamond за разницу $20', () => {
    const gold = getRealShopProduct('season_pass_gold');
    const diamond = getRealShopProduct('season_pass_diamond');
    assert.equal(gold.priceUsd, 10);
    assert.equal(diamond.priceUsd, 30);
    assert.equal(diamond.upgradePriceUsd, 20);
    assert.equal(diamond.upgradeFrom, 'season_pass_gold');
  });

  it('оба товара несут vipCredit (пропуск за $ двигает VIP-лестницу)', () => {
    assert.equal(getRealShopProduct('season_pass_gold').reward.vipCredit, 500);
    assert.equal(getRealShopProduct('season_pass_diamond').reward.vipCredit, 1500);
  });
});

describe('season_pass_gold/diamond — фулфилл тира', () => {
  it('gold-пропуск выставляет тир gold и даёт vipCredit 500', () => {
    const user = {};
    const product = getRealShopProduct('season_pass_gold');
    const r = fulfillRealShopOrder(user, makeOrder('season_pass_gold'), product, makeAc(), 'req', {});
    assert.equal(r.ok, true);
    assert.equal(user.seasonPass.tier, 'gold');
    assert.equal(r.granted.seasonPassTier, 'gold');
    assert.equal(r.granted.vipCredit, 500);
    assert.equal(user.lifetimeCrystalsPurchased, 500);
  });

  it('апгрейд Gold→Diamond: isPassUpgrade=true только при купленном gold', () => {
    const diamond = getRealShopProduct('season_pass_diamond');
    const freeUser = ensureSeasonPassUser({});
    assert.equal(isPassUpgrade(freeUser, diamond), false, 'без gold — полная цена, не апгрейд');

    const goldUser = ensureSeasonPassUser({});
    goldUser.seasonPass.tier = 'gold';
    assert.equal(isPassUpgrade(goldUser, diamond), true, 'при gold — апгрейд за разницу');

    const diamondUser = ensureSeasonPassUser({});
    diamondUser.seasonPass.tier = 'diamond';
    assert.equal(isPassUpgrade(diamondUser, diamond), false, 'diamond не апгрейдится сам в себя');
  });

  it('фулфилл diamond после gold поднимает тир и не понижает его обратно', () => {
    const user = ensureSeasonPassUser({});
    fulfillRealShopOrder(user, makeOrder('season_pass_gold'), getRealShopProduct('season_pass_gold'), makeAc(), 'req', {});
    assert.equal(user.seasonPass.tier, 'gold');

    const r = fulfillRealShopOrder(user, makeOrder('season_pass_diamond', { n: 2 }), getRealShopProduct('season_pass_diamond'), makeAc(), 'req', {});
    assert.equal(r.ok, true);
    assert.equal(user.seasonPass.tier, 'diamond');
    assert.equal(user.lifetimeCrystalsPurchased, 500 + 1500, 'vipCredit обоих покупок накоплен');

    // Повторный фулфилл GOLD-заказа (другой orderId) не должен понизить тир.
    const r2 = fulfillRealShopOrder(user, makeOrder('season_pass_gold', { n: 3 }), getRealShopProduct('season_pass_gold'), makeAc(), 'req', {});
    assert.equal(r2.ok, true);
    assert.equal(user.seasonPass.tier, 'diamond', 'тир не понижается');
  });

  it('повторная покупка в том же сезоне отклонена canPurchaseProduct', () => {
    const user = ensureSeasonPassUser({});
    fulfillRealShopOrder(user, makeOrder('season_pass_gold'), getRealShopProduct('season_pass_gold'), makeAc(), 'req', {});

    const again = canPurchaseProduct(user, getRealShopProduct('season_pass_gold'));
    assert.equal(again.ok, false, 'gold повторно не продаётся');
    assert.match(again.error, /уже активен/);

    // Diamond при gold — можно (апгрейд), при diamond — нельзя.
    assert.equal(canPurchaseProduct(user, getRealShopProduct('season_pass_diamond')).ok, true);
    user.seasonPass.tier = 'diamond';
    assert.equal(canPurchaseProduct(user, getRealShopProduct('season_pass_diamond')).ok, false);
  });

  it('фулфилл идемпотентен: повтор того же заказа не дублирует vipCredit', () => {
    const user = {};
    const product = getRealShopProduct('season_pass_diamond');
    const order = makeOrder('season_pass_diamond');
    assert.equal(fulfillRealShopOrder(user, order, product, makeAc(), 'req', {}).ok, true);
    const again = fulfillRealShopOrder(user, order, product, makeAc(), 'req', {});
    assert.equal(again.alreadyGranted, true);
    assert.equal(user.lifetimeCrystalsPurchased, 1500);
    assert.equal(isOrderGranted(user, order.orderId), true);
  });
});

describe('контракты по исходнику (1.6.0)', () => {
  it('реф-комиссия — от finalPriceUsd (фактически оплаченного), не от priceUsd', () => {
    const src = fs.readFileSync(require.resolve('../shop-routes.js'), 'utf8');
    assert.ok(
      src.includes('order.finalPriceUsd ?? product.priceUsd'),
      'комиссия должна считаться от оплаченной цены (апгрейд платит только разницу)',
    );
  });

  it('publicSeasonPass не отдаёт мёртвые цены в алмазах', () => {
    const src = fs.readFileSync(require.resolve('../season-pass.js'), 'utf8');
    assert.ok(!src.includes('goldPrice:'), 'goldPrice удалён из publicSeasonPass');
    assert.ok(!src.includes('diamondPrice:'), 'diamondPrice удалён из publicSeasonPass');
    assert.ok(!src.includes('function passPrice'), 'мёртвый passPrice удалён');
  });
});
