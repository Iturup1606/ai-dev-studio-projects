/**
 * Territory mines — capture, manual collect, passive auto-collect.
 */

// Ставка добычи зависит не от ресурса, а от УРОВНЯ шахты: на карте у каждого
// ресурса две площадки — простая (ур. 1) и улучшенная (ур. 2). За полный цикл
// в TERRITORY_CAP_HOURS часов шахта отдаёт TERRITORY_TIER_YIELD[tier].
const TERRITORY_CAP_HOURS = 4;
// 1.4.2: добыча снижена ÷6 ([240000, 480000] → [40000, 80000]). Старые ставки
// (60–120К/час на слот) доминировали над всей экономикой и позволяли выкачать
// все здания за 17–26 дней сезона вместо дизайн-цели ~38% прогресса.
// Соотношение тир2 = 2 × тир1 сохранено (инвариант тестов).
const TERRITORY_TIER_YIELD = [40000, 80000];

const TERRITORY_TYPES = {
  gold: { guardBaseHp: 1600, resIcon: '🪙' },
  wood: { guardBaseHp: 1400, resIcon: '🪵' },
  stone: { guardBaseHp: 1300, resIcon: '🪨' },
  iron: { guardBaseHp: 1420, resIcon: '⚙️' },
};

/** Уровень шахты по индексу слота: 0 → ур.1, всё остальное → ур.2. */
function territoryTier(slotIndex) {
  return Math.min(1, Math.max(0, Number(slotIndex) || 0));
}

/** Добыча шахты в час (без множителей игрока). */
function territoryRate(slotIndex) {
  return TERRITORY_TIER_YIELD[territoryTier(slotIndex)] / TERRITORY_CAP_HOURS;
}

