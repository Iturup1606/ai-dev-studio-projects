/**
 * Рынок игроков — ПРАВИЛА (1.9.84, постановка владельца).
 *
 * Что здесь есть и чего нет. Здесь только правила: кому торговать можно, что
 * выставлять можно, сколько это стоит и сколько мест у игрока. Расчёты в
 * долларах и Solana сюда НЕ входят — этим занимается линия shop-* (напарник).
 * Граница проведена намеренно: правила должны работать и проверяться отдельно
 * от платёжного провайдера, иначе их не покрыть тестами.
 *
 * Почему пороги именно такие (решение владельца):
 *  • замок 10 уровня — торговля не с первого дня. Гость заводится в один клик,
 *    и без порога рынок мгновенно зарастёт фермами с новорегов. Тот же приём у
 *    FF14 Mobile: доступ к рынку открывается не сразу.
 *  • только легендарки и мифики — дешёвый мусор не должен забивать витрину.
 *  • герой от одной звезды — карта без звёзд это ещё не герой.
 *  • экипировка только легендарная: у неё есть роллы и ковка, то есть за неё
 *    есть что платить. У обычной торговать нечем.
 *
 * Комиссия — это ЭКОНОМИЧЕСКИЙ СТОК, а не заработок. 500K золота за выставление
 * списываются СРАЗУ и не возвращаются: без этого выгодно вешать сотню лотов по
 * завышенной цене и ждать. 10% с продажи — плата за саму сделку.
 */

/**
 * ТОРГОВЛЯ ЗАКРЫТА ДО 1 СЕЗОНА (решение владельца).
 *
 * Витрину и правила игрок видит уже сейчас — он должен понимать, что копить и
 * что беречь. А выставлять пока нельзя: рынок открывается вместе с сезоном.
 *
 * Флаг живёт НА СЕРВЕРЕ и проверяется в правилах, а не только в интерфейсе:
 * иначе выставить лот можно было бы прямым запросом мимо экрана.
 */
// Переключается переменной окружения: так же включают торговлю на QA до
// сезона и так её проверяют тесты правил. По умолчанию — закрыто.
const TRADING_ENABLED = process.env.MARKET_TRADING_ENABLED === '1';
const OPENS_IN_SEASON = 1;

/** Минимальный уровень замка для доступа к торговле. */
const MIN_CASTLE_LEVEL = 10;
/** Золото за выставление лота. Списывается сразу, при отмене НЕ возвращается. */
const LISTING_FEE_GOLD = 500_000;
/** Доля, которую рынок удерживает с продажи. */
const SALE_COMMISSION_PCT = 0.10;
/** Покупка торгового места: цена и срок. */
const SLOT_PRICE_GOLD = 1_000_000;
const SLOT_DAYS = 7;
/** Сколько мест есть у всех бесплатно. */
const FREE_SLOTS = 1;
/** Сколько мест можно держать всего — чтобы витрину не занял один игрок. */
const MAX_SLOTS = 10;

/** Редкости, которые вообще допущены к торговле. */
const HERO_RARITIES = Object.freeze(['legendary', 'mythic']);
const EQUIPMENT_RARITIES = Object.freeze(['legendary']);
/**
 * Минимум звёзд ПО РЕДКОСТИ (защита от мультов, решение владельца).
 *
 * Легендарки выпадают заметно чаще мификов (2,6% против 0,4%), поэтому ферма
 * на новорегах окупалась бы именно ими. Два звёздных уровня — это уже слияние
 * дублей, то есть время и призывы, а не «зарегался и продал».
 */
const HERO_MIN_STARS_BY_RARITY = Object.freeze({ legendary: 2, mythic: 1 });
/** Совместимость: минимум по всей таблице. */
const HERO_MIN_STARS = Math.min(...Object.values(HERO_MIN_STARS_BY_RARITY));

const DAY_MS = 86_400_000;

const { FORGE_STAT_BONUS_PER_LEVEL } = require('./gear-forging');
const { isUntouched } = require('./hero-reset');

const deny = (code, error) => ({ ok: false, code, error });
const allow = () => ({ ok: true });

/** Доступ к торговле: порог по замку. */
function canUseMarket(user) {
  if (!TRADING_ENABLED) {
    return deny('MARKET_CLOSED_UNTIL_SEASON',
      `Торговля откроется в ${OPENS_IN_SEASON} сезоне`);
  }
  const lvl = Math.floor(Number(user?.castleLevel) || 1);
  if (lvl < MIN_CASTLE_LEVEL) {
    return deny('MARKET_CASTLE_TOO_LOW', `Рынок откроется на ${MIN_CASTLE_LEVEL} уровне замка`);
  }
  return allow();
}

