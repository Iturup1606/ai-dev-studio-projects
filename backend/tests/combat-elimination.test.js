const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  simulateBattle,
  applySquadElementBonus,
  applyMythicRivalry,
  BOSS_BATTLE_ROUNDS,
  ELIMINATION_MAX_ROUNDS,
  SUDDEN_DEATH_FROM_ROUND,
} = require('../combat-engine');
const { applyFormation } = require('../formation');
const { getHeroBalanceMods } = require('../hero-balance');
const heroesConfig = require('../../shared/heroes-config.json');

// Сборка бойца из каталога — те же формулы, что statsAtLevel/heroMaxHp в
// server.js (уровень/звёзды/тир/буст редкости ×HERO_STAT_SCALE), без юзер-полей:
// у обеих сторон условия одинаковые. Такой же подход у tower-floor-curve.test.js.
const HERO_STAT_SCALE = 3;
const RARITY_STAT_BOOST = { legendary: 1.95, mythic: 2.26 };
const TEMPLATES = Object.fromEntries(heroesConfig.heroes.map((h) => [h.heroId, h]));

function buildFighter(templateId, { level = 40, stars = 3, kazarma = 10, skillLevel = 5 } = {}) {
  const t = TEMPLATES[templateId];
  const mult = (1 + (level - 1) * 0.06) * (1 + (stars - 1) * 0.12) * (1 + Math.max(0, (t.tier ?? 2) - 2) * 0.10);
  const boost = RARITY_STAT_BOOST[t.rarity] || 1.5;
  const r = Math.round;
  const stats = {
    str: r(t.base.str * mult * boost) * HERO_STAT_SCALE,
    int: r(t.base.int * mult * boost) * HERO_STAT_SCALE,
    sta: r(t.base.sta * mult) * HERO_STAT_SCALE,
    agi: r(t.base.agi * mult * boost) * HERO_STAT_SCALE,
    acc: r(t.base.acc * mult * boost) * HERO_STAT_SCALE,
  };
  const mods = getHeroBalanceMods(templateId);
  const maxHp = r(r((stats.sta * 40 + 600 * HERO_STAT_SCALE) * (1 + kazarma * 0.05)) * mods.hpMult);
  return {
    templateId,
    name: t.name,
    rarity: t.rarity,
    role: t.combatRole,
    element: t.backendElement,
    level,
    stats,
    maxHp,
    skills: (t.skills || []).map((s) => ({ ...s, level: skillLevel })),
    damageMult: mods.damageMult,
    healMult: mods.healMult,
  };
}

// Сборка команды — как у сервера: applyFormation(applyMythicRivalry(applySquadElementBonus(team))).
function buildTeam(ids, build) {
  const raw = ids.map((id) => buildFighter(id, build));
  return applyFormation(applyMythicRivalry(applySquadElementBonus(raw)));
}

function battleRounds(result) {
  return result.log.reduce((m, e) => Math.max(m, e.round || 0), 0);
}
function bothAlive(result) {
  const a = result.teamAResult.some((h) => h.hpLeft > 0);
  const b = result.teamBResult.some((h) => h.hpLeft > 0);
  return a && b;
}

// Самые живучие составы каталога: тройка танков с максимальной sta, танки +
// саппорт и чистый сталл из трёх хилеров.
const STALL_COMPS = {
  triple_tank: ['blood_titan_arvok', 'dragonblood_warden', 'ironblood_marshal'],
  tanky_heal: ['dragonblood_warden', 'blood_titan_arvok', 'moon_crown_valkyrie'],
  triple_support: ['moon_crown_valkyrie', 'frozen_aegis_archon', 'red_grail_saint'],
};

describe('бой на уничтожение: предел раундов — страховка, а не правило исхода', () => {
  it('самые живучие составы каталога кончаются добиванием, а не пределом', () => {
    for (const [name, ids] of Object.entries(STALL_COMPS)) {
      let maxRoundsSeen = 0;
      for (let i = 0; i < 30; i += 1) {
        const res = simulateBattle(
          buildTeam(ids), buildTeam(ids), null, { seed: `elim-${name}-${i}` },
        );
        assert.equal(
          bothAlive(res), false,
          `${name} seed ${i}: бой оборвался пределом (победа по очкам)`,
        );
        maxRoundsSeen = Math.max(maxRoundsSeen, battleRounds(res));
      }
      assert.ok(
        maxRoundsSeen < ELIMINATION_MAX_ROUNDS,
        `${name}: худший бой ${maxRoundsSeen} раундов упёрся в страховочный предел ${ELIMINATION_MAX_ROUNDS}`,
      );
    }
  });

  it('sudden death глушит лечение: после затухания хилов в логе их нет', () => {
    const res = simulateBattle(
      buildTeam(STALL_COMPS.triple_support), buildTeam(STALL_COMPS.triple_support),
      null, { seed: 'elim-heal-fade' },
    );
    // Затухание до нуля: 1 − 0.15·k при k = round − SUDDEN_DEATH_FROM_ROUND + 1
    // → ноль на 7-м шаге (раунд SUDDEN_DEATH_FROM_ROUND + 6). Берём запас.
    const fadeRound = SUDDEN_DEATH_FROM_ROUND + 10;
    const lateHeals = res.log.filter(
      (e) => e.kind === 'heal' && e.damage < 0 && e.round > fadeRound,
    );
    assert.equal(lateHeals.length, 0, `лечение после раунда ${fadeRound} должно быть заглушено`);
    assert.ok(battleRounds(res) > SUDDEN_DEATH_FROM_ROUND, 'бой должен дойти до sudden death');
  });

  it('бюджетный режим (явный maxRounds) сохраняет прежний исход по очкам', () => {
    // Босс-режим: раунды = бюджет урона, бой обязан упираться в предел как раньше.
    for (let i = 0; i < 10; i += 1) {
      const res = simulateBattle(
        buildTeam(STALL_COMPS.triple_support), buildTeam(STALL_COMPS.triple_support),
        null, { seed: `budget-${i}`, maxRounds: BOSS_BATTLE_ROUNDS },
      );
      assert.equal(
        bothAlive(res), true,
        `budget seed ${i}: сталл-зеркало обязано упираться в предел ${BOSS_BATTLE_ROUNDS} (как бой с боссом)`,
      );
      assert.equal(battleRounds(res), BOSS_BATTLE_ROUNDS);
    }
  });
});