/** Индекс слота из ключа вида `${resType}_${index}`. */
function slotIndexFromKey(slotKey) {
  const n = parseInt(String(slotKey).split('_').pop(), 10);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Монстры внутри шахты. Ур.1 — средние по силе, ур.2 — сильные: чтобы сесть
 * на жирную шахту, нужен по-настоящему прокачанный отряд.
 */
const TERRITORY_GUARD_TIERS = [
  { label: 'medium', count: 2, hpMult: 1.0, statMult: 1.0, levelBase: 12 },
  { label: 'strong', count: 3, hpMult: 2.6, statMult: 1.75, levelBase: 24 },
];

function territoryGuardTier(slotIndex) {
  return TERRITORY_GUARD_TIERS[territoryTier(slotIndex)];
}

/**
 * Штраф за досрочный отзыв отряда. Цикл — 4 часа; чем раньше снимаешь отряд,
 * тем больше добытого пропадает. Полный цикл отработан — штрафа нет.
 * До 2 ч — теряется 50%, на 3-м часу — 35%, на последнем — 25%.
 */
const TERRITORY_RECALL_PENALTY = [
  { beforeHours: 2, pct: 0.50 },
  { beforeHours: 3, pct: 0.35 },
  { beforeHours: TERRITORY_CAP_HOURS, pct: 0.25 },
];

/** Доля добытого, которая сгорит при отзыве отряда прямо сейчас. */
function recallPenaltyPct(slot, now = Date.now()) {
  if (!slot?.claimed || !slot.claimedAt) return 0;
  const hours = (now - slot.claimedAt) / 3600000;
  for (const step of TERRITORY_RECALL_PENALTY) {
    if (hours < step.beforeHours) return step.pct;
  }
  return 0;
}

const TERRITORY_MAX_SLOTS = 6;
// Ручной сбор больше не даёт надбавку: цифры 240К/480К за цикл — это ровно то,
// что игрок забирает с шахты, без «скрытых» +15%.
const TERRITORY_MANUAL_COLLECT_BONUS = 1;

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

function territoryCollectBonus(user, caps) {
  const woodPct = caps.wood > 0 ? (user.resources.wood || 0) / caps.wood : 1;
  const stonePct = caps.stone > 0 ? (user.resources.stone || 0) / caps.stone : 1;
  const avg = (woodPct + stonePct) / 2;
  return avg < 0.5 ? 1.1 : 1;
}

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

function territorySlotPendingMs(slot, resType, mult, slotIndex = 0) {
  const empty = { pending: 0, effectiveMs: 0, capMs: TERRITORY_CAP_HOURS * 3600000, rate: 0 };
  if (!slot?.claimed || !slot.claimedAt) return empty;
  if (!TERRITORY_TYPES[resType]) return empty;
  const rate = territoryRate(slotIndex);
  const elapsedMs = Date.now() - slot.claimedAt;
  const capMs = TERRITORY_CAP_HOURS * 3600000;
  const effectiveMs = Math.min(capMs, Math.max(0, elapsedMs));
  const pending = (effectiveMs / 3600000) * rate * mult;
  return { pending: Math.floor(pending), effectiveMs, capMs, rate };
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

  for (const [slotKey, slot] of Object.entries(user.territory || {})) {
    if (!slot?.claimed) continue;
    const resType = helpers.normalizeResourceKey(slot.resType);
    if (!TERRITORY_TYPES[resType]) continue;
    out[resType] += (territoryRate(slotIndexFromKey(slotKey)) / 3600) * mult * autoPct;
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

  for (const [slotKey, slot] of Object.entries(user.territory || {})) {
    if (!slot?.claimed) continue;
    const resType = helpers.normalizeResourceKey(slot.resType);
    if (!TERRITORY_TYPES[resType]) continue;
    const rate = territoryRate(slotIndexFromKey(slotKey));

    const slotInfo = territorySlotPendingMs(slot, resType, mult, slotIndexFromKey(slotKey));
    if (slotInfo.pending <= 0) continue;

    const autoPerSec = (rate / 3600) * mult * autoPct;
    const autoAmount = Math.min(slotInfo.pending, Math.floor(autoPerSec * sec));
    if (autoAmount <= 0) continue;

    helpers.normalizeUserResources(user);
    user.resources[resType] = (user.resources[resType] || 0) + autoAmount;
    collected[resType] = (collected[resType] || 0) + autoAmount;
    total += autoAmount;

    const hoursDrained = autoAmount / (rate * mult);
    slot.claimedAt = Math.min(now, (slot.claimedAt || now) + hoursDrained * 3600000);
  }

  return { collected, total };
}

function computeManualCollectAmount(user, slot, resType, helpers, slotIndex = 0) {
  const caps = {
    wood: helpers.woodCapFor(user),
    stone: helpers.stoneCapFor(user),
  };
  const mult = territoryMultiplier(user, caps, helpers.getResearchEffect);
  if (!TERRITORY_TYPES[resType] || !slot?.claimed) return 0;
  const hoursElapsed = Math.min(TERRITORY_CAP_HOURS, (Date.now() - slot.claimedAt) / 3600000);
  return Math.floor(hoursElapsed * territoryRate(slotIndex) * mult * TERRITORY_MANUAL_COLLECT_BONUS);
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

  for (const [slotKey, slot] of Object.entries(user.territory || {})) {
    if (!slot?.claimed) continue;
    const resType = helpers.normalizeResourceKey(slot.resType);
    const info = territorySlotPendingMs(slot, resType, mult, slotIndexFromKey(slotKey));
    const manualAmt = Math.floor(info.pending * TERRITORY_MANUAL_COLLECT_BONUS);
    pendingManual += manualAmt;
    byType[resType] = (byType[resType] || 0) + manualAmt;
    if (info.effectiveMs >= info.capMs) fullSlots += 1;
  }

  const grossHourly = Object.entries(user.territory || {}).reduce((sum, [slotKey, slot]) => {
    if (!slot?.claimed) return sum;
    if (!TERRITORY_TYPES[helpers.normalizeResourceKey(slot.resType)]) return sum;
    return sum + territoryRate(slotIndexFromKey(slotKey));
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
  TERRITORY_TIER_YIELD,
  territoryTier,
  territoryRate,
  territoryCollectBonus,
  TERRITORY_GUARD_TIERS,
  territoryGuardTier,
  TERRITORY_RECALL_PENALTY,
  recallPenaltyPct,
  slotIndexFromKey,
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
