const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');

describe('AoE stops when attacker dies mid-swing', () => {
  it('attacker killed by thorns does not continue AoE', () => {
    const attacker = [{
      name: 'AoE Attacker', role: 'mage', level: 1,
      stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
      // 1.9.61: навыки идут со ВТОРОГО раунда, и с 60 HP атакующий погибал от
      // шипов ещё на обычном ударе в первом — до площадного навыка дело не
      // доходило вовсе. Запаса ровно столько, чтобы пережить первый раунд и
      // умереть там, где проверяется: от шипов посреди площадного удара.
      //
      // 2.0.21: 100 → 90. Защита целей теперь считается от одной стойкости
      // (у них 50 → 82.5 вместо прежних 70.6), удар по ним стал слабее, а с ним
      // и отражение шипов — со 100 HP атакующий переживал площадной удар и бил
      // всех троих, то есть тест перестал проверять смерть посреди замаха.
      //
      // 2.1.x: 90 → 70. Бонд командира (BOND_BUFF) даёт вражескому танку +10%
      // защиты (passiveDefPct), удар по нему слабее → отражение шипов меньше →
      // с 90 HP атакующий снова переживал замах. Порог смерти посреди веера
      // теперь ≤75 HP (замер), берём 70 с запасом.
      maxHp: 70, skills: [{
        slot: 1, name: 'Fire Rain', desc: 'hits all enemies', unlockLevel: 1,
        damagePct: 100, healPct: 0, cooldown: 0, behavior: { aoe: true },
      }],
    }];
    const enemies = [
      {
        name: 'Thorns Tank', role: 'tank', level: 1,
        stats: { str: 1, int: 1, sta: 50, agi: 1, acc: 1 },
        maxHp: 1000, thornsPct: 0.8, skills: [],
      },
      {
        name: 'Second Target', role: 'archer', level: 1,
        stats: { str: 1, int: 1, sta: 50, agi: 1, acc: 1 },
        maxHp: 1000, skills: [],
      },
      {
        name: 'Third Target', role: 'assassin', level: 1,
        stats: { str: 1, int: 1, sta: 50, agi: 1, acc: 1 },
        maxHp: 1000, skills: [],
      },
    ];
    // Навык слота 1 выпадает с вероятностью, а с 1.9.61 он доступен только со
    // второго раунда — на одном сиде может не выпасть вовсе. Перебираем сиды до
    // первого боя, где площадной удар реально прозвучал.
    let aoeHits = [];
    for (let i = 0; i < 200 && !aoeHits.length; i += 1) {
      const result = simulateBattle(attacker, enemies, null, { seed: `aoe-death-${i}`, maxRounds: 8 });
      aoeHits = result.log.filter((e) => e.skillName === 'Fire Rain' && e.damage > 0);
    }
    assert.ok(aoeHits.length, 'площадной удар должен был прозвучать хотя бы на одном сиде');
    // The attacker dies to thorns from the first target — it must not hit the rest.
    // Currently the code continues and hits all 3 targets; after the fix, only 1 hit.
    assert.equal(aoeHits.length, 1, `expected AoE to stop after attacker death, got ${aoeHits.length} hits`);
  });
});
