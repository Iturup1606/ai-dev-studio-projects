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

// Атакующий с гарантированным попаданием (acc 500 против agi 1 цели)
function mkAttacker(name, extra = {}) {
  return mkFighter(name, {
    role: 'assassin',
    level: 40,
    maxHp: 100000,
    stats: { str: 500, int: 50, sta: 50, agi: 50, acc: 500 },
    ...extra,
  });
}

function mkTarget(name, extra = {}) {
  return mkFighter(name, {
    maxHp: 100000,
    stats: { str: 10, int: 10, sta: 50, agi: 1, acc: 10 },
    ...extra,
  });
}

// Навык в слоте 4 (ultimate): срабатывает гарантированно при полной ярости,
// что даёт детерминированное использование в каждом прогоне с одним seed.
function ultSkill(name, behavior, extra = {}) {
  return {
    slot: 4, icon: '⚔️', name, desc: `${name} test skill.`,
    unlockLevel: 1, damagePct: 150, healPct: 0, durationTurns: 0, cooldown: 4,
    behavior, ...extra,
  };
}

// Навык в слоте 1 с cooldown 0: используется с шансом 30% каждый ход.
function slot1Skill(name, behavior, extra = {}) {
  return {
    slot: 1, icon: '⚔️', name, desc: `${name} test skill.`,
    unlockLevel: 1, damagePct: 150, healPct: 0, durationTurns: 0, cooldown: 0,
    behavior, ...extra,
  };
}

function firstSkillHit(result, skillName) {
  return result.log.find((e) => e.skillName === skillName && e.damage > 0 && e.kind !== 'dodge');
}

describe('pierce', () => {
  it('ignores the whole mitigation pool (absorb + defPct)', () => {
    const targetExtra = {
      statBonuses: { defensePct: 0.6 },
      equipSpecials: { damageAbsorb: 0.2 },
    };
    const plain = simulateBattle(
      [mkAttacker('Hero', { skills: [ultSkill('Pierce Test', {})] })],
      [mkTarget('Target', targetExtra)],
      null, { seed: 'pierce-1', maxRounds: 12 },
    );
    const pierced = simulateBattle(
      [mkAttacker('Hero', { skills: [ultSkill('Pierce Test', { pierce: true })] })],
      [mkTarget('Target', targetExtra)],
      null, { seed: 'pierce-1', maxRounds: 12 },
    );
    const plainHit = firstSkillHit(plain, 'Pierce Test');
    const piercedHit = firstSkillHit(pierced, 'Pierce Test');
    assert.ok(plainHit && piercedHit, 'expected skill hits in both runs');
    assert.ok(piercedHit.damage > plainHit.damage,
      `pierce should bypass mitigation (${piercedHit.damage} vs ${plainHit.damage})`);
    // Пул 0.8 → без pierce проходит ~20% урона
    assert.ok(piercedHit.damage >= plainHit.damage * 2,
      'pierce should restore most of the mitigated damage');
  });
});

describe('execute', () => {
  it('multiplies damage only when the target is below the threshold', () => {
    const skill = ultSkill('Execute Test', { execute: { threshold: 0.35, mult: 1.35 } });
    const low = simulateBattle(
      [mkAttacker('Hero', { skills: [skill] })],
      [mkTarget('Target', { hp: 30000 })], // 30% < 35%
      null, { seed: 'execute-1', maxRounds: 12, useCurrentHp: true },
    );
    const high = simulateBattle(
      [mkAttacker('Hero', { skills: [skill] })],
      [mkTarget('Target')], // 100% HP
      null, { seed: 'execute-1', maxRounds: 12, useCurrentHp: true },
    );
    const lowHit = firstSkillHit(low, 'Execute Test');
    const highHit = firstSkillHit(high, 'Execute Test');
    assert.ok(lowHit && highHit, 'expected skill hits in both runs');
    assert.ok(lowHit.damage > highHit.damage,
      `execute should trigger below threshold (${lowHit.damage} vs ${highHit.damage})`);
    // Выше порога множителя нет: урон совпадает с навыком без execute
    const plain = simulateBattle(
      [mkAttacker('Hero', { skills: [ultSkill('Execute Test', {})] })],
      [mkTarget('Target')],
      null, { seed: 'execute-1', maxRounds: 12, useCurrentHp: true },
    );
    const plainHit = firstSkillHit(plain, 'Execute Test');
    assert.equal(highHit.damage, plainHit.damage, 'no execute bonus above the threshold');
  });
});

