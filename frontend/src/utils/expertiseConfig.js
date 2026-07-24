/** Должен совпадать с backend/expertise-config.js (только для превью в UI). */
import { ECON_SCALE } from '../app/gameUiShared';

export const EXPERTISE_MAX_PER_STAT = 10;
// Фиксированная прибавка к стату за очко (не проценты).
export const EXPERTISE_FLAT_PER_POINT = 2;

// Метки совпадают с боевыми статами (Атака/Здоровье/…), иконки — арты, не эмодзи.
// Вторичные ресурсы (iron/wood/stone) подняты — заметный ресурсный гейт.
const EXPERTISE_STAT_META = {
  str: { secondary: 'iron', secondaryBase: 300, secondaryGrowth: 130, label: 'Атака', labelKey: 'expertiseStat.str', icon: '/images/ui/mastery/mastery-power.webp' },
  int: { secondary: 'crystals', secondaryBase: 6, secondaryGrowth: 4, label: 'Интеллект', labelKey: 'expertiseStat.int', icon: '/images/materials/magic_essence.webp' },
  sta: { secondary: 'wood', secondaryBase: 330, secondaryGrowth: 150, label: 'Здоровье', labelKey: 'expertiseStat.sta', icon: '/images/ui/mastery/mastery-vitality.webp' },
  agi: { secondary: 'stone', secondaryBase: 280, secondaryGrowth: 130, label: 'Скорость', labelKey: 'expertiseStat.agi', icon: '/images/ui/mastery/mastery-agility.webp' },
  acc: { secondary: 'iron', secondaryBase: 250, secondaryGrowth: 110, label: 'Крит', labelKey: 'expertiseStat.acc', icon: '/images/ui/mastery/mastery-crit-chance.webp' },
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
  return Math.round((1400 + n * 1000 + n * n * 180) * ECON_SCALE);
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
