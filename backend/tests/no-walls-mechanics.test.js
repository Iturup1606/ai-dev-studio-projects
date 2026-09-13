/**
 * «Вложения и навыки без стен» (13.09): механики героя игрока (флаг playerHero),
 * которые до аудита не стерёг ни один тест. Монстры и боссы — прежние правила.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  softCap, softFloor, softBudget, playerCritChance,
} = require('../combat/crit-defense');
const { applyStatusToTarget, antiHealFactor } = require('../combat/statuses');
const { deadPerkEffectCount, deadPerkEffectMult } = require('../combat/skill-levels');
const { simulateBattle } = require('../combat-engine');
const { buildReferencePlayerTeam } = require('../tower-winrate-sim');
const heroesConfig = require('../../shared/heroes-config.json');

describe('кривые вместо стен', () => {
  it('«колено» непрерывно в пороге, монотонно, сверх порога рост на 35%', () => {
    assert.equal(softCap(0.3, 0.45), 0.3);
    assert.equal(softCap(0.45, 0.45), 0.45);
    assert.ok(Math.abs(softCap(0.55, 0.45) - (0.45 + 0.1 * 0.35)) < 1e-12);
    assert.ok(softCap(1.0, 0.45) > softCap(0.9, 0.45));
    assert.equal(softCap(NaN, 0.45), 0);
  });

  it('плавный пол: выше порога значение как есть, ниже — к нулю, но не ноль', () => {
    assert.equal(softFloor(0.8, 0.15), 0.8);
    assert.ok(Math.abs(softFloor(0.15, 0.15) - 0.15) < 1e-12);
    const deep = softFloor(-2, 0.15);
    assert.ok(deep > 0 && deep < 0.15, `пол ${deep}`);
    assert.ok(softFloor(-1, 0.15) > deep, 'монотонность');
  });

  it('бюджет защиты: до 0.80 как есть, выше растёт и никогда не доходит до 1', () => {
    assert.equal(softBudget(0.5), 0.5);
    assert.equal(softBudget(0.8), 0.8);
    assert.ok(softBudget(1.2) > softBudget(1.0) && softBudget(1.0) > 0.8);
    // Реальные суммы защиты — до ~2–3; при сотнях double округляет хвост до 1,
    // и удар всё равно проходит минимумом в 1 урон.
    assert.ok(softBudget(3) < 1, 'снятый урон не доходит до 100%');
    assert.equal(softBudget(NaN), 0);
  });

  it('крит героя: шанс ≤ 100%, избыток уходит в силу крита', () => {
    assert.deepEqual(playerCritChance(0.4), { chance: 0.4, overflow: 0 });
    const over = playerCritChance(1.3);
    assert.equal(over.chance, 1);
    assert.ok(Math.abs(over.overflow - 0.3) < 1e-12);
    assert.equal(playerCritChance(0.01).chance, 0.05);
  });
});

describe('пустые перки навыка без урона', () => {
  const noDmg = { slot: 2, cooldown: 2, damagePct: 0, level: 10, behavior: { shield: true } };
  it('перезарядка 2: перки 3 и 7 упираются в пол, 5 и 9 — «цели» без удара', () => {
    assert.equal(deadPerkEffectCount(noDmg), 4);
    assert.ok(Math.abs(deadPerkEffectMult({ playerHero: true }, noDmg) - 1.4) < 1e-12);
    assert.equal(deadPerkEffectMult({}, noDmg), 1, 'монстру и чужому бойцу без флага — 1');
  });
  it('у навыка контроля 5-й уровень живой (пробитие сопротивления)', () => {
    assert.equal(deadPerkEffectCount({ ...noDmg, behavior: { stun: true } }), 3);
  });
  it('навыки с уроном считает другая функция', () => {
    assert.equal(deadPerkEffectCount({ ...noDmg, damagePct: 150 }), 0);
  });
});

describe('анти-хил: плавный пол героя, жёсткий — монстра', () => {
  const withAntiHeal = (playerSrc) => ({
    statuses: [{ type: 'anti_heal', expiresRound: 99, power: 3, playerSrc: playerSrc || undefined }],
  });
  it('анти-хил героя опускает лечение ниже 15%, но не до нуля', () => {
    const f = antiHealFactor(withAntiHeal(true), 1);
    assert.ok(f > 0 && f < 0.15, `лечение ×${f}`);
  });
  it('анти-хил монстра упирается в прежний пол 15%', () => {
    assert.equal(antiHealFactor(withAntiHeal(false), 1), 0.15);
  });
});

describe('щит героя игрока — запас HP', () => {
  it('запас = 10% HP носителя за единицу силы этого наложения', () => {
    const t = { playerHero: true, maxHp: 1000, statuses: [] };
    applyStatusToTarget(t, 'shield', 2, 1, 2);
    assert.equal(t.statuses[0].absorbHp, 200);
    // Слабое повторное наложение не доливает запас до прежней силы.
    t.statuses[0].absorbHp = 50;
    applyStatusToTarget(t, 'shield', 2, 1, 0.5);
    assert.equal(t.statuses[0].absorbHp, 50, 'max(остаток 50, новый 50)');
  });
  it('у монстра щит остаётся процентом (запаса нет)', () => {
    const m = { maxHp: 1000, statuses: [] };
    applyStatusToTarget(m, 'shield', 2, 1, 2);
    assert.equal(m.statuses[0].absorbHp, undefined);
  });
  it('в бою запас гасит удар и пишет поглощённое в лог', () => {
    const hero = {
      name: 'Hero', uid: 'h1', playerHero: true, role: 'tank', level: 10,
      stats: { str: 10, int: 10, sta: 100, agi: 1, acc: 10 }, maxHp: 5000, skills: [],
      statuses: [{ type: 'shield', expiresRound: 99, power: 2, absorbHp: 1000 }],
    };
    const foe = {
      name: 'Foe', role: 'cavalry', level: 10,
      stats: { str: 300, int: 10, sta: 50, agi: 100, acc: 100 }, maxHp: 50000, skills: [],
    };
    const r = simulateBattle([hero], [foe], null, { seed: 'shield-pool-1', maxRounds: 3 });
    const hit = r.log.find((e) => e.targetSide === 'A' && Number(e.absorbed) > 0);
    assert.ok(hit, 'удар по щиту не записал поглощённое');
  });
});

describe('ульта героя: со 2-го раунда только в PvE против монстров', () => {
  const tpl = heroesConfig.heroes.find((h) => h.heroId === 'ba_dragonlord');
  const hero = (name) => ({
    name, uid: name, templateId: tpl.heroId, playerHero: true, role: tpl.combatRole, rarity: tpl.rarity, level: 40,
    stats: { str: 400, int: 100, sta: 300, agi: 150, acc: 200 }, maxHp: 90000,
    skills: tpl.skills.filter((s) => !s.passive).map((s) => ({ ...s, level: 5 })),
  });
  const monster = (name) => ({
    name, role: 'tank', level: 40, stats: { str: 50, int: 10, sta: 400, agi: 10, acc: 50 }, maxHp: 900000, skills: [],
  });
  const firstUlt = (r) => {
    const rounds = r.log.filter((e) => e.attackerSide === 'A' && e.isUltimate).map((e) => e.round);
    return rounds.length ? Math.min(...rounds) : Infinity;
  };
  // Сравнение, а не порог: раунд первой ульты зависит и от набора навыков
  // (кастер тратит ход на готовый навык), добавка лишь сдвигает её раньше.
  const pveFirst = firstUlt(simulateBattle([hero('A1')], [monster('M1')], null, { seed: 'ult' }));
  it('башня/подземелье: со стартовой яростью ульта раньше, чем без добавки', () => {
    assert.ok(Number.isFinite(pveFirst), 'ульта в PvE не вышла');
    const boss = firstUlt(simulateBattle([hero('A1')], [monster('M1')], null, { seed: 'ult', maxRounds: 24 }));
    assert.ok(pveFirst < boss, `PvE ${pveFirst}, босс ${boss}`);
  });
  it('босс с лимитом раундов: без добавки, ульта не раньше 4-го', () => {
    const r = simulateBattle([hero('A1')], [monster('M1')], null, { seed: 'ult-boss', maxRounds: 24 });
    assert.ok(firstUlt(r) >= 4, `первая ульта в раунде ${firstUlt(r)}`);
  });
  it('обе стороны — отряды игроков (война, форт): без добавки', () => {
    const r = simulateBattle([hero('A1')], [hero('B1')], null, { seed: 'ult' });
    assert.ok(firstUlt(r) >= 4 && firstUlt(r) > pveFirst, `первая ульта в раунде ${firstUlt(r)}, PvE ${pveFirst}`);
  });
});

describe('эталонный отряд коридоров башни', () => {
  it('— герои игрока: тесты мерят правила, которые видит игрок', () => {
    const team = buildReferencePlayerTeam(10);
    assert.ok(team.length > 0);
    assert.ok(team.every((h) => h.playerHero === true));
  });
});
