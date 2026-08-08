/**
 * Рынок игроков — ЛОТЫ (1.9.85).
 *
 * Правила «кому можно и почём» живут в market.js. Здесь — жизненный цикл лота:
 * создание, отмена, истечение, продажа. Модуль чистый: состояние приходит
 * аргументом, деньги списывает вызывающий. Так его можно проверить целиком,
 * не поднимая ни KV, ни платёжного провайдера.
 *
 * Состояние рынка ОБЩЕЕ для всех игроков (витрину видят все), поэтому в
 * хранилище оно едет отдельным блобом — тем же путём, что мир альянсов и
 * событие босса.
 *
 * Чего здесь НЕТ. Перевода денег покупателя продавцу: доллары и Solana ведёт
 * линия shop-*. Сюда приходит уже свершившийся факт оплаты (`settleSale`), и
 * задача модуля — закрыть лот ровно один раз и сказать, сколько кому причитается.
 */
const market = require('./market');

/** Сколько дней лот висит на витрине, если его не купили. */
const LISTING_DAYS = 7;
const DAY_MS = 86_400_000;
/** Потолок цены — защита от «продам за миллиард» и от опечаток. */
const MIN_PRICE_USD = 0.5;
const MAX_PRICE_USD = 10_000;

const STATUS = Object.freeze({
  ACTIVE: 'active',
  SOLD: 'sold',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
});

const deny = (code, error) => ({ ok: false, code, error });

/** Пустое состояние рынка. */
function emptyMarket(now = Date.now()) {
  return { listings: [], seq: 0, updatedAt: now };
}

function ensureMarketState(state, now = Date.now()) {
  const s = state && typeof state === 'object' ? state : emptyMarket(now);
  if (!Array.isArray(s.listings)) s.listings = [];
  if (!Number.isFinite(s.seq)) s.seq = 0;
  return s;
}

/**
 * Просрочка лотов. Вызывается на каждом чтении витрины: отдельного планировщика
 * на serverless нет, а показывать неделю назад истёкший лот нельзя.
 *
 * Замок с предмета здесь НЕ снимается — профиль продавца сюда не приходит.
 * Снятие делает вызывающий по списку `expired`, когда профиль под рукой.
 */
function expireListings(state, now = Date.now()) {
  const s = ensureMarketState(state, now);
  const expired = [];
  for (const lot of s.listings) {
    if (lot.status === STATUS.ACTIVE && Number(lot.expiresAt) <= now) {
      lot.status = STATUS.EXPIRED;
      lot.closedAt = now;
      expired.push(lot);
    }
  }
  if (expired.length) s.updatedAt = now;
  return expired;
}

/** Активные лоты игрока — по ним считается занятость мест. */
function activeListingsOf(state, userId) {
  return ensureMarketState(state).listings
    .filter((l) => l.status === STATUS.ACTIVE && l.sellerId === userId);
}

/** Витрина: активные лоты, свежие сверху. Категория — необязательный фильтр. */
function browse(state, { category = null, limit = 50 } = {}) {
  return ensureMarketState(state).listings
    .filter((l) => l.status === STATUS.ACTIVE && (!category || l.category === category))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, Math.max(1, Math.min(200, limit)));
}

function validPrice(price) {
  const p = Number(price);
  if (!Number.isFinite(p)) return deny('MARKET_BAD_PRICE', 'Некорректная цена');
  if (p < MIN_PRICE_USD) return deny('MARKET_PRICE_LOW', `Минимальная цена $${MIN_PRICE_USD}`);
  if (p > MAX_PRICE_USD) return deny('MARKET_PRICE_HIGH', `Максимальная цена $${MAX_PRICE_USD}`);
  return { ok: true, price: Math.round(p * 100) / 100 };
}

/**
 * Выставить лот.
 *
 * Порядок проверок важен: сначала бесплатные (доступ, редкость, места, цена) и
 * только потом деньги. Иначе за отказ по редкости у игрока уже списались бы
 * 500K золота.
 *
 * @param {Function} chargeGold — списание платы за выставление; вызывается
 *        ПОСЛЕДНИМ, когда отказать уже нечему.
 */
