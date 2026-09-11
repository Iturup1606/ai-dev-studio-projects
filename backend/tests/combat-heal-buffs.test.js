const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');

function mkFighter(name, extra = {}) {
  return {
    name, role: 'support', level: 40,
    stats: { str: 20, int: 50, sta: 50, agi: 50, acc: 50 },
    maxHp: 2000, skills: [],
    ...extra,
  };
}

// Пулёнок-мишень: переживает весь бой, почти не бьёт в ответ.
function mkTarget(name, extra = {}) {
  return mkFighter(name, {
    role: 'tank',
    maxHp: 100000,
    stats: { str: 5, int: 10, sta: 50, agi: 1, acc: 10 },
    ...extra,
  });
}

// Ульта (slot 4): rage +16/ход, RAGE_MAX 100 — гарантированный каст на 8-й ход,
// при maxRounds 10 каст ровно один и не зависит от rng.
function healUlt(name, behavior, extra = {}) {
  return {
    slot: 4, icon: '✨', name, desc: `${name} test skill.`,
    unlockLevel: 1, damagePct: 0, healPct: 30, durationTurns: 2, cooldown: 4,
    behavior, ...extra,
  };
}

function buffEntries(result, skillName) {
  return result.log.filter((e) => e.kind === 'buff' && e.skillName === skillName);
}

function appliedOfType(result, skillName, type) {
  return buffEntries(result, skillName)
    .flatMap((e) => e.appliedStatuses || [])
    .filter((s) => s.type === type);
}

describe('heal-навыки применяют behavior-баффы (аудит 1.4.9)', () => {
  it("Matriarch's Claim: нет mark на себе/союзниках, есть self ATK-бафф", () => {
    // ATK-бафф объявлен в behavior: механику задаёт только он — ни описание
    // («ATK buff»), ни fx-маппинг имени статусов не добавляют (catalogFx).
    const skill = healUlt("Matriarch's Claim", { mark: true, buffAtk: true }, {
      desc: 'Self heal and ATK buff that scales with number of Blood Marks.',
      healPct: 30,
    });
    const result = simulateBattle(
      [mkFighter('Matriarch', { skills: [skill] })],
      [mkTarget('Enemy')],
      null, { seed: 'matriarch-claim', maxRounds: 10 },
    );
    const casts = result.log.filter((e) => e.skillName === "Matriarch's Claim");
    assert.ok(casts.length > 0, 'ultimate should fire');
    // mark не должен ложиться на сторону A ни через fx heal-записи, ни через appliedStatuses
    const selfMark = result.log.some((e) =>
      (e.statusApply === 'mark' && e.targetSide === 'A')
      || (e.appliedStatuses || []).some((s) => s.type === 'mark' && s.targetSide === 'A'));
    assert.equal(selfMark, false, 'mark must not be applied to self/allies');
    // Обещанный Self ATK-бафф применяется на кастера
    const selfBuff = result.log.some((e) =>
      (e.statusApply === 'buff' && e.targetSide === 'A')
      || (e.appliedStatuses || []).some((s) => s.type === 'buff' && s.targetSide === 'A'));
    assert.equal(selfBuff, true, 'self ATK buff should be applied');
  });

  it("Sister's Ward-like: heal-навык вешает shield на союзника", () => {
    const skill = healUlt("Sister's Ward", { shield: true, buffDef: true }, {
      desc: 'Grants a light shield to the lowest-HP ally.',
      healPct: 24,
    });
    const result = simulateBattle(
      [mkFighter('Sister', { skills: [skill] })],
      [mkTarget('Enemy')],
      null, { seed: 'sisters-ward', maxRounds: 10 },
    );
    assert.ok(result.log.some((e) => e.kind === 'heal' && e.skillName === "Sister's Ward"),
      'heal should happen');
    const shields = appliedOfType(result, "Sister's Ward", 'shield')
      .filter((s) => s.targetSide === 'A');
    assert.ok(shields.length > 0, 'shield should be applied to an ally');
  });

  it('Candle Benediction-like: heal-навык очищает негативные статусы', () => {
    const skill = healUlt('Candle Benediction', { teamHeal: true, cleanse: true }, {
      desc: 'Heals all allies and clears weak debuffs.',
      healPct: 35, durationTurns: 1,
    });
    const ally = mkFighter('Cleric', {
      skills: [skill],
      statuses: [
        { type: 'burn', expiresRound: 99, power: 1 },
        { type: 'poison', expiresRound: 99, power: 1 },
        { type: 'slow', expiresRound: 99, power: 1 },
      ],
    });
    const result = simulateBattle(
      [ally],
      [mkTarget('Enemy')],
      null, { seed: 'candle-benediction', maxRounds: 10 },
    );
    assert.ok(appliedOfType(result, 'Candle Benediction', 'cleanse').length > 0,
      'cleanse should be logged');
    const after = result.teamAResult[0].statuses || [];
    for (const t of ['burn', 'poison', 'slow']) {
      assert.equal(after.some((s) => s.type === t), false, `${t} should be cleansed`);
    }
  });

  it('Crimson Bastion-like: heal-навык с taunt вешает провокацию на кастера', () => {
    const skill = healUlt('Crimson Bastion', { taunt: true, teamHeal: true }, {
      desc: 'Taunts and raises DEF of adjacent allies.',
    });
    const result = simulateBattle(
      [mkFighter('Bastion', { skills: [skill] })],
      [mkTarget('Enemy')],
      null, { seed: 'crimson-bastion', maxRounds: 10 },
    );
    const taunts = appliedOfType(result, 'Crimson Bastion', 'taunt')
      .filter((s) => s.targetSide === 'A');
    assert.ok(taunts.length > 0, 'taunt should be applied to the caster');
  });

  it('Dragon Wing Guard-like: heal+reflect вешает шипы без двойного логирования', () => {
    const skill = healUlt('Dragon Wing Guard', {
      shield: true, buffDef: true, reflect: { duration: 2, power: 1.5 },
    }, {
      desc: 'Shields all allies and reflects part of fire damage.',
      healPct: 40,
    });
    const result = simulateBattle(
      [mkFighter('Dragon', { skills: [skill] })],
      [mkTarget('Enemy')],
      null, { seed: 'dragon-wing-guard', maxRounds: 10 },
    );
    const casts = result.log.filter((e) => e.kind === 'heal' && e.skillName === 'Dragon Wing Guard');
    assert.ok(casts.length > 0, 'heal cast should happen');
    const thorns = appliedOfType(result, 'Dragon Wing Guard', 'thorns')
      .filter((s) => s.targetSide === 'A');
    assert.ok(thorns.length > 0, 'thorns should be applied to allies');
    // Один каст = одна buff-запись (reflect-блок не должен логировать повторно).
    // Кастов может быть несколько (rage копится и от входящих ударов).
    assert.equal(buffEntries(result, 'Dragon Wing Guard').length, casts.length,
      'each cast should produce exactly one buff log entry');
  });

  it('Chain Drag-like: heal-навык с контролем дебаффает врага, а не союзника', () => {
    const skill = healUlt('Chain Drag', { mark: true, slow: true }, {
      desc: 'Pulls the weakest enemy forward.',
      healPct: 26,
    });
    const result = simulateBattle(
      [mkFighter('Dragoon', { skills: [skill] })],
      [mkTarget('Enemy')],
      null, { seed: 'chain-drag', maxRounds: 10 },
    );
    const marks = appliedOfType(result, 'Chain Drag', 'mark');
    assert.ok(marks.some((s) => s.targetSide === 'B'), 'mark should hit the enemy');
    assert.equal(marks.some((s) => s.targetSide === 'A'), false, 'mark must not hit allies');
    assert.ok(appliedOfType(result, 'Chain Drag', 'slow').some((s) => s.targetSide === 'B'),
      'slow should hit the enemy');
  });
});

