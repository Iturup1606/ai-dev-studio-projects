const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  getRealShopProduct, listPublicCatalog, publicProduct, CATALOG_VERSION,
  SEASON_POINTS_PER_BONUS_LEVEL,
} = require('../shop-catalog');
const { computeFinalPriceUsd, buildQuote } = require('../shop-pricing');
const {
  fulfillRealShopOrder, canPurchaseProduct, battlePassState, isPassUpgrade,
} = require('../shop-fulfillment');
const { currentSeasonInfo } = require('../pvp-season');

function makeAc() {
  return {
    applyResourceChange(user, delta) {
      for (const [k, v] of Object.entries(delta)) user[k] = (user[k] || 0) + v;
    },
    recordClaim() {}, assertNotClaimed() { return { ok: true }; },
  };
}
function order(productId, over = {}) {
  const p = getRealShopProduct(productId);
  return {
    orderId: `ord_${productId}_${over.n || 1}`,
    userId: 'u1', provider: 'solana', currency: 'USDC',
    productId, productName: p.name, category: p.category,
    rewardSnapshot: JSON.parse(JSON.stringify(p.reward)),
    catalogVersion: CATALOG_VERSION,
    ...over,
  };
}
const priceOf = (id) => computeFinalPriceUsd(getRealShopProduct(id)).finalPriceUsd;
const rewardOf = (id) => getRealShopProduct(id).reward;

describe('commercial balance — battle pass ladder', () => {
  it('standard pass is $10 and grants premium track + 4 levels + 2 rare chests', () => {
    const p = getRealShopProduct('season_pass_standard');
    assert.equal(priceOf('season_pass_standard'), 10);
    assert.equal(p.oneTime, true);
    // Ожидания синхронизированы с catalog 2026-07-20-battle-pass-v4:
    // стандарт теперь даёт ещё 4 бонус-уровня и 2 редких сундука
    assert.deepEqual(p.reward, {
      battlePassPremium: true,
      battlePassBonusLevels: 4,
      chests: { boss_rare_chest: 2 },
    });
    assert.equal(p.reward.crystals, undefined, 'no diamonds');
    assert.equal(p.reward.battlePassElite, undefined, 'no elite');
    assert.equal(p.name, 'Стандартный боевой пропуск');
    assert.equal(p.nameEn, 'Standard Battle Pass');
  });

  it('elite pass is $18 with elite + 12 levels + 500💎 + 500 dust + epic chest + frame', () => {
    const p = getRealShopProduct('battle_pass_premium');
    assert.equal(priceOf('battle_pass_premium'), 18);
    assert.equal(p.oneTime, true);
    assert.equal(p.reward.battlePassPremium, true);
    assert.equal(p.reward.battlePassElite, true);
    // Catalog 2026-07-20-battle-pass-v4: 12 бонус-уровней и 500 пыли героев
    assert.equal(p.reward.battlePassBonusLevels, 12);
    assert.equal(p.reward.crystals, 500);
    assert.equal(p.reward.heroDust, 500);
    assert.deepEqual(p.reward.chests, { boss_epic_chest: 1 });
    assert.equal(p.reward.cosmeticId, 'season_elite_frame');
    assert.equal(p.upgradePriceUsd, 8);
    assert.equal(p.name, 'Элитный боевой пропуск');
    assert.equal(p.nameEn, 'Elite Battle Pass');
  });

  it('elite is no longer dominated by / duplicated with another pass', () => {
    // The old bug: an $8 product strictly beat the $10 one.
    assert.ok(priceOf('battle_pass_premium') > priceOf('season_pass_standard'));
    // The $30 elite duplicate is retired (kept for old orders, not sellable).
    assert.equal(getRealShopProduct('season_pass_elite').retired, true);
    assert.equal(listPublicCatalog().find((p) => p.productId === 'season_pass_elite'), undefined);
    assert.ok(getRealShopProduct('season_pass_elite'), 'still resolvable for history');
  });

  it('states: pass_not_owned → standard_owned → elite_owned', () => {
    const sid = currentSeasonInfo().seasonId;
    assert.equal(battlePassState({ battlePass: {} }), 'pass_not_owned');
    assert.equal(battlePassState({ battlePass: { [sid]: { premium: true } } }), 'standard_owned');
    assert.equal(battlePassState({ battlePass: { [sid]: { premium: true, elite: true } } }), 'elite_owned');
  });

  it('purchase rules per state', () => {
    const sid = currentSeasonInfo().seasonId;
    const std = getRealShopProduct('season_pass_standard');
    const elite = getRealShopProduct('battle_pass_premium');

    const none = { battlePass: {} };
    // Стандартный пропуск снят с продажи (2.0.22, решение владельца): купить
    // его больше нельзя ни в каком состоянии, но апгрейд до элитного для тех,
    // кто успел купить раньше, продолжает работать по цене разницы.
    assert.equal(canPurchaseProduct(none, std).ok, false, 'standard is retired');
    assert.equal(canPurchaseProduct(none, elite).ok, true, 'can buy elite outright');
    assert.equal(isPassUpgrade(none, elite), false, 'no pass → full price');

    const standard = { battlePass: { [sid]: { premium: true } } };
    assert.equal(canPurchaseProduct(standard, std).ok, false, 'standard not buyable twice');

    assert.equal(canPurchaseProduct(standard, elite).ok, true, 'elite upgrade allowed');
    assert.equal(isPassUpgrade(standard, elite), true, 'standard → upgrade price');

    const eliteOwned = { battlePass: { [sid]: { premium: true, elite: true } } };
    assert.equal(canPurchaseProduct(eliteOwned, std).ok, false);
    assert.equal(canPurchaseProduct(eliteOwned, elite).ok, false, 'no repeat upgrade');
    assert.equal(isPassUpgrade(eliteOwned, elite), false);
  });

  it('upgrade is charged $8, not $18 — and the discount is not stacked', () => {
    const elite = getRealShopProduct('battle_pass_premium');
    const full = buildQuote(elite, 'USDC', { usdcDecimals: 6, now: 0 });
    assert.equal(full.quote.finalPriceUsd, 18);
    assert.equal(full.quote.amountRaw, '18000000');

    const upg = buildQuote(elite, 'USDC', { usdcDecimals: 6, now: 0, priceUsdOverride: elite.upgradePriceUsd });
    assert.equal(upg.quote.finalPriceUsd, 8);
    assert.equal(upg.quote.amountRaw, '8000000');
    assert.equal(upg.quote.discountPercent, null);
  });

  it('elite rewards are granted exactly once (upgrade after standard)', () => {
    const sid = currentSeasonInfo().seasonId;
    const user = { battlePass: { [sid]: { premium: true } } }; // already standard
    const elite = getRealShopProduct('battle_pass_premium');
    const o = order('battle_pass_premium');

    const r1 = fulfillRealShopOrder(user, o, elite, makeAc(), 'req', {});
    assert.equal(r1.ok, true);
    assert.equal(user.crystals, 500);
    assert.equal(user.battlePass[sid].elite, true);
    // 12 уровней × 50 очков = 600 (catalog 2026-07-20-battle-pass-v4)
    assert.equal(user.seasonPoints, 600);
    assert.equal(user.heroDust, 500);
    assert.ok(user.purchasedCosmetics.includes('season_elite_frame'));

    // Re-running the same order must not grant a second time.
    const r2 = fulfillRealShopOrder(user, o, elite, makeAc(), 'req', {});
    assert.equal(r2.alreadyGranted, true);
    assert.equal(user.crystals, 500, 'diamonds not doubled');
    assert.equal(user.seasonPoints, 600, 'levels not doubled');
  });

  it('the 12 bonus levels grant exactly 600 season points (real, visible effect)', () => {
    assert.equal(SEASON_POINTS_PER_BONUS_LEVEL, 50);
    const user = {};
    fulfillRealShopOrder(user, order('battle_pass_premium'), getRealShopProduct('battle_pass_premium'), makeAc(), 'r', {});
    assert.equal(user.seasonPoints, 600, '12 levels × 50 = 600 season points');
  });
});

