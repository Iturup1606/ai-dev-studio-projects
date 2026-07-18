/**
 * Territory mines — capture, manual collect, passive auto-collect.
 */
const { territoryCollectBonus } = require('./economy-features');
const { ECON_SCALE } = require('./economy');

// Ставки добычи (в час) масштабированы ×ECON_SCALE вместе с ценами/доходом.
const TERRITORY_TYPES = {
  gold: { rate: 180 * ECON_SCALE, guardBaseHp: 1600, resIcon: '🪙' },
  wood: { rate: 140 * ECON_SCALE, guardBaseHp: 1400, resIcon: '🪵' },
  stone: { rate: 110 * ECON_SCALE, guardBaseHp: 1300, resIcon: '🪨' },
  iron: { rate: 124 * ECON_SCALE, guardBaseHp: 1420, resIcon: '⚙️' },
};

const TERRITORY_MAX_SLOTS = 6;
const TERRITORY_CAP_HOURS = 8;
const TERRITORY_MANUAL_COLLECT_BONUS = 1.15;

const TERRITORY_GUARD_NAMES = [
  'Полевой Страж', 'Горный Страж', 'Рудничный Голем',
  'Теневой Хранитель', 'Лесной Дух', 'Каменный Титан',
];

// Боевые спрайты стражей — из имеющихся monsters/battle-stance/*.webp (по имени),
// иначе страж рендерился чёрным квадратом (нет monsterId → нет картинки).
const TERRITORY_GUARD_MONSTERS = [
  'orc',            // Полевой Страж
  'minotaur',       // Горный Страж
  'tomb-guardian',  // Рудничный Голем
  'shadow_wolf',    // Теневой Хранитель
  'ghost',          // Лесной Дух
  'gargoyle',       // Каменный Титан
];

/** Castle level → share of territory rate that drips passively. */
const AUTO_COLLECT_CASTLE_TIERS = [
  { minCastle: 2, pct: 0.22 },
  { minCastle: 3, pct: 0.32 },
  { minCastle: 5, pct: 0.45 },
  { minCastle: 7, pct: 0.58 },
  { minCastle: 9, pct: 0.70 },
];

function territoryMultiplier(user, caps, getResearchEffect) {
  const excavationBonus = getResearchEffect ? getResearchEffect(user, 'excavation') : 0;
  const collectMult = territoryCollectBonus(user, caps);
  return (1 + excavationBonus) * collectMult;
}

function territoryAutoCollectPct(user, { getVipTier, getResearchEffect } = {}) {
  const castleLevel = user.castleLevel || 1;
  let pct = 0;
  for (const tier of AUTO_COLLECT_CASTLE_TIERS) {
    if (castleLevel >= tier.minCastle) pct = tier.pct;
  }
  const excavationTier = (user.research && user.research.excavation) || 0;
  pct += excavationTier * 0.06;
  const vipBonus = getVipTier ? (getVipTier(user).bonusIncome || 0) : 0;
  pct += vipBonus * 0.5;
  return Math.min(0.8, pct);
}

function territorySlotPendingMs(slot, resType, mult) {
  const empty = { pending: 0, effectiveMs: 0, capMs: TERRITORY_CAP_HOURS * 3600000, rate: 0 };
  if (!slot?.claimed || !slot.claimedAt) return empty;
  const type = TERRITORY_TYPES[resType];
  if (!type) return empty;
  const elapsedMs = Date.now() - slot.claimedAt;
  const capMs = TERRITORY_CAP_HOURS * 3600000;
  const effectiveMs = Math.min(capMs, Math.max(0, elapsedMs));
  const pending = (effectiveMs / 3600000) * type.rate * mult;
  return { pending: Math.floor(pending), effectiveMs, capMs, rate: type.rate };
}

function calcTerritoryPassivePerSec(user, helpers) {
  const autoPct = territoryAutoCollectPct(user, helpers);
  const out = { gold: 0, wood: 0, stone: 0, iron: 0 };
  if (autoPct <= 0) return out;

  const caps = {
    wood: helpers.woodCapFor(user),
    stone: helpers.stoneCapFor(user),
  };
  const mult = territoryMultiplier(user, caps, helpers.getResearchEffect);

  for (const slot of Object.values(user.territory || {})) {
    if (!slot?.claimed) continue;
    const resType = helpers.normalizeResourceKey(slot.resType);
    const type = TERRITORY_TYPES[resType];
    if (!type) continue;
    out[resType] += (type.rate / 3600) * mult * autoPct;
  }
  return out;
}