/**
 * Можно ли выставить этого героя.
 *
 * Кроме редкости и звёзд герой обязан быть ЧИСТЫМ — без уровней, навыков и
 * улучшений. Иначе на рынок уходит чужая прокачка: покупатель платит за неё,
 * а продавец возвращает 75% сбросом и продаёт ещё раз. Сброс для этого и
 * сделан (hero-reset): откатить вложенное и продать голого героя.
 */
function canSellHero(hero) {
  if (!hero) return deny('MARKET_NO_HERO', 'Герой не найден');
  const rarity = String(hero.rarity || '').toLowerCase();
  if (!HERO_RARITIES.includes(rarity)) {
    return deny('MARKET_HERO_RARITY', 'Продаются только легендарные и мифические герои');
  }
  const need = HERO_MIN_STARS_BY_RARITY[rarity];
  if ((Math.floor(Number(hero.stars) || 0)) < need) {
    return deny('MARKET_HERO_STARS', `Для ${rarity} нужно минимум ${need} звезды`);
  }
  if (!isUntouched(hero)) {
    return deny('MARKET_HERO_UPGRADED',
      'Продать можно только героя без прокачки — сбросьте уровни, навыки и улучшения');
  }
  return allow();
}

/** Можно ли выставить этот предмет. Принимает рецепт (в нём редкость). */
function canSellEquipment(recipe) {
  if (!recipe) return deny('MARKET_NO_ITEM', 'Предмет не найден');
  const rarity = String(recipe.rarity || '').toLowerCase();
  if (!EQUIPMENT_RARITIES.includes(rarity)) {
    return deny('MARKET_ITEM_RARITY', 'Продаётся только легендарная экипировка');
  }
  return allow();
}

/** Непросроченные купленные места. Заодно вычищает истёкшие. */
function activeSlots(user, now = Date.now()) {
  if (!user) return 0;
  const slots = Array.isArray(user.marketSlots) ? user.marketSlots : [];
  const alive = slots.filter((s) => Number(s?.expiresAt) > now);
  // Чистим на месте: иначе просроченные места копятся в профиле вечно.
  if (alive.length !== slots.length) user.marketSlots = alive;
  return alive.length;
}

/** Всего мест у игрока: бесплатное плюс купленные. */
function totalSlots(user, now = Date.now()) {
  return FREE_SLOTS + activeSlots(user, now);
}

/**
 * Купить торговое место.
 *
 * Золото списывает ВЫЗЫВАЮЩИЙ через chargeGold — так списание проходит теми же
 * анти-читом и телеметрией, что и остальные траты, а модуль остаётся чистым.
 */
function buySlot(user, { now = Date.now(), chargeGold } = {}) {
  const access = canUseMarket(user);
  if (!access.ok) return access;
  if (activeSlots(user, now) + FREE_SLOTS >= MAX_SLOTS) {
    return deny('MARKET_SLOTS_MAX', `Больше ${MAX_SLOTS} мест держать нельзя`);
  }
  if (typeof chargeGold === 'function') {
    const paid = chargeGold(SLOT_PRICE_GOLD);
    if (!paid?.ok) return deny('MARKET_NO_GOLD', paid?.error || 'Не хватает золота');
  }
  if (!Array.isArray(user.marketSlots)) user.marketSlots = [];
  const expiresAt = now + SLOT_DAYS * DAY_MS;
  user.marketSlots.push({ boughtAt: now, expiresAt });
  return { ok: true, expiresAt, slots: totalSlots(user, now) };
}

/**
 * Выставленное — ЗАБЛОКИРОВАНО (решение по итогам обсуждения витрины).
 *
 * Пока лот висит, предмет нельзя надеть, слить, продать торговцу и выставить
 * второй раз. Иначе открывается дыра: выставил героя, слил его в звезду — и
 * продаёшь покупателю то, чего уже нет. Блокировка снимается сразу при отмене
 * лота или при продаже.
 *
 * Замок хранится списком id прямо в профиле: он должен переживать перезапуск и
 * читаться теми же местами, что уже проверяют «можно ли трогать предмет».
 */
function lockedIds(user) {
  return Array.isArray(user?.marketLocked) ? user.marketLocked : [];
}

/** Заблокирован ли предмет/герой активным лотом. */
function isLockedByMarket(user, id) {
  return !!id && lockedIds(user).includes(id);
}

