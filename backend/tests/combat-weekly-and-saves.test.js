const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');
const { resolveSkillBehavior } = require('../skill-behavior');
const heroesConfig = require('../../shared/heroes-config.json');

function mkFighter(name, extra = {}) {
  return {
    name, role: 'tank', level: 1,
    stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
    maxHp: 1000, skills: [],
    ...extra,
  };
}

describe('weekly boss modifiers', () => {
  it('onHitStatus applies status from boss hits', () => {
    const boss = [mkFighter('Boss', {
      weeklyModifier: { id: 'poison_miasma', onHitStatus: 'poison', duration: 2 },
      stats: { str: 500, int: 50, sta: 50, agi: 50, acc: 500 },
    })];
    const hero = [mkFighter('Hero', { stats: { str: 50, int: 50, sta: 50, agi: 1, acc: 50 } })];
    const result = simulateBattle(boss, hero, null, { seed: 'weekly-onhit', maxRounds: 2 });
    const hit = result.log.find((e) => e.attacker === 'Boss' && e.kind !== 'dodge' && e.damage > 0);
    assert.ok(hit, 'expected a landed boss hit');
    assert.equal(hit.statusApply, 'poison', 'boss hit should log poison application');
    const dotTick = result.log.find((e) => e.kind === 'dot' && e.target === 'Hero');
    assert.ok(dotTick, 'expected poison dot tick on hero');
  });

  it('damageTakenMult increases damage against the boss', () => {
    const attacker = [mkFighter('Hero', { stats: { str: 500, int: 50, sta: 50, agi: 50, acc: 500 } })];
    const bossPlain = [mkFighter('Boss', { maxHp: 100000 })];
    const bossArmored = [mkFighter('Boss', {
      maxHp: 100000,
      weeklyModifier: { id: 'armor_break', damageTakenMult: 1.5 },
    })];
    const base = simulateBattle(attacker, bossPlain, null, { seed: 'weekly-dt', maxRounds: 1 });
    const modded = simulateBattle(attacker, bossArmored, null, { seed: 'weekly-dt', maxRounds: 1 });
    const baseHit = base.log.find((e) => e.attacker === 'Hero' && e.damage > 0);
    const modHit = modded.log.find((e) => e.attacker === 'Hero' && e.damage > 0);
    assert.ok(baseHit && modHit, 'expected landed hits in both runs');
    assert.ok(modHit.damage > baseHit.damage,
      `expected damageTakenMult to increase damage (${modHit.damage} vs ${baseHit.damage})`);
  });
});

describe('thorns respects death prevention', () => {
  it('cheatDeath attacker survives lethal reflect at 1 HP with a log entry', () => {
    const attacker = [mkFighter('Attacker', {
      maxHp: 100, cheatDeath: true,
      stats: { str: 500, int: 50, sta: 50, agi: 50, acc: 500 },
    })];
    const defender = [mkFighter('ThornsTank', { maxHp: 100000, thornsPct: 0.35 })];
    const result = simulateBattle(attacker, defender, null, { seed: 'thorns-cheat', maxRounds: 1 });
    const reflect = result.log.find((e) => e.kind === 'reflect');
    assert.ok(reflect, 'expected a reflect entry');
    assert.equal(reflect.targetHpLeft, 1, `expected cheatDeath to leave 1 HP, got ${reflect.targetHpLeft}`);
    const save = result.log.find((e) => e.actionType === 'cheat_death');
    assert.ok(save, 'expected a visible Cheat Death log entry');
  });
});

describe('cheatDeath visibility in log', () => {
  it('direct-hit save writes a Cheat Death entry with combatant ids', () => {
    const hero = [mkFighter('Survivor', { maxHp: 100, hp: 10, cheatDeath: true })];
    const enemy = [mkFighter('Enemy', {
      role: 'mage',
      stats: { str: 50, int: 900, sta: 50, agi: 50, acc: 500 },
      maxHp: 100000,
    })];
    const result = simulateBattle(hero, enemy, null, { seed: 'cheat-log', maxRounds: 1, useCurrentHp: true });
    const save = result.log.find((e) => e.actionType === 'cheat_death');
    assert.ok(save, 'expected a Cheat Death log entry');
    assert.ok(save.attackerId && save.targetId && save.targetSide, 'entry should carry combatant ids/side');
    assert.equal(save.targetHpLeft, 1);
  });

  it('Void Clock save entry carries combatant ids', () => {
    const team = [
      mkFighter('Ally', { maxHp: 100, hp: 10 }),
      mkFighter('Chronarch', { role: 'mage', mythicTraitKey: 'void_clock', maxHp: 100000 }),
    ];
    const enemy = [mkFighter('Enemy', {
      role: 'mage',
      stats: { str: 50, int: 900, sta: 50, agi: 50, acc: 500 },
      maxHp: 100000,
    })];
    const result = simulateBattle(team, enemy, null, { seed: 'void-clock-log', maxRounds: 1, useCurrentHp: true });
    const save = result.log.find((e) => e.skillName === 'Void Clock' && e.kind === 'buff');
    assert.ok(save, 'expected a Void Clock log entry');
    assert.ok(save.attackerId && save.targetId && save.targetSide, 'entry should carry combatant ids/side');
  });
});

