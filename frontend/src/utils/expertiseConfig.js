/** Должен совпадать с backend/expertise-config.js (только для превью в UI). */
import { ECON_SCALE } from '../app/gameUiShared';

export const EXPERTISE_MAX_PER_STAT = 10;
// Фиксированная прибавка к стату за очко (не проценты).
export const EXPERTISE_FLAT_PER_POINT = 2;

const EXPERTISE_STAT_META = {
  str: { secondary: 'iron', secondaryBase: 10, secondaryGrowth: 4, label: 'Сила', labelKey: 'expertiseStat.str', icon: '💪' },
  int: { secondary: 'crystals', secondaryBase: 2, secondaryGrowth: 2, label: 'Интеллект', labelKey: 'expertiseStat.int', icon: '🧠' },
  sta: { secondary: 'wood', secondaryBase: 12, secondaryGrowth: 5, label: 'Выносливость', labelKey: 'expertiseStat.sta', icon: '❤️' },
  agi: { secondary: 'stone', secondaryBase: 10, secondaryGrowth: 4, label: 'Ловкость', labelKey: 'expertiseStat.agi', icon: '🦵' },
  acc: { secondary: 'iron', secondaryBase: 8, secondaryGrowth: 3, label: 'Точность', labelKey: 'expertiseStat.acc', icon: '🎯' },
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
  return Math.round((120 + n * 70 + n * n * 4) * ECON_SCALE);
}

export function expertiseCostFor(stat, currentPoints) {
  const meta = EXPERTISE_STAT_META[stat];
  if (!meta) return null;
  const n = Math.max(0, currentPoints);
  const secondaryRaw = meta.secondaryBase + n * meta.secondaryGrowth;
  const secondary = meta.secondary === 'crystals' ? secondaryRaw : secondaryRaw * ECON_SCALE;
  return {
    gold: expertiseGoldCost(n),
    [meta.secondary]: Math.round(secondary),
  };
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
