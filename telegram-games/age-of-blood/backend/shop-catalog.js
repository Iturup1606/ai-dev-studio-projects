/**
 * Real-money shop catalog — in-game rewards only (no BLOOD token).
 *
 * Single source of truth for price is `priceUsd` (US dollars). A product may
 * also carry `discountPercent` (applied ONCE to priceUsd to get the final USD
 * price) and/or a `crystalPrice` (in-game diamonds). The paid currency (USDC or
 * SOL) never changes the price: USDC is 1:1 with USD, SOL is converted from the
 * final USD price at a live rate when the order is created (see shop-pricing.js
 * and shop-orders.createOrder).
 */
const { computeFinalPriceUsd } = require('./shop-pricing');

const CATEGORY_ORDER = [
  'special_offers', 'starter', 'diamonds', 'season_pass', 'battle_pass',
  'hero_packs', 'chests', 'resources', 'cosmetics', 'vip', 'founder',
];

const REAL_SHOP_CATALOG = {
  special_offer_starter: {
    productId: 'special_offer_starter',
    name: 'Специальное предложение',
    category: 'special_offers',
    priceUsd: 3,
    reward: { crystals: 500, summonCards: 3 },
    oneTime: true,
    tag: 'special',
    desc: '500 алмазов + 3 карты призыва',
    valuePercent: 180,
  },
  starter_epic_bundle: {
    productId: 'starter_epic_bundle',
    name: 'Эпический старт',
    category: 'starter',
    priceUsd: 12,
    reward: { epicHero: true, epicEquipment: true },
    oneTime: true,
    tag: 'starter',
    desc: '1 эпик герой + 1 эпик предмет',
    valuePercent: 200,
  },
  starter_summon_10: {
    productId: 'starter_summon_10',
    name: '10 карт призыва',
    category: 'starter',
    priceUsd: 10,
    discountPercent: 50,
    reward: { summonCards: 10 },
    oneTime: true,
    tag: 'discount',
    desc: 'Набор для Алтаря',
  },
  diamonds_1000: {
    productId: 'diamonds_1000',
    name: '1000 Алмазов',
    category: 'diamonds',
    priceUsd: 10,
    reward: { crystals: 1000 },
    tag: 'popular',
  },
  diamonds_2000: {
    productId: 'diamonds_2000',
    name: '2000 Алмазов',
    category: 'diamonds',
    priceUsd: 20,
    discountPercent: 10,
    reward: { crystals: 2000 },
    tag: 'discount',
  },
  diamonds_5000: {
    productId: 'diamonds_5000',
    name: '5000 Алмазов',
    category: 'diamonds',
    priceUsd: 50,
    discountPercent: 15,
    reward: { crystals: 5000 },
    tag: 'best',
  },
  season_pass_standard: {
    productId: 'season_pass_standard',
    name: 'Сезонный пропуск',
    category: 'season_pass',
    priceUsd: 10,
    reward: { battlePassPremium: true },
    oneTime: true,
    tag: 'popular',
    desc: 'Премиум-награды на всех тирах сезона арены',
  },
  season_pass_elite: {
    productId: 'season_pass_elite',
    name: 'Элитный сезонный пропуск',
    category: 'season_pass',
    priceUsd: 30,
    reward: { battlePassPremium: true, battlePassElite: true, crystals: 500 },
    oneTime: true,
    tag: 'best',
    desc: 'Премиум + элитные награды и 500 алмазов',
  },
  battle_pass_premium: {
    productId: 'battle_pass_premium',
    name: 'Премиум боевой пропуск',
    category: 'battle_pass',
    priceUsd: 8,
    reward: { battlePassPremium: true, crystals: 200 },
    oneTime: true,
    desc: 'Премиум-награды сезона арены',
  },
  hero_pack_epic: {
    productId: 'hero_pack_epic',
    name: 'Набор героя (эпик)',
    category: 'hero_packs',
    priceUsd: 15,
    reward: { epicHero: true, summonCards: 5 },
    oneTime: true,
    tag: 'popular',
    desc: '1 эпик герой + 5 карт призыва',
  },
  chest_epic: {
    productId: 'chest_epic',
    name: 'Эпический сундук босса',
    category: 'chests',
    priceUsd: 8,
    reward: { chests: { boss_epic_chest: 1 } },
    desc: '4–7 материалов кузницы, высокий шанс эпиков',
  },
  chest_rare_pack: {
    productId: 'chest_rare_pack',
    name: '3 редких сундука',
    category: 'chests',
    priceUsd: 9,
    reward: { chests: { boss_rare_chest: 3 } },
    desc: '3–5 материалов в каждом, хороший шанс редких',
  },
  resources_starter: {
    productId: 'resources_starter',
    name: 'Стартовый набор ресурсов',
    category: 'resources',
    priceUsd: 4,
    reward: { gold: 5000, wood: 3000, stone: 2500, iron: 1500 },
  },
  resources_war_chest: {
    productId: 'resources_war_chest',
    name: 'Военный сундук ресурсов',
    category: 'resources',
    priceUsd: 12,
    reward: { gold: 15000, wood: 8000, stone: 6000, iron: 4000, crystals: 50 },
  },
  cosmetic_arena_crown: {
    productId: 'cosmetic_arena_crown',
    name: 'Корона арены',
    category: 'cosmetics',
    priceUsd: 6,
    reward: { cosmeticId: 'arena_crown' },
    oneTime: true,
  },
  cosmetic_exclusive_frame: {
    productId: 'cosmetic_exclusive_frame',
    name: 'Эксклюзивная рамка',
    category: 'cosmetics',
    priceUsd: 8,
    reward: { cosmeticId: 'founder_frame' },
    oneTime: true,
  },
  vip_bundle: {
    productId: 'vip_bundle',
    name: 'VIP-бандл',
    category: 'vip',
    priceUsd: 20,
    reward: { crystals: 500, vipCredit: 2500 },
    desc: '+500 алмазов и прогресс VIP',
  },
  founder_pack: {
    productId: 'founder_pack',
    name: 'Founder Pack',
    category: 'founder',
    priceUsd: 40,
    reward: {
      crystals: 2000,
      chests: { boss_epic_chest: 3, boss_rare_chest: 5 },
      cosmeticId: 'founder_frame',
      founderBadge: true,
      vipCredit: 5000,
    },
    oneTime: true,
    tag: 'founder',
  },
};

