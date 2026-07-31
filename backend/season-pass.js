/**
 * Дневной сезонный пропуск (Season Pass) — 30 дней × 3 дорожки (FREE / GOLD / DIAMOND).
 * По образцу Pixlands: каждый день открывает награду в каждой купленной дорожке.
 * Валюты наград: gold 🪙 (мягкая), crystals 💎 (алмазы, премиум).
 * Пассы покупаются за РЕАЛЬНЫЕ деньги (USD) в Real Shop — товары
 * season_pass_gold/season_pass_diamond в shop-catalog.js; цен в алмазах нет.
 *
 * Server-authoritative: текущий день, владение пассом и отметки «получено» живут на бэкенде.
 * Модуль — чистый (конфиг + учёт); фактическая выдача героев/шмота/ресурсов — в server.js.
 */

const { currentGameSeason, buildSeasonResetPreview } = require('./game-season');
const levels = require('./season-pass-levels');
const SEASON_PASS_LENGTH = 30;

// НЕ цена продажи (пассы продаются за USD в магазине) — экономический бюджет
// дорожки в 💎 для гейта «пропуск не печатает премиум-валюту»: симулятор
// (season-economy-simulator.js) и game-season.test.js держат возврат алмазов
// ниже 25% от этой величины.
const GOLD_PASS_PRICE = 900;      // 💎-бюджет дорожки gold
const DIAMOND_PASS_PRICE = 2400;  // 💎-бюджет дорожки diamond
const CLAIM_ALL_COST = 0;         // Получение уже заработанных наград всегда бесплатно.

const TRACKS = ['free', 'gold', 'diamond'];

function seasonPassInfo(now = Date.now()) {
  const gameSeason = currentGameSeason(now);
  return {
    seasonPassId: `sp_${gameSeason.seasonId}`,
    seasonIndex: gameSeason.seasonIndex,
    currentDay: gameSeason.currentDay,
    totalDays: SEASON_PASS_LENGTH,
    startAt: gameSeason.startAt,
    endAt: gameSeason.endAt,
    msRemaining: gameSeason.msRemaining,
  };
}

function emptyClaimed() {
  return { free: [], gold: [], diamond: [] };
}

function ensureSeasonPassUser(user, now = Date.now()) {
  if (!user) return user;
  const info = seasonPassInfo(now);
  if (!user.seasonPass || typeof user.seasonPass !== 'object') {
    user.seasonPass = { seasonId: info.seasonPassId, tier: 'free', xp: 0, xpLog: [], claimed: emptyClaimed() };
  }
  const sp = user.seasonPass;
  // Опыта в пропуске больше нет: дни открывает календарь (1.9.29). Поле
  // оставлено нулём ради старых сохранений — иначе они падали бы на NaN.
  if (typeof sp.xp !== 'number' || !Number.isFinite(sp.xp)) sp.xp = 0;
  // Купленная дорожка запоминается один раз и переживает и сезон, и переезд.
  if (!sp.purchasedTier && ['gold', 'diamond'].includes(sp.tier)) sp.purchasedTier = sp.tier;

  if (sp.seasonId !== info.seasonPassId) {
    // Новый сезон — прогресс и отметки обнуляются, но КУПЛЕННАЯ дорожка
    // остаётся (1.9.28, решение владельца: «кто купил пассы — у тех новый пасс
    // будет доступен»). Иначе деньги, уплаченные за Gold/Diamond, сгорали бы
    // вместе с сезоном.
    sp.seasonId = info.seasonPassId;
    sp.tier = sp.purchasedTier && ['gold', 'diamond'].includes(sp.purchasedTier) ? sp.purchasedTier : 'free';
    sp.xp = 0;
    sp.xpLog = [];
    sp.bonusClaimed = 0;
    sp.bonusDay = '';
    sp.claimed = emptyClaimed();
  }
  if (!['free', 'gold', 'diamond'].includes(sp.tier)) sp.tier = 'free';
  if (!sp.claimed || typeof sp.claimed !== 'object') sp.claimed = emptyClaimed();
  if (!Array.isArray(sp.xpLog)) sp.xpLog = [];
  if (typeof sp.bonusClaimed !== 'number') sp.bonusClaimed = 0;
  if (typeof sp.bonusDay !== 'string') sp.bonusDay = '';
  for (const tr of TRACKS) if (!Array.isArray(sp.claimed[tr])) sp.claimed[tr] = [];
  return user;
}

function ownsGold(user) {
  const tier = user?.seasonPass?.tier;
  return tier === 'gold' || tier === 'diamond';
}
function ownsDiamond(user) {
  return user?.seasonPass?.tier === 'diamond';
}

function trackOwned(user, track) {
  if (track === 'free') return true;
  if (track === 'gold') return ownsGold(user);
  if (track === 'diamond') return ownsDiamond(user);
  return false;
}

/** Награда дня на дорожке — тонкая обёртка над таблицей. */
function rewardForDay(day, track) {
  return levels.rewardForLevel(day, track);
}