describe('maxHpScale', () => {
  it('adds target maxHp * pct to the hit', () => {
    const plain = simulateBattle(
      [mkAttacker('Hero', { skills: [ultSkill('Scale Test', {})] })],
      [mkTarget('Target')],
      null, { seed: 'scale-1', maxRounds: 12 },
    );
    const scaled = simulateBattle(
      [mkAttacker('Hero', { skills: [ultSkill('Scale Test', { maxHpScale: 0.06 })] })],
      [mkTarget('Target')],
      null, { seed: 'scale-1', maxRounds: 12 },
    );
    const plainHit = firstSkillHit(plain, 'Scale Test');
    const scaledHit = firstSkillHit(scaled, 'Scale Test');
    assert.ok(plainHit && scaledHit, 'expected skill hits in both runs');
    assert.ok(scaledHit.damage > plainHit.damage,
      `maxHpScale should add damage (${scaledHit.damage} vs ${plainHit.damage})`);
    // 1.9.64: добавка ограничена собственным ударом героя, поэтому жёсткого
    // «не меньше 6% от maxHp» больше нет — см. следующий тест.
    // 2.0.20: потолок снижен с тройного удара до одинарного.
    assert.ok(scaledHit.damage - plainHit.damage <= plainHit.damage + 1,
      'добавка не должна превышать обычный удар героя');
  });

  it('против цели с ОГРОМНЫМ здоровьем добавка не взрывается', () => {
    // Жалоба владельца: игрок с 13.8К мощи обошёл в рейтинге мирового босса
    // игрока с 54.1К. Причина была здесь: 6% от здоровья цели против героя —
    // это полторы тысячи, а против босса с 30 миллионами HP — 1.8 МИЛЛИОНА за
    // удар, и вклад не зависел ни от статов, ни от уровня героя. Замер: один
    // такой герой выбивал по боссу 5.6М за бой при 140–290К у любого другого.
    const huge = { ...mkTarget('Boss'), maxHp: 30_000_000, hp: 30_000_000, curHp: 30_000_000 };
    const plain = simulateBattle(
      [mkAttacker('Hero', { skills: [ultSkill('Scale Test', {})] })],
      [huge], null, { seed: 'scale-boss', maxRounds: 12 },
    );
    const scaled = simulateBattle(
      [mkAttacker('Hero', { skills: [ultSkill('Scale Test', { maxHpScale: 0.06 })] })],
      [huge], null, { seed: 'scale-boss', maxRounds: 12 },
    );
    const p = firstSkillHit(plain, 'Scale Test');
    const sc = firstSkillHit(scaled, 'Scale Test');
    assert.ok(p && sc, 'expected skill hits in both runs');
    // 2.0.20 (жалоба «слабые наносят по боссу больше сильных»): потолок добавки
    // снижен до одного удара, поэтому удар по боссу не может стать даже вдвое
    // больше обычного. При тройном потолке один герой решал рейтинг в одиночку.
    // Допуск в пару единиц — на округление: добавка режется до величины самого
    // удара уже после того, как оба числа округлены, поэтому «ровно двойной»
    // удар может выйти на единицу больше двойного (2869 против 2868).
    assert.ok(sc.damage <= p.damage * 2 + 2,
      `удар по боссу вырос в ${(sc.damage / p.damage).toFixed(1)} раза — добавка снова не ограничена`);
  });
});

describe('rageBelow', () => {
  it('multiplies damage only when the attacker is below the threshold', () => {
    const skill = ultSkill('Rage Test', { rageBelow: { threshold: 0.5, mult: 1.3 } });
    const low = simulateBattle(
      [mkAttacker('Hero', { maxHp: 20000, hp: 8000, skills: [skill] })], // 40% < 50%
      [mkTarget('Target')],
      null, { seed: 'rage-1', maxRounds: 12, useCurrentHp: true },
    );
    const full = simulateBattle(
      [mkAttacker('Hero', { maxHp: 20000, hp: 20000, skills: [skill] })],
      [mkTarget('Target')],
      null, { seed: 'rage-1', maxRounds: 12, useCurrentHp: true },
    );
    const lowHit = firstSkillHit(low, 'Rage Test');
    const fullHit = firstSkillHit(full, 'Rage Test');
    assert.ok(lowHit && fullHit, 'expected skill hits in both runs');
    assert.ok(lowHit.damage > fullHit.damage,
      `rageBelow should trigger at low HP (${lowHit.damage} vs ${fullHit.damage})`);
  });
});