describe('регресс: ударные навыки работают как раньше', () => {
  it('hybrid с уроном и щитом: урон наносится, guard-бафф применяется без задвоения', () => {
    const skill = {
      slot: 1, icon: '⚔️', name: 'Guard Strike', desc: 'Strikes and shields the caster.',
      unlockLevel: 1, damagePct: 150, healPct: 0, durationTurns: 2, cooldown: 0,
      behavior: { shield: true },
    };
    const result = simulateBattle(
      [mkFighter('Guard', { role: 'assassin', stats: { str: 500, int: 50, sta: 50, agi: 50, acc: 500 }, skills: [skill] })],
      [mkTarget('Target')],
      null, { seed: 'guard-strike', maxRounds: 6 },
    );
    const hit = result.log.find((e) => e.skillName === 'Guard Strike' && e.damage > 0);
    assert.ok(hit, 'damage skill should still hit');
    const shields = appliedOfType(result, 'Guard Strike', 'shield');
    assert.ok(shields.length > 0, 'guard buff should still be applied via power path');
  });

  it('damage+heal hybrid: баффы не дублируются через heal-ветку', () => {
    const skill = {
      slot: 4, icon: '⚔️', name: 'Vampiric Rally', desc: 'Damages and heals allies, raises ATK.',
      unlockLevel: 1, damagePct: 120, healPct: 30, durationTurns: 2, cooldown: 4,
      behavior: { buffAtk: true, teamHeal: true },
    };
    const result = simulateBattle(
      [mkFighter('Hybrid', { role: 'assassin', stats: { str: 300, int: 50, sta: 50, agi: 50, acc: 500 }, skills: [skill] })],
      [mkTarget('Target')],
      null, { seed: 'vampiric-rally', maxRounds: 10 },
    );
    assert.ok(result.log.some((e) => e.skillName === 'Vampiric Rally' && e.damage > 0),
      'hybrid should deal damage');
    assert.ok(result.log.some((e) => e.skillName === 'Vampiric Rally' && e.kind === 'heal'),
      'hybrid should heal');
    // Guard-бафф (buffAtk) логируется и для hybrid с healPct>0 (1.5.2) —
    // ровно одна buff-запись на каст: heal-ветка для damage-навыков buff-лог
    // не пишет, двойного лога нет.
    const healCasts = result.log.filter((e) => e.skillName === 'Vampiric Rally' && e.kind === 'heal');
    const buffs = buffEntries(result, 'Vampiric Rally');
    assert.ok(buffs.length > 0, 'guard-бафф hybrid с хилом должен логироваться');
    assert.equal(buffs.length, healCasts.length, 'одна buff-запись на каст, без задвоения');
    assert.ok(appliedOfType(result, 'Vampiric Rally', 'buff').some((s) => s.targetSide === 'A'),
      'buffAtk должен лечь на союзника');
  });
});