describe('commercial balance — value ladders', () => {
  it('diamonds: 1000 / 2200 / 7500 and the top pack is the best value', () => {
    assert.equal(rewardOf('diamonds_1000').crystals, 1000);
    assert.equal(rewardOf('diamonds_2000').crystals, 2200);
    assert.equal(rewardOf('diamonds_5000').crystals, 7500);
    assert.equal(priceOf('diamonds_1000'), 10);
    assert.equal(priceOf('diamonds_2000'), 18);
    assert.equal(priceOf('diamonds_5000'), 42.5);

    const per$ = (id) => rewardOf(id).crystals / priceOf(id);
    assert.equal(Math.round(per$('diamonds_1000')), 100);
    assert.equal(Math.round(per$('diamonds_2000')), 122);
    assert.equal(Math.round(per$('diamonds_5000')), 176);
    assert.ok(per$('diamonds_5000') > per$('diamonds_2000'), 'ladder must improve');
    assert.ok(per$('diamonds_2000') > per$('diamonds_1000'), 'ladder must improve');
  });

  it('top diamond pack keeps its productId (old orders/history stay valid)', () => {
    assert.ok(getRealShopProduct('diamonds_5000'));
    assert.equal(getRealShopProduct('diamonds_5000').name, '7 500 алмазов');
    assert.equal(getRealShopProduct('diamonds_5000').nameEn, '7,500 Diamonds');
  });

  it('resources: наборы ресурсов соразмерны сезону и идут лестницей', () => {
    const total = (id) => ['gold', 'wood', 'stone', 'iron'].reduce((s, k) => s + (rewardOf(id)[k] || 0), 0);
    // 1.9.38 (аудит экономики): наборы отставали от игры в 20 раз — программа
    // сезона стоит ~400 млн ресурсов, а сундук давал 600 тысяч, то есть 0.15%.
    // Покупать его не было смысла ни при каких деньгах.
    assert.equal(total('resources_starter'), 4000000);
    assert.equal(priceOf('resources_starter'), 4);
    assert.equal(getRealShopProduct('resources_starter').oneTime, undefined);

    assert.equal(total('resources_war_chest'), 12000000);
    assert.equal(rewardOf('resources_war_chest').crystals, 75);
    assert.equal(priceOf('resources_war_chest'), 12);

    assert.equal(total('resources_vault'), 40000000);
    assert.equal(rewardOf('resources_vault').crystals, 200);
    assert.equal(priceOf('resources_vault'), 30);

    for (const id of ['resources_starter', 'resources_war_chest', 'resources_vault']) {
      const keys = Object.keys(rewardOf(id)).filter((k) => k !== 'crystals');
      assert.deepEqual(keys.sort(), ['gold', 'iron', 'stone', 'wood'], `${id}: ровно 4 ресурса`);
    }

    // Лестница по объёму: младшие наборы дают 1 млн на доллар, верхний — чуть
    // выгоднее (1.33 млн). Анти-upsell отсутствует: дороже не значит хуже.
    const perUsd = (id) => total(id) / priceOf(id);
    assert.equal(perUsd('resources_starter'), perUsd('resources_war_chest'));
    assert.ok(perUsd('resources_vault') > perUsd('resources_war_chest'), 'верхняя ступень выгоднее');
  });

  it('starter offer: 200💎 + 2 cards, one-time, no longer the cheapest diamonds', () => {
    const p = getRealShopProduct('special_offer_starter');
    assert.equal(priceOf('special_offer_starter'), 3);
    assert.equal(p.reward.crystals, 200);
    assert.equal(p.reward.summonCards, 2);
    assert.equal(p.oneTime, true);
    // Честная ценность: 200💎 ($2) + 2 карты (~$1.8–2.0) ≈ $3.8–4.0 против $3
    // → ~130%, а не 150%, как было заявлено раньше.
    assert.equal(p.valuePercent, 130);

    // It must NOT beat the best diamond pack on $/diamond any more.
    const offerRate = 3 / 200;                                   // $/diamond, cards ignored
    const bestPack = priceOf('diamonds_5000') / rewardOf('diamonds_5000').crystals;
    assert.ok(offerRate > bestPack, 'starter offer must not undercut the diamond ladder');
  });

  it('one-time products are enforced server-side from the KV profile', () => {
    const p = getRealShopProduct('special_offer_starter');
    const fresh = { realShopPurchases: [] };
    assert.equal(canPurchaseProduct(fresh, p).ok, true);
    const owned = { realShopPurchases: ['special_offer_starter'] };
    assert.equal(canPurchaseProduct(owned, p).ok, false);
  });
});

