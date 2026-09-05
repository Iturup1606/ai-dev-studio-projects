// Тема трёх карт (1.9.39).
//
// Решение владельца: «поменяй у всех 3 карт фоны и сделай как фоны у осады боя
// в альянс; первая карта — скелеты, вторая и третья — монстры с подземелья, а
// боссы из мировых боссов».
//
// Главная ловушка этой правки — СЛОЖНОСТЬ. Пул подземелья тюнился отдельно от
// нежити Карты, и средний стат монстра подземелья вдвое выше. Если просто
// подменить арт, вторая и третья карты станут вдвое тяжелее, хотя сложность
// Карты обязана задаваться ступенью, а не тем, чей арт стоит на поле. Тесты
// ниже держат обе стороны: тему и неизменность сложности.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const m = require('../pve-monsters');
const wb = require('../world-boss');

const WORLD_BOSS_IDS = new Set(wb.WORLD_BOSSES.map((b) => b.id));
const EMPTY_USER = { heroes: [], battleTeam: [], buildings: {} };
const STAT_KEYS = ['str', 'int', 'sta', 'agi', 'acc'];

const teamStatSum = (team) => team.reduce(
  (sum, e) => sum + STAT_KEYS.reduce((s, k) => s + (e.stats[k] || 0), 0), 0,
);

describe('у каждой карты свой бестиарий', () => {
  it('первая карта — нежить, вторая и третья — монстры подземелья', () => {
    assert.equal(m.mapWorldArt(0), 'undead');
    assert.equal(m.mapWorldArt(1), 'monsters');
    assert.equal(m.mapWorldArt(2), 'monsters');
  });

  it('арт выбирается по миру, а не «всегда нежить»', () => {
    assert.equal(m.resolvePveEnemyArt({ type: 'map', worldIdx: 0 }), 'undead');
    assert.equal(m.resolvePveEnemyArt({ type: 'map', worldIdx: 2 }), 'monsters');
  });

  it('неизвестный мир не роняет бой, а откатывается к первой карте', () => {
    assert.equal(m.mapWorldArt(99), 'undead');
    assert.equal(m.mapWorldArt(undefined), 'undead');
  });
});

describe('боссы карт — мировые боссы', () => {
  it('на каждой карте свой босс, и все трое из события «Мировой босс»', () => {
    const ids = [0, 1, 2].map((w) => m.mapWorldBossId(w));
    assert.equal(new Set(ids).size, 3, 'боссы карт не должны повторяться');
    for (const id of ids) {
      assert.ok(WORLD_BOSS_IDS.has(id), `${id} не значится в WORLD_BOSSES`);
    }
  });

  it('у каждого босса есть боевые статы, имя и навыки', () => {
    for (const w of [0, 1, 2]) {
      const id = m.mapWorldBossId(w);
      assert.ok(m.MONSTER_BASE_STATS[id], `${id}: нет базовых статов`);
      assert.ok(m.MONSTER_DEFS[id]?.name, `${id}: нет имени`);
      assert.equal(m.pveMonsterSkills(id).length, 4, `${id}: должно быть 4 навыка`);
      assert.ok(m.monsterWeakness(id, m.MONSTER_BASE_STATS[id].role), `${id}: нет слабости`);
    }
  });

  it('арт боссов лежит на диске — иначе в бою будет пустое место', () => {
    const dir = path.join(__dirname, '..', '..', 'frontend', 'public', 'images', 'monsters', 'battle-stance');
    for (const w of [0, 1, 2]) {
      const id = m.mapWorldBossId(w);
      assert.ok(fs.existsSync(path.join(dir, `${id}.webp`)), `нет картинки ${id}.webp`);
    }
  });

  it('босс встаёт в центр отряда 10-го этажа', () => {
    for (const w of [0, 1, 2]) {
      const team = m.buildEnemyHeroTeam(EMPTY_USER, {
        type: 'map', worldIdx: w, stageIdx: 9, difficulty: w * 10 + 10,
        isBoss: true, enemyArt: m.mapWorldArt(w), forceMonsterId: m.mapWorldBossId(w),
      });
      assert.equal(team[0].templateId, m.mapWorldBossId(w));
      assert.ok(team[0].isBoss);
    }
  });
});

