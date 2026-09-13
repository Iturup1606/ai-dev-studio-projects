// Пологая кривая сложности подземелья (1.5.8): вместо ступенчатого демпфера
// F1–20 + стены F21+ — одна гладкая «эффективная сложность» dd, растущая
// медленно (dungeonEffectiveDifficulty / dungeonScaling). Игрок: «первые 10
// этажей совсем лёгкие, дальше плавный подъём, средняя сложность к F60–80».
// Тесты: формулы кривой, изоляция других режимов (башня/карта/волны без
// изменений) и винрейт-коридор стартового отряда против РЕАЛЬНОГО состава
// этажей (buildDungeonEnemies: мобы + босс-этажи с боссом и миньонами) и
// simulateBattle.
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
  // лёгкая F1–10 (0.30/этаж), средняя F10–500 (0.178/этаж) и хвост (0.040/этаж
  // — смягчён с 0.045: на глубоком фронтире бой шёл 2-4 раунда и HP/навыки не
  // успевали отыграть, замер tail-variants; оверрайд — dungeon.tailSlope).
  assert.equal(dungeonEffectiveDifficulty(1), 0.3);
  assert.equal(dungeonEffectiveDifficulty(10), 3);
  // Стык F10→F11 без скачка.
  assert.ok(Math.abs(dungeonEffectiveDifficulty(11) - (3 + 0.178)) < 1e-9);
  // Середина: dd(F500) = 3 + 490×0.178 = 90.22 — это ~0.85 мощи максимального отряда.
  assert.ok(Math.abs(dungeonEffectiveDifficulty(500) - 90.22) < 1e-9, `dd(500)=${dungeonEffectiveDifficulty(500)}`);
  // Хвост за F500 — мягче середины, стык без скачка.
  const midStep = dungeonEffectiveDifficulty(300) - dungeonEffectiveDifficulty(299);
  const tailStep = dungeonEffectiveDifficulty(700) - dungeonEffectiveDifficulty(699);
  assert.ok(Math.abs(midStep - 0.178) < 1e-9);
  assert.ok(Math.abs(tailStep - 0.040) < 1e-9);
  assert.ok(tailStep < midStep, 'после F500 сложность должна расти медленнее');
  assert.ok(Math.abs(dungeonEffectiveDifficulty(501) - (90.22 + 0.040)) < 1e-9);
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

test('F1: уровни 1/2/3, скелет «танк+боец+маг», статы доведены до целевой мощи (легко)', () => {
  const team = buildEnemyHeroTeam({}, { type: 'pve', floor: 1, difficulty: 1 });
  assert.equal(team.length, 3);
  assert.deepEqual(team.map((e) => e.level), [1, 2, 3]);
  // Первый враг — ba_inferno: танковый слот архетипного скелета (2.1.x, см.
  // pve-monsters — состав больше не лотерея сида). Надбавки сложности живут
  // списком DUNGEON_DIFFICULTY_BUMPS: 2.0.19/2.0.28/2.0.29 «+15%» — проверяем,
  // что каждая на месте, а не слитое число.
  const { DUNGEON_DIFFICULTY_BUMP, DUNGEON_DIFFICULTY_BUMPS, dungeonUnitTargetPower } = require('../pve-monsters');
  const s = dungeonScaling(1);
  assert.equal(DUNGEON_MONSTER_NERF, 0.85);
  assert.deepEqual(DUNGEON_DIFFICULTY_BUMPS, [1.15, 1.15, 1.15], 'все три надбавки владельца на месте');
  assert.ok(
    Math.abs(DUNGEON_DIFFICULTY_BUMP - DUNGEON_DIFFICULTY_BUMPS.reduce((a, b) => a * b, 1)) < 1e-9,
    'итоговый множитель — произведение надбавок',
  );
  assert.equal(team[0].templateId, 'ba_inferno');
  assert.equal(team[0].unitType, 'hero');
  // Статы больше не считаются прямой формулой от сырой базы: юнит доведён до
  // ЦЕЛЕВОЙ МОЩИ этажа (normalizeDungeonUnit, 2.1.x) — иначе винрейт этажа был
  // лотереей набора навыков конкретного шаблона. Сравниваем ЭФФЕКТИВНУЮ мощь
  // (по активным навыкам + надбавка за DoT/контроль, как в зонде нормализации)
  // с целевой — допуск на клэмп доводки и округления.
  const { estimateBattlerPower } = require('../combat-engine');
  const { dungeonKitSurcharge } = require('../pve-monsters');
  const statMult = (1 + (s.dd * 0.68) * 0.055) * s.powerMult * DUNGEON_MONSTER_NERF * DUNGEON_DIFFICULTY_BUMP;
  const skillLvl = Math.min(40, Math.max(1, Math.floor(team[0].level / 2)));
  const target = dungeonUnitTargetPower(statMult, s.dmgMult, skillLvl);
  const active = team[0].skills.filter((sk) => (sk.level || 0) > 0);
  const effective = estimateBattlerPower({ ...team[0], skills: active }) * (1 + dungeonKitSurcharge(active));
  assert.ok(Math.abs(effective / target - 1) < 0.12,
    `эффективная мощь врага ${Math.round(effective)} далека от целевой ${Math.round(target)}`);
  // Сравниваем ВЕСЬ бюджет статов, а не одну силу. С раскладкой статов по ролям
  // (2.1.x) у танка ba_inferno сырая сила мала (13 из 86), а нормализованный
  // враг входа держит усреднённый профиль — по одной силе он «сильнее» сырой
  // базы, хотя в сумме заметно слабее. Инвариант теста — именно сумма.
  const budget = (st) => ['str', 'int', 'sta', 'agi', 'acc'].reduce((sum, k) => sum + (Number(st[k]) || 0), 0);
  assert.ok(budget(team[0].stats) < budget(MONSTER_BASE_STATS.ba_inferno) * 0.5 * MONSTER_STAT_SCALE,
    'вход в подземелье заметно слабее «сырой» базы mid-game врага');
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
// 2.0.19: масштаб берём из боевого модуля, а не зашиваем числом — тесты
// уже разъезжались с сервером, когда шкалу поднимали.
const STAT_SCALE = require('../combat-scale').HERO_STAT_SCALE;
const { HP_PER_STA, BATTLE_HP_MULT } = require('../combat-scale');

function buildStarterTeam() {
  const ids = ['ba_dawnguard', 'ba_silverwind', 'ba_dawnacolyte'];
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
      // 2.0.20: живучесть добавляется в формуле боя (heroToBattler умножает
      // запас на BATTLE_HP_MULT). Эталонный отряд обязан идти в бой с тем же
      // множителем, иначе тест сравнивает вчерашнего героя с сегодняшним врагом.
      maxHp: Math.round((stats.sta * HP_PER_STA + 600 * STAT_SCALE) * 1.05 * BATTLE_HP_MULT),
      role: (tpl.role || '').toLowerCase(),
      skills: (tpl.skills || []).map((s) => ({ ...s, level: s.unlockLevel <= 1 ? 1 : 0 })),
    };
  });
}

