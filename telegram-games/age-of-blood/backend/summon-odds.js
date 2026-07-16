/**
 * Summon odds — the single source of truth for both the displayed table and the
 * actual rolls. Rates are per RARITY (not per tier): the old tier roll fused
 * epic+legendary into one 2.6% bucket, which is why the UI could only show
 * "legendary/epic 2.6%". Splitting the bucket into 1.4 legendary + 1.2 epic is a
 * <0.05pp rounding of the pool-implied split, so the balance is unchanged.
 *
 * INVARIANT: chances sum to exactly 100. Enforced by tests/summon-odds.test.js.
 * Do not edit these numbers without sign-off.
 */
const SUMMON_ODDS = [
  { rarity: 'mythic', chance: 0.4 },
  { rarity: 'legendary', chance: 1.4 },
  { rarity: 'epic', chance: 1.2 },
  { rarity: 'rare', chance: 15 },
  { rarity: 'uncommon', chance: 27 },
  { rarity: 'common', chance: 55 },
];

/** Worst→best. Lets forceMin floors compare and the client order the table. */
const RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];

const SUMMON_PITY_MAX = 30;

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
