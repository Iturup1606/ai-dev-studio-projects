/** Должен совпадать с backend/expertise-config.js (только для превью в UI). */
import { ECON_SCALE } from '../app/gameUiShared';

export const EXPERTISE_MAX_PER_STAT = 10;
// Фиксированная прибавка к стату за очко (не проценты).
export const EXPERTISE_FLAT_PER_POINT = 2;

// Метки совпадают с боевыми статами (Атака/Здоровье/…), иконки — арты, не эмодзи.
// Вторичные ресурсы (iron/wood/stone) подняты — заметный ресурсный гейт.
const EXPERTISE_STAT_META = {
  str: { secondary: 'iron', secondaryBase: 90, secondaryGrowth: 40, label: 'Атака', labelKey: 'expertiseStat.str', icon: '/images/ui/mastery/mastery-power.webp' },
  int: { secondary: 'crystals', secondaryBase: 4, secondaryGrowth: 3, label: 'Интеллект', labelKey: 'expertiseStat.int', icon: '/images/materials/magic_essence.webp' },
  sta: { secondary: 'wood', secondaryBase: 100, secondaryGrowth: 48, label: 'Здоровье', labelKey: 'expertiseStat.sta', icon: '/images/ui/mastery/mastery-vitality.webp' },
  agi: { secondary: 'stone', secondaryBase: 85, secondaryGrowth: 40, label: 'Скорость', labelKey: 'expertiseStat.agi', icon: '/images/ui/mastery/mastery-agility.webp' },
  acc: { secondary: 'iron', secondaryBase: 75, secondaryGrowth: 34, label: 'Крит', labelKey: 'expertiseStat.acc', icon: '/images/ui/mastery/mastery-crit-chance.webp' },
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
  return Math.round((400 + n * 320 + n * n * 55) * ECON_SCALE);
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
