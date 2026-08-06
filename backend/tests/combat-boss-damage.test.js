// «Урон по боссу» (1.9.71) — характеристика дополнительного слота перековки.
//
// Требование владельца: слот работает против ВСЕХ боссов PvE. В бою это один
// флаг цели (isBoss), поэтому проверяем ровно два инварианта: по боссу урон
// растёт, по обычному врагу — нет. И отдельно — что множитель не пробивает
// потолок удара: ровно так в 1.9.64 и 1.9.69 ломался мировой босс.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');
const { rollBossDamage, aggregateBossDamage } = require('../equipment-roll');

function mkFighter(name, extra = {}) {
  return {
    name, role: 'tank', level: 1,
    stats: { str: 300, int: 50, sta: 50, agi: 50, acc: 50 },
    maxHp: 1000, skills: [],
    ...extra,
  };
}

/** Урон, нанесённый стороной А за бой. */
function damageDealt(result) {
  return result.log
    .filter((e) => e.attackerSide === 'A' && Number(e.damage) > 0)
    .reduce((s, e) => s + Number(e.damage), 0);
}

function fight(bossDamage, { isBoss }) {
  // Герою даём запас прочности: бой должен идти все раунды, иначе разница
  // в уроне подменяется разницей в длине боя.
  const attacker = [mkFighter('Hero', { maxHp: 500_000, equipSpecials: { bossDamage } })];
  const target = [mkFighter('Enemy', { maxHp: 5_000_000, isBoss })];
  return simulateBattle(attacker, target, null, {
    seed: 'boss-damage-fixed', maxRounds: 6, useCurrentHp: true,
  });
}

describe('урон по боссу в бою', () => {
  it('по боссу бьёт сильнее, чем без характеристики', () => {
    const plain = damageDealt(fight(0, { isBoss: true }));
    const buffed = damageDealt(fight(0.2, { isBoss: true }));
    assert.ok(buffed > plain, `ожидали рост урона, было ${plain} → ${buffed}`);
  });

  it('по обычному врагу не даёт ничего', () => {
    const plain = damageDealt(fight(0, { isBoss: false }));
    const buffed = damageDealt(fight(0.2, { isBoss: false }));
    assert.equal(buffed, plain, 'вне боя с боссом характеристика молчит');
  });

  it('прибавка соразмерна проценту, а не удваивает урон', () => {
    const plain = damageDealt(fight(0, { isBoss: true }));
    const buffed = damageDealt(fight(0.2, { isBoss: true }));
    const ratio = buffed / plain;
    assert.ok(ratio > 1.05 && ratio < 1.35, `20% должны дать около 20%, вышло ×${ratio.toFixed(2)}`);
  });

  it('не пробивает потолок удара — цель с малым запасом HP не выносится за раунд', () => {
    const attacker = [mkFighter('Hero', {
      equipSpecials: { bossDamage: 5 }, // заведомо абсурдные +500%
      stats: { str: 5000, int: 50, sta: 50, agi: 50, acc: 500 },
    })];
    const target = [mkFighter('Boss', { maxHp: 100000, isBoss: true })];
    const res = simulateBattle(attacker, target, null, {
      seed: 'boss-damage-cap', maxRounds: 1, useCurrentHp: true,
    });
    const biggest = Math.max(...res.log.filter((e) => Number(e.damage) > 0).map((e) => Number(e.damage)));
    assert.ok(biggest <= 100000 * 0.5, `один удар не должен снимать половину босса, снял ${biggest}`);
  });
});

describe('сбор характеристики с предметов', () => {
  it('процент предмета переводится в долю', () => {
    const roll = { props: [{ key: 'atk', value: 40 }, { key: 'bossDamage', value: 12 }] };
    assert.equal(rollBossDamage(roll), 0.12);
  });

  it('предметы складываются', () => {
    const equipped = {
      weapon: { roll: { props: [{ key: 'bossDamage', value: 10 }] } },
      helm: { roll: { props: [{ key: 'bossDamage', value: 6 }] } },
      ring: { roll: { props: [{ key: 'atk', value: 30 }] } },
    };
    assert.ok(Math.abs(aggregateBossDamage(equipped) - 0.16) < 1e-9);
  });

  it('пустой набор — ноль, а не NaN', () => {
    assert.equal(aggregateBossDamage({}), 0);
    assert.equal(rollBossDamage(null), 0);
    assert.equal(rollBossDamage({ props: null }), 0);
  });
});