// Босс-этажи пиним к нейтральной неделе (armor_break — без hp/dmg множителей):
// иначе винрейт зависит от календарной недели weekly-модификатора (как в
// basic.test.js, там же обоснование).
const BOSS_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const NEUTRAL_BOSS_WEEK_NOW = (() => {
  const { WEEKLY_BOSS_MODIFIERS } = require('../pve-bosses');
  const idx = WEEKLY_BOSS_MODIFIERS.findIndex((m) => m.id === 'armor_break');
  return idx * BOSS_WEEK_MS;
})();
const { buildDungeonEnemies } = require('../dungeon-winrate-sim');

test('винрейт-коридор: стартовый отряд легко проходит вход, сложность растёт по восходящей', () => {
  const starters = buildStarterTeam();
  const RUNS = 200;
  // Реальный состав этажа (как buildPveEnemies в server.js): на каждом 10-м —
  // босс + 2 миньона. buildDungeonEnemies — зеркало боевого пути из
  // dungeon-winrate-sim, центровка featured уже внутри.
  const wr = (floor) => {
    const enemies = buildDungeonEnemies(floor, 1, NEUTRAL_BOSS_WEEK_NOW);
    let wins = 0;
    for (let r = 0; r < RUNS; r++) {
      const res = simulateBattle(starters, enemies, null, { seed: `dungeon-f${floor}-r${r}` });
      if (res.winner === 'A') wins += 1;
    }
    return (wins / RUNS) * 100;
  };

  // Первые 9 этажей — тривиальны (совсем лёгкие): винрейт очень высокий.
  for (let floor = 1; floor <= 9; floor += 1) {
    assert.ok(wr(floor) >= 90, `F${floor}: вход должен быть лёгким (винрейт ≥90%)`);
  }
  // F10 — первый БОСС-этаж (раньше тест мерял его против обычных мобов и не
  // видел настоящего состава). Под elimination босс обязан ДОБИВАТЬСЯ: в
  // бюджетном режиме стартеры «выигрывали» здесь ~79% по очкам, после смены
  // правила — 0% (стена на входе). Перекалибровка DUNGEON_BOSS_POWER/HP в
  // server.js (1.36/2.3 → 0.9/1.1) вернула ~88%; коридор ≥75% держит и лёгкость
  // входа, и запас на weekly-модификаторы соседних недель.
  assert.ok(wr(10) >= 75, 'F10 (босс): вход должен быть лёгким (винрейт ≥75%)');
  // 1.9.1 (решение владельца): «до 500 этажа средне-легко, дальше по чуть-чуть».
  // Коридор растянут: СТАРТОВЫЙ отряд (1 уровень, без прокачки) упирается уже в
  // первой сотне — это нормально, глубина рассчитана на развитый отряд. Здесь
  // проверяем именно ФОРМУ: рост монотонный и без обрывов.
  const wF10 = wr(10);
  const wF60 = wr(60);
  const wF120 = wr(120);
  // Монотонность — «не легче», а не «строго тяжелее»: стартовый отряд проходит и
  // F10, и F60 почти всегда (13.09: 100% и 99.5%), и строгое «<» решал один бой
  // из 200 — правка навыка врага на F60 (немота ba_timewarden 2→1 ход) его и
  // перевернула. Рост сложности по-настоящему проверяет F120 ниже.
  assert.ok(wF60 <= wF10, `F60 (${wF60.toFixed(0)}%) не должен быть легче F10 (${wF10.toFixed(0)}%)`);
  assert.ok(wF120 <= wF60, `F120 (${wF120.toFixed(0)}%) не легче F60 (${wF60.toFixed(0)}%)`);
  assert.ok(wF120 <= 75, `F120 (${wF120.toFixed(0)}%) для стартового отряда уже не «лёгкий»`);
});
