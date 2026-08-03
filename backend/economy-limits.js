/**
 * Дневные лимиты экономики: кап наградных алмазов, лимит золотого алтаря,
 * оффлайн-кап пассивного дохода, барьер квалификации реферала.
 * Вынесено из server.js, чтобы лимиты были юнит-тестируемыми
 * (см. tests/economy-limits.test.js).
 */

// Единый дневной кап наградных алмазов. 1.4.2: корзины по источникам
// (wheel/pve/pvp/chest/quests/daily/guild) удалены — связывал экономику всё
// равно только общий кап, корзины были декоративными.
const ECON_DAY_CRYSTAL_CAP_TOTAL = 500; // 1.5.8: 200→500 — щедрее для беты (гриндеры упирались в лимит быстро)

// Реферальные алмазы — САМОСТОЯТЕЛЬНЫЙ жёсткий дневной потолок против фарма
// фейковыми аккаунтами. Действует вместе с общим капом 500 (срабатывает
// более строгий из двух).
// 1.9.44 (решение владельца): потолка приглашённых больше НЕТ. Сколько друзей
// прошли барьер — за столько и заплатили, в тот же день.
//
// Значение оставлено только ради обратной совместимости с внешними отчётами:
// 0 читается как «без ограничения». Барьером от накрутки теперь работает сам
// порог квалификации — довести фальшивый аккаунт до 15 уровня Лорда дороже,
// чем любая награда, плюс сохранилась проверка устройства (referralDevices).
const REFERRAL_DAILY_CRYSTAL_CAP = 0;

// Золотой алтарь: не больше 30 призывов в день суммарно
// (призыв ×10 считается как 10). Иначе эпики фармятся за золото без предела.
const GOLD_SUMMON_DAILY_LIMIT = 30;

// Пити золотого алтаря (1/40) — константа и ролл живут в gold-altar.js.
const { cfg } = require('./remote-config');
const { GOLD_SUMMON_PITY_MAX, GOLD_SUMMON_COST } = require('./gold-altar');

// Пассивный доход начисляется максимум за 12 часов оффлайна — сверх этого
// хранилища не раздуваются, а вернувшийся игрок не получает недели дохода.
const PASSIVE_OFFLINE_CAP_HOURS = 12;
const PASSIVE_OFFLINE_CAP_SECONDS = PASSIVE_OFFLINE_CAP_HOURS * 3600;

// 1.4.5: newcomer grace — аккаунтам младше NEWCOMER_GRACE_DAYS дней кап
// увеличен до 24ч: когорта с 1 заходом в день иначе теряла половину пассивки.
const PASSIVE_OFFLINE_CAP_HOURS_NEW = 24;
const PASSIVE_OFFLINE_CAP_SECONDS_NEW = PASSIVE_OFFLINE_CAP_HOURS_NEW * 3600;
const NEWCOMER_GRACE_DAYS = 7;

// Барьер квалификации реферала (1.9.44, решение владельца: засчитывать друга
// на 15 уровне Лорда — было 6). Второе условие, 5 побед, оставлено: оно не
// мешает живому игроку (к 15 уровню их заведомо больше), но не даёт пройти
// барьер одними донатами в казну — они тоже дают опыт Лорда.
const REFERRAL_QUALIFY_LEVEL = 15;
const REFERRAL_QUALIFY_WINS = 5;

function economyDayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function ensureCrystalEconomyDay(user, now = Date.now()) {
  const day = economyDayKey(now);
  if (!user.econCrystalDay || user.econCrystalDay.day !== day) {
    user.econCrystalDay = { day, total: 0 };
  }
  return user.econCrystalDay;
}

/**
 * Обрезает наградные алмазы единым дневным капом 500.
 * Возвращает, сколько алмазов реально выдать (0..requested).
 */
/**
 * Дневной потолок наградных алмазов (1.9.44: только арена).
 *
 * Раньше кап резал ВСЕ источники сразу — задания, подземелье, башню, боссов,
 * альянс. Игрок выполнял дневное задание и не получал за него ничего, а
 * понять почему было неоткуда: в награде честно писали «+N», а приходил ноль.
 *
 * Теперь функция вызывается ровно из одного места — победы на арене
 * (routes/battle.js, /api/battle/pvp). Арена и без того ограничена энергией
 * боёв, так что потолок там никому не мешает, но страхует от накрутки.
 */
function capRewardCrystals(user, requested, now = Date.now()) {
  const amount = Math.max(0, Math.floor(requested || 0));
  if (amount <= 0) return 0;
  const day = ensureCrystalEconomyDay(user, now);
  const cap = cfg('economy.crystalDayCap', ECON_DAY_CRYSTAL_CAP_TOTAL);
  const grant = Math.max(0, Math.min(amount, cap - (day.total || 0)));
  if (grant > 0) day.total += grant;
  return grant;
}

/** Сколько наградных алмазов ещё можно получить сегодня (для подсказки в UI). */
function crystalDayRemaining(user, now = Date.now()) {
  const day = ensureCrystalEconomyDay(user, now);
  return Math.max(0, cfg('economy.crystalDayCap', ECON_DAY_CRYSTAL_CAP_TOTAL) - (day.total || 0));
}

