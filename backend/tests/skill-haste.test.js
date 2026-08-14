// 2.0.5. Игрок: «хотелось бы видеть в навыках проценты — сколько скорости даёт».
// При разборе выяснилось хуже: навыки, обещающие скорость, не делали НИЧЕГО.
// Порядок хода в бою считается от stats.agi; статус slow его понижал, а
// зеркального ускорения не существовало вовсе, и описания вида «reduces SPD»
// под регулярку замедления не подходили.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { resolveSkillBehavior } = require('../skill-behavior');

describe('скорость в навыках: опознание', () => {
  const b = (name, desc, extra = {}) => resolveSkillBehavior({ name, desc, damagePct: 0, healPct: 0, ...extra });

  it('«lowers enemy SPD» — это замедление', () => {
    assert.equal(b('Icebrand Strike', 'Cold damage that lowers enemy SPD.', { damagePct: 200 }).slow, true);
    assert.equal(b('Brood Bite', 'Poison + SPD down on two foes.', { damagePct: 300 }).slow, true);
    assert.equal(b('Grave Mist', 'Damages all enemies slightly and has a chance to reduce SPD.', { damagePct: 90 }).slow, true);
  });

  it('«raises own SPD» / «grants SPD to allies» — это ускорение', () => {
    assert.equal(b('Hellblade Rush', 'Huge SPD spike for 1 turn.', { damagePct: 316 }).haste, true);
    assert.equal(b('Chrono Gift', 'Grants SPD to all allies.').haste, true);
    assert.equal(b('Wind Arrow', 'Quick shot that deals light damage and slightly raises own SPD.', { damagePct: 120 }).haste, true);
  });

  it('«average speed» в описании билда — характеристика, а не эффект', () => {
    // Иначе ускорение получил бы каждый навык, у которого в тексте есть слово
    // «speed» — включая ультимейты, где это лишь заметка о темпе героя.
    const hellsplitter = b('Hellsplitter',
      'Deals heavy damage to all enemies and applies burn. Massive area damage and burn pressure; expensive ultimate, average speed.',
      { damagePct: 400 });
    assert.equal(hellsplitter.haste, false);
    assert.equal(hellsplitter.slow, false);
  });

  it('ускорение и замедление — разные флаги, навык не получает оба сразу', () => {
    const up = b('Chrono Gift', 'Grants SPD to all allies.');
    assert.equal(up.slow, false);
    const down = b('Frost Chant', 'Damages all enemies slightly and has a chance to reduce SPD.', { damagePct: 80 });
    assert.equal(down.haste, false);
  });
});

describe('скорость в бою: очередь хода', () => {
  const { simulateBattle } = require('../combat-engine');

  /** Боец с явным behavior — текст описания в этом тесте роли не играет. */
  const unit = (name, side, extra = {}) => ({
    combatantId: `${side}-${name}`,
    name,
    role: 'archer',
    rarity: 'epic',
    level: 20,
    maxHp: 4000,
    hp: 4000,
    stats: { str: 300, int: 100, sta: 400, agi: 200, acc: 200 },
    skills: [],
    ...extra,
  });

  it('ускорение реально двигает очередь: боец с haste чаще ходит первым', () => {
    // Одинаковые бойцы, разница только в статусе — сравниваем, кто чаще
    // открывает раунд. Разброс очереди ±15%, поэтому смотрим долю, не факт.
    const withHaste = unit('Быстрый', 'A', {
      statuses: [{ type: 'haste', power: 2, expiresRound: 99 }],
    });
    const plain = unit('Обычный', 'B');
    let hasteFirst = 0;
    const RUNS = 60;
    for (let i = 0; i < RUNS; i += 1) {
      const res = simulateBattle([withHaste], [plain], null, { seed: `haste_${i}`, maxRounds: 1 });
      const first = (res.log || [])[0];
      if (first?.attacker === 'Быстрый') hasteFirst += 1;
    }
    // Без ускорения доля была бы около половины; +36% к agi — заметный перекос.
    assert.ok(hasteFirst / RUNS > 0.75, `ускорение не влияет на очередь: ${hasteFirst}/${RUNS}`);
  });

  it('замедление по-прежнему работает в другую сторону', () => {
    const slowed = unit('Медленный', 'A', {
      statuses: [{ type: 'slow', power: 2, expiresRound: 99 }],
    });
    const plain = unit('Обычный', 'B');
    let slowFirst = 0;
    const RUNS = 60;
    for (let i = 0; i < RUNS; i += 1) {
      const res = simulateBattle([slowed], [plain], null, { seed: `slow_${i}`, maxRounds: 1 });
      if ((res.log || [])[0]?.attacker === 'Медленный') slowFirst += 1;
    }
    assert.ok(slowFirst / RUNS < 0.25, `замедление не влияет на очередь: ${slowFirst}/${RUNS}`);
  });

  it('навык вешает ускорение на СВОЮ сторону, а не на врага', () => {
    const caster = unit('Кастер', 'A', {
      skills: [{ slot: 1, name: 'Chrono Gift', desc: 'Grants SPD to all allies.', damagePct: 0, healPct: 0, cooldown: 1, durationTurns: 3, level: 1 }],
    });
    const foe = unit('Враг', 'B');
    const res = simulateBattle([caster], [foe], null, { seed: 'haste_target', maxRounds: 6 });
    const a = (res.teamAResult || [])[0];
    const b = (res.teamBResult || [])[0];
    const hasHaste = (u) => (u?.statuses || []).some((s) => s.type === 'haste');
    assert.equal(hasHaste(a), true, 'кастер обязан получить ускорение');
    assert.equal(hasHaste(b), false, 'враг ускорения получать не должен');
  });
});
