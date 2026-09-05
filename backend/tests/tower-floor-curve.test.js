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
  id: h.heroId, name: h.name, rarity: h.rarity || 'common', role: h.combatRole || 'attacker',
  base: h.base, skills: h.skills || [],
}));
// 2.0.19: масштаб берём из боевого модуля, а не зашиваем числом — тесты
// уже разъезжались с сервером, когда шкалу поднимали.
const HERO_STAT_SCALE = require('../combat-scale').HERO_STAT_SCALE;
const scaleHeroStats = (s) => ({
  str: Math.round(s.str * HERO_STAT_SCALE), int: Math.round(s.int * HERO_STAT_SCALE),
  sta: Math.round(s.sta * HERO_STAT_SCALE), agi: Math.round(s.agi * HERO_STAT_SCALE),
  acc: Math.round(s.acc * HERO_STAT_SCALE),
});
// 2.1.x: deps — как у server.js (towerDeps), включая estimateBattlerPower:
// без него билдер работает в запасном статном режиме, и тест мерял бы кривую,
// которую игрок не видит. buildTowerFloorTeam здесь — тот же вызов, что
// делает buildPveEnemies в server.js для башни (рядовые и боссовые этажи).
const deps = { templates, scaleHeroStats, heroStatScale: HERO_STAT_SCALE, inferRole, enemyCount: 3, estimateBattlerPower };

const floorPower = (floor) => tower
  .buildTowerFloorTeam({ floor, isBoss: floor % 10 === 0 }, deps)
  .reduce((sum, unit) => sum + estimateBattlerPower(unit), 0);

/**
 * Мощь этажа БЕЗ вклада наборов навыков (1.9.61). С 2.1.x не используется в
 * проверках (калибровочной осью стала полная мощь и винрейт), оставлена как
 * диагностический помощник для ручных замеров.
 */
const floorStatPower = (floor) => tower
  .buildTowerFloorTeam({ floor, isBoss: floor % 10 === 0 }, deps)
  .reduce((sum, u) => {
    const st = u.stats || {};
    return sum + (st.str || 0) * 2.2 + (st.int || 0) * 1.4 + (st.sta || 0) * 1.0
      + (st.agi || 0) * 0.9 + (st.acc || 0) * 1.0;
  }, 0);

