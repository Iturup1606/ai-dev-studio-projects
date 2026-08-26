/**
 * Fulfill real shop orders — in-game rewards only (no BLOOD token).
 */
const { currentSeasonInfo, hasSeasonPremium, hasSeasonElite } = require('./pvp-season');
const {
  backpackAddItem, backpackUsedSlots, ensureBackpackItems, itemKey, BACKPACK_DEFAULT_SLOTS,
} = require('./backpack');
const { purchaseDestination, describeGranted } = require('./shop-destination');
const { SEASON_POINTS_PER_BONUS_LEVEL } = require('./shop-catalog');

function ensureRealShopUserFields(user) {
  if (!user.ownedCosmetics) user.ownedCosmetics = [];
  if (user.founderBadge == null) user.founderBadge = false;
  if (!user.realShopPurchases) user.realShopPurchases = [];
  if (!user.battlePass) user.battlePass = {};
  // Permanent purchase registry — persisted with the player, kept separate from
  // volatile progress so it survives refresh, redeploy, frontend-state clears
  // and profile/season migration.
  if (!Array.isArray(user.permanentPurchases)) user.permanentPurchases = [];
  if (!Array.isArray(user.purchaseHistory)) user.purchaseHistory = [];
  if (typeof user.purchasedDiamonds !== 'number') user.purchasedDiamonds = 0;
  if (!user.battlePassOwnership || typeof user.battlePassOwnership !== 'object') user.battlePassOwnership = {};
  if (!Array.isArray(user.purchasedCosmetics)) user.purchasedCosmetics = [];
  if (!Array.isArray(user.purchasedBundles)) user.purchasedBundles = [];
  // Orders whose rewards have already been granted — the exactly-once guard that
  // makes fulfillment safe to retry (reconcile) without ever double-granting.
  if (!Array.isArray(user.fulfilledOrderIds)) user.fulfilledOrderIds = [];
}

/** True once this order's rewards have been granted to the user. */
function isOrderGranted(user, orderId) {
  ensureRealShopUserFields(user);
  return !!orderId && user.fulfilledOrderIds.includes(orderId);
}

function shortSig(sig) {
  const s = String(sig || '');
  return s.length >= 12 ? `${s.slice(0, 6)}…${s.slice(-6)}` : (s || null);
}

/**
 * Player-facing purchase history — sanitized: no treasury address, no full wallet
 * or signature, no raw on-chain amounts. Drives the profile "История покупок"
 * section and the persisted success notifications.
 */
function publicPurchaseHistory(user) {
  ensureRealShopUserFields(user);
  return (user.purchaseHistory || [])
    .slice()
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .map((p) => ({
      orderId: p.orderId,
      productId: p.productId,
      productName: p.productName,
      productType: p.productType || p.category || null,
      currency: p.currency,
      paidAmount: p.paidAmount ?? p.amount ?? null,
      priceUsd: p.priceUsd ?? null,
      at: p.at || null,
      confirmedAt: p.confirmedAt ?? null,
      fulfilledAt: p.fulfilledAt ?? null,
      status: p.status || 'fulfilled',
      grantedItems: p.grantedItems || p.granted || {},
      grantedText: p.grantedText || '',
      destination: p.destination || null,
      txSignatureShort: shortSig(p.transactionSignature),
      notified: p.notified !== false,
    }));
}

const BUNDLE_CATEGORIES = new Set(['starter', 'founder', 'vip', 'chests', 'resources']);

/**
 * Платные провайдеры и валюты, которые они РЕАЛЬНО списывают. Список нужен,
 * чтобы в реестр не попадали внутренние выдачи (промокоды, компенсации,
 * админские подарки) — у них заказа с валютой нет вовсе.
 *
 * Держим таблицей, а не проверкой одного провайдера: именно жёсткое
 * `provider !== 'solana'` прятало от владельца всю выручку Telegram Stars
 * (см. recordPermanentPurchase). Новый способ оплаты добавляется строкой
 * здесь, а не ещё одним условием в теле функции.
 */
