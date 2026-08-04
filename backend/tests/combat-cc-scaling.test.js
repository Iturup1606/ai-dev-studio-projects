// 1.9.60: рост контроля по уровню навыка (заказ владельца: «тем, кто
// замедляет/глушит, — придумать, что меняется при улучшении»).
// Длительность-CC (stun/freeze/silence) растёт по ccDurationTurns, сила-CC
// (slow/blind/mark/curse/anti_heal) — по power через skillLevelScale.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  simulateBattle, skillLevelScale, ccDurationTurns, antiHealFactor,
  CC_STEP_DURATION, CC_DURATION_CAP, SKILL_MAX_LEVEL,
} = require('../combat-engine');

function mkFighter(name, extra = {}) {
  return {
    name, role: 'tank', level: 1, element: 'neutral',
    stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
    maxHp: 1000, skills: [],
    ...extra,
  };
}

// Навык в слоте 4 (ultimate): срабатывает гарантированно при полной ярости.
// Имя/описание без CC-ключевых слов — статус даёт только behavior, без FX.
function ultSkill(name, behavior, extra = {}) {
  return {
    slot: 4, icon: '⚔️', name, desc: 'Наносит урон противнику.',
    unlockLevel: 1, damagePct: 150, healPct: 0, durationTurns: 0, cooldown: 4,
    behavior, ...extra,
  };
}

const mkAttacker = (skill) => mkFighter('Атакующий', {
  role: 'assassin', level: 40, maxHp: 100000,
  stats: { str: 500, int: 50, sta: 50, agi: 500, acc: 500 },
  skills: [skill],
});
const mkTarget = () => mkFighter('Цель', {
  maxHp: 100000,
  stats: { str: 10, int: 10, sta: 50, agi: 1, acc: 10 },
});

// Сколько ходов подряд цель пропускает сразу после ПЕРВОГО удара навыком —
// фактическая длительность skip-turn CC в бою.
function skipsAfterFirstHit(result, targetName, skillName, statusType) {
  const hitIdx = result.log.findIndex((e) => e.skillName === skillName && e.damage > 0);
  assert.ok(hitIdx >= 0, `ожидался удар навыком ${skillName}`);
  let skips = 0;
  for (let i = hitIdx + 1; i < result.log.length; i += 1) {
    const e = result.log[i];
    if (e.attacker !== targetName) continue;
    if (e.kind === 'skip' && e.statusApply === statusType) { skips += 1; continue; }
    break; // цель снова ходит — контроль кончился
  }
  return skips;
}

describe('ccDurationTurns: формула роста длительности контроля', () => {
  it('база 1 ход: растёт до 2 ходов на 5 уровне', () => {
    assert.equal(ccDurationTurns(1, null), 1);
    assert.equal(ccDurationTurns(1, { level: 1 }), 1);
    assert.equal(ccDurationTurns(1, { level: 4 }), 1);
    assert.equal(ccDurationTurns(1, { level: SKILL_MAX_LEVEL }), 2);
  });

  it('база 2 хода: 3 хода с 3 уровня; база 3: 4 хода со 2 уровня', () => {
    assert.equal(ccDurationTurns(2, { level: 2 }), 2);
    assert.equal(ccDurationTurns(2, { level: 3 }), 3);
    assert.equal(ccDurationTurns(3, { level: 1 }), 3);
    assert.equal(ccDurationTurns(3, { level: 2 }), 4);
  });

  it('глубокие «уровни» монстров упираются в потолок ×1.5', () => {
    assert.equal(CC_DURATION_CAP, 1.5);
    assert.equal(skillLevelScale({ level: 40 }, CC_STEP_DURATION, CC_DURATION_CAP), 1.5);
    assert.equal(ccDurationTurns(2, { level: 40 }), 3);
    assert.equal(ccDurationTurns(1, { level: 40 }), 2);
  });
});

describe('antiHealFactor: сила анти-хила растёт с power', () => {
  const withAntiHeal = (power) => ({
    statuses: [{ type: 'anti_heal', power, expiresRound: 10 }],
  });

  it('без статуса лечение полное, power 1 — прежние ×0.45', () => {
    assert.equal(antiHealFactor({ statuses: [] }, 1), 1);
    assert.ok(Math.abs(antiHealFactor(withAntiHeal(1), 1) - 0.45) < 1e-9);
  });

  it('power выше 1 режет лечение сильнее, пол 15% не обнуляет его', () => {
    const strong = antiHealFactor(withAntiHeal(1.4), 1);
    assert.ok(strong < 0.45, `power 1.4 должен резать сильнее, got ${strong}`);
    assert.ok(Math.abs(strong - 0.23) < 1e-9);
    assert.equal(antiHealFactor(withAntiHeal(2.5), 1), 0.15);
  });

  it('истёкший статус не влияет', () => {
    const expired = { statuses: [{ type: 'anti_heal', power: 2, expiresRound: 3 }] };
    assert.equal(antiHealFactor(expired, 3), 1);
  });
});