describe('vsDebuffed', () => {
  it('multiplies damage against a debuffed target only', () => {
    const skill = ultSkill('Debuff Test', { vsDebuffed: 1.25 });
    const debuffed = simulateBattle(
      [mkAttacker('Hero', { skills: [skill] })],
      [mkTarget('Target', { statuses: [{ type: 'poison', expiresRound: 99, power: 1 }] })],
      null, { seed: 'debuff-1', maxRounds: 12 },
    );
    const clean = simulateBattle(
      [mkAttacker('Hero', { skills: [skill] })],
      [mkTarget('Target')],
      null, { seed: 'debuff-1', maxRounds: 12 },
    );
    const debuffedHit = firstSkillHit(debuffed, 'Debuff Test');
    const cleanHit = firstSkillHit(clean, 'Debuff Test');
    assert.ok(debuffedHit && cleanHit, 'expected skill hits in both runs');
    assert.ok(debuffedHit.damage > cleanHit.damage,
      `vsDebuffed should boost damage vs debuffed target (${debuffedHit.damage} vs ${cleanHit.damage})`);
  });
});

describe('stealAtk', () => {
  it('curses the target and buffs the attacker after a landed hit', () => {
    const seed = 'steal-1';
    const mk = () => [
      [mkAttacker('Hero', { skills: [ultSkill('Steal Test', { stealAtk: { duration: 2 } })] })],
      [mkTarget('Target')],
    ];
    const probe = simulateBattle(...mk(), null, { seed, maxRounds: 24 });
    const hit = firstSkillHit(probe, 'Steal Test');
    assert.ok(hit, 'expected the steal skill to land');
    assert.equal(hit.statusApply, 'curse', 'hit entry should show the curse application');
    assert.equal(hit.statusDuration, 2);
    // Пересматриваем бой до раунда удара: статусы ещё активны в serialize
    const final = simulateBattle(...mk(), null, { seed, maxRounds: hit.round });
    const attackerStatuses = final.teamAResult[0].statuses.map((s) => s.type);
    const targetStatuses = final.teamBResult[0].statuses.map((s) => s.type);
    assert.ok(targetStatuses.includes('curse'), 'target should carry curse');
    assert.ok(attackerStatuses.includes('buff'), 'attacker should carry the stolen ATK buff');
  });
});

describe('reflect (thorns status)', () => {
  it('utility skill applies thorns and attackers take reflect damage', () => {
    const reflectSkill = {
      slot: 4, icon: '🛡️', name: 'Reflect Test', desc: 'Reflect stance.',
      unlockLevel: 1, damagePct: 0, healPct: 0, durationTurns: 2, cooldown: 4,
      behavior: { reflect: { duration: 2, power: 1.5 } },
    };
    const result = simulateBattle(
      [mkFighter('Caster', { level: 40, maxHp: 100000, skills: [reflectSkill] })],
      [mkFighter('Foe', {
        role: 'cavalry', maxHp: 100000,
        stats: { str: 300, int: 50, sta: 50, agi: 50, acc: 500 },
      })],
      null, { seed: 'reflect-1', maxRounds: 14 },
    );
    const buffEntry = result.log.find((e) => e.skillName === 'Reflect Test' && e.actionType === 'buff');
    assert.ok(buffEntry, 'expected the reflect utility to be cast');
    const thorns = (buffEntry.appliedStatuses || []).find((s) => s.type === 'thorns');
    assert.ok(thorns, 'expected thorns in appliedStatuses');
    assert.equal(thorns.target, 'Caster');
    assert.equal(buffEntry.fxType, 'shield', 'thorns should reuse shield FX');
    // thornsPct у кастера нет — отражение идёт только от статуса thorns
    const reflect = result.log.find((e) => e.kind === 'reflect' && e.attacker === 'Caster' && e.damage > 0);
    assert.ok(reflect, 'expected reflect damage from the thorns status');
  });
});

