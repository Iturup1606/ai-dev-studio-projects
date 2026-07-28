/** Должен совпадать с backend/expertise-config.js (только для превью в UI). */
import { ECON_SCALE } from '../app/gameUiShared';

export const EXPERTISE_MAX_PER_STAT = 10;
// Фиксированная прибавка к стату за очко (не проценты).
export const EXPERTISE_FLAT_PER_POINT = 2;

// Метки совпадают с боевыми статами (Атака/Здоровье/…), иконки — арты, не эмодзи.
// Вторичные ресурсы (iron/wood/stone) подняты — заметный ресурсный гейт.
const EXPERTISE_STAT_META = {
  // Синхронно с backend/expertise-config.js (1.5.8: дороже, int на камне, не алмазы).
  str: { secondary: 'iron', secondaryBase: 1200, secondaryGrowth: 600, label: 'Атака', labelKey: 'expertiseStat.str', icon: '/images/vfx/effects/ic_atk_up.webp' },
  int: { secondary: 'stone', secondaryBase: 1200, secondaryGrowth: 600, label: 'Интеллект', labelKey: 'expertiseStat.int', icon: '/images/materials/magic_essence.webp' },
  sta: { secondary: 'wood', secondaryBase: 1200, secondaryGrowth: 600, label: 'Здоровье', labelKey: 'expertiseStat.sta', icon: '/images/vfx/effects/ic_heal.webp' },
  agi: { secondary: 'stone', secondaryBase: 1200, secondaryGrowth: 600, label: 'Скорость', labelKey: 'expertiseStat.agi', icon: '/images/vfx/effects/ic_spd_up.webp' },
  acc: { secondary: 'iron', secondaryBase: 1200, secondaryGrowth: 600, label: 'Крит', labelKey: 'expertiseStat.acc', icon: '/images/vfx/effects/ic_crit_up.webp' },
};

const RES_EMOJI = {
  gold: '🪙',
  wood: '🪵',
  stone: '🪨',
  iron: '⛏️',
  crystals: '💎',
};

function expertiseGoldCost(currentPoints) {
  const n = Math.max(0, currentPoints);
  return Math.round((15000 + n * 6000 + n * n * 900) * ECON_SCALE);
}

export function expertiseCostFor(stat, currentPoints, trainingDiscount = 0) {
  const meta = EXPERTISE_STAT_META[stat];
  if (!meta) return null;
  const n = Math.max(0, currentPoints);
  const secondaryRaw = meta.secondaryBase + n * meta.secondaryGrowth;
  const secondary = meta.secondary === 'crystals' ? secondaryRaw : secondaryRaw * ECON_SCALE;
  return scaleExpertiseCost({
    gold: expertiseGoldCost(n),
    [meta.secondary]: Math.round(secondary),
  }, trainingDiscount);
}

// Зеркало backend/expertise-config.js scaleExpertiseCost: research «Подготовка
// героев» (training) снижает цену до −50% (effectPerTier 0.05 × tier).
export const EXPERTISE_TRAINING_DISCOUNT_PER_TIER = 0.05;

export function scaleExpertiseCost(cost, trainingDiscount = 0) {
  const discount = Math.max(0, Math.min(0.5, trainingDiscount));
  const scaled = {};
  for (const [k, v] of Object.entries(cost)) {
    scaled[k] = Math.max(1, Math.round(v * (1 - discount)));
  }
  return scaled;
}

/** Скидка training из publicState user.research ({ nodeId: tier }). */
export function expertiseTrainingDiscount(research) {
  const tier = (research && research.training) || 0;
  return tier * EXPERTISE_TRAINING_DISCOUNT_PER_TIER;
}

export function expertiseStatMeta(stat) {
  return EXPERTISE_STAT_META[stat] || null;
}

export function formatExpertiseCost(cost) {
  if (!cost) return '';
  return Object.entries(cost)
    .map(([k, v]) => `${RES_EMOJI[k] || ''}${v}`)
    .join(' · ');
}

export function expertiseResetCrystalCost(spentPoints) {
  return Math.max(20, spentPoints * 35);
}

export const EXPERTISE_STAT_ORDER = ['str', 'int', 'sta', 'agi', 'acc'];