function createListing(state, user, {
  category, itemId, price, subject, now = Date.now(), chargeGold,
} = {}) {
  const s = ensureMarketState(state, now);

  const access = market.canUseMarket(user);
  if (!access.ok) return access;

  if (category !== 'heroes' && category !== 'equipment') {
    return deny('MARKET_BAD_CATEGORY', 'Эта категория пока не торгуется');
  }
  const eligible = category === 'heroes'
    ? market.canSellHero(subject)
    : market.canSellEquipment(subject);
  if (!eligible.ok) return eligible;

  if (market.isLockedByMarket(user, itemId)) {
    return deny('MARKET_ALREADY_LISTED', 'Этот предмет уже выставлен');
  }

  const used = activeListingsOf(s, user.id).length;
  const slots = market.totalSlots(user, now);
  if (used >= slots) {
    return deny('MARKET_NO_SLOTS', `Все ${slots} мест заняты — снимите лот или купите место`);
  }

  const priced = validPrice(price);
  if (!priced.ok) return priced;

  // Деньги последними: до этой строки любой отказ бесплатен для игрока.
  if (typeof chargeGold === 'function') {
    const paid = chargeGold(market.LISTING_FEE_GOLD);
    if (!paid?.ok) return deny('MARKET_NO_GOLD', paid?.error || 'Не хватает золота на выставление');
  }

  const locked = market.lockForListing(user, itemId);
  if (!locked.ok) return locked;

  s.seq += 1;
  const lot = {
    id: `lot_${now.toString(36)}_${s.seq.toString(36)}`,
    category,
    itemId,
    sellerId: user.id,
    sellerName: user.firstName || null,
    price: priced.price,
    payout: market.payoutFor(priced.price),
    // Снимок товара: витрина не должна лезть в профиль продавца, а после
    // продажи снимок остаётся единственным свидетельством, что покупали.
    snapshot: snapshotOf(category, subject),
    status: STATUS.ACTIVE,
    createdAt: now,
    expiresAt: now + LISTING_DAYS * DAY_MS,
    closedAt: null,
  };
  s.listings.push(lot);
  s.updatedAt = now;
  return { ok: true, lot };
}

/** Боевые характеристики героя для витрины. Считает их сервер (mapHeroForPublic),
 *  сюда приходит готовый combatProfile — своей формулы у рынка нет и не будет. */
const COMBAT_KEYS = ['atk', 'def', 'hp', 'spd', 'crit', 'int'];

/** Что показываем в витрине. Хранится в лоте, а не тянется из профиля. */
function snapshotOf(category, subject) {
  if (!subject) return null;
  if (category === 'heroes') {
    const cp = subject.combatProfile || {};
    const combat = {};
    for (const key of COMBAT_KEYS) {
      const v = Number(cp[key]);
      if (Number.isFinite(v)) combat[key] = Math.round(v);
    }
    return {
      templateId: subject.templateId || null,
      name: subject.name || null,
      rarity: String(subject.rarity || '').toLowerCase(),
      stars: Math.floor(Number(subject.stars) || 0),
      level: Math.floor(Number(subject.level) || 1),
      role: subject.role || null,
      elementKey: subject.elementKey || null,
      // Боевые характеристики: покупатель должен видеть, ЧТО берёт, а не только
      // редкость и звёзды. Герои на витрине не прокачаны, поэтому цифры —
      // базовые для этой редкости и звёзд, и сравнивать лоты можно напрямую.
      combat,
      // ВСЕ навыки, а не только прокачанные: набор умений — это и есть герой.
      // name нужен для картинки (skillIconSrc ищет по имени), icon — запасной
      // эмодзи. Ровно то, что берёт SkillIcon в карточке героя.
      skills: (subject.skills || [])
        .filter(Boolean)
        .map((sk) => ({
          slot: sk.slot,
          name: sk.name || null,
          icon: sk.icon || null,
          level: Math.floor(Number(sk.level) || 0),
          unlockLevel: Number(sk.unlockLevel) || 0,
        })),
      expertise: { ...(subject.expertise || {}) },
      statLevels: { ...(subject.statLevels || {}) },
    };
  }
  return {
    recipeId: subject.id || subject.recipeId || null,
    name: subject.name || null,
    rarity: String(subject.rarity || '').toLowerCase(),
    slot: subject.slot || null,
    bonus: subject.bonus || null,
    forgeLevel: Math.floor(Number(subject.forgeLevel) || 0),
  };
}