describe('extraAttack', () => {
  it('with chance 1 every skill hit is repeated exactly once (no chains)', () => {
    const result = simulateBattle(
      [mkAttacker('Hero', {
        level: 10,
        skills: [slot1Skill('Echo Test', { extraAttack: { chance: 1 } })],
      })],
      [mkTarget('Target')],
      null, { seed: 'echo-1', maxRounds: 24 },
    );
    const perRound = new Map();
    for (const e of result.log) {
      if (e.skillName !== 'Echo Test' || e.kind === 'dodge') continue;
      perRound.set(e.round, (perRound.get(e.round) || 0) + 1);
    }
    const counts = [...perRound.values()];
    assert.ok(counts.length > 0, 'expected the skill to be used');
    assert.ok(counts.every((c) => c === 2),
      `every use should produce exactly 2 hits, got rounds with ${JSON.stringify(counts)}`);
  });

  it('with chance 0 the skill never repeats', () => {
    const result = simulateBattle(
      [mkAttacker('Hero', {
        level: 10,
        skills: [slot1Skill('Echo Test', { extraAttack: { chance: 0 } })],
      })],
      [mkTarget('Target')],
      null, { seed: 'echo-1', maxRounds: 24 },
    );
    const perRound = new Map();
    for (const e of result.log) {
      if (e.skillName !== 'Echo Test' || e.kind === 'dodge') continue;
      perRound.set(e.round, (perRound.get(e.round) || 0) + 1);
    }
    const counts = [...perRound.values()];
    assert.ok(counts.length > 0, 'expected the skill to be used');
    assert.ok(counts.every((c) => c === 1), 'no repeats expected at chance 0');
  });
});

describe('doubleHit + preferHighAtk', () => {
  it('strikes the highest str+int enemy twice', () => {
    const result = simulateBattle(
      [mkAttacker('Hero', {
        level: 10,
        skills: [slot1Skill('Orbit Test', { doubleHit: true, preferHighAtk: true })],
      })],
      [
        mkTarget('LowAtk', { stats: { str: 50, int: 50, sta: 50, agi: 1, acc: 10 } }),
        mkTarget('HighAtk', { stats: { str: 300, int: 300, sta: 50, agi: 1, acc: 10 } }),
      ],
      null, { seed: 'orbit-1', maxRounds: 24 },
    );
    const perRound = new Map();
    for (const e of result.log) {
      if (e.skillName !== 'Orbit Test' || e.kind === 'dodge') continue;
      if (!perRound.has(e.round)) perRound.set(e.round, []);
      perRound.get(e.round).push(e);
    }
    const rounds = [...perRound.values()];
    assert.ok(rounds.length > 0, 'expected the skill to be used');
    for (const hits of rounds) {
      assert.equal(hits.length, 2, 'each use should hit twice');
      assert.ok(hits.every((h) => h.target === 'HighAtk'),
        'both hits should land on the highest-ATK enemy');
    }
  });
});

describe('counterOnDodge', () => {
  it('dodging fighter immediately counters with a basic attack', () => {
    const duelist = mkFighter('Duelist', {
      role: 'assassin', level: 10, maxHp: 100000,
      stats: { str: 300, int: 50, sta: 50, agi: 500, acc: 50 },
      skills: [slot1Skill('Riposte Test', { counterOnDodge: true })],
    });
    const foe = mkFighter('Foe', {
      role: 'cavalry', maxHp: 100000,
      stats: { str: 200, int: 50, sta: 50, agi: 1, acc: 1 },
    });
    const result = simulateBattle([duelist], [foe], null, { seed: 'riposte-1', maxRounds: 12 });
    // Контратака пушится в лог сразу после записи уклонения
    let counterFound = false;
    for (let i = 0; i < result.log.length - 1; i++) {
      const dodge = result.log[i];
      const next = result.log[i + 1];
      if (dodge.kind === 'dodge' && dodge.target === 'Duelist' && dodge.attacker === 'Foe'
        && next.attacker === 'Duelist' && next.target === 'Foe'
        && next.damage > 0 && next.skillName === null && next.kind !== 'dodge') {
        counterFound = true;
        break;
      }
    }
    assert.ok(counterFound, 'expected a basic-attack counter right after a dodge');
  });

  it('two counterOnDodge fighters do not recurse infinitely', () => {
    const mkDuelist = (name) => mkFighter(name, {
      role: 'assassin', level: 10, maxHp: 100000,
      stats: { str: 100, int: 50, sta: 50, agi: 500, acc: 1 },
      skills: [slot1Skill('Riposte Test', { counterOnDodge: true })],
    });
    const result = simulateBattle([mkDuelist('A')], [mkDuelist('B')], null, { seed: 'riposte-2', maxRounds: 3 });
    assert.ok(result.winner, 'battle should complete without infinite recursion');
  });
});

