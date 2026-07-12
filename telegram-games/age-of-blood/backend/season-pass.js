/**
 * Дневной сезонный пропуск (Season Pass) — 30 дней × 3 дорожки (FREE / GOLD / DIAMOND).
 * По образцу Pixlands: каждый день открывает награду в каждой купленной дорожке.
 * Валюты: gold 🪙 (мягкая), crystals 💎 (алмазы, премиум). Пассы покупаются за алмазы.
 *
 * Server-authoritative: текущий день, владение пассом и отметки «получено» живут на бэкенде.
 * Модуль — чистый (конфиг + учёт); фактическая выдача героев/шмота/ресурсов — в server.js.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const SEASON_PASS_LENGTH = 30;
const SEASON_PASS_EPOCH = Date.parse('2026-01-01T00:00:00Z');

const GOLD_PASS_PRICE = 490;      // 💎
const DIAMOND_PASS_PRICE = 2000;  // 💎
const CLAIM_ALL_COST = 1500;      // 💎 — забрать все доступные награды разом

/** Собирает таблицу 30 дней. Вехи по ТЗ: день 1 — герои, 10 — шмот, 20 — призывы, 30 — финал. */
function buildSeasonPassDays() {
  const days = [];
  const diamondCrystalByDay = { 5: 100, 8: 100, 12: 100, 15: 200, 18: 100, 22: 200, 25: 200, 28: 100 };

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
      diamond = { gear: 'legendary' };
    } else if (d === 20) {
      free = { summonCards: 10 };
      gold = { summonCards: 5, hero: 'legendary' };
      diamond = { summonCards: 10, crystals: 100 };
    } else if (d === 30) {
      // Финал сезона — крупный куш.
      free = { gold: 60000, summonCards: 5 };
      gold = { hero: 'legendary', gear: 'legendary' };
      diamond = { hero: 'mythic', gear: 'legendary', crystals: 500 };
    } else {
      const g = 3000 + d * 400;
      free = { gold: g };
      if (d % 3 === 0) free.wood = 2000 + d * 150;
      else if (d % 3 === 1) free.stone = 1500 + d * 120;
      else free.heroDust = 8 + Math.floor(d / 3);

      gold = { gold: g * 2, wood: 3000 + d * 200 };
      if (d % 4 === 0) gold.summonCards = 2;
      else gold.heroDust = 12 + Math.floor(d / 2);

      diamond = { gold: g * 3, stone: 3000 + d * 200 };
      if (diamondCrystalByDay[d]) diamond.crystals = diamondCrystalByDay[d];
      if (d % 6 === 0) diamond.summonCards = 3;
    }

    days.push({ day: d, free, gold, diamond });
  }
  return days;
}

const SEASON_PASS_DAYS = buildSeasonPassDays();
const TRACKS = ['free', 'gold', 'diamond'];

function seasonPassInfo(now = Date.now()) {
  const daysSince = Math.max(0, Math.floor((now - SEASON_PASS_EPOCH) / DAY_MS));
  const seasonIndex = Math.floor(daysSince / SEASON_PASS_LENGTH);
  const dayIndex = daysSince % SEASON_PASS_LENGTH;       // 0..29
  const currentDay = dayIndex + 1;                        // 1..30
  const startAt = SEASON_PASS_EPOCH + seasonIndex * SEASON_PASS_LENGTH * DAY_MS;
  const endAt = startAt + SEASON_PASS_LENGTH * DAY_MS;
  return {
    seasonPassId: `sp${seasonIndex}`,
    seasonIndex,
    currentDay,
    totalDays: SEASON_PASS_LENGTH,
    startAt,
    endAt,
    msRemaining: Math.max(0, endAt - now),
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
    goldPrice: GOLD_PASS_PRICE,
    diamondPrice: DIAMOND_PASS_PRICE,
    claimAllCost: CLAIM_ALL_COST,
    unclaimedCount: unclaimed,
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

function passPrice(tier) {
  if (tier === 'gold') return GOLD_PASS_PRICE;
  if (tier === 'diamond') return DIAMOND_PASS_PRICE;
  return null;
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
  passPrice,
};