describe('кривая мощи Башни (живой путь, 2.1.x)', () => {
  // Контракт переосмыслен: с 2.1.x этаж калибруется в ВИНРЕЙТАХ (таблицы
  // TOWER_BAND_TARGET_* в pve-tower.js), а мощь — ручка калибровки, поглощающая
  // смертоносность состава полосы. Поэтому абсолютные соотношения мощи между
  // полосами (F20 ≥ 1.5×F10, «после босса не ниже») больше не являются
  // инвариантом — после боссового этажа мощь может опускаться (передышка
  // новой полосы), это задумано. Инварианты ниже — то, что игрок реально
  // чувствует: постоянный состав внутри полосы, плавный рост внутри неё,
  // боссовый этаж — ступень, долгий рост с этажом.

  it('состав постоянен внутри полосы — лотереи поэтажной больше нет', () => {
    for (const [a, b] of [[11, 19], [21, 29], [31, 39]]) {
      const ids = (f) => tower.buildTowerFloorTeam({ floor: f, isBoss: false }, deps)
        .map((u) => u.templateId).join(',');
      assert.equal(ids(b), ids(a), `состав этажей ${a} и ${b} различается`);
    }
  });

  it('мощь внутри полосы растёт плавно и монотонно', () => {
    for (let band = 1; band <= 5; band += 1) {
      let prev = 0;
      for (let f = (band - 1) * 10 + 1; f <= band * 10 - 1; f += 1) {
        const p = floorPower(f);
        if (prev > 0) {
          const ratio = p / prev;
          // Нижняя граница 0.97, а не 1.00: на малых числах первых этажей
          // округление статов съедает внутриполосный рост (+0.5%/этаж).
          assert.ok(ratio >= 0.97 && ratio <= 1.15, `этаж ${f - 1}→${f}: ×${ratio.toFixed(2)}`);
        }
        prev = p;
      }
    }
  });

  it('боссовый этаж — ступень по ВИНРЕЙТУ, а не стена по мощи', () => {
    // Мощь боссового этажа может быть НИЖЕ предыдущего рядового (полоса 3:
    // состав босс-этажа смертоноснее на единицу мощи, калибровка это
    // компенсирует) — поэтому ступень проверяется винрейтом: на боссовом
    // этаже он обязан проседать, но не обваливаться в ноль.
    const { simulateBattle } = require('../combat-engine');
    const { buildReferencePlayerTeam } = require('../tower-winrate-sim');
    const team = buildReferencePlayerTeam(10);
    const wr = (floor, isBoss) => {
      const enemies = tower.buildTowerFloorTeam({ floor, isBoss }, deps);
      let wins = 0;
      for (let i = 0; i < 200; i += 1) {
        const r = simulateBattle(team, enemies, null, { seed: `step-f${floor}-r${i}` });
        if (r.winner === 'A') wins += 1;
      }
      return wins / 2;
    };
    for (const boss of [10, 20, 30]) {
      const drop = wr(boss - 1, false) - wr(boss, true);
      assert.ok(drop >= 5, `этаж ${boss} не ощущается ступенью: винрейт выше рядового на ${-drop} п.п.`);
      assert.ok(wr(boss, true) >= 30, `этаж ${boss} — стена: ${wr(boss, true)}%`);
      const jump = floorPower(boss) / floorPower(boss - 1);
      assert.ok(jump < 3.0, `этаж ${boss} не должен быть стеной по мощи: ×${jump.toFixed(2)}`);
    }
  });

  it('в длинную сложность растёт, а не топчется', () => {
    assert.ok(floorPower(60) > floorPower(30), 'к 60 этажу враги сильнее 30-го');
    assert.ok(floorPower(100) > floorPower(30) * 2, 'к 100 этажу враги заметно сильнее 30-го');
  });

  it('в отряде врага не больше одного лекаря — защита от таймаут-гринда', () => {
    for (let f = 1; f <= 100; f += 1) {
      const team = tower.buildTowerFloorTeam({ floor: f, isBoss: f % 10 === 0 }, deps);
      const healers = team.filter((u) => u.healer).length;
      assert.ok(healers <= 1, `этаж ${f}: лекарей ${healers}`);
    }
  });

  it('качелей винрейта внутри полосы нет (замер на референс-отряде 10 уровня)', () => {
    // Историческая жалоба: F4–F9 качало 37.5/24/95.5/96/17/20%. Теперь внутри
    // полосы меняется только мощь, и соседние этажи обязаны давать близкий
    // винрейт. Боссовые этажи — отдельная ступень, их коридоры в basic.test.js.
    const { simulateBattle } = require('../combat-engine');
    const { buildReferencePlayerTeam } = require('../tower-winrate-sim');
    const team = buildReferencePlayerTeam(10);
    const wr = (floor) => {
      const enemies = tower.buildTowerFloorTeam({ floor, isBoss: false }, deps);
      let wins = 0;
      for (let i = 0; i < 100; i += 1) {
        const r = simulateBattle(team, enemies, null, { seed: `curve-f${floor}-r${i}` });
        if (r.winner === 'A') wins += 1;
      }
      return wins;
    };
    for (const [a, b] of [[4, 5], [5, 6], [13, 14], [14, 15], [24, 25], [25, 26]]) {
      const spread = Math.abs(wr(b) - wr(a));
      assert.ok(spread <= 20, `этажи ${a}→${b}: качели ${spread} п.п.`);
    }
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
    // Ребейз под новый ростер: uncommon в каталоге нет, поэтому ранняя башня
    // идёт common+rare (пул из 11 — этаж из троих собирается всегда).
    assert.deepEqual(tower.towerHeroRarities(1), ['common', 'rare']);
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
