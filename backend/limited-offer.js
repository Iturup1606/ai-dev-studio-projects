/**
 * Лимит-оффер + конкурс «Кровавый Призыв».
 *
 *  • Еженедельный оффер: 3 легендарки, детерминированная ротация по номеру недели
 *    от фикс-эпохи (одинаково у всех игроков, без хранения состояния). Цена $30,
 *    якорь-цена $60 (−50%), лимит покупки 1 каждого героя за неделю.
 *  • Конкурс приглашённых «Кровавый Призыв»: цикл ФИКСИРОВАННО 30 ДНЕЙ (раньше —
 *    календарный месяц: под конец месяца оставалось мало дней и конкурс выглядел
 *    недельным). Метрика — число КВАЛИФИЦИРОВАННЫХ рефералов за текущий 30-дневный
 *    цикл (антифрод тот же). Призы топ-30 раздаются автоматически в конце цикла
 *    (distributeContestPrizes). Якорь цикла — та же эпоха, что у недельного оффера.
 *  • Реф-комиссия 5% с покупок — начисляется рефереру АЛМАЗАМИ (referralCommissionCrystals).
 */

const heroesCfg = require('../shared/heroes-config.json');
const { ECON_SCALE } = require('./economy');

// Фикс-эпоха ротации: понедельник 20 июля 2026, 00:00 UTC.
const OFFER_EPOCH = Date.UTC(2026, 6, 20);
const WEEK_MS = 7 * 86400000;

const LEGENDARY_IDS = heroesCfg.heroes.filter((h) => h.rarity === 'legendary').map((h) => h.heroId);
const MYTHIC_IDS = heroesCfg.heroes.filter((h) => h.rarity === 'mythic').map((h) => h.heroId);

// ── Мифики дня (1.9.37, заказ владельца) ──────────────────────────────────
// Три мифических героя, $60 вместо $120 (−50%), окно РОВНО СУТКИ, лимит — три
// покупки одного и того же героя. Включается тумблером в админке
// (promo.mythicDaily), цену и лимит там же можно поменять без выкладки.
const DAY_MS = 86400000;
const MYTHIC_OFFER_PRICE_USD = 60;
const MYTHIC_OFFER_DISCOUNT_PCT = 50;
const MYTHIC_OFFER_HERO_COUNT = 3;
const MYTHIC_OFFER_PURCHASE_LIMIT = 3;

const OFFER_PRICE_USD = 30;
const OFFER_ANCHOR_USD = 60;
const OFFER_DISCOUNT_PCT = 50;
const OFFER_HERO_COUNT = 3;
const OFFER_PURCHASE_LIMIT = 1; // каждого героя за ротацию

// Реф-комиссия: 5% от суммы покупки, в алмазах. Курс ~100💎/$ (пак $10 = 1000💎).
const REFERRAL_COMMISSION_PCT = 0.05;
const DIAMONDS_PER_USD = 100;

// ── Детерминированный выбор N героев по сид-индексу (LCG-перемешивание) ──
function seededPick(pool, seed, n) {
  const arr = pool.slice();
  let s = (seed * 2654435761 + 1013904223) >>> 0;
  for (let i = arr.length - 1; i > 0; i -= 1) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, Math.min(n, arr.length));
}

function weekIndex(now = Date.now()) {
  return Math.max(0, Math.floor((now - OFFER_EPOCH) / WEEK_MS));
}

/** Текущий недельный оффер: 3 легендарки + цены + окно. */
function currentWeeklyOffer(now = Date.now()) {
  const wi = weekIndex(now);
  const startAt = OFFER_EPOCH + wi * WEEK_MS;
  return {
    weekId: wi,
    startAt,
    endAt: startAt + WEEK_MS,
    priceUsd: OFFER_PRICE_USD,
    anchorUsd: OFFER_ANCHOR_USD,
    discountPercent: OFFER_DISCOUNT_PCT,
    purchaseLimit: OFFER_PURCHASE_LIMIT,
    heroes: seededPick(LEGENDARY_IDS, wi + 1, OFFER_HERO_COUNT),
  };
}

/** productId лимит-оффера для героя недели (для интеграции с real-shop). */
function offerProductId(weekId, heroId) {
  return `offer_w${weekId}_${heroId}`;
}

/** Номер суток от той же эпохи, что и недельная ротация. */
function dayIndex(now = Date.now()) {
  return Math.max(0, Math.floor((now - OFFER_EPOCH) / DAY_MS));
}

/**
 * Акция «Мифики дня»: три мифика на сутки.
 *
 * Цена и лимит читаются из админ-конфига, поэтому владелец меняет их на ходу.
 * Зачёркнутая цена — ровно вдвое больше текущей, чтобы скидка всегда была 50%
 * и не приходилось держать два числа в разных местах.
 */
