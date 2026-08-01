// Акция «Мифики дня» (1.9.37, заказ владельца).
//
// Три мифических героя, $60 вместо $120 (−50%), окно ровно сутки, лимит — три
// покупки одного и того же героя. Тумблер и цифры живут в админ-конфиге.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const limitedOffer = require('../limited-offer');
const { canPurchaseProduct } = require('../shop-fulfillment');
const { getRealShopProduct } = require('../shop-catalog');
const remoteConfig = require('../remote-config');

/** Подменяем админ-конфиг на время проверки. */
function withCfg(values, fn) {
  const real = remoteConfig.cfg;
  remoteConfig.cfg = (key, fallback) => (key in values ? values[key] : fallback);
  try { return fn(); } finally { remoteConfig.cfg = real; }
}

describe('мифики дня — состав акции', () => {
  const cfg = (key, fallback) => fallback;

  it('три мифика, цена вдвое ниже зачёркнутой, окно ровно сутки', () => {
    const offer = limitedOffer.currentDailyMythicOffer(Date.now(), cfg);
    assert.equal(offer.heroes.length, 3);
    assert.equal(offer.priceUsd, 60);
    assert.equal(offer.anchorUsd, 120, 'зачёркнутая цена — ровно вдвое больше');
    assert.equal(offer.discountPercent, 50);
    assert.equal(offer.endAt - offer.startAt, 86400000, 'акция живёт сутки');
  });

  it('в акции только мифические герои', () => {
    const offer = limitedOffer.currentDailyMythicOffer(Date.now(), cfg);
    for (const heroId of offer.heroes) {
      assert.ok(limitedOffer.MYTHIC_IDS.includes(heroId), `${heroId} не мифик`);
    }
  });

  it('следующие сутки — другой состав и другое окно', () => {
    const t0 = Date.now();
    const a = limitedOffer.currentDailyMythicOffer(t0, cfg);
    const b = limitedOffer.currentDailyMythicOffer(t0 + 86400000, cfg);
    assert.equal(b.dayId, a.dayId + 1);
    assert.equal(b.startAt, a.endAt, 'сутки идут встык, без дыр');
    assert.notDeepEqual(b.heroes, a.heroes);
  });

  it('цена и лимит берутся из админ-конфига', () => {
    const offer = limitedOffer.currentDailyMythicOffer(Date.now(), (key, fallback) => (
      { 'promo.mythicDailyPriceUsd': 40, 'promo.mythicDailyLimit': 5 }[key] ?? fallback
    ));
    assert.equal(offer.priceUsd, 40);
    assert.equal(offer.anchorUsd, 80, 'скидка всегда ровно 50%');
    assert.equal(offer.purchaseLimit, 5);
  });
});

describe('мифики дня — тумблер в админке', () => {
  it('акция выключена: товара не существует даже по прямому productId', () => {
    const offer = limitedOffer.currentDailyMythicOffer(Date.now(), (_k, f) => f);
    const productId = limitedOffer.mythicOfferProductId(offer.dayId, offer.heroes[0]);
    withCfg({ 'promo.mythicDaily': false }, () => {
      assert.equal(getRealShopProduct(productId), null, 'выключенную акцию купить нельзя');
    });
  });

  it('акция включена: товар резолвится с ценой акции', () => {
    withCfg({ 'promo.mythicDaily': true }, () => {
      const offer = limitedOffer.currentDailyMythicOffer(Date.now(), remoteConfig.cfg);
      const productId = limitedOffer.mythicOfferProductId(offer.dayId, offer.heroes[0]);
      const product = getRealShopProduct(productId);
      assert.ok(product, 'товар должен существовать');
      assert.equal(product.priceUsd, 60);
      assert.equal(product.reward.heroId, offer.heroes[0]);
      assert.equal(product.reward.offerLimit, 3);
    });
  });

  it('герой из вчерашней ротации не продаётся', () => {
    withCfg({ 'promo.mythicDaily': true }, () => {
      const yesterday = limitedOffer.currentDailyMythicOffer(Date.now() - 86400000, remoteConfig.cfg);
      const stale = limitedOffer.mythicOfferProductId(yesterday.dayId, yesterday.heroes[0]);
      assert.equal(getRealShopProduct(stale), null, 'просроченную акцию купить нельзя');
    });
  });
});

describe('мифики дня — лимит трёх покупок одного героя', () => {
  const product = {
    productId: 'offer_d1_test_hero',
    reward: { heroId: 'test_hero', offerDay: 1, offerLimit: 3 },
  };

  it('первые три покупки проходят, четвёртая отклоняется', () => {
    const user = { offerPurchases: {} };
    for (let i = 0; i < 3; i += 1) {
      assert.equal(canPurchaseProduct(user, product).ok, true, `покупка ${i + 1} должна пройти`);
      user.offerPurchases[product.productId] = i + 1;
    }
    const denied = canPurchaseProduct(user, product);
    assert.equal(denied.ok, false);
    assert.equal(denied.code, 'OFFER_LIMIT_REACHED');
  });

  it('старый флаг true из прежних релизов считается за одну покупку', () => {
    const user = { offerPurchases: { [product.productId]: true } };
    assert.equal(canPurchaseProduct(user, product).ok, true, 'осталось ещё две');
  });

  it('лимит у каждого героя свой', () => {
    const other = { productId: 'offer_d1_other', reward: { heroId: 'other', offerDay: 1, offerLimit: 3 } };
    const user = { offerPurchases: { [product.productId]: 3 } };
    assert.equal(canPurchaseProduct(user, product).ok, false);
    assert.equal(canPurchaseProduct(user, other).ok, true);
  });

  it('недельная легендарка по-прежнему одна на героя', () => {
    const weekly = { productId: 'offer_w5_hero', reward: { heroId: 'hero', offerWeek: 5 } };
    const user = { offerPurchases: { 'offer_w5_hero': 1 } };
    const res = canPurchaseProduct(user, weekly);
    assert.equal(res.ok, false);
    assert.equal(res.code, 'OFFER_ALREADY_BOUGHT');
  });
});