/** Полное состояние пропуска для UI (1.9.28: строки — уровни, не дни). */
function publicSeasonPass(user, now = Date.now()) {
  ensureSeasonPassUser(user, now);
  const info = seasonPassInfo(now);
  const sp = user.seasonPass;
  const claimed = sp.claimed;

  let unclaimed = 0;
  const rows = levels.SEASON_PASS_LEVELS.map((cfg) => {
    // Покупка РЕТРОАКТИВНА: день открыт календарём, дорожка — тарифом,
    // поэтому купивший Gold в середине сезона сразу видит всё прошедшее.
    const unlocked = cfg.level <= info.currentDay;
    const cell = { level: cfg.level, unlocked };
    for (const tr of TRACKS) {
      const reward = cfg[tr] || null;
      const isClaimed = claimed[tr].includes(cfg.level);
      const claimable = unlocked && trackOwned(user, tr) && !isClaimed && !!reward;
      if (claimable) unclaimed += 1;
      cell[tr] = { reward, claimed: isClaimed, claimable };
    }
    return cell;
  });

  return {
    ...info,
    tier: sp.tier,
    goldOwned: ownsGold(user),
    diamondOwned: ownsDiamond(user),
    claimAllCost: CLAIM_ALL_COST,
    unclaimedCount: unclaimed,
    resetPreview: buildSeasonResetPreview(user, info.endAt + 1),
    // Строки пропуска: одна на день сезона.
    maxLevel: levels.LEVELS,
    levels: rows,
    // days — прежнее имя поля: старый клиент не должен упасть до обновления.
    days: rows,
  };
}

/** Краткая сводка для бейджа на главной (без всей таблицы). */
function seasonPassSummary(user, now = Date.now()) {
  const full = publicSeasonPass(user, now);
  return {
    currentDay: full.currentDay,
    totalDays: full.totalDays,
    tier: full.tier,
    unclaimedCount: full.unclaimedCount,
    msRemaining: full.msRemaining,
  };
}

/** Валидация одного клейма. Возвращает { ok, reward } либо { ok:false, status, error }. */
function canClaimSeasonPass(user, level, track, now = Date.now()) {
  ensureSeasonPassUser(user, now);
  if (!TRACKS.includes(track)) return { ok: false, status: 400, error: 'Неизвестная дорожка' };
  const lvl = Number(level);
  if (!Number.isInteger(lvl) || lvl < 1 || lvl > levels.LEVELS) {
    return { ok: false, status: 400, error: 'Неверный день' };
  }
  if (lvl > seasonPassInfo(now).currentDay) return { ok: false, status: 400, error: 'День ещё не открыт' };
  if (!trackOwned(user, track)) {
    return { ok: false, status: 403, error: track === 'diamond' ? 'Нужен Diamond Pass' : 'Нужен Gold Pass' };
  }
  if (user.seasonPass.claimed[track].includes(lvl)) {
    return { ok: false, status: 400, error: 'Награда уже получена' };
  }
  const reward = levels.rewardForLevel(lvl, track);
  if (!reward) return { ok: false, status: 400, error: 'Нет награды в этот день' };
  // day оставлен для обратной совместимости вызывающего кода (идемпотентность
  // строит claimId из этого поля).
  return { ok: true, reward, level: lvl, day: lvl, track };
}

function markSeasonPassClaimed(user, level, track) {
  ensureSeasonPassUser(user);
  const arr = user.seasonPass.claimed[track];
  if (!arr.includes(Number(level))) arr.push(Number(level));
}

/** Список всех сейчас-доступных незабранных наград (для «забрать всё»). */
function pendingSeasonPassClaims(user, now = Date.now()) {
  ensureSeasonPassUser(user, now);
  const today = seasonPassInfo(now).currentDay;
  const out = [];
  for (const cfg of levels.SEASON_PASS_LEVELS) {
    if (cfg.level > today) break;
    for (const tr of TRACKS) {
      if (!trackOwned(user, tr)) continue;
      if (!cfg[tr]) continue;
      if (user.seasonPass.claimed[tr].includes(cfg.level)) continue;
      out.push({ level: cfg.level, day: cfg.level, track: tr, reward: cfg[tr] });
    }
  }
  return out;
}

module.exports = {
  SEASON_PASS_LENGTH,
  GOLD_PASS_PRICE,
  DIAMOND_PASS_PRICE,
  CLAIM_ALL_COST,
  seasonPassInfo,
  ensureSeasonPassUser,
  publicSeasonPass,
  seasonPassSummary,
  canClaimSeasonPass,
  markSeasonPassClaimed,
  pendingSeasonPassClaims,
  trackOwned,
  ownsGold,
  ownsDiamond,
  rewardForDay,
  SEASON_PASS_LEVELS: levels.SEASON_PASS_LEVELS,
  LEVELS: levels.LEVELS,
};
