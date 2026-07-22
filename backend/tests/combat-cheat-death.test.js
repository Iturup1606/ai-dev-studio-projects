const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');

describe('cheatDeath and Void Clock protect against DoT', () => {
  it('cheatDeath saves hero from burn death', () => {
    const hero = [{
      name: 'Survivor', role: 'tank', level: 1,
      stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
      maxHp: 100, hp: 10, cheatDeath: true, skills: [],
      statuses: [{ type: 'burn', expiresRound: 10, power: 5 }],
    }];
    const enemy = [{
      name: 'Enemy', role: 'mage', level: 1,
      stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
      maxHp: 1000, skills: [],
    }];
    const result = simulateBattle(hero, enemy, null, { seed: 'cheat-death-dot', maxRounds: 3 });
    // The burn tick should leave the hero at 1 HP (cheatDeath), not 0.
    const dotTick = result.log.find((e) => e.kind === 'dot' && e.targetHpLeft <= 1);
    assert.ok(dotTick, 'expected a dot tick');
    assert.equal(dotTick.targetHpLeft, 1, `expected cheatDeath to leave 1 HP, got ${dotTick.targetHpLeft}`);
  });

  it('Void Clock saves ally from burn death', () => {
    const team = [
      {
        name: 'Ally', role: 'tank', level: 1,
        stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
        maxHp: 100, hp: 10, skills: [],
        statuses: [{ type: 'burn', expiresRound: 10, power: 5 }],
      },
      {
        name: 'Chronarch', role: 'mage', level: 1,
        stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
        maxHp: 1000, skills: [], mythicTraitKey: 'void_clock',
      },
    ];
    const enemy = [{
      name: 'Enemy', role: 'mage', level: 1,
      stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
      maxHp: 1000, skills: [],
    }];
    const result = simulateBattle(team, enemy, null, { seed: 'void-clock-dot', maxRounds: 3 });
    const dotTick = result.log.find((e) => e.kind === 'dot' && e.target === 'Ally' && e.targetHpLeft <= 1);
    assert.ok(dotTick, 'expected a dot tick');
    assert.equal(dotTick.targetHpLeft, 1, `expected Void Clock to leave 1 HP, got ${dotTick.targetHpLeft}`);
  });
});