/** Поставить замок при выставлении лота. Повторное выставление отклоняется. */
function lockForListing(user, id) {
  if (!id) return deny('MARKET_NO_ITEM', 'Нечего выставлять');
  if (isLockedByMarket(user, id)) {
    return deny('MARKET_ALREADY_LISTED', 'Этот предмет уже выставлен');
  }
  if (!Array.isArray(user.marketLocked)) user.marketLocked = [];
  user.marketLocked.push(id);
  return { ok: true };
}

/** Снять замок — при отмене лота или после продажи. */
function unlockListing(user, id) {
  if (!Array.isArray(user?.marketLocked)) return { ok: true, removed: false };
  const before = user.marketLocked.length;
  user.marketLocked = user.marketLocked.filter((x) => x !== id);
  return { ok: true, removed: user.marketLocked.length !== before };
}

/**
 * Разбор цены на комиссию и выплату продавцу.
 *
 * Считается ЗДЕСЬ, а не в интерфейсе: цифра «сколько я получу» обязана быть
 * одна и та же в окне выставления и в реальной выплате.
 */
function payoutFor(price) {
  const gross = Math.max(0, Number(price) || 0);
  // Комиссию округляем ВВЕРХ: остаток копейки должен оставаться у рынка, а не
  // утекать продавцу — иначе на тысяче мелких сделок это заметная дыра.
  const commission = Math.ceil(gross * SALE_COMMISSION_PCT * 100) / 100;
  return {
    gross,
    commissionPct: SALE_COMMISSION_PCT,
    commission,
    net: Math.max(0, Math.round((gross - commission) * 100) / 100),
  };
}

/** Всё, что нужно экрану, чтобы нарисовать правила и не считать их у себя. */
function publicMarketConfig(user, now = Date.now()) {
  const access = canUseMarket(user);
  const lvl = Math.floor(Number(user?.castleLevel) || 1);
  return {
    tradingEnabled: TRADING_ENABLED,
    opensInSeason: OPENS_IN_SEASON,
    // Порог по замку показываем ОТДЕЛЬНО от закрытия сезона: игрок должен
    // видеть оба условия сразу, а не узнавать про второе после снятия первого.
    castleReady: lvl >= MIN_CASTLE_LEVEL,
    minCastleLevel: MIN_CASTLE_LEVEL,
    listingFeeGold: LISTING_FEE_GOLD,
    saleCommissionPct: SALE_COMMISSION_PCT,
    slot: { priceGold: SLOT_PRICE_GOLD, days: SLOT_DAYS, max: MAX_SLOTS, free: FREE_SLOTS },
    heroRarities: [...HERO_RARITIES],
    heroMinStars: HERO_MIN_STARS,
    // Порог по звёздам зависит от редкости, и экран обязан показать оба числа.
    heroMinStarsByRarity: { ...HERO_MIN_STARS_BY_RARITY },
    // Продавать можно только героя без прокачки — экран объясняет это заранее.
    requiresUntouchedHero: true,
    equipmentRarities: [...EQUIPMENT_RARITIES],
    // Прибавка за уровень ковки — из константы игры, чтобы витрина не считала
    // её у себя третьим местом.
    forgeBonusPerLevel: FORGE_STAT_BONUS_PER_LEVEL,
    // Материалы пока не торгуются: на всей базе их 31 единица на 229 игроков —
    // витрина была бы пустой. Вкладка есть, торговля выключена.
    materialsEnabled: false,
    // Экран обязан предупредить о блокировке ДО выставления, а не после.
    lockWhileListed: true,
    access: { allowed: access.ok, code: access.code || null, error: access.error || null },
    castleLevel: Math.floor(Number(user?.castleLevel) || 1),
    slots: { total: totalSlots(user, now), purchased: activeSlots(user, now) },
  };
}

module.exports = {
  TRADING_ENABLED,
  OPENS_IN_SEASON,
  MIN_CASTLE_LEVEL,
  LISTING_FEE_GOLD,
  SALE_COMMISSION_PCT,
  SLOT_PRICE_GOLD,
  SLOT_DAYS,
  FREE_SLOTS,
  MAX_SLOTS,
  HERO_RARITIES,
  HERO_MIN_STARS,
  HERO_MIN_STARS_BY_RARITY,
  EQUIPMENT_RARITIES,
  canUseMarket,
  canSellHero,
  canSellEquipment,
  activeSlots,
  totalSlots,
  isLockedByMarket,
  lockForListing,
  unlockListing,
  buySlot,
  payoutFor,
  publicMarketConfig,
};