/**
 * Реферальные алмазы выдаются ПОЛНОСТЬЮ и без дневного потолка (1.9.44).
 *
 * Раньше здесь стояли два ограничения сразу: свой реферальный кап и общий
 * дневной кап наградных алмазов. Из-за общего капа игрок, приведший четырёх
 * друзей за день, получал за них меньше, чем обещал профиль, — а понять
 * почему было неоткуда. Владелец решил снять потолок совсем.
 *
 * Общий кап (capRewardCrystals) реферальные алмазы намеренно НЕ трогает:
 * иначе потолок вернулся бы с другой стороны и «без ограничения» было бы
 * неправдой.
 */
function capReferralCrystals(user, requested, now = Date.now()) {
  const amount = Math.max(0, Math.floor(requested || 0));
  if (amount <= 0) return 0;
  const day = economyDayKey(now);
  if (!user.referralCrystalDay || user.referralCrystalDay.day !== day) {
    user.referralCrystalDay = { day, amount: 0 };
  }
  // Счётчик ведём и дальше — он нужен админ-панели и разбору жалоб, но ничего
  // больше не режет.
  user.referralCrystalDay.amount += amount;
  return amount;
}

/** Счётчик призывов золотого алтаря за текущий UTC-день. */
function ensureGoldSummonDay(user, now = Date.now()) {
  const dayKey = economyDayKey(now);
  if (!user.goldSummonDay || user.goldSummonDay.dayKey !== dayKey) {
    user.goldSummonDay = { dayKey, pulls: 0 };
  }
  return user.goldSummonDay;
}

/** Сколько призывов золотого алтаря осталось сегодня. */
function goldSummonLeft(user, now = Date.now()) {
  return Math.max(0, GOLD_SUMMON_DAILY_LIMIT - ensureGoldSummonDay(user, now).pulls);
}

/** Публичный статус золотого алтаря для ответов API. */
function publicGoldSummonStatus(user, now = Date.now()) {
  const used = ensureGoldSummonDay(user, now).pulls;
  return {
    limit: GOLD_SUMMON_DAILY_LIMIT,
    used,
    left: Math.max(0, GOLD_SUMMON_DAILY_LIMIT - used),
    // Пити 1/40: фронт показывает прогресс до гарант-эпика.
    pity: user.goldSummonPity || 0,
    pityMax: GOLD_SUMMON_PITY_MAX,
    // Цена призыва — с сервера, чтобы клиент не зеркалил константу (1.8.2).
    cost: { single: GOLD_SUMMON_COST.single, multi: GOLD_SUMMON_COST.multi },
  };
}

/** true, если реферал реально играет: уровень Лорда 6+ и 5+ побед. */
function referralMeetsQualification(user) {
  return (user?.lordLevel || 1) >= REFERRAL_QUALIFY_LEVEL
    && (user?.wins || 0) >= REFERRAL_QUALIFY_WINS;
}

/**
 * Возраст аккаунта для newcomer grace: true, пока с user.createdAt прошло
 * меньше NEWCOMER_GRACE_DAYS дней. Без валидного createdAt — не новичок
 * (консервативно, кап остаётся стандартным).
 */
function isNewcomerAccount(user, now = Date.now()) {
  const createdAt = user?.createdAt;
  if (!Number.isFinite(createdAt) || createdAt <= 0) return false;
  return now - createdAt < NEWCOMER_GRACE_DAYS * 24 * 3600 * 1000;
}

/**
 * Оффлайн-секунды с капом: начисляем доход не более чем за
 * PASSIVE_OFFLINE_CAP_HOURS часов (новичкам — PASSIVE_OFFLINE_CAP_HOURS_NEW).
 * Некорректные значения → 0.
 */
function capOfflineSeconds(user, sec, now = Date.now()) {
  if (!Number.isFinite(sec) || sec <= 0) return 0;
  const cap = isNewcomerAccount(user, now) ? PASSIVE_OFFLINE_CAP_SECONDS_NEW : PASSIVE_OFFLINE_CAP_SECONDS;
  return Math.min(sec, cap);
}

module.exports = {
  ECON_DAY_CRYSTAL_CAP_TOTAL,
  REFERRAL_DAILY_CRYSTAL_CAP,
  GOLD_SUMMON_DAILY_LIMIT,
  PASSIVE_OFFLINE_CAP_HOURS,
  PASSIVE_OFFLINE_CAP_SECONDS,
  PASSIVE_OFFLINE_CAP_HOURS_NEW,
  PASSIVE_OFFLINE_CAP_SECONDS_NEW,
  NEWCOMER_GRACE_DAYS,
  REFERRAL_QUALIFY_LEVEL,
  REFERRAL_QUALIFY_WINS,
  economyDayKey,
  ensureCrystalEconomyDay,
  capRewardCrystals,
  crystalDayRemaining,
  capReferralCrystals,
  ensureGoldSummonDay,
  goldSummonLeft,
  publicGoldSummonStatus,
  referralMeetsQualification,
  isNewcomerAccount,
  capOfflineSeconds,
};