describe('бой: стан на 1 уровне против 5 уровня', () => {
  it('длительность стана растёт с уровнем навыка', () => {
    const lv1 = simulateBattle(
      [mkAttacker(ultSkill('Клинок Испытания', { stun: true }, { durationTurns: 1, level: 1 }))],
      [mkTarget()], null, { seed: 'cc-stun-lv1' },
    );
    const lv5 = simulateBattle(
      [mkAttacker(ultSkill('Клинок Испытания', { stun: true }, { durationTurns: 1, level: 5 }))],
      [mkTarget()], null, { seed: 'cc-stun-lv5' },
    );
    const skips1 = skipsAfterFirstHit(lv1, 'Цель', 'Клинок Испытания', 'stun');
    const skips5 = skipsAfterFirstHit(lv5, 'Цель', 'Клинок Испытания', 'stun');
    assert.equal(skips1, 1, 'стан 1 уровня — 1 пропуск хода');
    assert.equal(skips5, 2, 'стан 5 уровня — 2 пропуска хода');
  });

  it('behavior-freeze с удара реально вешается (раньше жил только в логе)', () => {
    const result = simulateBattle(
      [mkAttacker(ultSkill('Клинок Зимы', { freeze: true }, { level: 5 }))],
      [mkTarget()], null, { seed: 'cc-freeze-lv5' },
    );
    const skips = skipsAfterFirstHit(result, 'Цель', 'Клинок Зимы', 'freeze');
    assert.equal(skips, 2, 'заморозка 5 уровня — 2 пропуска хода');
  });

  it('молчание растёт в длительности: 2 хода → 3 хода на 5 уровне', () => {
    const lv1 = simulateBattle(
      [mkAttacker(ultSkill('Печать Тишины', { silence: true }, { durationTurns: 2, level: 1 }))],
      [mkTarget()], null, { seed: 'cc-silence-lv1' },
    );
    const lv5 = simulateBattle(
      [mkAttacker(ultSkill('Печать Тишины', { silence: true }, { durationTurns: 2, level: 5 }))],
      [mkTarget()], null, { seed: 'cc-silence-lv5' },
    );
    const hit1 = lv1.log.find((e) => e.skillName === 'Печать Тишины' && e.damage > 0);
    const hit5 = lv5.log.find((e) => e.skillName === 'Печать Тишины' && e.damage > 0);
    assert.equal(hit1.statusApply, 'silence');
    assert.equal(hit1.statusDuration, 2);
    assert.equal(hit5.statusDuration, 3, 'молчание 5 уровня длится 3 хода');
  });

  it('бой с CC-навыками детерминирован: один seed — одинаковый результат', () => {
    const mk = () => [
      mkAttacker(ultSkill('Клинок Испытания', { stun: true }, { durationTurns: 1, level: 5 })),
    ];
    const a = simulateBattle(mk(), [mkTarget()], null, { seed: 'cc-determinism' });
    const b = simulateBattle(mk(), [mkTarget()], null, { seed: 'cc-determinism' });
    assert.deepEqual(a.log, b.log);
    assert.equal(a.winner, b.winner);
  });
});

describe('бой: сила анти-хила от прокачанного навыка', () => {
  it('реген под усиленным анти-хилом лечит меньше', () => {
    const mkHealer = (antiPower) => mkFighter('Лекарь', {
      role: 'support', level: 1, maxHp: 1000,
      stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
      statuses: [
        { type: 'regen', expiresRound: 10, power: 2 },
        { type: 'anti_heal', expiresRound: 10, power: antiPower },
      ],
    });
    const enemy = () => [mkFighter('Враг', {
      role: 'mage', level: 1, maxHp: 1000,
      stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
    })];
    const base = simulateBattle([mkHealer(1)], enemy(), null, { seed: 'cc-ah-base', maxRounds: 3 });
    const strong = simulateBattle([mkHealer(1.4)], enemy(), null, { seed: 'cc-ah-strong', maxRounds: 3 });
    const healBase = Math.abs(base.log.find((e) => e.kind === 'regen').damage);
    const healStrong = Math.abs(strong.log.find((e) => e.kind === 'regen').damage);
    assert.ok(healStrong < healBase, `усиленный анти-хил: ${healStrong} < ${healBase}`);
  });
});
