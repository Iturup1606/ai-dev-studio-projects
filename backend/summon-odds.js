/**
 * Summon odds — the single source of truth for both the displayed table and the
 * actual rolls. Rates are per RARITY, worst→best getting rarer.
 *
 * Owner-set drop rates (crystal/card altar): mythic 0.4, legendary 2.6, epic 10,
 * then rare/uncommon/common fill the rest. Fixes the earlier bug where legendary
 * (1.4) was more common than epic (1.2).
 *
 * INVARIANT: chances sum to exactly 100. Enforced by tests/summon-odds.test.js.
 */
const SUMMON_ODDS = [
  { rarity: 'mythic', chance: 0.4 },
  { rarity: 'legendary', chance: 2.6 },
  { rarity: 'epic', chance: 10 },
  { rarity: 'rare', chance: 15 },
  { rarity: 'uncommon', chance: 27 },
  { rarity: 'common', chance: 45 },
];

/** Worst→best. Lets forceMin floors compare and the client order the table. */
const RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];

// Гарантированная легендарка каждые 50 призывов (1.9.46, решение владельца:
// «30 — слишком дёшево»).
//
// Почему это заметно больше, чем кажется. Пити не просто «страховка» — оно
// поднимает ФАКТИЧЕСКИЙ шанс легендарки над заявленным. При гарантии на 30-м
// призыве реальная доля легендарок была 4.76% против объявленных 2.6% —
// почти вдвое. Гарантию подняли до 100, но сотня оказалась слишком далёкой:
// невезучий игрок шёл к ней неделями и переставал её ощущать как страховку.
//
// 1.9.46 (решение владельца): 100 → 50. Середина между прежними 30 (гарантия
// становилась основным источником легендарок) и 100 (до неё было не дойти).
const SUMMON_PITY_MAX = 50;

/** @param {() => number} rng injectable for deterministic tests */
function rollRarity(rng = Math.random) {
  const roll = rng() * 100;
  let acc = 0;
  for (const o of SUMMON_ODDS) {
    acc += o.chance;
    if (roll <= acc) return o.rarity;
  }
  return 'common';
}

/** Public odds payload the client renders — never a hand-copied string. */
function summonOddsConfig() {
  return {
    odds: SUMMON_ODDS.map((o) => ({ rarity: o.rarity, chance: o.chance })),
    pity: {
      max: SUMMON_PITY_MAX,
      guarantees: 'legendary',
      // Only a legendary resets the pity counter; a mythic does NOT — a mythic
      // at pull 29 still leaves the guaranteed legendary at 30 intact.
      resetsOn: ['legendary'],
    },
  };
}

module.exports = { SUMMON_ODDS, RARITY_ORDER, SUMMON_PITY_MAX, rollRarity, summonOddsConfig };
