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
  MONSTER_STAT_SCALE,
} = require('../pve-monsters');
const { simulateBattle } = require('../combat-engine');
const HEROES_CFG = require('../../shared/heroes-config.json');

test('эффективная сложность: лёгкая зона F1–10, средняя до F500, дальше пологий хвост', () => {
  // 1.9.1 (решение владельца): «до 500 этажа средне-легко, дальше по чуть-чуть».
  // Раньше кривая ломалась дважды (F80 и F110) и после F110 шла по 0.5 dd за
  // этаж — развитый отряд упирался в стену уже к F150–200. Теперь зон три:
  // лёгкая F1–10 (0.30/этаж), средняя F10–500 (0.178/этаж) и хвост (0.045/этаж).
  assert.equal(dungeonEffectiveDifficulty(1), 0.3);
  assert.equal(dungeonEffectiveDifficulty(10), 3);
  // Стык F10→F11 без скачка.
  assert.ok(Math.abs(dungeonEffectiveDifficulty(11) - (3 + 0.178)) < 1e-9);
  // Середина: dd(F500) = 3 + 490×0.178 = 90.22 — это ~0.85 мощи максимального отряда.
  assert.ok(Math.abs(dungeonEffectiveDifficulty(500) - 90.22) < 1e-9, `dd(500)=${dungeonEffectiveDifficulty(500)}`);
  // Хвост за F500 — вчетверо пологее середины, стык без скачка.
  const midStep = dungeonEffectiveDifficulty(300) - dungeonEffectiveDifficulty(299);
  const tailStep = dungeonEffectiveDifficulty(700) - dungeonEffectiveDifficulty(699);
  assert.ok(Math.abs(midStep - 0.178) < 1e-9);
  assert.ok(Math.abs(tailStep - 0.045) < 1e-9);
  assert.ok(tailStep < midStep, 'после F500 сложность должна расти медленнее');
  assert.ok(Math.abs(dungeonEffectiveDifficulty(501) - (90.22 + 0.045)) < 1e-9);
  // Монотонно неубывающая на всём диапазоне.
  let prev = -1;
  for (let f = 1; f <= 1000; f += 1) {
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

  // F70: dd = 3 + 60×0.178 = 13.68 → level = round(1 + 13.68×0.68) = 10.
  const s70 = dungeonScaling(70);
  assert.equal(s70.level, 10);
  assert.ok(Math.abs(s70.powerMult - (0.40 + 3 * 0.028 + 10.68 * 0.022)) < 1e-4);
  assert.ok(Math.abs(s70.dmgMult - (0.85 + 3 * 0.012 + 10.68 * 0.010)) < 1e-4);

  // Демпфер и урон монотонно растут с этажом.
  let prevPower = -1;
  let prevDmg = -1;
  for (let f = 1; f <= 600; f += 1) {
    const s = dungeonScaling(f);
    assert.ok(s.powerMult >= prevPower, `powerMult должен расти: F${f}`);
    assert.ok(s.dmgMult >= prevDmg, `dmgMult должен расти: F${f}`);
    prevPower = s.powerMult;
    prevDmg = s.dmgMult;
  }
});

test('F1: уровни 1/2/3, статы приглушены пологой кривой (легко)', () => {
  const team = buildEnemyHeroTeam({}, { type: 'pve', floor: 1, difficulty: 1 });
  assert.equal(team.length, 3);
  assert.deepEqual(team.map((e) => e.level), [1, 2, 3]);
  // Первый монстр — infernal_rift_demon (детерминированный сид), str из базы 34.
  // dd=0.3 → level 1, powerMult=0.4084, dmgMult=0.8536; statMult(lvl1)=powerMult.
  // 1.7.0: поверх — глобальный нёрф монстров данжа ×0.85 (DUNGEON_MONSTER_NERF).
  const s = dungeonScaling(1);
  const expected = Math.round(34 * (1 * s.powerMult * DUNGEON_MONSTER_NERF) * s.dmgMult * MONSTER_STAT_SCALE);
  assert.equal(DUNGEON_MONSTER_NERF, 0.85);
  assert.equal(team[0].templateId, 'infernal_rift_demon');
  assert.equal(team[0].stats.str, expected);
  assert.ok(team[0].stats.str < MONSTER_BASE_STATS.infernal_rift_demon.str * 0.5 * MONSTER_STAT_SCALE,
    'вход в подземелье заметно слабее «сырой» базы mid-game монстра');
});

test('изоляция: башня/карта/волны используют прежнюю формулу, не кривую подземелья', () => {
  // 1.9.1: башня стала пологой до F100 (0.08 уровня, 0.004 статов, 0.002 урона
  // за этаж вместо 0.28/0.018/0.009). Формула башни по-прежнему СВОЯ — кривая
  // подземелья на неё не распространяется, это и проверяет тест.
  // Башня F30 (>20): softHighFloor → level = round(13 + 10×0.08) = 14.
  const tower = buildEnemyHeroTeam({}, { type: 'tower', floor: 30, difficulty: 30, forceCount: 1 });
  assert.equal(tower[0].level, 14);
  const baseT = MONSTER_BASE_STATS[tower[0].templateId];
  const expT = Math.round(baseT.str * ((1 + 13 * 0.055) * (1.84 + 10 * 0.004)) * (1.4 + 10 * 0.002) * MONSTER_STAT_SCALE);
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
// 1.9.1: боевые числа подняты ×3 (scaleHeroStats в server.js, MONSTER_STAT_SCALE
// в pve-monsters). Отряд-эталон в тесте — зеркало игрока, поэтому масштаб тот же:
// иначе тест сравнивал бы старого героя с новым монстром.
const STAT_SCALE = 3;

function buildStarterTeam() {
  const ids = ['bloodline_militia_spearman', 'ash_village_archer', 'candle_acolyte'];
  return ids.map((id) => {
    const tpl = HEROES_CFG.heroes.find((h) => h.heroId === id);
    const b = tpl.base;
    const mult = 1.03 * 1.04 * STAT_SCALE;
    const stats = {
      str: Math.round(b.str * mult), int: Math.round(b.int * mult),
      sta: b.sta * STAT_SCALE, agi: b.agi * STAT_SCALE, acc: b.acc * STAT_SCALE,
    };
    return {
      templateId: id,
      name: tpl.name || id,
      element: tpl.element,
      rarity: tpl.rarity,
      level: 1,
      stats,
      maxHp: Math.round((stats.sta * 40 + 600 * STAT_SCALE) * 1.05),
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
  // 1.9.1 (решение владельца): «до 500 этажа средне-легко, дальше по чуть-чуть».
  // Коридор растянут: СТАРТОВЫЙ отряд (1 уровень, без прокачки) упирается уже в
  // первой сотне — это нормально, глубина рассчитана на развитый отряд. Здесь
  // проверяем именно ФОРМУ: рост монотонный и без обрывов.
  const wF10 = wr(10);
  const wF60 = wr(60);
  const wF120 = wr(120);
  assert.ok(wF60 < wF10, `F60 (${wF60.toFixed(0)}%) должен быть тяжелее F10 (${wF10.toFixed(0)}%)`);
  assert.ok(wF120 <= wF60, `F120 (${wF120.toFixed(0)}%) не легче F60 (${wF60.toFixed(0)}%)`);
  assert.ok(wF120 <= 75, `F120 (${wF120.toFixed(0)}%) для стартового отряда уже не «лёгкий»`);
});