function supportsCrypto(product) {
  return Number.isFinite(Number(product?.priceUsd)) && Number(product.priceUsd) > 0;
}

function supportsCrystals(product) {
  return !!(product?.crystalPrice && product.crystalPrice > 0);
}

function getPaymentType(product) {
  return supportsCrypto(product) ? 'crypto' : 'crystals';
}

function isCryptoProduct(product) {
  return supportsCrypto(product);
}

function listRealShopProducts() {
  return Object.values(REAL_SHOP_CATALOG);
}

function getRealShopProduct(productId) {
  return REAL_SHOP_CATALOG[productId] || null;
}

function publicProduct(product) {
  const paymentType = getPaymentType(product);
  const base = {
    productId: product.productId,
    name: product.name,
    category: product.category,
    paymentType,
    valuePercent: product.valuePercent || null,
    reward: product.reward,
    tag: product.tag || null,
    oneTime: !!product.oneTime,
    desc: product.desc || null,
    crystalPrice: product.crystalPrice ?? null,
    originalCrystalPrice: product.originalCrystalPrice ?? null,
  };

  if (supportsCrypto(product)) {
    const { priceUsd, finalPriceUsd, discountPercent } = computeFinalPriceUsd(product);
    // USD is the single source of truth. The SOL amount is dynamic and only
    // becomes exact when an order is created (live rate); it is not baked here.
    base.priceUsd = priceUsd;
    base.finalPriceUsd = finalPriceUsd;
    base.discountPercent = discountPercent;
  }

  return base;
}

function listPublicCatalog() {
  return listRealShopProducts()
    .map((p) => publicProduct(p))
    .filter((p) => {
      const hasCrypto = p.paymentType === 'crypto' && p.finalPriceUsd > 0;
      const hasCrystals = p.crystalPrice != null && p.crystalPrice > 0;
      return hasCrypto || hasCrystals;
    })
    .sort((a, b) => {
      if (a.category === 'diamonds' && b.category === 'diamonds') {
        return (a.reward?.crystals || 0) - (b.reward?.crystals || 0);
      }
      const ca = CATEGORY_ORDER.indexOf(a.category);
      const cb = CATEGORY_ORDER.indexOf(b.category);
      return (ca === -1 ? 99 : ca) - (cb === -1 ? 99 : cb);
    });
}

module.exports = {
  REAL_SHOP_CATALOG,
  CATEGORY_ORDER,
  getPaymentType,
  isCryptoProduct,
  supportsCrypto,
  supportsCrystals,
  listRealShopProducts,
  getRealShopProduct,
  publicProduct,
  listPublicCatalog,
};