const PAID_CURRENCIES = Object.freeze({
  solana: ['SOL', 'USDC'],
  telegram_stars: ['XTR'],
});

/**
 * Append a confirmed real-money purchase to the permanent registry.
 * Idempotent per orderId. Records every PAID provider (see PAID_CURRENCIES).
 */
function recordPermanentPurchase(user, order, product, granted = {}) {
  ensureRealShopUserFields(user);
  const paidCurrencies = PAID_CURRENCIES[order?.provider];
  if (!paidCurrencies || !paidCurrencies.includes(order.currency)) return;
  if (user.purchaseHistory.some((p) => p.orderId === order.orderId)) return; // already recorded

  const destination = purchaseDestination(granted && Object.keys(granted).length ? granted : product?.reward);
  const now = Date.now();
  const entry = {
    // --- Full audit record (server-side; sanitized before reaching the player) ---
    orderId: order.orderId,
    productId: order.productId,
    productName: order.productName || product?.name || order.productId,
    productType: order.category || product?.category || null,
    category: order.category || product?.category || null,
    // Провайдер берём из заказа: до 2.0.8 здесь стояло жёсткое 'solana', и
    // покупка за Telegram Stars уезжала в историю с крипто-провайдером. Отличить
    // её можно было только по currency='XTR', а отчёты админки смотрели на
    // provider — деньги из Telegram сливались с ончейн-платежами.
    provider: order.provider || 'solana',
    currency: order.currency,
    priceUsd: order.priceUsd ?? null,
    finalPriceUsd: order.finalPriceUsd ?? null,
    amount: order.amount,
    paidAmount: order.amount,
    expectedAmount: order.expectedAmount,
    receivedAmount: order.receivedAmount,
    treasuryAddress: order.treasuryAddress,
    buyerWallet: order.buyerWallet,
    transactionSignature: order.transactionSignature,
    // Идентификатор списания Telegram — без него возврат Stars делать нечем.
    telegramPaymentChargeId: order.telegramPaymentChargeId ?? null,
    confirmedAt: order.confirmedAt || now,
    fulfilledAt: now,
    seasonId: order.seasonId,
    at: now,
    reconcileAttempts: order.reconcileAttempts || 0,
    // Success-notification payload — persisted so the player still sees the
    // result after a reload / re-login / late wallet return. Cleared (notified)
    // once the modal has been shown.
    status: 'fulfilled',
    grantedItems: { ...granted },
    granted: { ...granted },
    grantedText: describeGranted(granted, product?.reward),
    destination,
    notified: false,
  };
  user.purchaseHistory.push(entry);
  user.permanentPurchases.push(entry);

  if (granted.crystals) user.purchasedDiamonds += granted.crystals;

  if (granted.cosmeticId && !user.purchasedCosmetics.includes(granted.cosmeticId)) {
    user.purchasedCosmetics.push(granted.cosmeticId);
  }

  if (granted.battlePassPremium || granted.battlePassElite) {
    const sid = order.seasonId;
    user.battlePassOwnership[sid] = {
      ...(user.battlePassOwnership[sid] || {}),
      premium: true,
      elite: !!granted.battlePassElite || !!user.battlePassOwnership[sid]?.elite,
      orderId: order.orderId,
      at: Date.now(),
    };
  }

  if (BUNDLE_CATEGORIES.has(entry.category) && !user.purchasedBundles.includes(order.productId)) {
    user.purchasedBundles.push(order.productId);
  }
}

function hasOneTimeProduct(user, productId) {
  ensureRealShopUserFields(user);
  return (user.realShopPurchases || []).includes(productId);
}

/**
 * Battle pass ownership for the current season.
 * @returns {'pass_not_owned'|'standard_owned'|'elite_owned'}
 */
function battlePassState(user, seasonId = currentSeasonInfo().seasonId) {
  if (hasSeasonElite(user, seasonId)) return 'elite_owned';
  if (hasSeasonPremium(user, seasonId)) return 'standard_owned';
  return 'pass_not_owned';
}

/**
 * True when this purchase is an upgrade (the player already owns the product's
 * prerequisite), so it must be charged upgradePriceUsd and grant only the delta.
 */