describe('смена бестиария не меняет сложность Карты', () => {
  it('нежить и монстры подземелья на одной ступени равны в пределах 10%', () => {
    for (const difficulty of [11, 15, 20, 25, 30]) {
      const undead = teamStatSum(m.buildEnemyHeroTeam(EMPTY_USER, { type: 'map', difficulty, enemyArt: 'undead' }));
      const beasts = teamStatSum(m.buildEnemyHeroTeam(EMPTY_USER, { type: 'map', difficulty, enemyArt: 'monsters' }));
      const gap = Math.abs(beasts / undead - 1);
      assert.ok(gap < 0.10, `ступень ${difficulty}: расхождение ${(gap * 100).toFixed(1)}% между пулами`);
    }
  });

  it('нормализация действует ТОЛЬКО на Карте — вне её герой идёт в полную силу', () => {
    // Волны и Карта делят одну и ту же ветку множителей, кроме mapMult (1.7) и
    // приведения масштаба. Значит по КАЖДОМУ юниту отношение статов обязано
    // равняться mapMult × mapArtScale(id этого юнита) — если бы приведение
    // утекло в другие режимы, отношение стало бы просто 1.7.
    const user = EMPTY_USER;
    const onMap = m.buildEnemyHeroTeam(user, { type: 'map', difficulty: 20, enemyArt: 'monsters' });
    const inWaves = m.buildEnemyHeroTeam(user, { type: 'waves', difficulty: 20, enemyArt: 'monsters' });
    assert.deepEqual(onMap.map((u) => u.templateId), inWaves.map((u) => u.templateId), 'одна и та же тройка');
    for (let i = 0; i < onMap.length; i += 1) {
      const expected = 1.7 * m.mapArtScale(onMap[i].templateId);
      const ratio = onMap[i].stats.sta / inWaves[i].stats.sta;
      assert.ok(
        Math.abs(ratio / expected - 1) < 0.02,
        `${onMap[i].templateId}: отношение Карта/волны ${ratio.toFixed(3)} при ожидаемом ${expected.toFixed(3)}`,
      );
    }
  });

  it('множитель приведения: пул карты как есть, герои подземелья ужимаются ПО ГЕРОЮ, босс как есть', () => {
    assert.equal(m.mapArtScale('ba_cinderhorn'), 1);
    // 2.1.x: каждый герой подземелья приводится к опорному среднему стату Карты
    // индивидуально — чем тяжелее база, тем сильнее ужатие. Иначе тройка с
    // легендаркой выходила тяжелее той же ступени первой карты (см. pve-monsters).
    const ownMean = (id) => STAT_KEYS.reduce((s, k) => s + m.MONSTER_BASE_STATS[id][k], 0) / STAT_KEYS.length;
    for (const id of m.PVE_MONSTER_STANCES) {
      const expected = m.MAP_STAT_ANCHOR / ownMean(id);
      assert.ok(Math.abs(m.mapArtScale(id) / expected - 1) < 1e-9, `${id}: mapArtScale ≠ опорный/средний стат`);
      assert.ok(m.mapArtScale(id) < 1, `${id}: герой подземелья должен ужиматься к масштабу Карты`);
    }
    // 2.1.x: ba_magma/ba_celestial убраны из пула подземелья (AoE-стены, см.
    // pve-monsters) — проверка «тяжёлая база ужимается сильнее» перенесена на
    // lich (легендарная база тяжелее эпической timewarden).
    assert.ok(m.mapArtScale('ba_lich') < m.mapArtScale('ba_timewarden'), 'легендарка ужимается сильнее эпика');
    assert.equal(m.mapArtScale(m.mapWorldBossId(1)), 1);
  });

  it('боссовый этаж — ступень, а не стена: не больше двух крат от 9-го', () => {
    for (const w of [0, 1, 2]) {
      const art = m.mapWorldArt(w);
      const stage9 = teamStatSum(m.buildEnemyHeroTeam(EMPTY_USER, {
        type: 'map', worldIdx: w, stageIdx: 8, difficulty: w * 10 + 9, enemyArt: art,
      }));
      const boss = teamStatSum(m.buildEnemyHeroTeam(EMPTY_USER, {
        type: 'map', worldIdx: w, stageIdx: 9, difficulty: w * 10 + 10,
        isBoss: true, enemyArt: art, forceMonsterId: m.mapWorldBossId(w),
      }));
      const jump = boss / stage9;
      assert.ok(jump > 1.2, `карта ${w + 1}: босс должен ощущаться ступенью (×${jump.toFixed(2)})`);
      assert.ok(jump < 2, `карта ${w + 1}: босс превратился в стену (×${jump.toFixed(2)})`);
    }
  });
});

describe('фоны карт — осадные', () => {
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  it('battleBackgroundTheme отдаёт осадные плиты для всех трёх миров', () => {
    for (const theme of ['siege-grove', 'siege-ash', 'siege-frost']) {
      assert.match(SRC, new RegExp(`return '${theme}';`), `в server.js нет темы ${theme}`);
    }
  });

  it('плиты фонов лежат на диске', () => {
    const dir = path.join(__dirname, '..', '..', 'frontend', 'public', 'images', 'battle-bg');
    for (const theme of ['siege-grove', 'siege-ash', 'siege-frost']) {
      assert.ok(fs.existsSync(path.join(dir, `${theme}.webp`)), `нет фона ${theme}.webp`);
    }
  });

  it('витрина карт на фронте показывает те же фоны', () => {
    const worlds = fs.readFileSync(
      path.join(__dirname, '..', '..', 'frontend', 'src', 'constants', 'worlds.js'), 'utf8',
    );
    for (const theme of ['siege-grove', 'siege-ash', 'siege-frost']) {
      assert.ok(worlds.includes(`/images/battle-bg/${theme}.webp`), `worlds.js не ссылается на ${theme}`);
    }
    assert.ok(!/battle-bg\/(forest|desert|winter)\.webp/.test(worlds), 'остались старые био-фоны');
  });
});
