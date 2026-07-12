/**
 * Экспертиза героя — стоимость за игровые ресурсы (server-authoritative).
 * ФИКСИРОВАННАЯ прибавка: +EXPERTISE_FLAT_PER_POINT к стату за каждое очко (без процентов).
 */

const { ECON_SCALE } = require('./economy');

const EXPERTISE_STATS = ['str', 'int', 'sta', 'agi', 'acc'];
const EXPERTISE_MAX_PER_STAT = 10;
// Плоская прибавка к сырому стату за очко (одинаковая для всех героев).
const EXPERTISE_FLAT_PER_POINT = 2;

const EXPERTISE_STAT_META = {
  str: { secondary: 'iron', secondaryBase: 10, secondaryGrowth: 4 },
  int: { secondary: 'crystals', secondaryBase: 2, secondaryGrowth: 2 },
  sta: { secondary: 'wood', secondaryBase: 12, secondaryGrowth: 5 },
  agi: { secondary: 'stone', secondaryBase: 10, secondaryGrowth: 4 },
  acc: { secondary: 'iron', secondaryBase: 8, secondaryGrowth: 3 },
};

function expertiseGoldCost(currentPoints) {
  const n = Math.max(0, currentPoints);
  // ×ECON_SCALE — в масштабе экономики (мягкая валюта), иначе цена ничтожна.
  return Math.round((120 + n * 70 + n * n * 4) * ECON_SCALE);
}

function expertiseCostFor(stat, currentPoints) {
  const meta = EXPERTISE_STAT_META[stat];
  if (!meta) return null;
  const n = Math.max(0, currentPoints);
  // Кристаллы (crystals) не масштабируем; прочие вторичные ресурсы — ×ECON_SCALE.
  const secondaryRaw = meta.secondaryBase + n * meta.secondaryGrowth;
  const secondary = meta.secondary === 'crystals' ? secondaryRaw : secondaryRaw * ECON_SCALE;
  return {
    gold: expertiseGoldCost(n),
    [meta.secondary]: Math.round(secondary),
  };
}

function scaleExpertiseCost(cost, trainingDiscount = 0) {
  const discount = Math.max(0, Math.min(0.5, trainingDiscount));
  const scaled = {};
  for (const [k, v] of Object.entries(cost)) {
    scaled[k] = Math.max(1, Math.round(v * (1 - discount)));
  }
  return scaled;
}

function expertiseResetCrystalCost(spentPoints) {
  return Math.max(20, spentPoints * 35);
}

function publicExpertiseConfig() {
  return {
    maxPerStat: EXPERTISE_MAX_PER_STAT,
    flatPerPoint: EXPERTISE_FLAT_PER_POINT,
    stats: EXPERTISE_STATS,
    sampleCosts: Object.fromEntries(
      EXPERTISE_STATS.map((s) => [s, expertiseCostFor(s, 0)]),
    ),
  };
}

module.exports = {
  EXPERTISE_STATS,
  EXPERTISE_MAX_PER_STAT,
  EXPERTISE_FLAT_PER_POINT,
  EXPERTISE_STAT_META,
  expertiseCostFor,
  scaleExpertiseCost,
  expertiseResetCrystalCost,
  publicExpertiseConfig,
};