function isPassUpgrade(user, product) {
  if (!product?.upgradePriceUsd || !product.upgradeFrom) return false;
  // Дневной сезонный пропуск: апгрейд Gold→Diamond, если уже куплен Gold-тир.
  if (product.upgradeFrom === 'season_pass_gold') {
    const { ensureSeasonPassUser } = require('./season-pass');
    ensureSeasonPassUser(user);
    return (user.seasonPass?.tier || 'free') === 'gold';
  }
  return battlePassState(user) === 'standard_owned';
}

function canPurchaseProduct(user, product) {
  if (product.retired) return { ok: false, error: 'Товар больше не продаётся' };
  // Лимит-оффер: 1 покупка каждого героя за неделю (productId содержит номер недели).
  if (product.reward && product.reward.heroId && product.reward.offerWeek != null) {
    if (user.offerPurchases && user.offerPurchases[product.productId]) {
      return { ok: false, error: 'Этот герой уже куплен на этой неделе', code: 'OFFER_ALREADY_BOUGHT' };
    }
    return { ok: true };
  }
  // Мифики дня (1.9.37): одного и того же героя можно взять несколько раз —
  // сколько именно, задаёт акция. Счётчик лежит в том же offerPurchases.
  if (product.reward && product.reward.heroId && product.reward.offerDay != null) {
    const limit = Math.max(1, Number(product.reward.offerLimit) || 1);
    const bought = Number(user.offerPurchases?.[product.productId]) || 0;
    if (bought >= limit) {
      return { ok: false, error: `Лимит покупок этого героя исчерпан (${limit})`, code: 'OFFER_LIMIT_REACHED' };
    }
    return { ok: true };
  }
  if (!product.oneTime) return { ok: true };
  const season = currentSeasonInfo();

  // Elite pass: buyable outright when nothing is owned, or as a paid upgrade from
  // the standard pass. Never twice.
  if (product.productId === 'battle_pass_premium') {
    const state = battlePassState(user, season.seasonId);
    if (state === 'elite_owned') {
      return { ok: false, error: 'Элитный пропуск уже активен в этом сезоне' };
    }
    return { ok: true }; // pass_not_owned → full price; standard_owned → upgrade
  }
  if (product.productId === 'season_pass_standard') {
    const state = battlePassState(user, season.seasonId);
    if (state !== 'pass_not_owned') {
      return { ok: false, error: 'Боевой пропуск уже активен в этом сезоне' };
    }
    return { ok: true };
  }
  if (product.productId === 'season_pass_elite') {
    if (hasSeasonElite(user, season.seasonId)) {
      return { ok: false, error: 'Элитный пропуск уже активен в этом сезоне' };
    }
    return { ok: true };
  }
  if (product.productId === 'cosmetic_arena_crown') {
    if ((user.ownedCosmetics || []).includes('arena_crown')) {
      return { ok: false, error: 'Косметика уже куплена' };
    }
    return { ok: true };
  }
  if (product.productId === 'cosmetic_exclusive_frame') {
    // Та же founder_frame, что в Founder Pack: владельцу пака продавать её
    // за $8 отдельно нельзя (и наоборот — см. проверку founder_pack ниже).
    if ((user.ownedCosmetics || []).includes('founder_frame')) {
      return { ok: false, error: 'Рамка уже у вас — она входит в Founder Pack' };
    }
    return { ok: true };
  }
  if (product.category === 'founder' || product.productId === 'founder_pack') {
    if (user.founderBadge) return { ok: false, error: 'Founder Pack уже куплен' };
    // Рамка куплена отдельно — пак с той же рамкой не продаём, иначе игрок
    // платит дважды за один и тот же cosmeticId.
    if ((user.ownedCosmetics || []).includes('founder_frame')) {
      return { ok: false, error: 'Эксклюзивная рамка уже куплена отдельно — Founder Pack недоступен' };
    }
    return { ok: true };
  }
  if (product.productId === 'starter_epic_bundle' || product.productId === 'starter_summon_10') {
    if (hasOneTimeProduct(user, product.productId)) {
      return { ok: false, error: 'Стартовый набор уже куплен' };
    }
    return { ok: true };
  }
  // Дневной сезонный пропуск — раз в сезон, с апгрейдом Gold→Diamond.
  if (product.productId === 'season_pass_gold' || product.productId === 'season_pass_diamond') {
    const { ensureSeasonPassUser } = require('./season-pass');
    ensureSeasonPassUser(user);
    const t = user.seasonPass?.tier || 'free';
    if (t === 'diamond') return { ok: false, error: 'Пропуск уже активен в этом сезоне' };
    if (product.productId === 'season_pass_gold' && t === 'gold') {
      return { ok: false, error: 'Золотой пропуск уже активен в этом сезоне' };
    }
    return { ok: true }; // Diamond при Gold — оплачивается как апгрейд (разница)
  }
  if (hasOneTimeProduct(user, product.productId)) {
    return { ok: false, error: 'Товар уже был куплен' };
  }
  return { ok: true };
}

