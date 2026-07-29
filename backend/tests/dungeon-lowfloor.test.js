// Пологая кривая сложности подземелья (1.5.8): вместо ступенчатого демпфера
// F1–20 + стены F21+ — одна гладкая «эффективная сложность» dd, растущая
// медленно (dungeonEffectiveDifficulty / dungeonScaling). Игрок: «первые 10
// этажей совсем лёгкие, дальше плавный подъём, средняя сложность к F60–80».
// Тесты: формулы кривой, изоляция других режимов (башня/карта/волны без
// изменений) и винрейт-коридор стартового отряда против РЕАЛЬНОГО
// buildEnemyHeroTeam + simulateBattle.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildEnemyHeroTeam,
  isDungeonFloor,
  dungeonEffectiveDifficulty,
  dungeonScaling,
  DUNGEON_MONSTER_NERF,
  MONSTER_BASE_STATS,
} = require('../pve-monsters');
const { simulateBattle } = require('../combat-engine');
const HEROES_CFG = require('../../shared/heroes-config.json');

test('эффективная сложность: лёгкая зона F1–10, плавный подъём дальше, непрерывность на стыке', () => {
  // Лёгкая зона: dd = floor × 0.30.
  assert.equal(dungeonEffectiveDifficulty(1), 0.3);
  assert.equal(dungeonEffectiveDifficulty(10), 3);
  // Стык F10→F11 без скачка (10×0.30 = 3.0, затем +0.29/этаж).
  assert.ok(Math.abs(dungeonEffectiveDifficulty(11) - 3.29) < 1e-9);
  // Ramp: dd(F70) = 3 + 60×0.29 = 20.4 — «средняя» зона (уровень старого F21+).
  assert.ok(Math.abs(dungeonEffectiveDifficulty(70) - 20.4) < 1e-9);
  // Глубокая зона (F>80): более пологий рост (0.191/этаж), стык на F80 без скачка.
  // dd(F80)=23.3; dd(F81)=23.3+0.191; «стена» макс-игрока сдвинута к ~F350.
  const dd80 = dungeonEffectiveDifficulty(80);
  assert.ok(Math.abs(dd80 - 23.3) < 1e-9, `dd(80)=${dd80}`);
  assert.ok(Math.abs(dungeonEffectiveDifficulty(81) - (23.3 + 0.191)) < 1e-9);
  // Пологее средней зоны В ЗОНЕ F80–110 (0.191/этаж): прирост < ramp.
  const deepStep = dungeonEffectiveDifficulty(100) - dungeonEffectiveDifficulty(99);
  const rampStep = dungeonEffectiveDifficulty(50) - dungeonEffectiveDifficulty(49);
  assert.ok(deepStep < rampStep, `deep ${deepStep} должен быть пологее ramp ${rampStep}`);
  // 1.5.8: после F110 — крутая стена сложности (0.5/этаж), заметно круче ramp.
  const hardStep = dungeonEffectiveDifficulty(150) - dungeonEffectiveDifficulty(149);
  assert.ok(hardStep > rampStep, `hard ${hardStep} должен быть круче ramp ${rampStep}`);
  // Монотонно неубывающая.
  let prev = -1;
  for (let f = 1; f <= 200; f += 1) {
    const dd = dungeonEffectiveDifficulty(f);
    assert.ok(dd >= prev, `dd должна расти: F${f}`);
    prev = dd;
  }
  // Вне подземелья (без floor) — база лёгкой зоны.
  assert.equal(dungeonEffectiveDifficulty(undefined), 0.3);
});

test('dungeonScaling: уровень, демпфер статов и множитель урона по формулам', () => {
  const s1 = dungeonScaling(1);
  assert.equal(s1.level, 1);
  assert.ok(Math.abs(s1.powerMult - (0.40 + 0.3 * 0.028)) < 1e-9);
  assert.ok(Math.abs(s1.dmgMult - (0.85 + 0.3 * 0.012)) < 1e-9);

  const s70 = dungeonScaling(70);
  assert.equal(s70.level, 15);                 // round(1 + 20.4×0.68)
  // 1.6.0 (нёрф мид-гейма): 0.40 + 3×0.028 + 17.4×0.022 — средняя зона ~0.87 (было ~0.97).
  assert.ok(Math.abs(s70.powerMult - 0.8668) < 1e-4);
  assert.ok(Math.abs(s70.dmgMult - 1.06) < 1e-4); // 0.85 + 3×0.012 + 17.4×0.010 (было ~1.09)

  // Демпфер и урон монотонно растут с этажом.
  let pp = -1, pd = -1;
  for (let f = 1; f <= 200; f += 1) {
    const s = dungeonScaling(f);
    assert.ok(s.powerMult >= pp && s.dmgMult >= pd, `монотонность F${f}`);
    pp = s.powerMult; pd = s.dmgMult;
  }
});

test('isDungeonFloor: только type=pve с floor≥1', () => {
  assert.equal(isDungeonFloor({ type: 'pve', floor: 1 }), true);
  assert.equal(isDungeonFloor({ type: 'pve', floor: 200 }), true);
  assert.equal(isDungeonFloor({ type: 'map', floor: 3 }), false);
  assert.equal(isDungeonFloor({ type: 'tower', floor: 3 }), false);
  assert.equal(isDungeonFloor({ waveNum: 2 }), false, 'волны без type — не подземелье');
  assert.equal(isDungeonFloor({ type: 'pve' }), false, 'без floor — не подземелье');
});

