const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const heroesConfig = require('../../shared/heroes-config.json');
const {
  simulateBattle,
  RACE_ADVANTAGE,
  RACE_ADVANTAGE_BONUS,
  raceAdvantageMultiplier,
} = require('../combat-engine');
const {
  MONSTER_BASE_STATS,
  MONSTER_RACES,
  pveMonsterRace,
  buildEnemyHeroTeam,
} = require('../pve-monsters');
const { SUPER_MONSTER_TEMPLATES, buildSuperMonsterTeam } = require('../pve-bosses');

const VALID_RACES = new Set(['humans', 'beasts', 'mages']);

describe('races — config invariants', () => {
  it('у всех 53 героев валидная race из круга humans/beasts/mages', () => {
    assert.equal(heroesConfig.heroes.length, 53);
    for (const h of heroesConfig.heroes) {
      assert.ok(VALID_RACES.has(h.race), `${h.heroId} has invalid race ${h.race}`);
    }
  });

  it('все три расы представлены среди героев', () => {
    const counts = { humans: 0, beasts: 0, mages: 0 };
    for (const h of heroesConfig.heroes) counts[h.race] += 1;
    assert.ok(counts.humans > 0 && counts.beasts > 0 && counts.mages > 0,
      `race distribution is degenerate: ${JSON.stringify(counts)}`);
  });

  it('у всех боевых монстров (MONSTER_BASE_STATS) есть валидная race', () => {
    for (const id of Object.keys(MONSTER_BASE_STATS)) {
      assert.ok(VALID_RACES.has(pveMonsterRace(id)), `monster ${id} has invalid race ${pveMonsterRace(id)}`);
    }
  });

  it('у всех супер-боссов валидная race', () => {
    for (const [floor, tpl] of Object.entries(SUPER_MONSTER_TEMPLATES)) {
      assert.ok(VALID_RACES.has(tpl.race), `boss floor ${floor} (${tpl.templateId}) has invalid race ${tpl.race}`);
    }
  });

  it('buildEnemyHeroTeam / buildSuperMonsterTeam отдают race бойцу', () => {
    const team = buildEnemyHeroTeam({}, { type: 'pve', floor: 1, enemyArt: 'monsters' });
    assert.ok(team.length > 0);
    for (const u of team) {
      assert.equal(u.race, pveMonsterRace(u.monsterId), `${u.monsterId} race mismatch`);
      assert.ok(VALID_RACES.has(u.race));
    }
    const boss = buildSuperMonsterTeam(10, 5)[0];
    assert.ok(VALID_RACES.has(boss.race), `boss race ${boss.race}`);
  });
});

describe('races — raceAdvantageMultiplier (круг)', () => {
  it('humans > beasts > mages > humans, бонус ×1.1', () => {
    assert.equal(RACE_ADVANTAGE_BONUS, 1.1);
    assert.equal(RACE_ADVANTAGE.humans, 'beasts');
    assert.equal(RACE_ADVANTAGE.beasts, 'mages');
    assert.equal(RACE_ADVANTAGE.mages, 'humans');
    assert.equal(raceAdvantageMultiplier('humans', 'beasts'), 1.1);
    assert.equal(raceAdvantageMultiplier('beasts', 'mages'), 1.1);
    assert.equal(raceAdvantageMultiplier('mages', 'humans'), 1.1);
  });

  it('обратное направление и зеркало — без бонуса', () => {
    assert.equal(raceAdvantageMultiplier('beasts', 'humans'), 1);
    assert.equal(raceAdvantageMultiplier('mages', 'beasts'), 1);
    assert.equal(raceAdvantageMultiplier('humans', 'mages'), 1);
    assert.equal(raceAdvantageMultiplier('humans', 'humans'), 1);
    assert.equal(raceAdvantageMultiplier('beasts', 'beasts'), 1);
  });

  it('без расы (undefined/null) бонуса нет', () => {
    assert.equal(raceAdvantageMultiplier(undefined, 'beasts'), 1);
    assert.equal(raceAdvantageMultiplier('humans', undefined), 1);
    assert.equal(raceAdvantageMultiplier(null, null), 1);
  });
});

describe('races — бой: +10% урону атакующего при преимуществе', () => {
  // Идентичные бойцы: acc высокий (без уклонений), одинаковые роль/стихия
  // (контр-множители = 1), без навыков — только базовые атаки.
  const battler = (name, race) => ({
    name,
    race,
    role: 'cavalry',
    element: 'neutral',
    level: 10,
    stats: { str: 100, int: 10, sta: 100, agi: 0, acc: 1000 },
    maxHp: 100000,
    skills: [],
  });

  const hitsOf = (result, side) => result.log
    .filter((e) => e.damage > 0 && e.attackerSide === side && (e.kind === 'attack' || e.kind === 'crit'));

  it('humans-атакующий по beasts-защитнику наносит ~×1.1 урона, обратное — без бонуса', () => {
    const seed = 'race-adv-seed-1';
    const withAdv = simulateBattle([battler('A', 'humans')], [battler('B', 'beasts')], null, { seed });
    const withoutAdv = simulateBattle([battler('A', 'beasts')], [battler('B', 'humans')], null, { seed });

    const hitsAdv = hitsOf(withAdv, 'A');
    const hitsBase = hitsOf(withoutAdv, 'A');
    assert.ok(hitsAdv.length >= 5 && hitsBase.length >= 5, 'not enough hits to compare');

    // Первые удары при одинаковом seed: последовательность rng совпадает,
    // отличается только расовый множитель.
    for (let i = 0; i < 5; i += 1) {
      const ratio = hitsAdv[i].damage / hitsBase[i].damage;
      assert.ok(ratio > 1.05 && ratio < 1.15,
        `hit ${i}: expected ~×1.1, got ${ratio} (${hitsAdv[i].damage} vs ${hitsBase[i].damage})`);
    }
    assert.ok(hitsAdv.every((e) => e.raceAdvantage), 'raceAdvantage flag must be set on bonus hits');
    assert.ok(hitsBase.every((e) => !e.raceAdvantage), 'no raceAdvantage flag without bonus');
  });

  it('зеркало одной расы (humans vs humans) — бонуса нет ни у кого', () => {
    const res = simulateBattle([battler('A', 'humans')], [battler('B', 'humans')], null, { seed: 'race-mirror' });
    assert.ok(!res.log.some((e) => e.raceAdvantage), 'mirror match must have no raceAdvantage hits');
  });

  it('mages-атакующий по humans-защитнику тоже получает бонус (круг замкнут)', () => {
    const res = simulateBattle([battler('A', 'mages')], [battler('B', 'humans')], null, { seed: 'race-circle' });
    assert.ok(hitsOf(res, 'A').some((e) => e.raceAdvantage), 'mages > humans bonus expected');
  });
});

describe('races — server wiring', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  it('HERO_TEMPLATES/heroToBattler/mapHeroForPublic прокидывают race из каталога', () => {
    assert.ok(src.includes('race: h.race || null'), 'HERO_TEMPLATES must read h.race');
    assert.ok(src.includes('HERO_RACE_BY_ID'), 'server must build HERO_RACE_BY_ID');
    assert.ok(
      src.includes('race: h.race || HERO_RACE_BY_ID[h.templateId] || null'),
      'heroToBattler/mapHeroForPublic must resolve race with catalog fallback',
    );
  });
});
