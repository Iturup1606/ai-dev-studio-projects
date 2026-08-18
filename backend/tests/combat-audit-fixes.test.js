// Регрессионные тесты поведенческого аудита (1.8.2+): счётчик уклонений в
// combat-report, bossHpMult weekly-модификатора regen_shell, seed в
// /api/battle/combat-report/simulate, видимость stun/freeze в записи удара.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle, buildCombatReport } = require('../combat-engine');
const { buildSuperMonsterTeam, WEEKLY_BOSS_MODIFIERS } = require('../pve-bosses');
const { battleSimOpts } = require('../battle-utils');
const { registerBattleRoutes } = require('../routes/battle');

function mkFighter(name, extra = {}) {
  return {
    name, role: 'tank', level: 1, element: 'neutral',
    stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
    maxHp: 1000, skills: [],
    ...extra,
  };
}

// Навык в слоте 4 (ultimate): срабатывает гарантированно при полной ярости.
function ultSkill(name, behavior, extra = {}) {
  return {
    slot: 4, icon: '⚔️', name, desc: 'Наносит урон противнику.',
    unlockLevel: 1, damagePct: 150, healPct: 0, durationTurns: 0, cooldown: 4,
    behavior, ...extra,
  };
}

describe('combat-report: счётчик уклонений', () => {
  it('додж-записи (actionType исходной атаки) считаются по kind', () => {
    // Додж-запись несёт actionType исходной атаки — фронт рисует «через ульту»
    // (battleLog.js), поэтому report обязан считать уклонения по kind === 'dodge'.
    const result = {
      winner: 'A', powerA: 100, powerB: 100,
      teamAResult: [{ name: 'Атакующий' }],
      teamBResult: [{ name: 'Уклонист' }],
      log: [
        { round: 1, attacker: 'Атакующий', target: 'Уклонист', kind: 'dodge', actionType: 'attack', damage: 0, targetHpLeft: 100 },
        { round: 2, attacker: 'Атакующий', target: 'Уклонист', kind: 'dodge', actionType: 'ultimate', damage: 0, targetHpLeft: 100 },
        { round: 3, attacker: 'Атакующий', target: 'Уклонист', kind: 'dodge', actionType: 'power', damage: 0, targetHpLeft: 100 },
      ],
    };
    const report = buildCombatReport(result);
    assert.equal(report.sides.B.dodges, 3, '3 уклонения цели со стороны B');
    assert.equal(report.sides.A.dodges, 0);
    // byActionType не ломаем: исходный тип действия остаётся в разбивке.
    assert.equal(report.byActionType.attack, 1);
    assert.equal(report.byActionType.ultimate, 1);
    assert.equal(report.byActionType.power, 1);
  });

  it('интеграционно: dodges в report совпадает с числом dodge-записей лога', () => {
    const attacker = mkFighter('Атакующий', {
      stats: { str: 30, int: 10, sta: 50, agi: 1, acc: 1 }, maxHp: 100000,
    });
    const dodger = mkFighter('Уклонист', {
      stats: { str: 1, int: 1, sta: 50, agi: 500, acc: 1 }, maxHp: 100000,
    });
    const result = simulateBattle([attacker], [dodger], null, { seed: 'dodge-report-test' });
    const report = buildCombatReport(result);
    const dodgesOnB = result.log.filter((e) => e.kind === 'dodge' && e.target === 'Уклонист').length;
    assert.ok(dodgesOnB > 0, 'в seeded-бою с agi 500 против acc 1 уклонения гарантированы');
    assert.equal(report.sides.B.dodges, dodgesOnB);
    // 2.0.21: уклонение стало плавной функцией соотношения скорости и точности,
    // поэтому нулевого уклонения больше не бывает ни у кого — даже боец с
    // мизерными статами иногда промахивается мимо такого же. Сверяем счётчик с
    // логом с ОБЕИХ сторон: тест сторожит согласованность отчёта, а не то, что
    // одна из сторон не уклоняется вовсе.
    const dodgesOnA = result.log.filter((e) => e.kind === 'dodge' && e.target === 'Атакующий').length;
    assert.equal(report.sides.A.dodges, dodgesOnA);
  });
});

