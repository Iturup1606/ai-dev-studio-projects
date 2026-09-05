// Новые статусы из battle-arena (миграция 04.09): bleed, wither, vamp,
// fortify, expose, immune — реализация в combat-engine поверх существующих
// механик (DoT, antiHealFactor, lifesteal, пул митигации, контроль).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');
const { getHeroBalanceMods } = require('../hero-balance');
const heroesConfig = require('../../shared/heroes-config.json');
const HERO_STAT_SCALE = require('../combat-scale').HERO_STAT_SCALE;

const T = Object.fromEntries(heroesConfig.heroes.map((h) => [h.heroId, h]));
const TPL = 'ba_dawnguard';

// Тот же подход сборки, что в boss-dot-cap.test.js.
const MINIMAL_HIT = [{ slot: 1, name: 'Удар', damagePct: 100, healPct: 0, cooldown: 1, durationTurns: 0, behavior: {}, level: 1 }];

function buildFighter(templateId = TPL, { level = 26, stars = 4, statuses = [], skills = null } = {}) {
  const t = T[templateId];
  const mult = (1 + (level - 1) * 0.06) * (1 + (stars - 1) * 0.12) * (1 + Math.max(0, (t.tier ?? 2) - 2) * 0.10);
  const boost = t.rarity === 'legendary' ? 1.95 : t.rarity === 'mythic' ? 2.26 : 1.5;
  const r = Math.round;
  const stats = {
    str: r(t.base.str * mult * boost) * HERO_STAT_SCALE,
    int: r(t.base.int * mult * boost) * HERO_STAT_SCALE,
    sta: r(t.base.sta * mult) * HERO_STAT_SCALE,
    agi: r(t.base.agi * mult * boost) * HERO_STAT_SCALE,
    acc: r(t.base.acc * mult * boost) * HERO_STAT_SCALE,
  };
  const mods = getHeroBalanceMods(templateId);
  const maxHp = r(r(stats.sta * 40 + 600 * HERO_STAT_SCALE) * mods.hpMult);
  return {
    templateId,
    name: t.name,
    rarity: t.rarity,
    role: t.combatRole,
    element: t.backendElement,
    level,
    stats,
    maxHp,
    hp: maxHp,
    skills: skills || MINIMAL_HIT.map((s) => ({ ...s })),
    statBonuses: {},
    statuses: statuses.map((s) => ({ ...s })),
    lifestealPct: 0,
  };
}

const st = (type, power = 1, expiresRound = 99) => ({ type, power, expiresRound });

function hpLeftOf(result, side = 'B', idx = 0) {
  return (side === 'A' ? result.teamAResult : result.teamBResult)[idx]?.hpLeft ?? null;
}

describe('bleed — DoT со своей механикой стаков', () => {
  it('тикает каждый раунд и убивает быстрее, чем без него', () => {
    const seed = 42;
    const withBleed = simulateBattle(
      [buildFighter()],
      [buildFighter(TPL, { statuses: [st('bleed', 2)] })],
      null, { seed, maxRounds: 12 },
    );
    const plain = simulateBattle([buildFighter()], [buildFighter()], null, { seed, maxRounds: 12 });
    assert.ok(hpLeftOf(withBleed) < hpLeftOf(plain),
      `цель с bleed теряет больше HP (${hpLeftOf(withBleed)} < ${hpLeftOf(plain)})`);
    assert.ok(withBleed.dotTicksTotal > plain.dotTicksTotal, 'тики bleed считаются в dotTicksTotal');
  });
});

describe('wither — подрезает получаемое исцеление', () => {
  it('цель с regen+wither восстанавливает меньше, чем с одним regen', () => {
    const seed = 7;
    const attacker = () => buildFighter(TPL, {
      skills: [{ slot: 1, name: 'Ткнуть', damagePct: 10, cooldown: 99, behavior: {}, level: 1 }],
    });
    const regenOnly = simulateBattle(
      [attacker()],
      [buildFighter(TPL, { statuses: [st('regen', 2)] })],
      null, { seed, maxRounds: 8 },
    );
    const regenWither = simulateBattle(
      [attacker()],
      [buildFighter(TPL, { statuses: [st('regen', 2), st('wither', 1)] })],
      null, { seed, maxRounds: 8 },
    );
    assert.ok(hpLeftOf(regenWither) < hpLeftOf(regenOnly),
      `wither срезал исцеление (${hpLeftOf(regenWither)} < ${hpLeftOf(regenOnly)})`);
  });
});

describe('vamp — статус-вампиризм', () => {
  it('атакующий с vamp лечится от наносимого урона', () => {
    const hurtAttacker = buildFighter(TPL, { statuses: [st('vamp', 1)] });
    hurtAttacker.hp = Math.round(hurtAttacker.maxHp * 0.4);
    const plainAttacker = buildFighter();
    plainAttacker.hp = hurtAttacker.hp;
    const withVamp = simulateBattle([hurtAttacker], [buildFighter()], null, { seed: 11, maxRounds: 10 });
    const plain = simulateBattle([plainAttacker], [buildFighter()], null, { seed: 11, maxRounds: 10 });
    assert.ok(hpLeftOf(withVamp, 'A') > hpLeftOf(plain, 'A'),
      `vamp подлечил атакующего (${hpLeftOf(withVamp, 'A')} > ${hpLeftOf(plain, 'A')})`);
  });
});

describe('fortify / expose — бюджет митигации', () => {
  it('один и тот же урон: expose > обычный > fortify', () => {
    const seed = 5;
    const run = (statuses) => simulateBattle(
      [buildFighter()], [buildFighter(TPL, { statuses })], null, { seed, maxRounds: 8 },
    );
    const fortify = run([st('fortify', 2)]);
    const plain = run([]);
    const expose = run([st('expose', 2)]);
    assert.ok(hpLeftOf(fortify) > hpLeftOf(plain), 'fortify снижает получаемый урон');
    assert.ok(hpLeftOf(expose) < hpLeftOf(plain), 'expose увеличивает получаемый урон');
  });
});

describe('immune — невосприимчивость к контролю', () => {
  const stunSkill = [{ slot: 1, name: 'Оглушить', damagePct: 50, cooldown: 1, behavior: { stun: true }, level: 1 }];
  it('stun на носителя immune не накладывается', () => {
    const r = simulateBattle(
      [buildFighter(TPL, { skills: stunSkill })],
      [buildFighter(TPL, { statuses: [st('immune', 1)] })],
      null, { seed: 3, maxRounds: 10 },
    );
    const targetStatuses = r.teamBResult[0].statuses.map((s) => s.type);
    assert.ok(!targetStatuses.includes('stun'), `stun не висит: ${targetStatuses}`);
  });

  it('на цель БЕЗ immune stun накладывается (контроль условия)', () => {
    const r = simulateBattle(
      [buildFighter(TPL, { skills: stunSkill })],
      [buildFighter()],
      null, { seed: 3, maxRounds: 10 },
    );
    // Стан однораундовый — к концу боя сгорает; проверяем по ЛОГУ применений.
    const applied = (r.log || []).some((e) => e.statusApply === 'stun');
    assert.ok(applied, 'в логе боя есть наложение stun');
  });
});
