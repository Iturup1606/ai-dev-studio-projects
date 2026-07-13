/**
 * Real-money shop catalog — in-game rewards only (no BLOOD token).
 *
 * Dual pricing: a product may expose `prices` (USDC/SOL on Solana Mainnet) and/or
 * a `crystalPrice` (in-game diamonds). Real-money categories per the browser
 * payment spec: Battle Pass, diamonds, starter packs, resource packs, cosmetics,
 * special offers, hero packs, chests.
 */
const CATEGORY_ORDER = [
  'special_offers', 'starter', 'diamonds', 'season_pass', 'battle_pass',
  'hero_packs', 'chests', 'resources', 'cosmetics', 'vip', 'founder',
];

const REAL_SHOP_CATALOG = {
  special_offer_starter: {
    productId: 'special_offer_starter',
    name: 'Специальное предложение',
    category: 'special_offers',
    prices: { USDC: 3, SOL: 0.022 },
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
    prices: { USDC: 12, SOL: 0.09 },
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
    prices: { USDC: 5, SOL: 0.037 },
    originalPrice: { USDC: 10, SOL: 0.075 },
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
    prices: { USDC: 10, SOL: 0.075 },
    reward: { crystals: 1000 },
    tag: 'popular',
  },
  diamonds_2000: {
    productId: 'diamonds_2000',
    name: '2000 Алмазов',
    category: 'diamonds',
    prices: { USDC: 18, SOL: 0.135 },
    originalPrice: { USDC: 20, SOL: 0.15 },
    discountPercent: 10,
    reward: { crystals: 2000 },
    tag: 'discount',
  },
  diamonds_5000: {
    productId: 'diamonds_5000',
    name: '5000 Алмазов',
    category: 'diamonds',
    prices: { USDC: 42.5, SOL: 0.319 },
    originalPrice: { USDC: 50, SOL: 0.375 },
    discountPercent: 15,
    reward: { crystals: 5000 },
    tag: 'best',
  },
  season_pass_standard: {
    productId: 'season_pass_standard',
    name: 'Сезонный пропуск',
    category: 'season_pass',
    prices: { USDC: 10, SOL: 0.075 },
    reward: { battlePassPremium: true },
    oneTime: true,
    tag: 'popular',
    desc: 'Премиум-награды на всех тирах сезона арены',
  },
  season_pass_elite: {
    productId: 'season_pass_elite',
    name: 'Элитный сезонный пропуск',
    category: 'season_pass',
    prices: { USDC: 30, SOL: 0.225 },
    reward: { battlePassPremium: true, battlePassElite: true, crystals: 500 },
    oneTime: true,
    tag: 'best',
    desc: 'Премиум + элитные награды и 500 алмазов',
  },
  battle_pass_premium: {
    productId: 'battle_pass_premium',
    name: 'Премиум боевой пропуск',
    category: 'battle_pass',
    prices: { USDC: 8, SOL: 0.06 },
    reward: { battlePassPremium: true, crystals: 200 },
    oneTime: true,
    desc: 'Премиум-награды сезона арены',
  },
  hero_pack_epic: {
    productId: 'hero_pack_epic',
    name: 'Набор героя (эпик)',
    category: 'hero_packs',
    prices: { USDC: 15, SOL: 0.11 },
    reward: { epicHero: true, summonCards: 5 },
    oneTime: true,
    tag: 'popular',
    desc: '1 эпик герой + 5 карт призыва',
  },
  chest_epic: {
    productId: 'chest_epic',
    name: 'Эпический сундук босса',
    category: 'chests',
    prices: { USDC: 8, SOL: 0.06 },
    reward: { chests: { boss_epic_chest: 1 } },
    desc: '4–7 материалов кузницы, высокий шанс эпиков',
  },
  chest_rare_pack: {
    productId: 'chest_rare_pack',
    name: '3 редких сундука',
    category: 'chests',
    prices: { USDC: 9, SOL: 0.068 },
    reward: { chests: { boss_rare_chest: 3 } },
    desc: '3–5 материалов в каждом, хороший шанс редких',
  },
  resources_starter: {
    productId: 'resources_starter',
    name: 'Стартовый набор ресурсов',
    category: 'resources',
    prices: { USDC: 4, SOL: 0.03 },
    reward: { gold: 5000, wood: 3000, stone: 2500, iron: 1500 },
  },
  resources_war_chest: {
    productId: 'resources_war_chest',
    name: 'Военный сундук ресурсов',
    category: 'resources',
    prices: { USDC: 12, SOL: 0.09 },
    reward: { gold: 15000, wood: 8000, stone: 6000, iron: 4000, crystals: 50 },
  },
  cosmetic_arena_crown: {
    productId: 'cosmetic_arena_crown',
    name: 'Корона арены',
    category: 'cosmetics',
    prices: { USDC: 6, SOL: 0.045 },
    reward: { cosmeticId: 'arena_crown' },
    oneTime: true,
  },
  cosmetic_exclusive_frame: {
    productId: 'cosmetic_exclusive_frame',
    name: 'Эксклюзивная рамка',
    category: 'cosmetics',
    prices: { USDC: 8, SOL: 0.06 },
    reward: { cosmeticId: 'founder_frame' },
    oneTime: true,
  },
  vip_bundle: {
    productId: 'vip_bundle',
    name: 'VIP-бандл',
    category: 'vip',
    prices: { USDC: 20, SOL: 0.15 },
    reward: { crystals: 500, vipCredit: 2500 },
    desc: '+500 алмазов и прогресс VIP',
  },
  founder_pack: {
    productId: 'founder_pack',
    name: 'Founder Pack',
    category: 'founder',
    prices: { USDC: 40, SOL: 0.30 },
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
  return !!(product?.prices && Object.keys(product.prices).length > 0);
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

function publicProduct(product, cfg) {
  const paymentType = getPaymentType(product);
  const base = {
    productId: product.productId,
    name: product.name,
    category: product.category,
    paymentType,
    discountPercent: product.discountPercent || null,
    valuePercent: product.valuePercent || null,
    reward: product.reward,
    tag: product.tag || null,
    oneTime: !!product.oneTime,
    desc: product.desc || null,
    crystalPrice: product.crystalPrice ?? null,
    originalCrystalPrice: product.originalCrystalPrice ?? null,
  };

  if (supportsCrypto(product)) {
    const prices = {};
    const originalPrice = {};
    if (cfg.usdcEnabled && product.prices?.USDC != null) prices.USDC = product.prices.USDC;
    if (cfg.solEnabled && product.prices?.SOL != null) prices.SOL = product.prices.SOL;
    if (product.originalPrice) {
      if (cfg.usdcEnabled && product.originalPrice.USDC != null) originalPrice.USDC = product.originalPrice.USDC;
      if (cfg.solEnabled && product.originalPrice.SOL != null) originalPrice.SOL = product.originalPrice.SOL;
    }
    base.prices = prices;
    base.originalPrice = Object.keys(originalPrice).length ? originalPrice : null;
  }

  return base;
}

function listPublicCatalog(cfg) {
  return listRealShopProducts()
    .map((p) => publicProduct(p, cfg))
    .filter((p) => {
      const hasCrypto = p.prices && Object.keys(p.prices).length > 0;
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