function currentDailyMythicOffer(now = Date.now(), cfg = () => undefined) {
  const di = dayIndex(now);
  const startAt = OFFER_EPOCH + di * DAY_MS;
  const priceUsd = Number(cfg('promo.mythicDailyPriceUsd', MYTHIC_OFFER_PRICE_USD)) || MYTHIC_OFFER_PRICE_USD;
  const purchaseLimit = Number(cfg('promo.mythicDailyLimit', MYTHIC_OFFER_PURCHASE_LIMIT)) || MYTHIC_OFFER_PURCHASE_LIMIT;
  return {
    dayId: di,
    startAt,
    endAt: startAt + DAY_MS,
    priceUsd,
    anchorUsd: priceUsd * 2,
    discountPercent: MYTHIC_OFFER_DISCOUNT_PCT,
    purchaseLimit,
    heroes: seededPick(MYTHIC_IDS, di + 1, MYTHIC_OFFER_HERO_COUNT),
  };
}

/** productId акции мификов: offer_d<сутки>_<heroId>. */
function mythicOfferProductId(dayId, heroId) {
  return `offer_d${dayId}_${heroId}`;
}

/** Включена ли акция мификов (тумблер в админке; по умолчанию выключена). */
function mythicOfferEnabled(cfg = () => undefined) {
  return cfg('promo.mythicDaily', false) === true;
}

// ── Конкурс «Кровавый Призыв»: фиксированный 30-дневный цикл ────────────────
// Индекс/границы цикла считаются от OFFER_EPOCH шагом 30 дней (не по календарю),
// чтобы окно конкурса всегда было ровно 30 дней. Имена monthIndex/monthBounds
// сохранены для совместимости с server.js — «month» здесь = 30-дневный цикл.
const CONTEST_PERIOD_MS = 30 * 86400000;
function monthIndex(now = Date.now()) {
  return Math.max(0, Math.floor((now - OFFER_EPOCH) / CONTEST_PERIOD_MS));
}
function monthBounds(mid) {
  const startAt = OFFER_EPOCH + mid * CONTEST_PERIOD_MS;
  return { startAt, endAt: startAt + CONTEST_PERIOD_MS };
}

/**
 * Призы топ-30 «Кровавого Призыва» (карты — рандом из пула нужной редкости,
 * раздаются автоматически).
 *
 * 2.0.28, постановка владельца: «повысь награды — 15к алмазов за первое место,
 * второе 10к и так вниз». Первые два числа заданы, остальные ступени
 * пересчитаны от прежней формы лестницы (5000/3000/2000/1500/1000/500),
 * поэтому соотношения между местами не поехали — выросла вся шкала целиком,
 * примерно втрое.
 *
 * За месяц конкурс раздаёт 100 000 алмазов против прежних 35 500.
 *
 * Верхний приз обязан пролезать в письмо: призы уезжают через
 * deliverRewardMail, а тот режет по REWARD_LIMITS.crystals. Связку стережёт
 * тест limited-offer — иначе выдача упадёт на первом же победителе, как это
 * едва не случилось с призами рейтингов.
 */
const CONTEST_PRIZES = [
  { rank: 1, card: 'mythic', crystals: 15000 },
  { rank: 2, card: 'legendary', crystals: 10000 },
  { rank: 3, card: 'legendary', crystals: 7000 },
  { from: 4, to: 10, crystals: 4000 },
  { from: 11, to: 20, crystals: 2500 },
  { from: 21, to: 30, crystals: 1500 },
];

function prizeForRank(rank) {
  for (const p of CONTEST_PRIZES) {
    if (p.rank && rank === p.rank) return { crystals: p.crystals, card: p.card || null };
    if (p.from && rank >= p.from && rank <= p.to) return { crystals: p.crystals, card: null };
  }
  return null;
}

/** Засчитать реферала в текущий месяц конкурса (вызывать из qualifyReferral). */
function bumpContestReferral(referrer, now = Date.now()) {
  if (!referrer) return;
  const mid = monthIndex(now);
  if (referrer.contestMonth !== mid) {
    referrer.contestMonth = mid;
    referrer.contestRefs = 0;
  }
  referrer.contestRefs = (referrer.contestRefs || 0) + 1;
}

/** Счётчик рефералов пользователя за указанный месяц (0, если месяц другой). */
function contestRefsFor(user, mid) {
  return user && user.contestMonth === mid ? (user.contestRefs || 0) : 0;
}