describe('skill behavior fixes', () => {
  it('боевой бафф ATK не превращается в DEF up, self-curse не теряется', () => {
    // Ребейз пина «Infernal Pact» под новый ростер: сам навык ушёл вместе со
    // старым ashchain_pyromancer. Регрессия была двойная: (1) бафф «ATK up,
    // DEF down себе» резолвился в buffDef — ловим на живом баффе нового
    // ростера (Battle Frenzy у infernal_war_god); (2) selfCurse пропадал из
    // behavior — ловим круговым прогоном явного behavior пакта (боевую
    // половину этого кейса держит соседний тест «selfCurse applies curse…»).
    const frenzy = heroesConfig.heroes.find((h) => h.heroId === 'infernal_war_god')
      .skills.find((s) => s.name === 'Battle Frenzy');
    const fb = resolveSkillBehavior(frenzy);
    assert.equal(fb.buffAtk, true);
    assert.equal(fb.buffDef, false, 'must not grant DEF up');
    const pact = resolveSkillBehavior({
      slot: 1, name: 'Infernal Pact', desc: 'ATK up, DEF down for 2 turns.',
      damagePct: 0, healPct: 0,
      behavior: { buffAtk: true, buffDef: false, selfCurse: true },
    });
    assert.equal(pact.buffAtk, true);
    assert.equal(pact.buffDef, false, 'must not grant DEF up');
    assert.equal(pact.selfCurse, true, 'must flag self DEF down');
  });

  it('ударный навык не лечит и не чистит свою команду', () => {
    // Пин «Widow's Web» → «Web Snare» → инвариант (2.1.x). Имя навыка —
    // содержимое: второй слот у всех героев стал утилитарным, и привязка к
    // строке ломалась при каждом переименовании. Регрессия, ради которой пин
    // и заводился, формулируется без имён: навык, который БЬЁТ, не должен
    // втихую лечить, чистить или давать своим уклонение — иначе контроль
    // превращается в скрытую поддержку.
    const offensive = heroesConfig.heroes.flatMap((h) => (h.skills || [])
      .filter((s) => !s.passive && Number(s.damagePct || 0) > 0)
      .map((s) => ({ hero: h.heroId, skill: s })));
    assert.ok(offensive.length > 50, 'ударных навыков в каталоге подозрительно мало');
    for (const { hero, skill } of offensive) {
      const behavior = resolveSkillBehavior(skill);
      assert.equal(behavior.teamHeal, false, `${hero}/${skill.slot}: ударный навык лечит команду`);
      assert.equal(behavior.cleanse, false, `${hero}/${skill.slot}: ударный навык чистит команду`);
      assert.equal(behavior.buffEvasion, false, `${hero}/${skill.slot}: ударный навык даёт уклонение`);
    }
  });

  it('selfCurse applies curse to the caster in battle', () => {
    const caster = mkFighter('Caster', {
      role: 'support',
      stats: { str: 50, int: 300, sta: 50, agi: 50, acc: 50 },
      skills: [{
        slot: 1, icon: '😈', name: 'Infernal Pact', desc: 'ATK up, DEF down for 2 turns.',
        unlockLevel: 1, damagePct: 0, healPct: 0, durationTurns: 2, cooldown: 0, level: 1,
        behavior: { buffAtk: true, buffDef: false, selfCurse: true },
      }],
    });
    const ally = mkFighter('Ally');
    const enemy = [mkFighter('Enemy', { maxHp: 100000 })];
    let pactEntry = null;
    for (const seed of ['self-curse-1', 'self-curse-2', 'self-curse-3', 'self-curse-4']) {
      const result = simulateBattle([caster, ally], enemy.map((e) => ({ ...e })), null, { seed, maxRounds: 6 });
      pactEntry = result.log.find((e) => e.skillName === 'Infernal Pact');
      if (pactEntry) break;
    }
    assert.ok(pactEntry, 'expected the pact skill to be used');
    const curseApplied = (pactEntry.appliedStatuses || [])
      .find((s) => s.type === 'curse' && s.target === 'Caster');
    assert.ok(curseApplied, 'expected selfCurse to apply curse to the caster');
    const atkApplied = (pactEntry.appliedStatuses || []).find((s) => s.type === 'buff');
    assert.ok(atkApplied, 'expected ATK buff to be applied');
  });
});
