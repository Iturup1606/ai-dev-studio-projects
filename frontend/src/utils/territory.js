// ECON_SCALE=10 — мягкие валюты масштабированы; держим в синхроне с backend/economy.js.
export const ECON_SCALE_UI = 10;
// Держим в синхроне с backend/territory.js: добыча зависит от УРОВНЯ шахты,
// а не от ресурса. За полный цикл в 4 часа: ур.1 → 240К, ур.2 → 480К.
export const TERRITORY_CAP_HOURS_UI = 4;
// 1.4.2: синхронно с backend/territory.js (добыча снижена ÷6).
export const TERRITORY_TIER_YIELD_UI = [40000, 80000];

/** Ставка шахты в час по индексу слота (0 → ур.1, дальше → ур.2). */
export function territoryRateUI(slotIndex) {
  const tier = Math.min(1, Math.max(0, Number(slotIndex) || 0));
  return TERRITORY_TIER_YIELD_UI[tier] / TERRITORY_CAP_HOURS_UI;
}

export const TERRITORY_TYPES_UI = [
  { id: 'gold', name: 'Золотые прииски', short: 'Прииск', facilityIcon: 'pickaxe', color: '#e8b94d', guardBaseHp: 1600 },
  { id: 'wood', name: 'Лесопилки', short: 'Лес', color: '#4a8c4a', guardBaseHp: 1400 },
  { id: 'stone', name: 'Каменоломни', short: 'Камень', color: '#9aa3ad', guardBaseHp: 1300 },
  { id: 'iron', name: 'Железные рудники', short: 'Руда', facilityIcon: 'gears', color: '#7a8a9a', guardBaseHp: 1420 },
];
// Штраф за досрочный отзыв отряда — зеркало backend/territory.js.
export const TERRITORY_RECALL_PENALTY_UI = [
  { beforeHours: 2, pct: 0.50 },
  { beforeHours: 3, pct: 0.35 },
  { beforeHours: TERRITORY_CAP_HOURS_UI, pct: 0.25 },
];

/** Доля добытого, которая сгорит при отзыве отряда прямо сейчас. */
export function recallPenaltyPctUI(slot) {
  if (!slot?.claimed || !slot.claimedAt) return 0;
  const hours = (Date.now() - slot.claimedAt) / 3600000;
  for (const step of TERRITORY_RECALL_PENALTY_UI) {
    if (hours < step.beforeHours) return step.pct;
  }
  return 0;
}

export const TERRITORY_MAX_SLOTS_UI = 6;
export const TERRITORY_MANUAL_BONUS_UI = 1;
export const TERRITORY_EXPAND_BASE_UI = 10000 * ECON_SCALE_UI;
export const TERRITORY_EXPAND_GROWTH_UI = 2.5;

export const TERRITORY_GUARDS = [
  'territory.guard1', 'territory.guard2', 'territory.guard3', 'territory.guard4', 'territory.guard5', 'territory.guard6',
];

export function territoryExpandCostDisplay(currentSlots) {
  return Math.round(TERRITORY_EXPAND_BASE_UI * Math.pow(TERRITORY_EXPAND_GROWTH_UI, currentSlots - 2) / 1000) * 1000;
}

// Множители HP стража по уровню шахты — зеркало TERRITORY_GUARD_TIERS
// в backend/territory.js (ур.1 medium ×1.0, ур.2 strong ×2.6).
const TERRITORY_GUARD_HP_MULT_UI = [1.0, 2.6];

export function territoryGuardHp(type, slotIndex, lordLevel = 1) {
  const tier = Math.min(1, Math.max(0, Number(slotIndex) || 0));
  const lordScale = 1 + (lordLevel || 1) * 0.02;
  // Сервер: guardBaseHp × hpMult × lordScale (у главного стража без штрафа 0.8).
  return Math.round(type.guardBaseHp * TERRITORY_GUARD_HP_MULT_UI[tier] * lordScale);
}

export function territoryPendingAmount(slot, rate, bonusMult = 1, autoPct = 0) {
  if (!slot?.claimed || !slot.claimedAt) return 0;
  // Новая схема (settleTerritory на backend): сервер лениво досчитывает
  // accruedManual. Между опросами докручиваем проекцию от lastAccrueAt
  // ручной долей ставки (1 − autoPct), не выходя за кап 4ч.
  if (Number.isFinite(slot.lastAccrueAt)) {
    const capAmount = TERRITORY_CAP_HOURS_UI * rate * bonusMult * TERRITORY_MANUAL_BONUS_UI;
    const hours = Math.max(0, (Date.now() - slot.lastAccrueAt) / 3600000);
    const projected = (slot.accruedManual || 0) + hours * rate * bonusMult * (1 - autoPct);
    return Math.floor(Math.min(capAmount, projected));
  }
  const hours = Math.min(TERRITORY_CAP_HOURS_UI, (Date.now() - slot.claimedAt) / 3600000);
  return Math.floor(hours * rate * bonusMult * TERRITORY_MANUAL_BONUS_UI);
}

export function territoryFillPct(slot, rate = 0, bonusMult = 1, autoPct = 0) {
  if (!slot?.claimed || !slot.claimedAt) return 0;
  // Новая схема: заполненность — это accruedManual против капа 4ч.
  if (Number.isFinite(slot.lastAccrueAt) && rate > 0) {
    const capAmount = TERRITORY_CAP_HOURS_UI * rate * bonusMult;
    const pending = territoryPendingAmount(slot, rate, bonusMult, autoPct);
    return Math.min(100, Math.round((pending / capAmount) * 100));
  }
  const hours = Math.min(TERRITORY_CAP_HOURS_UI, (Date.now() - slot.claimedAt) / 3600000);
  return Math.round((hours / TERRITORY_CAP_HOURS_UI) * 100);
}

export function territoryBonusMultClient(user) {
  if (!user) return 1;
  const resources = user.resources || {};
  // Капы — зеркало backend woodCapFor/stoneCapFor (server.js): растут от уровня
  // ЗАМКА, 230k/180k на 1 уровне с ростом ×2.2 (ECON_SCALE=10 уже учтён в базах).
  const castleLvl = Math.max(1, user.castleLevel || 1);
  const woodCap = Math.round(23000 * ECON_SCALE_UI * Math.pow(2.2, castleLvl - 1) / 1000) * 1000;
  const stoneCap = Math.round(18000 * ECON_SCALE_UI * Math.pow(2.2, castleLvl - 1) / 1000) * 1000;
  const woodPct = woodCap > 0 ? (resources.wood || 0) / woodCap : 1;
  const stonePct = stoneCap > 0 ? (resources.stone || 0) / stoneCap : 1;
  const collectMult = (woodPct + stonePct) / 2 < 0.5 ? 1.1 : 1;
  const excavationTier = user.research?.excavation || 0;
  return collectMult * (1 + excavationTier * 0.07);
}