/** Лидерборд конкурса за текущий месяц: [{ rank, userId, nick, refs, prize }]. */
function contestLeaderboard(usersMap, now = Date.now(), limit = 30) {
  const mid = monthIndex(now);
  // Ник берём через displayLordName (поле firstName). Раньше читались
  // НЕСУЩЕСТВУЮЩИЕ поля lordNick/nick — все строки приходили с nick:null, и в
  // конкурсе вместо игроков показывались «Безымянные лорды».
  const { displayLordName } = require('./lord-name');
  const rows = Object.values(usersMap || {})
    .map((u) => ({ userId: u.id, nick: displayLordName(u) || null, refs: contestRefsFor(u, mid) }))
    .filter((r) => r.refs > 0)
    .sort((a, b) => b.refs - a.refs)
    .slice(0, limit)
    .map((r, i) => ({ ...r, rank: i + 1, prize: prizeForRank(i + 1) }));
  return { monthId: mid, ...monthBounds(mid), rows };
}

/** Комиссия рефереру за покупку приглашённого (в алмазах). */
function referralCommissionCrystals(priceUsd) {
  return Math.max(0, Math.round(Number(priceUsd || 0) * REFERRAL_COMMISSION_PCT * DIAMONDS_PER_USD));
}

/**
 * Автораздача призов конкурса в конце месяца. Идемпотентно: помечает месяц в
 * maintenance-blob как розданный. Возвращает список начислений — САМИ карты
 * грантит вызывающий (grantCardFn(user, rarity) + crystals), т.к. выдача героя
 * живёт в server.js.
 *
 * @param {object} usersMap
 * @param {(rarityPool: string[]) => string} pickRandomHeroFn — вернуть heroId из пула
 * @param {(user, {crystals, heroId}) => void} awardFn
 * @param {object} state — { lastDistributedMonth }
 * @param {number} now
 */
function distributeContestPrizes(usersMap, pickRandomHeroFn, awardFn, state = {}, now = Date.now()) {
  const curMid = monthIndex(now);
  const prevMid = curMid - 1;
  // ?? -1, а НЕ || 0 (2.0.21): у первого цикла индекс 0, и дефолт «0» был
  // неотличим от «цикл 0 уже роздан» — проверка сама себя гасила, и призы за
  // САМЫЙ ПЕРВЫЙ конкурс не ушли бы никогда. Отсутствие отметки — это -1.
  const lastDone = Number.isFinite(state.lastDistributedMonth) ? state.lastDistributedMonth : -1;
  if (lastDone >= prevMid) return { distributed: false };
  // Ранжируем по счётчику ЗАВЕРШЁННОГО месяца.
  const winners = Object.values(usersMap || {})
    .map((u) => ({ user: u, refs: contestRefsFor(u, prevMid) }))
    .filter((r) => r.refs > 0)
    .sort((a, b) => b.refs - a.refs)
    .slice(0, 30);
  const awards = [];
  winners.forEach((w, i) => {
    const prize = prizeForRank(i + 1);
    if (!prize) return;
    let heroId = null;
    if (prize.card && typeof pickRandomHeroFn === 'function') {
      heroId = pickRandomHeroFn(prize.card === 'mythic' ? MYTHIC_IDS : LEGENDARY_IDS);
    }
    if (typeof awardFn === 'function') awardFn(w.user, { crystals: prize.crystals, heroId });
    awards.push({ userId: w.user.id, rank: i + 1, crystals: prize.crystals, heroId });
  });
  state.lastDistributedMonth = prevMid;
  return { distributed: true, month: prevMid, awards };
}

module.exports = {
  OFFER_EPOCH,
  OFFER_PRICE_USD,
  OFFER_ANCHOR_USD,
  OFFER_DISCOUNT_PCT,
  OFFER_PURCHASE_LIMIT,
  LEGENDARY_IDS,
  MYTHIC_IDS,
  REFERRAL_COMMISSION_PCT,
  DIAMONDS_PER_USD,
  weekIndex,
  currentWeeklyOffer,
  offerProductId,
  MYTHIC_OFFER_PRICE_USD,
  MYTHIC_OFFER_DISCOUNT_PCT,
  MYTHIC_OFFER_HERO_COUNT,
  MYTHIC_OFFER_PURCHASE_LIMIT,
  DAY_MS,
  dayIndex,
  currentDailyMythicOffer,
  mythicOfferProductId,
  mythicOfferEnabled,
  monthIndex,
  monthBounds,
  CONTEST_PRIZES,
  prizeForRank,
  bumpContestReferral,
  contestRefsFor,
  contestLeaderboard,
  referralCommissionCrystals,
  distributeContestPrizes,
};
