const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');

describe('cleanse removes all negative statuses', () => {
  it('removes burn, poison and slow', () => {
    const ally = [{
      name: 'Cleanser', role: 'support', level: 1,
      stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
      maxHp: 1000, skills: [{
        slot: 1, name: 'Purify', desc: 'cleanses all debuffs', unlockLevel: 1,
        damagePct: 0, healPct: 0, cooldown: 0, behavior: { cleanse: true, teamHeal: true },
      }],
      statuses: [
        { type: 'burn', expiresRound: 10, power: 1 },
        { type: 'poison', expiresRound: 10, power: 1 },
        { type: 'slow', expiresRound: 10, power: 1 },
      ],
    }];
    const enemy = [{
      name: 'Enemy', role: 'mage', level: 1,
      stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
      maxHp: 1000, skills: [],
    }];
    const result = simulateBattle(ally, enemy, null, { seed: 'cleanse-test', maxRounds: 10 });
    const cleanser = result.teamAResult[0];
    const hasBurn = (cleanser.statuses || []).some((s) => s.type === 'burn');
    const hasPoison = (cleanser.statuses || []).some((s) => s.type === 'poison');
    const hasSlow = (cleanser.statuses || []).some((s) => s.type === 'slow');
    assert.equal(hasBurn, false, 'burn should be cleansed');
    assert.equal(hasPoison, false, 'poison should be cleansed');
    assert.equal(hasSlow, false, 'slow should be cleansed');
  });
});