describe('hasteVsMark', () => {
  it('grants evasion when the target was marked at hit time', () => {
    const seed = 'haste-1';
    const mkMarked = () => [
      [mkAttacker('Hero', { skills: [ultSkill('Haste Test', { hasteVsMark: { duration: 2 } })] })],
      [mkTarget('Target', { statuses: [{ type: 'mark', expiresRound: 99, power: 1 }] })],
    ];
    const probe = simulateBattle(...mkMarked(), null, { seed, maxRounds: 24 });
    const hit = firstSkillHit(probe, 'Haste Test');
    assert.ok(hit, 'expected the haste skill to land');
    const final = simulateBattle(...mkMarked(), null, { seed, maxRounds: hit.round });
    const attackerStatuses = final.teamAResult[0].statuses.map((s) => s.type);
    assert.ok(attackerStatuses.includes('evasion'), 'attacker should gain evasion vs marked target');

    // Без метки — без уклонения
    const mkClean = () => [
      [mkAttacker('Hero', { skills: [ultSkill('Haste Test', { hasteVsMark: { duration: 2 } })] })],
      [mkTarget('Target')],
    ];
    const clean = simulateBattle(...mkClean(), null, { seed, maxRounds: hit.round });
    const cleanStatuses = clean.teamAResult[0].statuses.map((s) => s.type);
    assert.ok(!cleanStatuses.includes('evasion'), 'no evasion without a mark');
  });
});

describe('guardBelow', () => {
  it('boosts applied buff power when the caster is below the threshold', () => {
    const seed = 'guard-1';
    const guardSkill = {
      slot: 1, icon: '🛡️', name: 'Guard Test', desc: 'Guard stance.',
      unlockLevel: 1, damagePct: 0, healPct: 0, durationTurns: 3, cooldown: 0,
      behavior: { buffDef: true, guardBelow: { threshold: 0.5, powerMult: 1.5 } },
    };
    const mkLow = () => [
      [mkFighter('Caster', { level: 10, maxHp: 10000, hp: 4000, skills: [guardSkill] })], // 40% < 50%
      [mkTarget('Target')],
    ];
    // Находим раунд каста на низком HP (seed одинаковый — раунд совпадает в обоих прогонах)
    let buffRound = null;
    for (const probeSeed of ['guard-1', 'guard-2', 'guard-3', 'guard-4']) {
      const probe = simulateBattle(...mkLow(), null, { seed: probeSeed, maxRounds: 8, useCurrentHp: true });
      const entry = probe.log.find((e) => e.skillName === 'Guard Test' && e.actionType === 'buff');
      if (entry) { buffRound = { seed: probeSeed, round: entry.round }; break; }
    }
    assert.ok(buffRound, 'expected the guard skill to be cast');
    const opts = { seed: buffRound.seed, maxRounds: buffRound.round, useCurrentHp: true };
    const low = simulateBattle(...mkLow(), null, opts);
    const mkFull = () => [
      [mkFighter('Caster', { level: 10, maxHp: 10000, hp: 10000, skills: [guardSkill] })],
      [mkTarget('Target')],
    ];
    const full = simulateBattle(...mkFull(), null, opts);
    const shieldOf = (res) => res.teamAResult[0].statuses.find((s) => s.type === 'shield');
    const lowShield = shieldOf(low);
    const fullShield = shieldOf(full);
    assert.ok(lowShield && fullShield, 'expected shield status in both runs');
    assert.ok(lowShield.power > fullShield.power,
      `guardBelow should boost power (${lowShield.power} vs ${fullShield.power})`);
    assert.equal(lowShield.power, Math.min(2.5, fullShield.power * 1.5));
  });
});