function fulfillRealShopOrder(user, order, product, ac, requestId, rewardDeps = {}) {
  ensureRealShopUserFields(user);
  // Exactly-once: if this order was already fulfilled for the user (e.g. a prior
  // attempt granted the reward but the process died before markOrderFulfilled),
  // never grant again — return success so the caller can safely finalize.
  if (order?.orderId && user.fulfilledOrderIds.includes(order.orderId)) {
    return { ok: true, granted: {}, alreadyGranted: true };
  }
  // The ORDER's snapshot wins over the live catalog: an order must always be
  // fulfilled with the reward it was sold with. New prices/payloads are never
  // applied retroactively to orders created under an older catalog.
  const reward = order?.rewardSnapshot || order?.reward || product.reward || {};
  const granted = {};
  const { addHeroToUser, normalizeEquipment } = rewardDeps;
  const { pickEpicHeroTemplate, grantEpicEquipment } = require('./shop-rewards');

  if (product.productId === 'starter_epic_bundle' || product.productId === 'starter_summon_10') {
    if (hasOneTimeProduct(user, product.productId)) {
      return { ok: false, error: 'Стартовый набор уже куплен' };
    }
  }

  // Состояние частичной выдачи с прошлых попыток (заказ сохраняется в KV при
  // ошибке — см. grantPersistVerify): ретрай добивает ТОЛЬКО остаток, а не
  // выдаёт уже начисленное заново.
  const partial = (order && order.partialGrant && typeof order.partialGrant === 'object') ? order.partialGrant : {};
  const markPartial = (key, value) => {
    if (!order || !order.orderId) return;
    if (!order.partialGrant || typeof order.partialGrant !== 'object') order.partialGrant = {};
    order.partialGrant[key] = value;
  };

  const resourceGive = {};
  ['gold', 'wood', 'stone', 'iron', 'crystals', 'summonCards', 'heroDust'].forEach((k) => {
    if (reward[k]) resourceGive[k] = reward[k];
  });

  // «Реальные деньги» — on-chain оплата SOL/USDC или Telegram Stars (XTR).
  // Покупки за внутриигровые алмазы (pseudo-order из /api/real-shop/buy-crystals)
  // не должны двигать VIP-лестницу и баланс покупных алмазов.
  const isRealMoney =
    (order?.provider === 'solana' && ['SOL', 'USDC'].includes(order?.currency)) ||
    (order?.provider === 'telegram_stars' && order?.currency === 'XTR');

  // Пред-проверка вместимости рюкзака ДО любой выдачи: считаем НОВЫЕ gear-слоты,
  // которые добавит награда (сундуки + эпик-снаряжение), против свободных слотов.
  // Не влезает — fulfill НЕ начинается вообще: заказ остаётся оплаченным и
  // восстановимым (reconcile/recheck повторит выдачу, когда игрок освободит
  // место). Раньше алмазы начислялись первыми, а сундуки падали на полном
  // рюкзаке без пометки fulfilled — каждый ретрай выдавал алмазы заново.
  const newGearKeys = new Set();
  if (reward.chests && typeof reward.chests === 'object') {
    for (const [chestId, qty] of Object.entries(reward.chests)) {
      const n = Math.max(0, Math.floor(Number(qty) || 0));
      const already = (partial.chests && partial.chests[chestId]) || 0;
      if (n - already <= 0) continue;
      const k = itemKey('chest', chestId);
      if (!((user.backpackItems || {})[k] > 0)) newGearKeys.add(k);
    }
  }
  if (reward.epicEquipment && !partial.epicEquipment) newGearKeys.add('equip:__shop_pending__');
  if (newGearKeys.size > 0) {
    ensureBackpackItems(user);
    const freeSlots = (user.backpackSlots || BACKPACK_DEFAULT_SLOTS) - backpackUsedSlots(user);
    if (newGearKeys.size > freeSlots) {
      return {
        ok: false,
        code: 'BACKPACK_FULL',
        error: `Рюкзак полон: для выдачи нужно ${newGearKeys.size} свободн. слот(а). Освободите место — покупка будет выдана автоматически.`,
      };
    }
  }

  if (Object.keys(resourceGive).length > 0 && !partial.resources) {
    ac.applyResourceChange(user, resourceGive, {
      actionType: 'real_shop_fulfill',
      requestId,
      // Покупные алмазы помечаем paidCrystals: леджер проведёт их через
      // grantPurchasedCrystals и нарастит purchasedCrystalsBalance — на него
      // опираются превью сезонного ролловера и админ-аномалия
      // paid_crystals_exceed_total. Без флага паки алмазов выглядели
      // заработанными и ломали обе проверки. Флаг ставим только за реальные
      // деньги (1.4.9): выдача за внутриигровые алмазы — заработанные.
      meta: { orderId: order.orderId, productId: order.productId, paidCrystals: isRealMoney && (resourceGive.crystals || 0) > 0 },
    });
    Object.assign(granted, resourceGive);
    // Купленные за реальные деньги кристаллы идут в VIP-лестницу 1:1 — в том
    // же guarded-блоке, что и выдача ресурсов: начисляется ровно один раз,
    // включая сценарий добивки после частичной выдачи (VIP растёт только от
    // доната; CRYSTALS-заказы его не наращивают — см. isRealMoney выше).
    if (isRealMoney && resourceGive.crystals) {
      user.lifetimeCrystalsPurchased = (user.lifetimeCrystalsPurchased || 0) + resourceGive.crystals;
    }
    markPartial('resources', { ...resourceGive });
  }

  if (reward.chests && typeof reward.chests === 'object') {
    granted.chests = {};
    for (const [chestId, qty] of Object.entries(reward.chests)) {
      const n = Math.max(0, Math.floor(Number(qty) || 0));
      // Добивка: выдаём только остаток сверх выданного прошлыми попытками.
      const already = (partial.chests && partial.chests[chestId]) || 0;
      const remaining = n - already;
      if (remaining <= 0) continue;
      const add = backpackAddItem(user, 'chest', chestId, remaining);
      if (!add.ok) {
        // После пред-проверки сюда почти не попадаем, но если слот всё же
        // закончился — partialGrant уже записан, заказ уйдёт на добивку.
        return { ok: false, code: 'BACKPACK_FULL', error: add.error || `Не удалось выдать сундук ${chestId}` };
      }
      granted.chests[chestId] = remaining;
      markPartial('chests', { ...((order.partialGrant && order.partialGrant.chests) || partial.chests || {}), [chestId]: n });
    }
  }

  // Материалы кузницы живут в user.materials, а не в ресурсном леджере.
  if (reward.materials && typeof reward.materials === 'object') {
    const { ensureUserMaterials, addMaterial } = require('./materials');
    ensureUserMaterials(user);
    granted.materials = {};
    for (const [mid, qty] of Object.entries(reward.materials)) {
      const n = Math.max(0, Math.floor(Number(qty) || 0));
      const already = (partial.materials && partial.materials[mid]) || 0;
      const remaining = n - already;
      if (remaining <= 0) continue;
      addMaterial(user, mid, remaining);
      granted.materials[mid] = remaining;
      markPartial('materials', { ...((order.partialGrant && order.partialGrant.materials) || partial.materials || {}), [mid]: n });
    }
  }

  // Рубины живут отдельно от ресурсного леджера и имеют дневной потолок
  // заработка — покупка его не касается.
  if (reward.bloodRubies && !partial.bloodRubies) {
    const { addBloodRubies } = require('./account-talents');
    granted.bloodRubies = addBloodRubies(user, reward.bloodRubies, 'shop_purchase');
    markPartial('bloodRubies', granted.bloodRubies);
  }

  // VIP — это донат-лестница: она растёт ТОЛЬКО от реальных покупок за деньги
  // (vipCredit здесь и кристаллы из resourceGive ниже). Внутриигровые траты
  // фармленых алмазов (например, сезонный пропуск за 💎) VIP-кредит не дают
  // намеренно — иначе F2P бесплатно докачал бы VIP5 (+20% дохода).
  if (reward.vipCredit && !partial.vipCredit) {
    user.lifetimeCrystalsPurchased = (user.lifetimeCrystalsPurchased || 0) + reward.vipCredit;
    granted.vipCredit = reward.vipCredit;
    markPartial('vipCredit', reward.vipCredit);
  }

  if (reward.battlePassPremium || reward.battlePassElite) {
    const season = currentSeasonInfo();
    if (!user.battlePass) user.battlePass = {};
    user.battlePass[season.seasonId] = {
      ...(user.battlePass[season.seasonId] || {}),
      premium: true,
      elite: !!(reward.battlePassElite || user.battlePass[season.seasonId]?.elite),
      purchasedAt: Date.now(),
    };
    if (reward.battlePassElite) {
      const hadElite = !!user.battlePass[season.seasonId]?.elite;
      user.battlePass[season.seasonId].elite = true;
      granted.battlePassElite = season.seasonId;
      // 1.9.69 (жалоба игрока: «элитный пропуск не дал плюшки на арене»).
      //
      // Elite поднимает дневной кап боёв арены с 10 до 15, но дневной запас
      // пересчитывается ТОЛЬКО при смене суток (battle-energy makeDailyPool):
      // купив пропуск днём, игрок до полуночи UTC видел прежние 10 и считал,
      // что заплатил впустую.
      //
      // Добавляем РАЗНИЦУ капов, а не выставляем максимум: иначе игрок,
      // истративший все бои, покупкой обновлял бы себе энергию целиком.
      if (!hadElite) {
        const { ELITE_PVP_MAX, PVP_FREE_MAX } = require('./battle-energy');
        const bonus = Math.max(0, ELITE_PVP_MAX - PVP_FREE_MAX);
        if (bonus > 0) user.arenaEnergy = Math.max(0, Number(user.arenaEnergy) || 0) + bonus;
      }
    }
    if (reward.battlePassPremium) {
      granted.battlePassPremium = season.seasonId;
    }
  }

  // Дневной сезонный пропуск (Gold/Diamond) — теперь покупается за реальные деньги
  // через магазин. Фулфилл выставляет тир дорожки дневного пасса.
  if (reward.seasonPassTier) {
    const { ensureSeasonPassUser } = require('./season-pass');
    ensureSeasonPassUser(user);
    const rank = { free: 0, gold: 1, diamond: 2 };
    // Не понижаем тир: купленный Diamond не заменяется на Gold.
    if ((rank[reward.seasonPassTier] || 0) > (rank[user.seasonPass.tier] || 0)) {
      user.seasonPass.tier = reward.seasonPassTier;
    }
    // 1.9.28: покупка помечается — благодаря этому пропуск переживает переезд
    // механики (дни → уровни) и смену сезона: игрок, заплативший деньги,
    // не должен обнаружить дорожку закрытой.
    user.seasonPass.purchasedTier = user.seasonPass.tier;
    user.seasonPass.purchasedAt = Date.now();
    granted.seasonPassTier = reward.seasonPassTier;
  }

  // "Bonus pass levels" — the season has no level mechanic, it is points/tier
  // based, so these are granted as real season points (the closest existing,
  // player-visible effect). Idempotent per order via fulfilledOrderIds.
  if (reward.battlePassBonusLevels && !partial.battlePassBonusLevels) {
    const levels = Math.max(0, Math.floor(Number(reward.battlePassBonusLevels) || 0));
    if (levels > 0) {
      const points = levels * SEASON_POINTS_PER_BONUS_LEVEL;
      user.seasonPoints = (user.seasonPoints || 0) + points;
      granted.battlePassBonusLevels = levels;
      granted.seasonPoints = points;
      markPartial('battlePassBonusLevels', levels);
    }
  }

  if (reward.cosmeticId) {
    if (!(user.ownedCosmetics || []).includes(reward.cosmeticId)) {
      user.ownedCosmetics.push(reward.cosmeticId);
    }
    granted.cosmeticId = reward.cosmeticId;
  }

  if (reward.founderBadge) {
    user.founderBadge = true;
    granted.founderBadge = true;
  }

  if (reward.epicHero && !partial.epicHero) {
    if (!addHeroToUser) return { ok: false, error: 'Hero grant unavailable' };
    const template = pickEpicHeroTemplate();
    if (!template) return { ok: false, error: 'Нет эпических героев в каталоге' };
    const hero = addHeroToUser(user, template);
    granted.epicHero = {
      templateId: template.id,
      name: template.name,
      isDuplicate: !!hero.isDuplicate,
    };
    markPartial('epicHero', granted.epicHero);
  }

  // Конкретный герой по heroId (лимит-оффер недели). Отмечаем покупку оффера,
  // чтобы за неделю нельзя было купить того же героя повторно (лимит 1).
  if (reward.heroId && !partial.heroId) {
    if (!addHeroToUser) return { ok: false, error: 'Hero grant unavailable' };
    const { getHeroTemplateById } = require('./shop-rewards');
    const template = getHeroTemplateById(reward.heroId);
    if (!template) return { ok: false, error: 'Герой не найден' };
    const hero = addHeroToUser(user, template);
    if (!user.offerPurchases) user.offerPurchases = {};
    // Считаем ПОКУПКИ, а не флаг: у мификов дня лимит больше одной. Старое
    // значение true из прежних релизов Number() читает как 1 — счёт не собьётся.
    if (order && order.productId) {
      const prev = Number(user.offerPurchases[order.productId]) || 0;
      user.offerPurchases[order.productId] = prev + 1;
    }
    granted.hero = {
      templateId: template.id,
      name: template.name,
      isDuplicate: !!hero.isDuplicate,
    };
    markPartial('heroId', granted.hero);
  }

  if (reward.epicEquipment && !partial.epicEquipment) {
    const equip = grantEpicEquipment(user, normalizeEquipment);
    if (!equip.ok) return equip;
    granted.epicEquipment = {
      recipeId: equip.recipeId,
      name: equip.name,
      slot: equip.slot,
    };
    markPartial('epicEquipment', granted.epicEquipment);
  }

  const trackOneTime = product.oneTime
    || product.productId === 'starter_epic_bundle'
    || product.productId === 'starter_summon_10';
  if (trackOneTime && !user.realShopPurchases.includes(product.productId)) {
    user.realShopPurchases.push(product.productId);
  }

  // Record the confirmed real-money purchase into the permanent registry.
  recordPermanentPurchase(user, order, product, granted);

  // Mark the order as granted LAST so the exactly-once guard only trips after a
  // full, successful grant. Persisted with the user before the order is flagged
  // fulfilled (see the confirm handler ordering).
  if (order?.orderId && !user.fulfilledOrderIds.includes(order.orderId)) {
    user.fulfilledOrderIds.push(order.orderId);
  }

  return { ok: true, granted };
}

module.exports = {
  ensureRealShopUserFields,
  canPurchaseProduct,
  fulfillRealShopOrder,
  recordPermanentPurchase,
  hasOneTimeProduct,
  isOrderGranted,
  publicPurchaseHistory,
  battlePassState,
  isPassUpgrade,
};
