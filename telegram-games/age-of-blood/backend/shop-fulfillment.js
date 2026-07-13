/**
 * Fulfill real shop orders — in-game rewards only (no BLOOD token).
 */
const { currentSeasonInfo, hasSeasonPremium, hasSeasonElite } = require('./pvp-season');
const { backpackAddItem } = require('./backpack');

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
}

const BUNDLE_CATEGORIES = new Set(['starter', 'founder', 'vip', 'chests', 'resources']);

/**
 * Append a confirmed real-money (Solana) purchase to the permanent registry.
 * Idempotent per orderId. Only records provider:solana orders (SOL/USDC).
 */
function recordPermanentPurchase(user, order, product, granted = {}) {
  ensureRealShopUserFields(user);
  if (!order || order.provider !== 'solana') return;
  if (!['SOL', 'USDC'].includes(order.currency)) return;
  if (user.purchaseHistory.some((p) => p.orderId === order.orderId)) return; // already recorded

  const entry = {
    orderId: order.orderId,
    productId: order.productId,
    category: order.category || product?.category || null,
    provider: 'solana',
    currency: order.currency,
    amount: order.amount,
    expectedAmount: order.expectedAmount,
    receivedAmount: order.receivedAmount,
    treasuryAddress: order.treasuryAddress,
    buyerWallet: order.buyerWallet,
    transactionSignature: order.transactionSignature,
    seasonId: order.seasonId,
    at: Date.now(),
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

function canPurchaseProduct(user, product) {
  if (!product.oneTime) return { ok: true };
  const season = currentSeasonInfo();
  if (product.productId === 'battle_pass_premium' || product.productId === 'season_pass_standard') {
    if (hasSeasonPremium(user, season.seasonId)) {
      return { ok: false, error: 'Премиум пропуск уже активен в этом сезоне' };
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
  if (product.category === 'founder' || product.productId === 'founder_pack') {
    if (user.founderBadge) return { ok: false, error: 'Founder Pack уже куплен' };
    return { ok: true };
  }
  if (product.productId === 'starter_epic_bundle' || product.productId === 'starter_summon_10') {
    if (hasOneTimeProduct(user, product.productId)) {
      return { ok: false, error: 'Стартовый набор уже куплен' };
    }
    return { ok: true };
  }
  if (hasOneTimeProduct(user, product.productId)) {
    return { ok: false, error: 'Товар уже был куплен' };
  }
  return { ok: true };
}

function fulfillRealShopOrder(user, order, product, ac, requestId, rewardDeps = {}) {
  ensureRealShopUserFields(user);
  const reward = product.reward || order.reward || {};
  const granted = {};
  const { addHeroToUser, normalizeEquipment } = rewardDeps;
  const { pickEpicHeroTemplate, grantEpicEquipment } = require('./shop-rewards');

  if (product.productId === 'starter_epic_bundle' || product.productId === 'starter_summon_10') {
    if (hasOneTimeProduct(user, product.productId)) {
      return { ok: false, error: 'Стартовый набор уже куплен' };
    }
  }

  const resourceGive = {};
  ['gold', 'wood', 'stone', 'iron', 'crystals', 'summonCards', 'heroDust'].forEach((k) => {
    if (reward[k]) resourceGive[k] = reward[k];
  });

  if (Object.keys(resourceGive).length > 0) {
    ac.applyResourceChange(user, resourceGive, {
      actionType: 'real_shop_fulfill',
      requestId,
      meta: { orderId: order.orderId, productId: order.productId },
    });
    Object.assign(granted, resourceGive);
  }

  if (reward.chests && typeof reward.chests === 'object') {
    granted.chests = {};
    for (const [chestId, qty] of Object.entries(reward.chests)) {
      const n = Math.max(0, Math.floor(Number(qty) || 0));
      if (n <= 0) continue;
      const add = backpackAddItem(user, 'chest', chestId, n);
      if (!add.ok) {
        return { ok: false, error: add.error || `Не удалось выдать сундук ${chestId}` };
      }
      granted.chests[chestId] = n;
    }
  }

  if (reward.vipCredit) {
    user.lifetimeCrystalsPurchased = (user.lifetimeCrystalsPurchased || 0) + reward.vipCredit;
    granted.vipCredit = reward.vipCredit;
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
      user.battlePass[season.seasonId].elite = true;
      granted.battlePassElite = season.seasonId;
    }
    if (reward.battlePassPremium) {
      granted.battlePassPremium = season.seasonId;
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

  if (reward.epicHero) {
    if (!addHeroToUser) return { ok: false, error: 'Hero grant unavailable' };
    const template = pickEpicHeroTemplate();
    if (!template) return { ok: false, error: 'Нет эпических героев в каталоге' };
    const hero = addHeroToUser(user, template);
    granted.epicHero = {
      templateId: template.id,
      name: template.name,
      isDuplicate: !!hero.isDuplicate,
    };
  }

  if (reward.epicEquipment) {
    const equip = grantEpicEquipment(user, normalizeEquipment);
    if (!equip.ok) return equip;
    granted.epicEquipment = {
      recipeId: equip.recipeId,
      name: equip.name,
      slot: equip.slot,
    };
  }

  const trackOneTime = product.oneTime
    || product.productId === 'starter_epic_bundle'
    || product.productId === 'starter_summon_10';
  if (trackOneTime && !user.realShopPurchases.includes(product.productId)) {
    user.realShopPurchases.push(product.productId);
  }

  if (resourceGive.crystals) {
    user.lifetimeCrystalsPurchased = (user.lifetimeCrystalsPurchased || 0) + resourceGive.crystals;
  }

  // Record the confirmed real-money purchase into the permanent registry.
  recordPermanentPurchase(user, order, product, granted);

  return { ok: true, granted };
}

module.exports = {
  ensureRealShopUserFields,
  canPurchaseProduct,
  fulfillRealShopOrder,
  recordPermanentPurchase,
  hasOneTimeProduct,
};
