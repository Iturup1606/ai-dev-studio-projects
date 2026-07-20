// ECON_SCALE=10 — мягкие валюты масштабированы; держим в синхроне с backend/economy.js.
export const ECON_SCALE_UI = 10;
export const TERRITORY_TYPES_UI = [
  { id: 'gold', name: 'Золотые прииски', short: 'Прииск', facilityIcon: 'pickaxe', color: '#e8b94d', rate: 180 * ECON_SCALE_UI, guardBaseHp: 1600 },
  { id: 'wood', name: 'Лесопилки', short: 'Лес', color: '#4a8c4a', rate: 140 * ECON_SCALE_UI, guardBaseHp: 1400 },
  { id: 'stone', name: 'Каменоломни', short: 'Камень', color: '#9aa3ad', rate: 110 * ECON_SCALE_UI, guardBaseHp: 1300 },
  { id: 'iron', name: 'Железные рудники', short: 'Руда', facilityIcon: 'gears', color: '#7a8a9a', rate: 124 * ECON_SCALE_UI, guardBaseHp: 1420 },
];
export const TERRITORY_MAX_SLOTS_UI = 6;
export const TERRITORY_CAP_HOURS_UI = 8;
export const TERRITORY_MANUAL_BONUS_UI = 1.15;
export const TERRITORY_EXPAND_BASE_UI = 10000 * ECON_SCALE_UI;
export const TERRITORY_EXPAND_GROWTH_UI = 2.5;

export const TERRITORY_GUARDS = [
  'territory.guard1', 'territory.guard2', 'territory.guard3', 'territory.guard4', 'territory.guard5', 'territory.guard6',
];

export function territoryExpandCostDisplay(currentSlots) {
  return Math.round(TERRITORY_EXPAND_BASE_UI * Math.pow(TERRITORY_EXPAND_GROWTH_UI, currentSlots - 2) / 1000) * 1000;
}

export function territoryGuardHp(type, slotIndex, lordLevel = 1) {
  const guardTier = slotIndex + 1;
  const lordScale = 1 + (lordLevel || 1) * 0.02;
  return Math.round((type.guardBaseHp + guardTier * 500) * lordScale);
}

export function territoryPendingAmount(slot, rate, bonusMult = 1) {
  if (!slot?.claimed || !slot.claimedAt) return 0;
  const hours = Math.min(TERRITORY_CAP_HOURS_UI, (Date.now() - slot.claimedAt) / 3600000);
  return Math.floor(hours * rate * bonusMult * TERRITORY_MANUAL_BONUS_UI);
}

export function territoryFillPct(slot) {
  if (!slot?.claimed || !slot.claimedAt) return 0;
  const hours = Math.min(TERRITORY_CAP_HOURS_UI, (Date.now() - slot.claimedAt) / 3600000);
  return Math.round((hours / TERRITORY_CAP_HOURS_UI) * 100);
}

export function territoryBonusMultClient(user) {
  if (!user) return 1;
  const buildings = user.buildings || {};
  const resources = user.resources || {};
  const woodCap = 8000 + (buildings.kuznitsa?.level || 1) * 15000;
  const stoneCap = 6000 + (buildings.sokrovischnitsa?.level || 1) * 12000;
  const woodPct = woodCap > 0 ? (resources.wood || 0) / woodCap : 1;
  const stonePct = stoneCap > 0 ? (resources.stone || 0) / stoneCap : 1;
  const collectMult = (woodPct + stonePct) / 2 < 0.5 ? 1.1 : 1;
  const excavationTier = user.research?.excavation || 0;
  return collectMult * (1 + excavationTier * 0.07);
}