/**
 * Снять лот с продажи.
 *
 * Плата за выставление НЕ возвращается — она берётся за место на витрине, а
 * место было занято. Предмет разблокируется сразу.
 */
function cancelListing(state, user, lotId, now = Date.now()) {
  const s = ensureMarketState(state, now);
  const lot = s.listings.find((l) => l.id === lotId);
  if (!lot) return deny('MARKET_LOT_NOT_FOUND', 'Лот не найден');
  if (lot.sellerId !== user?.id) return deny('MARKET_NOT_OWNER', 'Это не ваш лот');
  if (lot.status !== STATUS.ACTIVE) return deny('MARKET_LOT_CLOSED', 'Лот уже закрыт');
  lot.status = STATUS.CANCELLED;
  lot.closedAt = now;
  s.updatedAt = now;
  market.unlockListing(user, lot.itemId);
  return { ok: true, lot, feeRefunded: false };
}

/**
 * Закрыть лот как проданный.
 *
 * Вызывается платёжной линией, когда оплата УЖЕ прошла. Идемпотентно: повторный
 * вызов по тому же лоту не закрывает его второй раз и не начисляет выплату
 * дважды — сеть и ретраи провайдера этого не гарантируют.
 */
function settleSale(state, lotId, { buyerId, now = Date.now() } = {}) {
  const s = ensureMarketState(state, now);
  const lot = s.listings.find((l) => l.id === lotId);
  if (!lot) return deny('MARKET_LOT_NOT_FOUND', 'Лот не найден');
  if (lot.status === STATUS.SOLD) {
    // Повтор — не ошибка: отвечаем тем же результатом, что и в первый раз.
    return { ok: true, lot, payout: lot.payout, alreadySettled: true };
  }
  if (lot.status !== STATUS.ACTIVE) return deny('MARKET_LOT_CLOSED', 'Лот уже закрыт');
  lot.status = STATUS.SOLD;
  lot.buyerId = buyerId || null;
  lot.closedAt = now;
  s.updatedAt = now;
  return { ok: true, lot, payout: lot.payout, alreadySettled: false };
}

/** Лоты игрока для экрана «Мои лоты» — включая закрытые, свежие сверху. */
function myListings(state, userId, { limit = 30 } = {}) {
  return ensureMarketState(state).listings
    .filter((l) => l.sellerId === userId)
    .sort((a, b) => (b.closedAt || b.createdAt) - (a.closedAt || a.createdAt))
    .slice(0, limit);
}

/**
 * Уборка закрытых лотов старше срока хранения. Без неё блоб растёт вечно, а он
 * читается целиком на каждом заходе на витрину.
 */
function pruneClosed(state, { keepDays = 14, now = Date.now() } = {}) {
  const s = ensureMarketState(state, now);
  const cutoff = now - keepDays * DAY_MS;
  const before = s.listings.length;
  s.listings = s.listings.filter(
    (l) => l.status === STATUS.ACTIVE || (l.closedAt || l.createdAt) > cutoff,
  );
  return before - s.listings.length;
}

module.exports = {
  STATUS,
  LISTING_DAYS,
  MIN_PRICE_USD,
  MAX_PRICE_USD,
  emptyMarket,
  ensureMarketState,
  expireListings,
  activeListingsOf,
  browse,
  createListing,
  cancelListing,
  settleSale,
  myListings,
  pruneClosed,
};
