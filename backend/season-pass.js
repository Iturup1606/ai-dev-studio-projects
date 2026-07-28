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
const SEASON_PASS_LENGTH = 30;

// НЕ цена продажи (пассы продаются за USD в магазине) — экономический бюджет
// дорожки в 💎 для гейта «пропуск не печатает премиум-валюту»: симулятор
// (season-economy-simulator.js) и game-season.test.js держат возврат алмазов
// ниже 25% от этой величины.
const GOLD_PASS_PRICE = 900;      // 💎-бюджет дорожки gold
const DIAMOND_PASS_PRICE = 2400;  // 💎-бюджет дорожки diamond
const CLAIM_ALL_COST = 0;         // Получение уже заработанных наград всегда бесплатно.

/** Собирает таблицу 30 дней. Вехи по ТЗ: день 1 — герои, 10 — шмот, 20 — призывы, 30 — финал. */
function buildSeasonPassDays() {
  const days = [];
  // Возврат алмазов держим ниже 25% от 💎-бюджета дорожки — это защитный гейт в
  // season-economy-simulator: пропуск не должен печатать премиум-валюту.
  // Diamond: 550 из 2400 вместе с днём 20 (22,9%). Gold не возвращал НИЧЕГО — теперь
  // 200 из 900 (22,2%), иначе покупка не окупается ничем премиальным.
  const diamondCrystalByDay = { 5: 75, 8: 75, 12: 75, 18: 75, 25: 75, 28: 75 };
  const goldCrystalByDay = { 6: 40, 13: 40, 19: 40, 24: 40, 27: 40 };

  for (let d = 1; d <= SEASON_PASS_LENGTH; d += 1) {
    let free;
    let gold;
    let diamond;

    if (d === 1) {
      free = { hero: 'rare' };
      gold = { hero: 'epic' };
      diamond = { hero: 'legendary' };
    } else if (d === 10) {
      free = { gear: 'rare' };
      gold = { gear: 'epic' };
      diamond = { gear: 'epic', heroDust: 80 };
    } else if (d === 14) {
      // Первая гарантированная легендарная экипировка появляется в середине сезона,
      // чтобы игрок успел использовать её до сброса.
      free = { gear: 'epic' };
      gold = { gear: 'epic', summonCards: 3 };
      diamond = { gear: 'legendary' };
    } else if (d === 20) {
      free = { summonCards: 10 };
      gold = { summonCards: 5, heroDust: 40 };
      diamond = { summonCards: 10, crystals: 100 };
    } else if (d === 30) {
      // Финал сезона даёт только сохраняемые награды: герои переживают сезонный сброс.
      free = { hero: 'rare' };
      gold = { hero: 'epic' };
      diamond = { hero: 'legendary' };
    } else {
      const g = 3000 + d * 400;
      free = { gold: g };
      if (d % 3 === 0) free.wood = 2000 + d * 150;
      else if (d % 3 === 1) free.stone = 1500 + d * 120;
      else free.heroDust = 8 + Math.floor(d / 3);

      // Аналогично gold: без камня платная дорожка проигрывала бесплатной,
      // которая раздаёт камень каждый третий день.
      gold = { gold: g * 2, wood: 3000 + d * 200, stone: 2000 + d * 150 };
      if (goldCrystalByDay[d]) gold.crystals = goldCrystalByDay[d];
      if (d % 4 === 0) gold.summonCards = 2;
      else gold.heroDust = 12 + Math.floor(d / 2);

      // Дорожка diamond раньше давала только камень, из-за чего покупатель
      // самой дорогой дорожки оставался вообще без дерева, которое было у более
      // дешёвой gold. Верхняя дорожка должна перекрывать нижнюю целиком.
      diamond = { gold: g * 3, stone: 3000 + d * 200, wood: 3000 + d * 200 };
      if (diamondCrystalByDay[d]) diamond.crystals = diamondCrystalByDay[d];
      if (d % 6 === 0) diamond.summonCards = 3;
      // Раньше пыль на дорожке diamond не начислялась вовсе: за 2400💎 игрок
      // получал 80 пыли против 410 на дорожке за 900💎. Дорожка дороже —
      // значит не должна проигрывать более дешёвой ни по одной валюте.
      else diamond.heroDust = 18 + Math.floor(d / 2);
    }

    // Каждая пятая ступень подпитывает Древо мастерства.
    if (d % 5 === 0 && d !== 30) {
      free.bloodRubies = (free.bloodRubies || 0) + 10;
      gold.bloodRubies = (gold.bloodRubies || 0) + 25;
      diamond.bloodRubies = (diamond.bloodRubies || 0) + 50;
    }

    days.push({ day: d, free, gold, diamond });
  }
  return days;
}

