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

/**
 * Bumped whenever prices or reward payloads change. Snapshotted onto every order
 * so an order created under an older catalog is always fulfilled with the reward
 * it was sold with — new values are never applied retroactively.
 */
const CATALOG_VERSION = '2026-08-08-stars-v1';

/**
 * Season points granted per "bonus pass level" — the season has no level mechanic,
 * it is points/tier based, so bonus levels land as real points. The Elite pass
 * grants 10 levels = 500 season points.
 */
const SEASON_POINTS_PER_BONUS_LEVEL = 50;

const CATEGORY_ORDER = [
  'special_offers', 'starter', 'diamonds', 'season_pass', 'battle_pass',
  'hero_packs', 'chests', 'resources', 'cosmetics', 'vip', 'founder',
];

const REAL_SHOP_CATALOG = {
  special_offer_starter: {
    productId: 'special_offer_starter',
    name: 'Стартовое предложение',
    nameEn: 'Starter Offer',
    category: 'special_offers',
    priceUsd: 3,
    // Trimmed from 500💎+3 cards: it used to beat every diamond tier on $/diamond
    // and devalued the rest of the shop. Still the best first buy, no longer the
    // cheapest diamonds in the game.
    reward: { crystals: 200, summonCards: 2 },
    oneTime: true,
    tag: 'special',
    desc: 'Стартовое предложение, выгода 130%',
    descEn: 'Starter Offer, 130% Value',
    valuePercent: 130,
  },
  starter_epic_bundle: {
    productId: 'starter_epic_bundle',
    name: 'Эпический старт',
    category: 'starter',
    priceUsd: 12,
    starsPrice: 900,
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
    // От ФИНАЛЬНОЙ цены со скидкой ($5), не от номинала $10 — в отличие от
    // diamond-товаров, где starsPrice считается от priceUsd до скидки.
    starsPrice: 400,
    reward: { summonCards: 10 },
    oneTime: true,
    tag: 'discount',
    desc: 'Набор для Алтаря',
  },
  diamonds_100: {
    productId: 'diamonds_100',
    name: '130 Алмазов',
    nameEn: '130 Diamonds',
    category: 'diamonds',
    priceUsd: 1.3,
    starsPrice: 100,
    // Продаётся только за Telegram Stars: скрыт из крипто-витрины
    // (listPublicCatalog) и отклоняется крипто-контуром (createOrder, STARS_ONLY).
    starsOnly: true,
    reward: { crystals: 130 },
  },
  diamonds_1000: {
    productId: 'diamonds_1000',
    name: '1000 Алмазов',
    category: 'diamonds',
    priceUsd: 10,
    starsPrice: 770,
    reward: { crystals: 1000 },
    tag: 'popular',
  },
  diamonds_2000: {
    productId: 'diamonds_2000',
    name: '2200 Алмазов',
    nameEn: '2,200 Diamonds',
    category: 'diamonds',
    priceUsd: 20,
    starsPrice: 1540,
    discountPercent: 10,
    reward: { crystals: 2200 },
    tag: 'discount',
  },
  diamonds_5000: {
    // productId kept for compatibility with existing orders/history.
    productId: 'diamonds_5000',
    name: '7 500 алмазов',
    nameEn: '7,500 Diamonds',
    category: 'diamonds',
    priceUsd: 50,
    starsPrice: 3850,
    discountPercent: 15,
    reward: { crystals: 7500 },
    tag: 'best',
  },
  season_pass_standard: {
    productId: 'season_pass_standard',
    // СНЯТ С ПРОДАЖИ (2.0.22, решение владельца). Старые покупки продолжают
    // действовать, апгрейд до элитного за разницу владельцам остаётся.
    retired: true,
    name: 'Стандартный боевой пропуск',
    nameEn: 'Standard Battle Pass',
    category: 'season_pass',
    priceUsd: 10,
    starsPrice: 750,
    // Раньше пропуск не выдавал НИЧЕГО сразу: премиальная линейка арены
    // открывается по мере набора очков, так что покупка за $10 первые дни
    // выглядела как оплата пустоты. Стартовые уровни сразу закрывают первый
    // тир, сундуки дают ощутимую награду в день покупки.
    reward: {
      battlePassPremium: true,
      battlePassBonusLevels: 4,
      chests: { boss_rare_chest: 2 },
    },
    oneTime: true,
    tag: 'popular',
    desc: 'Премиальная линейка наград сезона, 4 стартовых уровня и 2 редких сундука.',
    descEn: 'Premium season reward track, 4 head-start levels and 2 rare chests.',
  },
  battle_pass_premium: {
    // productId kept for compatibility. This is now the ELITE tier: it used to be
    // $8 for premium+200💎, which strictly dominated the $10 standard pass — the
    // standard pass could never rationally be bought.
    productId: 'battle_pass_premium',
    name: 'Элитный боевой пропуск',
    nameEn: 'Elite Battle Pass',
    category: 'season_pass',
    priceUsd: 18,
    starsPrice: 1400,
    // Owners of the standard pass pay only the difference; the standard premium
    // track is not re-granted (see battlePassState / canPurchaseProduct).
    upgradePriceUsd: 8,
    upgradeFrom: 'season_pass_standard',
    reward: {
      battlePassPremium: true,
      battlePassElite: true,
      battlePassBonusLevels: 12,
      crystals: 500,
      // Пыль — самый дефицитный ресурс возвышения, и элитная линейка арены
      // и так на неё опирается: держим тему у самого пропуска.
      heroDust: 500,
      chests: { boss_epic_chest: 1 },
      // TODO(art): needs its own /images/ui/cosmetics/season-elite-frame.webp and a
      // visual-catalog entry. The cosmetic IS granted and owned; it just renders
      // without dedicated art until then (reusing another frame's asset is
      // rejected by the visual-catalog audit — and would misrepresent the reward).
      cosmeticId: 'season_elite_frame',
    },
    oneTime: true,
    tag: 'best',
    // 1.9.47: к разовым наградам добавлены ПОСТОЯННЫЕ привилегии на весь сезон
    // (battle-energy / battle-context). Их обязательно называть в описании —
    // иначе игрок платит за то, о чём не знает, и ценность пропуска не читается.
    desc: 'Премиальная и элитная линейки, 12 уровней, 500 алмазов, 500 пыли, эпический сундук и эксклюзивная рамка. Плюс на весь сезон: восстановление боёв подземелья и башни вдвое быстрее, 15 боёв арены в день вместо 10 и вторая попытка на каждом этапе всех трёх карт.',
    descEn: 'Premium + elite tracks, 12 bonus levels, 500 diamonds, 500 hero dust, an epic chest and an exclusive frame. Plus all season: dungeon and tower battles recharge twice as fast, 15 arena battles per day instead of 10, and a second attempt on every stage of all three maps.',
  },
  season_pass_elite: {
    // RETIRED: $30 for premium+elite+500💎 is strictly worse than the $18 elite
    // pass above, so it would be the next dead product. Kept defined (not sold) so
    // existing orders and purchase history still resolve.
    productId: 'season_pass_elite',
    name: 'Элитный сезонный пропуск',
    nameEn: 'Elite Season Pass',
    category: 'season_pass',
    priceUsd: 30,
    retired: true,
    reward: { battlePassPremium: true, battlePassElite: true, crystals: 500 },
    oneTime: true,
    desc: 'Премиум + элитные награды и 500 алмазов',
  },
  // Сезонный пропуск (Season Pass) за реальные деньги. С 1.9.28 дорожка
  // открывает награды по УРОВНЯМ (40 × 400 XP), а не по дням календаря.
  season_pass_gold: {
    productId: 'season_pass_gold',
    name: 'Золотой сезонный пропуск',
    nameEn: 'Gold Season Pass',
    category: 'season_pass',
    priceUsd: 10,
    starsPrice: 750,
    // 1.6.0: vipCredit — пропуск за реальные деньги должен двигать VIP-лестницу
    // (по аналогии с vip_bundle/founder_pack), иначе покупка $10/$30 давала 0 VIP.
    reward: { seasonPassTier: 'gold', vipCredit: 500 },
    oneTime: true,
    tag: 'popular',
    desc: 'Золотая дорожка сезонного пропуска: награды на всех 40 уровнях.',
    descEn: 'Gold season pass track: rewards on all 40 levels.',
  },
  season_pass_diamond: {
    productId: 'season_pass_diamond',
    name: 'Алмазный сезонный пропуск',
    nameEn: 'Diamond Season Pass',
    category: 'season_pass',
    priceUsd: 30,
    starsPrice: 2300,
    // Владельцы Gold доплачивают только разницу.
    upgradePriceUsd: 20,
    // Разница $20 в Stars (~75 Stars/$1, соразмерно 750→$10 и 2300→$30) —
    // для апгрейда через Telegram Stars (см. createStarsOrder).
    upgradeStarsPrice: 1500,
    upgradeFrom: 'season_pass_gold',
    reward: { seasonPassTier: 'diamond', vipCredit: 1500 },
    oneTime: true,
    tag: 'best',
    desc: 'Алмазная дорожка: максимальные награды, 8 уровней сразу и легендарный герой на выбор.',
    descEn: 'Diamond track: top rewards, 8 levels instantly and a legendary hero of your choice.',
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
    starsPrice: 600,
    reward: { chests: { boss_epic_chest: 1 } },
    desc: '4–7 материалов кузницы, высокий шанс эпиков',
  },
  chest_rare_pack: {
    productId: 'chest_rare_pack',
    name: '3 редких сундука',
    category: 'chests',
    priceUsd: 9,
    starsPrice: 700,
    reward: { chests: { boss_rare_chest: 3 } },
    desc: '3–5 материалов в каждом, хороший шанс редких',
  },
  // Пыль героев, рубины и эпические материалы иначе не купить ничем: рубины
  // качают вечные таланты, эпические материалы нужны для лучших рецептов, а
  // пыль — на возвышение звёзд. Цены держим выше, чем «намолотить» самому.
  blood_rubies_pack: {
    productId: 'blood_rubies_pack',
    name: 'Кровавые рубины',
    category: 'resources',
    priceUsd: 9,
    starsPrice: 700,
    reward: { bloodRubies: 1200 },
    desc: '1200 кровавых рубинов на вечные таланты — четыре дня дневного потолка',
  },
  craft_master_pack: {
    productId: 'craft_master_pack',
    name: 'Набор мастера',
    category: 'resources',
    priceUsd: 12,
    starsPrice: 900,
    reward: {
      heroDust: 800,
      materials: {
        boss_heart: 1, ancient_seal: 1, dragon_shard: 1, dark_relic: 1,
      },
    },
    desc: '800 пыли героев и по одному эпическому материалу кузницы',
  },
  resources_starter: {
    productId: 'resources_starter',
    name: 'Стартовый набор ресурсов',
    category: 'resources',
    priceUsd: 4,
    starsPrice: 300,
    // 1.9.38 (аудит экономики): наборы отстали от игры в 20 раз. Программа
    // сезона стоит ~400 млн ресурсов, а набор давал 200 тысяч — 0.05%, то есть
    // покупать его не было смысла ни при каких деньгах. Теперь набор = примерно
    // половина суточного дохода активного игрока.
    reward: { gold: 1000000, wood: 1000000, stone: 1000000, iron: 1000000 },
    desc: '4 млн ресурсов',
    descEn: '4M resources',
  },
  resources_war_chest: {
    productId: 'resources_war_chest',
    name: 'Военный сундук ресурсов',
    nameEn: 'War Chest of Resources',
    category: 'resources',
    priceUsd: 12,
    starsPrice: 900,
    // 12 млн (4 × 3 млн) = 1 млн ресурсов на доллар, как и у стартового набора.
    // Лестница ценности сохранена: стартовый выгоден низкой ценой входа,
    // сундук докидывает алмазы.
    reward: { gold: 3000000, wood: 3000000, stone: 3000000, iron: 3000000, crystals: 75 },
    desc: '12 млн ресурсов + 75 алмазов',
    descEn: '12M resources + 75 diamonds',
  },
  resources_vault: {
    productId: 'resources_vault',
    name: 'Хранилище империи',
    nameEn: 'Imperial Vault',
    category: 'resources',
    priceUsd: 30,
    starsPrice: 2300,
    // Верхняя ступень: 40 млн (4 × 10 млн) = 1.33 млн на доллар. Чуть выгоднее
    // младших наборов — обычная лестница объёма, без ломающего преимущества.
    reward: { gold: 10000000, wood: 10000000, stone: 10000000, iron: 10000000, crystals: 200 },
    desc: '40 млн ресурсов + 200 алмазов',
    descEn: '40M resources + 200 diamonds',
  },
  cosmetic_arena_crown: {
    productId: 'cosmetic_arena_crown',
    // СНЯТ С ПРОДАЖИ (2.0.22, решение владельца). Косметика у купивших остаётся.
    retired: true,
    name: 'Корона арены',
    category: 'cosmetics',
    priceUsd: 6,
    starsPrice: 450,
    reward: { cosmeticId: 'arena_crown' },
    oneTime: true,
  },
  cosmetic_exclusive_frame: {
    productId: 'cosmetic_exclusive_frame',
    // СНЯТ С ПРОДАЖИ (2.0.22, решение владельца). Рамка у купивших остаётся.
    retired: true,
    name: 'Эксклюзивная рамка',
    category: 'cosmetics',
    priceUsd: 8,
    starsPrice: 600,
    reward: { cosmeticId: 'founder_frame' },
    oneTime: true,
  },
  vip_bundle: {
    productId: 'vip_bundle',
    // СНЯТ С ПРОДАЖИ (2.0.22, решение владельца). Начисленный VIP не отзывается.
    retired: true,
    name: 'VIP-бандл',
    category: 'vip',
    priceUsd: 20,
    starsPrice: 1550,
    reward: { crystals: 500, vipCredit: 2500 },
    desc: '+500 алмазов и прогресс VIP',
  },
  founder_pack: {
    productId: 'founder_pack',
    // СНЯТ С ПРОДАЖИ (2.0.22, решение владельца). Значок и награды у купивших остаются.
    retired: true,
    name: 'Founder Pack',
    category: 'founder',
    priceUsd: 40,
    starsPrice: 3100,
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

/** Sellable for Telegram Stars (has a positive starsPrice). */
function supportsStars(product) {
  return Number.isFinite(Number(product?.starsPrice)) && Number(product.starsPrice) > 0;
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

// Динамические продукты лимит-оффера: offer_w<week>_<heroId>. Валидируем, что
// это герой ТЕКУЩЕЙ недели по фикс-ротации (цена/лимит с сервера) — нельзя
// купить произвольного/просроченного героя за $30.
function resolveOfferProduct(productId) {
  if (typeof productId !== 'string' || !productId.startsWith('offer_')) return null;
  const limitedOffer = require('./limited-offer');
  // Мифики дня (1.9.37): отдельная ротация с ценой из админ-конфига. Акция
  // выключена — товар не существует, купить его нельзя даже по прямой ссылке.
  if (productId.startsWith('offer_d')) {
    const { cfg } = require('./remote-config');
    if (!limitedOffer.mythicOfferEnabled(cfg)) return null;
    const daily = limitedOffer.currentDailyMythicOffer(Date.now(), cfg);
    for (const heroId of daily.heroes) {
      if (limitedOffer.mythicOfferProductId(daily.dayId, heroId) === productId) {
        return {
          productId,
          name: 'Мифик дня',
          nameEn: 'Mythic of the Day',
          category: 'hero_packs',
          priceUsd: daily.priceUsd,
          reward: { heroId, offerDay: daily.dayId, offerLimit: daily.purchaseLimit },
        };
      }
    }
    return null;
  }
  if (!productId.startsWith('offer_w')) return null;
  const offer = limitedOffer.currentWeeklyOffer();
  for (const heroId of offer.heroes) {
    if (limitedOffer.offerProductId(offer.weekId, heroId) === productId) {
      return {
        productId,
        name: 'Легендарка недели',
        nameEn: 'Legendary of the Week',
        category: 'hero_packs',
        priceUsd: offer.priceUsd,
        reward: { heroId, offerWeek: offer.weekId },
      };
    }
  }
  return null;
}

function getRealShopProduct(productId) {
  return REAL_SHOP_CATALOG[productId] || resolveOfferProduct(productId) || null;
}

function publicProduct(product) {
  const paymentType = getPaymentType(product);
  const base = {
    productId: product.productId,
    name: product.name,
    nameEn: product.nameEn || product.name,
    category: product.category,
    paymentType,
    valuePercent: product.valuePercent || null,
    reward: product.reward,
    tag: product.tag || null,
    oneTime: !!product.oneTime,
    desc: product.desc || null,
    descEn: product.descEn || product.desc || null,
    // Price to pay when the player already owns the prerequisite (e.g. upgrading
    // the standard pass to elite) — the server is the only source of truth.
    upgradePriceUsd: product.upgradePriceUsd ?? null,
    upgradeFrom: product.upgradeFrom || null,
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

  if (supportsStars(product)) {
    base.starsPrice = Number(product.starsPrice);
  }

  return base;
}

function listPublicCatalog() {
  return listRealShopProducts()
    // Retired products stay resolvable for old orders/history but are not sellable.
    .filter((p) => !p.retired)
    // starsOnly products are sold via the Telegram Stars flow only — hidden from
    // the crypto storefront (and rejected by createOrder with STARS_ONLY).
    .filter((p) => !p.starsOnly)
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

// Товары, продаваемые за Telegram Stars — включает starsOnly (в отличие от
// listPublicCatalog, который их прячет от крипто-витрины).
function listStarsCatalog() {
  return listRealShopProducts()
    .filter((p) => !p.retired)
    .filter((p) => supportsStars(p))
    .map((p) => publicProduct(p))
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
  CATALOG_VERSION,
  SEASON_POINTS_PER_BONUS_LEVEL,
  CATEGORY_ORDER,
  getPaymentType,
  isCryptoProduct,
  supportsCrypto,
  supportsCrystals,
  supportsStars,
  listRealShopProducts,
  getRealShopProduct,
  publicProduct,
  listPublicCatalog,
  listStarsCatalog,
};
