// Низкоэтажный демпфер подземелья (1.5.0): на этажах 1–9 уровни и статы
// монстров приглушены (DUNGEON_LOWFLOOR_STAT_MULT), чтобы стартовый отряд
// проходил вход в режим. Тесты: значения демпфера, кривая уровней, изоляция
// других режимов (башня/карта/волны/боссы без изменений) и винрейт-коридор
// стартового отряда против РЕАЛЬНОГО buildEnemyHeroTeam + simulateBattle.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildEnemyHeroTeam,
  isLowDungeonFloor,
  dungeonLowFloorStatMult,
  dungeonLowFloorBaseLevel,
  DUNGEON_LOWFLOOR_STAT_MULT,
  MONSTER_BASE_STATS,
} = require('../pve-monsters');
const { simulateBattle } = require('../combat-engine');
const HEROES_CFG = require('../../shared/heroes-config.json');

test('демпфер: точные значения по этажам 1–9, identity вне диапазона', () => {
  assert.deepEqual(DUNGEON_LOWFLOOR_STAT_MULT, {
    1: 0.72, 2: 0.74, 3: 0.82, 4: 0.75, 5: 0.71, 6: 0.71, 7: 0.65, 8: 0.6, 9: 0.58,
  });
  assert.equal(dungeonLowFloorStatMult(10), 1);
  assert.equal(dungeonLowFloorStatMult(15), 1);
  assert.equal(dungeonLowFloorStatMult(undefined), 1);
});

test('кривая уровней низких этажей: F1→1, F3→2, F6→3, F8→4', () => {
  assert.equal(dungeonLowFloorBaseLevel(1), 1);
  assert.equal(dungeonLowFloorBaseLevel(3), 2);
  assert.equal(dungeonLowFloorBaseLevel(5), 3);
  assert.equal(dungeonLowFloorBaseLevel(6), 3);
  assert.equal(dungeonLowFloorBaseLevel(8), 4);
});

test('isLowDungeonFloor: только type=pve с этажом 1–9', () => {
  assert.equal(isLowDungeonFloor({ type: 'pve', floor: 1 }), true);
  assert.equal(isLowDungeonFloor({ type: 'pve', floor: 9 }), true);
  assert.equal(isLowDungeonFloor({ type: 'pve', floor: 10 }), false);
  assert.equal(isLowDungeonFloor({ type: 'map', floor: 3 }), false);
  assert.equal(isLowDungeonFloor({ type: 'tower', floor: 3 }), false);
  assert.equal(isLowDungeonFloor({ waveNum: 2 }), false, 'волны без type — не подземелье');
  assert.equal(isLowDungeonFloor({ type: 'pve' }), false, 'без floor — не низкий этаж');
});

test('F1: уровни 1/2/3 и статы приглушены демпфером 0.72', () => {
  const team = buildEnemyHeroTeam({}, { type: 'pve', floor: 1, difficulty: 1 });
  assert.equal(team.length, 3);
  assert.deepEqual(team.map((e) => e.level), [1, 2, 3]);
  // Первый монстр — infernal_rift_demon (детерминированный сид), str из базы 34:
  // lvl 1 → statMult 1.0, powerMult 1.042 × 0.72, dmgMult 1.02
  const expected = Math.round(34 * (1.042 * 0.72) * 1.02);
  assert.equal(team[0].templateId, 'infernal_rift_demon');
  assert.equal(team[0].stats.str, expected);
  assert.ok(team[0].stats.str < MONSTER_BASE_STATS.infernal_rift_demon.str,
    'статы ниже «сырой» базы mid-game монстра');
});

test('изоляция: этаж ≥10, карта и волны — прежняя формула без демпфера', () => {
  // F10 миньоны босса: старая кривая уровней 7/8 и powerMult без демпфера
  const f10 = buildEnemyHeroTeam({}, { type: 'pve', floor: 10, difficulty: 10, isBoss: false, forceCount: 2 });
  assert.deepEqual(f10.map((e) => e.level), [7, 8]);
  const base = MONSTER_BASE_STATS[f10[0].templateId];
  const expectedStr = Math.round(base.str * ((1 + 6 * 0.055) * 1.42) * 1.2);
  assert.equal(f10[0].stats.str, expectedStr);

  // Карта (undead): демпфер не применяется даже с floor в ctx
  const map = buildEnemyHeroTeam({}, { type: 'map', worldIdx: 0, stageIdx: 0, enemyArt: 'undead', difficulty: 1 });
  assert.deepEqual(map.map((e) => e.level), [2, 3, 4]);

  // Волны (без type): прежняя формула
  const waves = buildEnemyHeroTeam({}, { waveNum: 1, difficulty: 5 });
  assert.deepEqual(waves.map((e) => e.level), [4, 5, 6]);
});

// ── Винрейт-коридор: стартовый отряд свежего гостя vs реальные враги этажей ──
// Стартовый отряд: level 1, казарма 1 (×1.03 str/int, ×1.05 hp),
// парная синергия tank+archer (×1.04 str/int) — как heroToBattler для новичка.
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

// Коридоры под целевую кривую (калибровка 1000 боёв/этаж: 88.7/77.3/71/58.9/50.7/44/33.5/35.2/32.5).
// Сиды фиксированы → прогон детерминирован; коридоры шире статистического шума,
// чтобы ловить регрессии баланса, а не флаки.
const WINRATE_BANDS = {
  1: [80, 95], 2: [68, 86], 3: [60, 82], 4: [48, 70], 5: [40, 62],
  6: [34, 56], 7: [24, 45], 8: [24, 45], 9: [22, 44],
};

test('винрейт-коридор: стартовый отряд плавно упирается в этажи 1–9', () => {
  const starters = buildStarterTeam();
  const RUNS = 300;
  const winrates = {};
  for (let floor = 1; floor <= 9; floor++) {
    const enemies = centerFeatured(buildEnemyHeroTeam({}, { type: 'pve', floor, difficulty: floor }));
    let wins = 0;
    for (let r = 0; r < RUNS; r++) {
      const res = simulateBattle(starters, enemies, null, { seed: `lowfloor-f${floor}-r${r}` });
      if (res.winner === 'A') wins += 1;
    }
    winrates[floor] = (wins / RUNS) * 100;
    const [lo, hi] = WINRATE_BANDS[floor];
    assert.ok(winrates[floor] >= lo && winrates[floor] <= hi,
      `F${floor}: винрейт ${winrates[floor].toFixed(1)}% вне коридора ${lo}–${hi}%`);
  }
  // Монотонное ужесточение: вход заметно легче стены (допуск ±5 п.п. на соседях).
  assert.ok(winrates[1] > winrates[5] + 20, `F1 (${winrates[1]}) должен быть намного легче F5 (${winrates[5]})`);
  assert.ok(winrates[5] > winrates[9], `F5 (${winrates[5]}) должен быть легче F9 (${winrates[9]})`);
});
