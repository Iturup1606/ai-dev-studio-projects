const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');

function mkFighter(name, extra = {}) {
  return {
    name, role: 'tank', level: 1,
    stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
    maxHp: 1000, skills: [],
    ...extra,
  };
}

describe('equipment lifesteal rolls apply in battle', () => {
  it('equipSpecials.lifesteal heals the attacker', () => {
    const attacker = [mkFighter('Leech', {
      maxHp: 1000, hp: 400,
      equipSpecials: { lifesteal: 0.3 },
      stats: { str: 500, int: 50, sta: 50, agi: 50, acc: 500 },
    })];
    const target = [mkFighter('Dummy', { maxHp: 100000 })];
    const result = simulateBattle(attacker, target, null, { seed: 'equip-lifesteal', maxRounds: 1, useCurrentHp: true });
    const heal = result.log.find((e) => e.actionType === 'lifesteal');
    assert.ok(heal, 'expected a lifesteal heal entry from equipment rolls');
    assert.ok(heal.damage < 0, 'lifesteal heal is negative damage');
  });
});

describe('pair class synergy exists in engine path', () => {
  // applySquadSynergy живёт в server.js (не require'им — стартует listen),
  // поэтому проверяем инвариант через исходник: пара ролей даёт +4%.
  it('server.js grants pair synergy for complementary roles', () => {
    const fs = require('fs');
    const src = fs.readFileSync(require.resolve('../server.js'), 'utf8');
    assert.ok(src.includes('SYNERGY_ROLE_PAIRS'), 'pair table missing');
    assert.ok(src.includes("['tank', 'mage']"), 'tank+mage pair missing');
    assert.ok(/hasPairSynergy \? 0\.04/.test(src), 'pair bonus must be +4%');
  });
});
