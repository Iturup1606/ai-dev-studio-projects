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

// 1.5.8: 30→60. Пити гарантирует легенду и заметно повышал ЭФФЕКТИВНЫЙ рейт легенд
// сверх базовых 2.6% (казалось «часто»). Реже гарант → эффективный рейт ближе к
// заявленному. Mythic pity НЕ имеет — он строго 0.4% (усилителя нет).
const SUMMON_PITY_MAX = 60;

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
