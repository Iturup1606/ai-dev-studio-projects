// Башня 1.9.13 — жалоба игрока: «на 49 этаже у врагов 6К мощи, а на 50 уже 13К».
//
// Причины были две: боссовый этаж брал врага из верхней редкости пула И давал
// ему ×1.4 к статам (втрое сильнее рядового), а состав обычных этажей был
// лотереей шаблонов — соседние этажи качало на 30–40%.
//
// Тест держит кривую: рост монотонный, боссовый этаж — ступень, а не стена.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { estimateBattlerPower, inferRole } = require('../combat-engine');
const tower = require('../pve-tower');

const heroesConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', '..', 'shared', 'heroes-config.json'), 'utf8'),
);
const templates = heroesConfig.heroes.map((h) => ({
  id: h.heroId, name: h.name, rarity: h.rarity || 'common', base: h.base, skills: h.skills || [],
}));
const HERO_STAT_SCALE = 3;
const scaleHeroStats = (s) => ({
  str: Math.round(s.str * HERO_STAT_SCALE), int: Math.round(s.int * HERO_STAT_SCALE),
  sta: Math.round(s.sta * HERO_STAT_SCALE), agi: Math.round(s.agi * HERO_STAT_SCALE),
  acc: Math.round(s.acc * HERO_STAT_SCALE),
});
const deps = { templates, scaleHeroStats, heroStatScale: HERO_STAT_SCALE, inferRole, enemyCount: 3 };

const floorPower = (floor) => tower
  .buildTowerFloorTeam({ floor, isBoss: floor % 10 === 0 }, deps)
  .reduce((sum, unit) => sum + estimateBattlerPower(unit), 0);

describe('кривая мощи Башни', () => {
  it('этаж 50 не вдвое сильнее 49-го', () => {
    const jump = floorPower(50) / floorPower(49);
    assert.ok(jump < 1.35, `боссовый этаж сильнее предыдущего в ${jump.toFixed(2)} раза`);
    assert.ok(jump > 1.05, `боссовый этаж должен ощущаться ступенью: ${jump.toFixed(2)}`);
  });

  it('ни на одном этаже до 100 нет скачка больше 35%', () => {
    const bad = [];
    for (let f = 2; f <= 100; f += 1) {
      const jump = floorPower(f) / floorPower(f - 1);
      if (jump > 1.35) bad.push(`${f - 1}→${f}: ×${jump.toFixed(2)}`);
    }
    assert.deepEqual(bad, [], `скачки: ${bad.join(', ')}`);
  });

  it('после боссового этажа сила не проваливается вниз', () => {
    // Раньше 51 этаж был на 57% слабее 50-го — «стена, а за ней пустота».
    for (const boss of [20, 30, 40, 50, 60, 70, 80, 90]) {
      const drop = floorPower(boss + 1) / floorPower(boss);
      assert.ok(drop > 0.85, `этаж ${boss + 1} слабее боссового на ${Math.round((1 - drop) * 100)}%`);
    }
  });

  it('в среднем сложность растёт, а не топчется', () => {
    assert.ok(floorPower(60) > floorPower(40) * 1.3, 'к 60 этажу враги должны быть заметно сильнее');
    assert.ok(floorPower(20) > floorPower(10) * 1.5);
  });

  it('соседние обычные этажи различаются мало — качелей больше нет', () => {
    let worst = 0;
    for (let f = 12; f <= 99; f += 1) {
      if (f % 10 === 0 || (f - 1) % 10 === 0) continue; // боссовые ступени считаем отдельно
      const ratio = floorPower(f) / floorPower(f - 1);
      worst = Math.max(worst, Math.abs(1 - ratio));
    }
    assert.ok(worst < 0.15, `разброс соседних обычных этажей ${Math.round(worst * 100)}%`);
  });
});

describe('состав этажа', () => {
  it('на боссовом этаже трое: босс и два миньона', () => {
    const team = tower.buildTowerFloorTeam({ floor: 50, isBoss: true }, deps);
    assert.equal(team.length, 3);
    assert.equal(team.filter((u) => u.isBoss).length, 1);
  });

  it('на обычном этаже трое рядовых', () => {
    const team = tower.buildTowerFloorTeam({ floor: 49, isBoss: false }, deps);
    assert.equal(team.length, 3);
    assert.equal(team.filter((u) => u.isBoss).length, 0);
  });

  it('редкость врагов растёт с этажом', () => {
    assert.deepEqual(tower.towerHeroRarities(1), ['common']);
    assert.deepEqual(tower.towerHeroRarities(49), ['epic', 'legendary']);
  });

  it('шаблон задаёт характер, но не выводит врага из весовой категории', () => {
    // Танк остаётся танком (sta выше среднего), но не вдвое.
    const avg = tower.averageBaseFor(templates, ['epic', 'legendary']);
    for (const tpl of templates) {
      const b = tower.normalizedBase(tpl, avg);
      for (const key of ['str', 'int', 'sta', 'agi', 'acc']) {
        const ratio = b[key] / avg[key];
        assert.ok(ratio <= 1 + tower.TOWER_TEMPLATE_SPREAD + 1e-9 && ratio >= 1 - tower.TOWER_TEMPLATE_SPREAD - 1e-9,
          `${tpl.name}.${key} = ×${ratio.toFixed(2)} от средней`);
      }
    }
  });
});