test('F1: уровни 1/2/3, статы приглушены пологой кривой (легко)', () => {
  const team = buildEnemyHeroTeam({}, { type: 'pve', floor: 1, difficulty: 1 });
  assert.equal(team.length, 3);
  assert.deepEqual(team.map((e) => e.level), [1, 2, 3]);
  // Первый монстр — infernal_rift_demon (детерминированный сид), str из базы 34.
  // dd=0.3 → level 1, powerMult=0.4084, dmgMult=0.8536; statMult(lvl1)=powerMult.
  // 1.7.0: поверх — глобальный нёрф монстров данжа ×0.85 (DUNGEON_MONSTER_NERF).
  const s = dungeonScaling(1);
  const expected = Math.round(34 * (1 * s.powerMult * DUNGEON_MONSTER_NERF) * s.dmgMult);
  assert.equal(DUNGEON_MONSTER_NERF, 0.85);
  assert.equal(team[0].templateId, 'infernal_rift_demon');
  assert.equal(team[0].stats.str, expected);
  assert.ok(team[0].stats.str < MONSTER_BASE_STATS.infernal_rift_demon.str * 0.5,
    'вход в подземелье заметно слабее «сырой» базы mid-game монстра');
});

test('изоляция: башня/карта/волны используют прежнюю формулу, не кривую подземелья', () => {
  // Башня F30 (>20): softHighFloor → level = round(13 + 10×0.28) = 16.
  const tower = buildEnemyHeroTeam({}, { type: 'tower', floor: 30, difficulty: 30, forceCount: 1 });
  assert.equal(tower[0].level, 16);
  const baseT = MONSTER_BASE_STATS[tower[0].templateId];
  const expT = Math.round(baseT.str * ((1 + 15 * 0.055) * (1.84 + 10 * 0.018)) * (1.4 + 10 * 0.009));
  assert.equal(tower[0].stats.str, expT);

  // Башня F10 (≤20): базовая формула level = floor(2 + 10×0.55) = 7.
  const towerLow = buildEnemyHeroTeam({}, { type: 'tower', floor: 10, difficulty: 10, forceCount: 1 });
  assert.equal(towerLow[0].level, 7);

  // Карта (undead): своя формула + ×1.7, демпфер подземелья не применяется.
  const map = buildEnemyHeroTeam({}, { type: 'map', worldIdx: 0, stageIdx: 0, enemyArt: 'undead', difficulty: 1 });
  assert.deepEqual(map.map((e) => e.level), [2, 3, 4]);

  // Волны (без type): прежняя формула.
  const waves = buildEnemyHeroTeam({}, { waveNum: 1, difficulty: 5 });
  assert.deepEqual(waves.map((e) => e.level), [4, 5, 6]);
});

// ── Винрейт-коридор: стартовый отряд свежего гостя vs реальные враги этажей ──
function buildStarterTeam() {
  const ids = ['bloodline_militia_spearman', 'ash_village_archer', 'candle_acolyte'];
  return ids.map((id) => {
    const tpl = HEROES_CFG.heroes.find((h) => h.heroId === id);
    const b = tpl.base;
    const mult = 1.03 * 1.04;
    const stats = {
      str: Math.round(b.str * mult), int: Math.round(b.int * mult),
      sta: b.sta, agi: b.agi, acc: b.acc,
    };
    return {
      templateId: id,
      name: tpl.name || id,
      element: tpl.element,
      rarity: tpl.rarity,
      level: 1,
      stats,
      maxHp: Math.round((stats.sta * 40 + 600) * 1.05),
      role: (tpl.role || '').toLowerCase(),
      skills: (tpl.skills || []).map((s) => ({ ...s, level: s.unlockLevel <= 1 ? 1 : 0 })),
    };
  });
}

// featured-центровка (centerFeaturedEnemy в server.js) — влияет на порядок слотов.
const RANK = { common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 5, mythic: 6 };
function centerFeatured(team) {
  const score = (e) => (RANK[e.rarity] || 0) * 1e9 + (e.level || 0) * 1e5 + (e.maxHp || 0);
  let best = team[0];
  for (const e of team) if (score(e) > score(best)) best = e;
  const others = team.filter((e) => e !== best);
  const mid = Math.floor(team.length / 2);
  const out = []; let oi = 0;
  for (let i = 0; i < team.length; i++) out.push(i === mid ? best : others[oi++]);
  return out;
}

test('винрейт-коридор: стартовый отряд легко проходит вход, сложность растёт по восходящей', () => {
  const starters = buildStarterTeam();
  const RUNS = 200;
  const wr = (floor) => {
    const enemies = centerFeatured(buildEnemyHeroTeam({}, { type: 'pve', floor, difficulty: floor }));
    let wins = 0;
    for (let r = 0; r < RUNS; r++) {
      const res = simulateBattle(starters, enemies, null, { seed: `dungeon-f${floor}-r${r}` });
      if (res.winner === 'A') wins += 1;
    }
    return (wins / RUNS) * 100;
  };

  // Первые 10 этажей — тривиальны (совсем лёгкие): винрейт очень высокий.
  for (let floor = 1; floor <= 10; floor += 1) {
    assert.ok(wr(floor) >= 90, `F${floor}: вход должен быть лёгким (винрейт ≥90%)`);
  }
  // Сложность растёт по восходящей: глубокие этажи заметно тяжелее входа.
  // 1.7.0 (нёрф монстров ×0.85): коридор сместился на ~10 этажей вниз по сложности —
  // «уже не лёгкий» для стартового отряда теперь F50 (~60%), а не F40 (~75%).
  const wF10 = wr(10);
  const wF40 = wr(40);
  const wF50 = wr(50);
  assert.ok(wF40 < wF10, `F40 (${wF40.toFixed(0)}%) должен быть тяжелее F10 (${wF10.toFixed(0)}%)`);
  assert.ok(wF50 <= 75, `F50 (${wF50.toFixed(0)}%) для стартового отряда уже не «лёгкий»`);
});