describe('commercial balance — order snapshots and currency parity', () => {
  it('an old order is fulfilled from its rewardSnapshot, not the new catalog', () => {
    const user = {};
    // Order sold under the OLD catalog: 5000 diamonds for diamonds_5000.
    const oldOrder = order('diamonds_5000', { n: 'old', rewardSnapshot: { crystals: 5000 } });
    const r = fulfillRealShopOrder(user, oldOrder, getRealShopProduct('diamonds_5000'), makeAc(), 'req', {});
    assert.equal(r.ok, true);
    assert.equal(user.crystals, 5000, 'must grant what was SOLD, not the new 7500');
    assert.equal(r.granted.crystals, 5000);
  });

  it('a new order carries catalogVersion + rewardSnapshot', () => {
    const o = order('diamonds_5000');
    assert.equal(o.catalogVersion, CATALOG_VERSION);
    assert.deepEqual(o.rewardSnapshot, { crystals: 7500 });
  });

  it('SOL and USDC charge the same USD price', () => {
    const p = getRealShopProduct('resources_war_chest');
    const usdc = buildQuote(p, 'USDC', { usdcDecimals: 6, now: 0 }).quote;
    const sol = buildQuote(p, 'SOL', { solUsdPrice: 100, now: 0 }).quote;
    assert.equal(usdc.finalPriceUsd, 12);
    assert.equal(sol.finalPriceUsd, 12);
    assert.equal(sol.solAmount, 0.12); // 12 / 100
  });

  it('rewards survive a KV round-trip (reload)', () => {
    const user = {};
    fulfillRealShopOrder(user, order('resources_war_chest'), getRealShopProduct('resources_war_chest'), makeAc(), 'r', {});
    const reloaded = JSON.parse(JSON.stringify(user));
    assert.equal(reloaded.gold, 3000000); // 1.9.38: наборы соразмерны сезону
    assert.equal(reloaded.crystals, 75);
    assert.ok(reloaded.fulfilledOrderIds.includes('ord_resources_war_chest_1'));
  });
});

// 1.4.7: блок «summon card has a fixed gold price, never discounted» удалён —
// золотой магазин (SHOP_CATALOG, hero_shards за 200 000🪙/день) убран из игры,
// фиксировать удалённые пакеты больше не нужно. NEVER_DISCOUNTED_PACKS и
// applyPriceDiscount остаются в economy-features.js как механизм сделок.
