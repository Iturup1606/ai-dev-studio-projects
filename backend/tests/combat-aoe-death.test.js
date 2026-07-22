const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');

describe('AoE stops when attacker dies mid-swing', () => {
  it('attacker killed by thorns does not continue AoE', () => {
    const attacker = [{
      name: 'AoE Attacker', role: 'mage', level: 1,
      stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
      maxHp: 60, skills: [{
        slot: 1, name: 'Fire Rain', desc: 'hits all enemies', unlockLevel: 1,
        damagePct: 100, healPct: 0, cooldown: 0, behavior: { aoe: true },
      }],
    }];
    const enemies = [
      {
        name: 'Thorns Tank', role: 'tank', level: 1,
        stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
        maxHp: 1000, thornsPct: 0.8, skills: [],
      },
      {
        name: 'Second Target', role: 'archer', level: 1,
        stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
        maxHp: 1000, skills: [],
      },
      {
        name: 'Third Target', role: 'assassin', level: 1,
        stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
        maxHp: 1000, skills: [],
      },
    ];
    const result = simulateBattle(attacker, enemies, null, { seed: 'aoe-death-0', maxRounds: 3 });
    const aoeHits = result.log.filter((e) => e.skillName === 'Fire Rain' && e.damage > 0);
    // The attacker dies to thorns from the first target — it must not hit the rest.
    // Currently the code continues and hits all 3 targets; after the fix, only 1 hit.
    assert.equal(aoeHits.length, 1, `expected AoE to stop after attacker death, got ${aoeHits.length} hits`);
  });
});