function applyTerritoryAutoCollect(user, sec, helpers) {
  const autoPct = territoryAutoCollectPct(user, helpers);
  if (autoPct <= 0 || sec <= 0) return { collected: {}, total: 0 };

  const caps = {
    wood: helpers.woodCapFor(user),
    stone: helpers.stoneCapFor(user),
  };
  const mult = territoryMultiplier(user, caps, helpers.getResearchEffect);
  const collected = {};
  let total = 0;
  const now = Date.now();

  for (const slot of Object.values(user.territory || {})) {
    if (!slot?.claimed) continue;
    const resType = helpers.normalizeResourceKey(slot.resType);
    const type = TERRITORY_TYPES[resType];
    if (!type) continue;

    const slotInfo = territorySlotPendingMs(slot, resType, mult);
    if (slotInfo.pending <= 0) continue;

    const autoPerSec = (type.rate / 3600) * mult * autoPct;
    const autoAmount = Math.min(slotInfo.pending, Math.floor(autoPerSec * sec));
    if (autoAmount <= 0) continue;

    helpers.normalizeUserResources(user);
    user.resources[resType] = (user.resources[resType] || 0) + autoAmount;
    collected[resType] = (collected[resType] || 0) + autoAmount;
    total += autoAmount;

    const hoursDrained = autoAmount / (type.rate * mult);
    slot.claimedAt = Math.min(now, (slot.claimedAt || now) + hoursDrained * 3600000);
  }

  return { collected, total };
}

function computeManualCollectAmount(user, slot, resType, helpers) {
  const caps = {
    wood: helpers.woodCapFor(user),
    stone: helpers.stoneCapFor(user),
  };
  const mult = territoryMultiplier(user, caps, helpers.getResearchEffect);
  const type = TERRITORY_TYPES[resType];
  if (!type || !slot?.claimed) return 0;
  const hoursElapsed = Math.min(TERRITORY_CAP_HOURS, (Date.now() - slot.claimedAt) / 3600000);
  return Math.floor(hoursElapsed * type.rate * mult * TERRITORY_MANUAL_COLLECT_BONUS);
}

function publicTerritoryState(user, helpers) {
  const autoPct = territoryAutoCollectPct(user, helpers);
  const perSec = calcTerritoryPassivePerSec(user, helpers);
  const caps = {
    wood: helpers.woodCapFor(user),
    stone: helpers.stoneCapFor(user),
  };
  const mult = territoryMultiplier(user, caps, helpers.getResearchEffect);

  let pendingManual = 0;
  let fullSlots = 0;
  const owned = Object.values(user.territory || {}).filter((s) => s?.claimed).length;
  const byType = { gold: 0, wood: 0, stone: 0, iron: 0 };

  for (const slot of Object.values(user.territory || {})) {
    if (!slot?.claimed) continue;
    const resType = helpers.normalizeResourceKey(slot.resType);
    const info = territorySlotPendingMs(slot, resType, mult);
    const manualAmt = Math.floor(info.pending * TERRITORY_MANUAL_COLLECT_BONUS);
    pendingManual += manualAmt;
    byType[resType] = (byType[resType] || 0) + manualAmt;
    if (info.effectiveMs >= info.capMs) fullSlots += 1;
  }

  const grossHourly = Object.values(user.territory || {}).reduce((sum, slot) => {
    if (!slot?.claimed) return sum;
    const t = TERRITORY_TYPES[helpers.normalizeResourceKey(slot.resType)];
    return sum + (t ? t.rate : 0);
  }, 0);

  const castleLevel = user.castleLevel || 1;
  const nextTier = AUTO_COLLECT_CASTLE_TIERS.find((t) => castleLevel < t.minCastle);

  return {
    autoCollectPct: Math.round(autoPct * 100),
    manualBonusPct: Math.round((TERRITORY_MANUAL_COLLECT_BONUS - 1) * 100),
    passivePerHour: Object.fromEntries(
      Object.entries(perSec).map(([k, v]) => [k, Math.round(v * 3600)]),
    ),
    grossPerHour: grossHourly,
    pendingManual,
    pendingByType: byType,
    ownedSlots: owned,
    fullSlots,
    capHours: TERRITORY_CAP_HOURS,
    nextAutoUnlock: nextTier
      ? { castleLevel: nextTier.minCastle, pct: Math.round(nextTier.pct * 100) }
      : null,
    autoUnlocked: autoPct > 0,
  };
}

function mergeIncomeWithTerritory(buildingIncome, territoryPerSec) {
  return {
    gold: buildingIncome.gold + (territoryPerSec.gold || 0),
    wood: buildingIncome.wood + (territoryPerSec.wood || 0),
    stone: buildingIncome.stone + (territoryPerSec.stone || 0),
    iron: (buildingIncome.iron || 0) + (territoryPerSec.iron || 0),
    crystals: buildingIncome.crystals || 0,
    territory: territoryPerSec,
  };
}

module.exports = {
  TERRITORY_TYPES,
  TERRITORY_MAX_SLOTS,
  TERRITORY_CAP_HOURS,
  TERRITORY_MANUAL_COLLECT_BONUS,
  TERRITORY_GUARD_NAMES,
  TERRITORY_GUARD_MONSTERS,
  AUTO_COLLECT_CASTLE_TIERS,
  territoryAutoCollectPct,
  territoryMultiplier,
  territorySlotPendingMs,
  calcTerritoryPassivePerSec,
  applyTerritoryAutoCollect,
  computeManualCollectAmount,
  publicTerritoryState,
  mergeIncomeWithTerritory,
};