const SEASON_PASS_DAYS = buildSeasonPassDays();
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
    user.seasonPass = { seasonId: info.seasonPassId, tier: 'free', claimed: emptyClaimed() };
  }
  const sp = user.seasonPass;
  if (sp.seasonId !== info.seasonPassId) {
    // Новый сезон — сброс дорожки и отметок (пассы покупаются заново каждый сезон).
    sp.seasonId = info.seasonPassId;
    sp.tier = 'free';
    sp.claimed = emptyClaimed();
  }
  if (!['free', 'gold', 'diamond'].includes(sp.tier)) sp.tier = 'free';
  if (!sp.claimed || typeof sp.claimed !== 'object') sp.claimed = emptyClaimed();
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

function rewardForDay(day, track) {
  const cfg = SEASON_PASS_DAYS.find((d) => d.day === day);
  if (!cfg) return null;
  return cfg[track] || null;
}

/** Полное состояние пропуска для UI. */
function publicSeasonPass(user, now = Date.now()) {
  ensureSeasonPassUser(user, now);
  const info = seasonPassInfo(now);
  const sp = user.seasonPass;
  const claimed = sp.claimed;

  let unclaimed = 0;
  const days = SEASON_PASS_DAYS.map((cfg) => {
    const unlocked = cfg.day <= info.currentDay;
    const cell = { day: cfg.day, unlocked };
    for (const tr of TRACKS) {
      const reward = cfg[tr] || null;
      const isClaimed = claimed[tr].includes(cfg.day);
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
    days,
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
function canClaimSeasonPass(user, day, track, now = Date.now()) {
  ensureSeasonPassUser(user, now);
  if (!TRACKS.includes(track)) return { ok: false, status: 400, error: 'Неизвестная дорожка' };
  const dayNum = Number(day);
  const info = seasonPassInfo(now);
  if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > SEASON_PASS_LENGTH) {
    return { ok: false, status: 400, error: 'Неверный день' };
  }
  if (dayNum > info.currentDay) return { ok: false, status: 400, error: 'День ещё не открыт' };
  if (!trackOwned(user, track)) {
    return { ok: false, status: 403, error: track === 'diamond' ? 'Нужен Diamond Pass' : 'Нужен Gold Pass' };
  }
  if (user.seasonPass.claimed[track].includes(dayNum)) {
    return { ok: false, status: 400, error: 'Награда уже получена' };
  }
  const reward = rewardForDay(dayNum, track);
  if (!reward) return { ok: false, status: 400, error: 'Нет награды в этот день' };
  return { ok: true, reward, day: dayNum, track };
}

function markSeasonPassClaimed(user, day, track) {
  ensureSeasonPassUser(user);
  const arr = user.seasonPass.claimed[track];
  if (!arr.includes(Number(day))) arr.push(Number(day));
}

/** Список всех сейчас-доступных незабранных наград (для «забрать всё»). */
function pendingSeasonPassClaims(user, now = Date.now()) {
  ensureSeasonPassUser(user, now);
  const info = seasonPassInfo(now);
  const out = [];
  for (const cfg of SEASON_PASS_DAYS) {
    if (cfg.day > info.currentDay) break;
    for (const tr of TRACKS) {
      if (!trackOwned(user, tr)) continue;
      if (!cfg[tr]) continue;
      if (user.seasonPass.claimed[tr].includes(cfg.day)) continue;
      out.push({ day: cfg.day, track: tr, reward: cfg[tr] });
    }
  }
  return out;
}

module.exports = {
  SEASON_PASS_DAYS,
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
};
