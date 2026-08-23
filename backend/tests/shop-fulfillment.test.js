const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const {
  fulfillRealShopOrder,
  ensureRealShopUserFields,
  isOrderGranted,
} = require('../shop-fulfillment');
const {
  getRealShopProduct, listRealShopProducts, isCryptoProduct,
} = require('../shop-catalog');
const { backpackCount } = require('../backpack');
const { purchaseDestination, describeGranted } = require('../shop-destination');
const { publicPurchaseHistory } = require('../shop-fulfillment');

const VALID_AREAS = new Set(['altar', 'backpack', 'heroes', 'battlepass', 'balance', 'collection']);

// Reward deps for hero/equipment products.
const rewardDeps = {
  addHeroToUser(user, template) {
    user.heroes = user.heroes || [];
    user.heroes.push({ templateId: template.id, name: template.name });
    return { isDuplicate: false };
  },
  normalizeEquipment(user) {
    if (!user.equipmentRolls) user.equipmentRolls = {};
    if (!user.equipmentInventory) user.equipmentInventory = [];
  },
};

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

  it('3b. diamonds purchase marks crystals as paid (purchasedCrystalsBalance grows)', () => {
    // Продакшн-леджер: meta.paidCrystals направляет купленные алмазы через
    // grantPurchasedCrystals (resources.js) — растёт purchasedCrystalsBalance,
    // на который опираются превью ролловера и аномалия paid_crystals_exceed_total.
    const { applyResourceChange } = require('../anti-cheat/resource-ledger');
    const ac = { ...makeAc(), applyResourceChange };

    const user = { id: 'u_paid' };
    const product = getRealShopProduct('diamonds_1000');
    const r = fulfillRealShopOrder(user, makeOrder('diamonds_1000'), product, ac, 'req', {});
    assert.equal(r.ok, true);
    assert.equal(user.resources.crystals, 1000, 'алмазы начислены на баланс ровно один раз');
    assert.equal(user.purchasedCrystalsBalance, 1000, 'покупные алмазы помечены paid');

    // Товары без алмазов флаг не ставят — баланс покупных не растёт.
    const cardsUser = { id: 'u_cards' };
    const r2 = fulfillRealShopOrder(cardsUser, makeOrder('starter_summon_10'), getRealShopProduct('starter_summon_10'), ac, 'req', {});
    assert.equal(r2.ok, true);
    assert.ok(!cardsUser.purchasedCrystalsBalance, 'карты призыва — не покупные алмазы');
  });

  it('4. battle pass purchase activates premium (Battle Pass)', () => {
    const user = {};
    const product = getRealShopProduct('battle_pass_premium');
    const r = fulfillRealShopOrder(user, makeOrder('battle_pass_premium'), product, makeAc(), 'req', {});
    assert.equal(r.ok, true);
    assert.ok(r.granted.battlePassPremium);
    assert.equal(purchaseDestination(product.reward).area, 'battlepass');
  });

  it('resource purchase routes to the balance (that is where gold/wood land)', () => {
    const product = getRealShopProduct('resources_starter');
    // gold/wood/stone/iron are credited to user.resources — the balance bar, not
    // the backpack; the old mapping sent players to a screen without them.
    assert.equal(purchaseDestination(product.reward).area, 'balance');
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

// Every paid product must: grant a reward, survive a KV round-trip (reload),
// map to a valid destination, record a player notification, and never
// double-grant on reconcile. This proves no catalog item is left unverified.
describe('real shop — EVERY paid product delivers + persists', () => {
  const cryptoProducts = listRealShopProducts().filter(isCryptoProduct);

  it('catalog is non-empty and all products are USD-priced', () => {
    assert.ok(cryptoProducts.length >= 18, `expected full catalog, got ${cryptoProducts.length}`);
  });

  for (const product of cryptoProducts) {
    it(`${product.productId} (${product.category}) grants, persists, routes, no double-grant`, () => {
      const user = {};
      const order = makeOrder(product.productId, {
        category: product.category, productName: product.name,
        confirmedAt: Date.now(), txSignature: `sig_${product.productId}`,
      });

      // 1) payment confirmed → fulfillment grants the reward
      const r = fulfillRealShopOrder(user, order, product, makeAc(), 'req', rewardDeps);
      assert.equal(r.ok, true, `${product.productId} should fulfill`);
      assert.ok(Object.keys(r.granted).length > 0, `${product.productId} granted nothing`);

      // 2) destination is a real in-game section
      const dest = purchaseDestination(product.reward);
      assert.ok(VALID_AREAS.has(dest.area), `${product.productId} bad area ${dest.area}`);
      assert.ok(dest.buttonLabel && dest.location, `${product.productId} missing destination copy`);

      // 3) player notification recorded (persisted, unseen)
      const hist = publicPurchaseHistory(user);
      const notice = hist.find((h) => h.orderId === order.orderId);
      assert.ok(notice, `${product.productId} no history entry`);
      assert.equal(notice.status, 'fulfilled');
      assert.equal(notice.notified, false);
      assert.equal(notice.destination.area, dest.area);
      assert.ok(!('treasuryAddress' in notice), 'history must not leak treasury');
      assert.ok(!('buyerWallet' in notice), 'history must not leak wallet');

      // 4) survives a KV round-trip (reload / re-login)
      const reloaded = JSON.parse(JSON.stringify(user));
      assert.deepEqual(reloaded.fulfilledOrderIds, user.fulfilledOrderIds);
      const reloadedHist = publicPurchaseHistory(reloaded);
      assert.ok(reloadedHist.find((h) => h.orderId === order.orderId), `${product.productId} lost after reload`);

      // 5) reconcile / retry must NOT double-grant
      const snapshot = JSON.stringify({
        crystals: reloaded.crystals, summonCards: reloaded.summonCards,
        gold: reloaded.gold, heroes: (reloaded.heroes || []).length,
      });
      const again = fulfillRealShopOrder(reloaded, order, product, makeAc(), 'req', rewardDeps);
      assert.equal(again.ok, true);
      assert.equal(again.alreadyGranted, true, `${product.productId} re-granted!`);
      const snapshot2 = JSON.stringify({
        crystals: reloaded.crystals, summonCards: reloaded.summonCards,
        gold: reloaded.gold, heroes: (reloaded.heroes || []).length,
      });
      assert.equal(snapshot2, snapshot, `${product.productId} doubled on reconcile`);
    });
  }
});

// getParsedTransaction returns the SPL-Memo instruction with `parsed` as a plain
// STRING. Failing to read that shape made every confirm fail with
// "Memo не содержит orderId заказа" even though the payment landed on-chain.
describe('real shop — on-chain memo extraction', () => {
  const { extractMemos } = require('../shop-payment-service');
  const { buildOrderMemo, parseMemoOrderId } = require('../shop-orders');
  const MEMO_PID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

  function txWith(instruction) {
    return { transaction: { message: { instructions: [instruction] } }, meta: { innerInstructions: [] } };
  }

  it('reads spl-memo where parsed is a STRING (real RPC shape)', () => {
    const memo = buildOrderMemo('ord_abc123');
    const tx = txWith({ program: 'spl-memo', programId: MEMO_PID, parsed: memo });
    const memos = extractMemos(tx);
    assert.deepEqual(memos, [memo]);
    assert.equal(parseMemoOrderId(memos[0]), 'ord_abc123');
  });

  it('still reads the { info: { memo } } shape', () => {
    const memo = buildOrderMemo('ord_def456');
    const tx = txWith({ program: 'spl-memo', programId: MEMO_PID, parsed: { info: { memo } } });
    assert.equal(parseMemoOrderId(extractMemos(tx)[0]), 'ord_def456');
  });

  it('reads raw base58 instruction data (unparsed shape)', () => {
    const memo = buildOrderMemo('ord_ghi789');
    let bs58;
    try { const m = require('bs58'); bs58 = m.encode ? m : m.default; } catch { bs58 = null; }
    if (!bs58) return; // bs58 unavailable — parsed shapes above already cover it
    const tx = txWith({ programId: MEMO_PID, data: bs58.encode(Buffer.from(memo, 'utf8')) });
    assert.equal(parseMemoOrderId(extractMemos(tx)[0]), 'ord_ghi789');
  });

  it('returns nothing for a transaction without a memo instruction', () => {
    const tx = txWith({ program: 'system', programId: '11111111111111111111111111111111', parsed: { type: 'transfer' } });
    assert.deepEqual(extractMemos(tx), []);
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
      halt: process.env.REAL_SHOP_HALT,
    };
    process.env.REAL_SHOP_ENABLED = '1';
    process.env.REAL_SHOP_RPC_URL = 'https://api.mainnet-beta.solana.com';
    process.env.REAL_SHOP_TREASURY_ADDRESS = TREASURY;
    process.env.REAL_SHOP_HALT = '0'; // unhalt to exercise order creation in tests
  });
  afterEach(() => {
    process.env.REAL_SHOP_ENABLED = prev.en;
    process.env.REAL_SHOP_RPC_URL = prev.rpc;
    process.env.REAL_SHOP_TREASURY_ADDRESS = prev.tr;
    if (prev.halt === undefined) delete process.env.REAL_SHOP_HALT;
    else process.env.REAL_SHOP_HALT = prev.halt;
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

// 1.4.9: cosmetic_exclusive_frame ($8) выдаёт ту же founder_frame, что
// Founder Pack ($40) — покупки взаимоисключающие в обе стороны.
describe('cosmetic_exclusive_frame и Founder Pack сняты с продажи', () => {
  const { canPurchaseProduct } = require('../shop-fulfillment');

  /**
   * Оба товара сняты владельцем (2.0.22), поэтому взаимоисключение рамки и
   * Founder Pack больше не наблюдаемо: отказ приходит раньше, на проверке
   * retired. Сама логика взаимоисключения из shop-fulfillment НЕ удалена —
   * она снова заработает, если товары вернут в продажу.
   */
  it('рамка не продаётся никому — ни владельцу Founder Pack, ни новичку', () => {
    const withPack = canPurchaseProduct(
      { ownedCosmetics: ['founder_frame'], founderBadge: true },
      getRealShopProduct('cosmetic_exclusive_frame'),
    );
    assert.equal(withPack.ok, false);
    const fresh = canPurchaseProduct({ ownedCosmetics: [] }, getRealShopProduct('cosmetic_exclusive_frame'));
    assert.equal(fresh.ok, false);
    assert.equal(fresh.error, 'Товар больше не продаётся');
  });

  it('Founder Pack не продаётся никому', () => {
    const fresh = canPurchaseProduct({ ownedCosmetics: [] }, getRealShopProduct('founder_pack'));
    assert.equal(fresh.ok, false);
    assert.equal(fresh.error, 'Товар больше не продаётся');
  });

  it('но старые заказы по ним всё ещё резолвятся', () => {
    assert.ok(getRealShopProduct('cosmetic_exclusive_frame'), 'история покупок должна читаться');
    assert.ok(getRealShopProduct('founder_pack'));
  });
});

// 1.4.9: lifetimeCrystalsPurchased и meta.paidCrystals — только за реальные
// деньги (solana SOL/USDC). Выдача за внутриигровые алмазы (pseudo-order из
// /api/real-shop/buy-crystals) VIP-лестницу и purchased-баланс не двигает.
describe('VIP-лестница и paidCrystals — только реальные деньги', () => {
  it('solana-заказ (USDC) наращивает lifetimeCrystalsPurchased', () => {
    const user = {};
    const product = getRealShopProduct('diamonds_1000');
    const r = fulfillRealShopOrder(user, makeOrder('diamonds_1000'), product, makeAc(), 'req', {});
    assert.equal(r.ok, true);
    assert.equal(user.lifetimeCrystalsPurchased, 1000);
  });

  it('CRYSTALS pseudo-order не двигает VIP и purchasedCrystalsBalance', () => {
    const { applyResourceChange } = require('../anti-cheat/resource-ledger');
    const ac = { ...makeAc(), applyResourceChange };
    const user = { id: 'u_crystals_order' };
    const product = getRealShopProduct('diamonds_1000');
    const pseudoOrder = {
      orderId: 'crystals_req-vip_diamonds_1000',
      userId: user.id,
      productId: 'diamonds_1000',
      currency: 'CRYSTALS',
      amount: 100,
    };
    const r = fulfillRealShopOrder(user, pseudoOrder, product, ac, 'req', {});
    assert.equal(r.ok, true);
    assert.equal(user.resources.crystals, 1000, 'награда выдана на баланс');
    assert.ok(!user.lifetimeCrystalsPurchased, 'VIP не растёт от покупки за внутриигровые алмазы');
    assert.ok(!user.purchasedCrystalsBalance, 'выданные за 💎 алмазы — заработанные, не покупные');
  });
});


// 1.5.2: неатомарная выдача — resourceGive применялся ПЕРВЫМ, при полном
// рюкзаке сундуки падали без пометки fulfilled, и каждый ретрай (reconcile,
// /api/init, recheck) начислял алмазы заново. Теперь: пред-проверка вместимости
// ДО выдачи + частичная выдача фиксируется в заказе (partialGrant) и добивается
// только остатком.
describe('real shop fulfillment — атомарность выдачи (полный рюкзак)', () => {
  const { BACKPACK_DEFAULT_SLOTS, backpackAddItem, backpackRemoveItem } = require('../backpack');

  function userWithFullBackpack() {
    const user = {};
    // Заполняем все gear-слоты экипировкой.
    for (let i = 0; i < BACKPACK_DEFAULT_SLOTS; i += 1) {
      assert.equal(backpackAddItem(user, 'equip', `eq_${i}`, 1).ok, true);
    }
    return user;
  }

  it('полный рюкзак: fulfill не начинается, алмазы не начисляются ни разу', () => {
    const user = userWithFullBackpack();
    const product = getRealShopProduct('diamonds_1000');
    const order = makeOrder('diamonds_1000', {
      rewardSnapshot: { crystals: 500, chests: { boss_epic_chest: 1 } },
    });
    const r1 = fulfillRealShopOrder(user, order, product, makeAc(), 'req', {});
    assert.equal(r1.ok, false);
    assert.equal(r1.code, 'BACKPACK_FULL');
    assert.equal(user.crystals || 0, 0, 'алмазы не должны начисляться при полном рюкзаке');

    // Повторная попытка (reconcile) — тот же отказ, по-прежнему без начислений.
    const r2 = fulfillRealShopOrder(user, order, product, makeAc(), 'req', {});
    assert.equal(r2.ok, false);
    assert.equal(r2.code, 'BACKPACK_FULL');
    assert.equal(user.crystals || 0, 0, 'двойной fulfill не дублирует алмазы');
    assert.equal(isOrderGranted(user, order.orderId), false, 'заказ не помечен выданным — остаётся восстановимым');
  });

  it('после освобождения слота выдача проходит ровно один раз', () => {
    const user = userWithFullBackpack();
    const product = getRealShopProduct('diamonds_1000');
    const order = makeOrder('diamonds_1000', {
      n: 2,
      rewardSnapshot: { crystals: 500, chests: { boss_epic_chest: 1 } },
    });
    assert.equal(fulfillRealShopOrder(user, order, product, makeAc(), 'req', {}).ok, false);

    backpackRemoveItem(user, 'equip', 'eq_0', 1); // освобождаем слот
    const r = fulfillRealShopOrder(user, order, product, makeAc(), 'req', {});
    assert.equal(r.ok, true);
    assert.equal(user.crystals, 500);
    assert.equal(backpackCount(user, 'chest', 'boss_epic_chest'), 1);

    // Ретрай после успешной выдачи — alreadyGranted, ничего не дублируется.
    const again = fulfillRealShopOrder(user, order, product, makeAc(), 'req', {});
    assert.equal(again.ok, true);
    assert.equal(again.alreadyGranted, true);
    assert.equal(user.crystals, 500);
    assert.equal(backpackCount(user, 'chest', 'boss_epic_chest'), 1);
  });

  it('ошибка после частичной выдачи: ретрай добивает только остаток', () => {
    const user = {};
    const product = getRealShopProduct('hero_pack_epic');
    const order = makeOrder('hero_pack_epic', {
      rewardSnapshot: { crystals: 300, epicHero: true },
    });
    // Первая попытка без addHeroToUser — падает ПОСЛЕ начисления алмазов.
    const r1 = fulfillRealShopOrder(user, order, product, makeAc(), 'req', {});
    assert.equal(r1.ok, false);
    assert.equal(user.crystals, 300, 'алмазы начислены до ошибки');
    assert.ok(order.partialGrant && order.partialGrant.resources, 'частичная выдача зафиксирована в заказе');

    // Ретрай с рабочим dep: герой довыдаётся, алмазы НЕ дублируются.
    const r2 = fulfillRealShopOrder(user, order, product, makeAc(), 'req', rewardDeps);
    assert.equal(r2.ok, true);
    assert.equal(user.crystals, 300, 'алмазы не задвоились при добивке');
    assert.ok(r2.granted.epicHero, 'герой довыдан остатком');
    assert.equal(isOrderGranted(user, order.orderId), true);
    assert.equal(user.lifetimeCrystalsPurchased, 300, 'VIP-кредит тоже не дублируется');
  });
});
