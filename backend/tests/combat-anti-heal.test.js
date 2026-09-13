const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');

describe('anti_heal affects all healing sources', () => {
  it('reduces regen ticks by 55%', () => {
    const ally = [{
      name: 'Healer', role: 'support', level: 1,
      stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
      maxHp: 1000, skills: [], statuses: [{ type: 'regen', expiresRound: 10, power: 2 }, { type: 'anti_heal', expiresRound: 10, power: 1 }],
    }];
    const enemy = [{
      name: 'Enemy', role: 'mage', level: 1,
      stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
      maxHp: 1000, skills: [],
    }];
    const result = simulateBattle(ally, enemy, null, { seed: 'anti-heal-regen', maxRounds: 3 });
    const regenTicks = result.log.filter((e) => e.kind === 'regen');
    assert.ok(regenTicks.length > 0);
    // Without anti_heal, regen power 2 heals ~110 HP per tick (5.5% of 1000 * 2;
    // регенерация поднята до жанра 2026-09-13). With anti_heal (0.45) — ~50.
    const healed = Math.abs(regenTicks[0].damage);
    assert.ok(healed > 0 && healed < 60, `expected regen reduced by anti_heal, got ${healed}`);
  });

  it('reduces lifesteal by 55%', () => {
    const attacker = [{
      name: 'Vampire', role: 'assassin', level: 1,
      stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
      maxHp: 1000, lifestealPct: 0.45, skills: [], statuses: [{ type: 'anti_heal', expiresRound: 10, power: 1 }],
    }];
    const target = [{
      name: 'Target', role: 'tank', level: 1,
      stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
      maxHp: 2000, skills: [],
    }];
    const result = simulateBattle(attacker, target, null, { seed: 'anti-heal-lifesteal', maxRounds: 3 });
    const lifestealHeals = result.log.filter((e) => e.actionType === 'lifesteal');
    assert.ok(lifestealHeals.length > 0);
    // Without anti_heal, lifesteal heals 45% of damage. With anti_heal, 45% * 0.45 = ~20%.
    const healed = Math.abs(lifestealHeals[0].damage);
    const damage = result.log.find((e) => e.actionType === 'attack' || e.actionType === 'power')?.damage || 1;
    assert.ok(healed < damage * 0.3, `expected lifesteal reduced by anti_heal, got ${healed} vs damage ${damage}`);
  });
});
