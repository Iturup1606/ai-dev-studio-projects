/**
 * Экспертиза героя — стоимость за игровые ресурсы (server-authoritative).
 * ФИКСИРОВАННАЯ прибавка: +EXPERTISE_FLAT_PER_POINT к стату за каждое очко (без процентов).
 */

const { ECON_SCALE } = require('./economy');

const EXPERTISE_STATS = ['str', 'int', 'sta', 'agi', 'acc'];
const EXPERTISE_MAX_PER_STAT = 10;
// Плоская прибавка к сырому стату за очко (одинаковая для всех героев).
const EXPERTISE_FLAT_PER_POINT = 2;

// 1.5: цены подняты ×5–6 — прокачка экспертизы это долгий вклад, а не пара
// часов. Поздние очки заметно дороже (крутой квадратичный рост).
const EXPERTISE_STAT_META = {
  str: { secondary: 'iron', secondaryBase: 90, secondaryGrowth: 40 },
  int: { secondary: 'crystals', secondaryBase: 4, secondaryGrowth: 3 },
  sta: { secondary: 'wood', secondaryBase: 100, secondaryGrowth: 48 },
  agi: { secondary: 'stone', secondaryBase: 85, secondaryGrowth: 40 },
  acc: { secondary: 'iron', secondaryBase: 75, secondaryGrowth: 34 },
};

function expertiseGoldCost(currentPoints) {
  const n = Math.max(0, currentPoints);
  // ×ECON_SCALE — в масштабе экономики (мягкая валюта), иначе цена ничтожна.
  return Math.round((400 + n * 320 + n * n * 55) * ECON_SCALE);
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