describe('pve-bosses: regen_shell (bossHpMult ×1.12)', () => {
  const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
  const nowFor = (modId) => {
    const idx = WEEKLY_BOSS_MODIFIERS.findIndex((m) => m.id === modId);
    assert.ok(idx >= 0, `modifier ${modId} существует`);
    // week = idx → week % WEEKLY_BOSS_MODIFIERS.length === idx (idx < 5).
    return idx * WEEK_MS;
  };
  const nowRegen = nowFor('regen_shell');
  const nowArmor = nowFor('armor_break'); // без bossHpMult — эталон базового HP

  it('legacy-ветка: HP ×1.12 ровно один раз (не ×1.24 через diffMult)', () => {
    const regen = buildSuperMonsterTeam(10, 10, nowRegen)[0];
    const armor = buildSuperMonsterTeam(10, 10, nowArmor)[0];
    assert.equal(regen.weeklyModifier.id, 'regen_shell');
    assert.equal(armor.weeklyModifier.id, 'armor_break');
    const ratio = regen.maxHp / armor.maxHp;
    assert.ok(Math.abs(ratio - 1.12) < 0.01, `HP ratio ${ratio} ≠ 1.12`);
    // bossHpMult не должен разгонять урон через statMult — статы идентичны.
    assert.equal(regen.stats.str, armor.stats.str);
    assert.equal(regen.stats.sta, armor.stats.sta);
  });

  it('scale-ветка (подземелье): bossHpMult применяется к hpBudget', () => {
    const scale = { level: 25, statMult: 2.5, dmgMult: 1.6, hpMult: 3.2 };
    const regen = buildSuperMonsterTeam(10, 10, nowRegen, { scale })[0];
    const armor = buildSuperMonsterTeam(10, 10, nowArmor, { scale })[0];
    const ratio = regen.maxHp / armor.maxHp;
    assert.ok(Math.abs(ratio - 1.12) < 0.01, `HP ratio ${ratio} ≠ 1.12 (scale-ветка)`);
    assert.equal(regen.stats.str, armor.stats.str);
  });
});

describe('combat-report/simulate: seed детерминирует бой', () => {
  it('battleSimOpts читает seed из объекта сессии, строка терялась', () => {
    assert.deepEqual(battleSimOpts({ seed: 's1' }), { seed: 's1' });
    // Старый вызов роута: строка вместо объекта → seed молча игнорировался.
    assert.deepEqual(battleSimOpts('s1'), {});
  });

  it('один seed → идентичный бой на эндпоинте', () => {
    const USER_ID = 'u1';
    const users = { [USER_ID]: { id: USER_ID } };
    const routes = {};
    const app = {
      get: (p, h) => { routes[`GET ${p}`] = h; },
      post: (p, h) => { routes[`POST ${p}`] = h; },
    };
    const team = [
      mkFighter('Герой 1', { stats: { str: 60, int: 40, sta: 50, agi: 40, acc: 50 }, maxHp: 3000 }),
      mkFighter('Герой 2', { stats: { str: 45, int: 55, sta: 45, agi: 50, acc: 45 }, maxHp: 2800 }),
    ];
    registerBattleRoutes(app, {
      users,
      buildPlayerBattleTeam: () => ({ ok: true, team, heroUids: ['h1', 'h2'] }),
      buildBattleTeamSnapshot: () => ({}),
      simulateBattle,
      buildCombatReport,
    });

    const call = (body) => {
      const res = {
        statusCode: 200,
        body: null,
        status(code) { res.statusCode = code; return res; },
        json(b) { res.body = b; return res; },
      };
      routes['POST /api/battle/combat-report/simulate']({ body }, res);
      return res;
    };

    const a = call({ userId: USER_ID, seed: 'fixed-seed-42' });
    const b = call({ userId: USER_ID, seed: 'fixed-seed-42' });
    assert.equal(a.statusCode, 200);
    assert.equal(b.statusCode, 200);
    assert.deepEqual(a.body.result, b.body.result, 'один seed → одинаковый исход');
    assert.deepEqual(a.body.combatReport, b.body.combatReport, 'один seed → идентичный отчёт');

    const c = call({ userId: USER_ID, seed: 'other-seed-7' });
    assert.notDeepEqual(c.body.combatReport, a.body.combatReport, 'разные seed → разные бои');
  });
});

describe('logStatus: stun/freeze видны на самом ударе', () => {
  const mkAttacker = (skill) => mkFighter('Атакующий', {
    role: 'assassin', level: 40, maxHp: 100000,
    stats: { str: 500, int: 50, sta: 50, agi: 50, acc: 500 },
    skills: [skill],
  });
  const mkTarget = () => mkFighter('Цель', {
    maxHp: 100000,
    stats: { str: 10, int: 10, sta: 50, agi: 1, acc: 10 },
  });
  const firstSkillHit = (result, skillName) =>
    result.log.find((e) => e.skillName === skillName && e.damage > 0 && e.kind !== 'dodge');

  it('удар со stun-поведением несёт statusApply stun', () => {
    // Имя/описание без CC-ключевых слов: FX-статуса нет, статус даёт только
    // behavior-маппинг logStatus (раньше стан был виден лишь в статус-панели).
    const skill = ultSkill('Клинок Испытания', { stun: true }, { durationTurns: 1 });
    const result = simulateBattle([mkAttacker(skill)], [mkTarget()], null, { seed: 'stun-log-test' });
    const hit = firstSkillHit(result, 'Клинок Испытания');
    assert.ok(hit, 'ожидался удар ультой');
    assert.equal(hit.statusApply, 'stun');
    assert.ok(hit.statusDuration >= 1);
  });

  it('удар с freeze-поведением несёт statusApply freeze', () => {
    const skill = ultSkill('Клинок Зимы', { freeze: true });
    const result = simulateBattle([mkAttacker(skill)], [mkTarget()], null, { seed: 'freeze-log-test' });
    const hit = firstSkillHit(result, 'Клинок Зимы');
    assert.ok(hit, 'ожидался удар ультой');
    assert.equal(hit.statusApply, 'freeze');
    assert.equal(hit.statusDuration, 1);
  });
});
