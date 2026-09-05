/**
 * Monte-Carlo винрейт-симулятор подземелья (обычные этажи + боссы).
 * Зеркало боевого пути: buildEnemyHeroTeam (pve-monsters) и
 * buildSuperMonsterTeam с dungeonBossScale (формула — как в server.js).
 * Run: node backend/dungeon-winrate-sim.js [playerLevel] [runs]
 */
const { simulateBattle } = require('./combat-engine');
const { buildEnemyHeroTeam, dungeonScaling } = require('./pve-monsters');
const { buildSuperMonsterTeam } = require('./pve-bosses');
const { buildReferencePlayerTeam } = require('./tower-winrate-sim');

// Зеркало боевых констант босс-этажей — с 2.1.x НЕ зеркало, а тот же источник:
// pve-monsters экспортирует DUNGEON_BOSS_* и dungeonBossScale, server.js и
// этот сим пользуются ими оба (прежнее дублирование расходилось: сим мерил
// босса с POWER 0.9 против живых 1.25). Env-оверрайд сохранён для сравнений
// «до/после» без правок файла.
const { DUNGEON_BOSS_POWER, DUNGEON_BOSS_HP, DUNGEON_BOSS_LEVEL_BONUS, dungeonBossScale: sharedDungeonBossScale } = require('./pve-monsters');
const BOSS_POWER = Number(process.env.AOB_DUNGEON_BOSS_POWER) || DUNGEON_BOSS_POWER;
const BOSS_HP = Number(process.env.AOB_DUNGEON_BOSS_HP) || DUNGEON_BOSS_HP;

function dungeonBossScale(floor) {
  if (BOSS_POWER === DUNGEON_BOSS_POWER && BOSS_HP === DUNGEON_BOSS_HP) return sharedDungeonBossScale(floor);
  const s = dungeonScaling(floor);
  const level = s.level + DUNGEON_BOSS_LEVEL_BONUS;
  return {
    level,
    statMult: (1 + (level - 1) * 0.055) * s.powerMult * BOSS_POWER,
    dmgMult: s.dmgMult,
    hpMult: BOSS_HP,
  };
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

function buildDungeonEnemies(floor, teamAvgLevel, now = Date.now()) {
  if (floor % 10 === 0) {
    const boss = buildSuperMonsterTeam(floor, teamAvgLevel, now, { scale: dungeonBossScale(floor) });
    // Миньоны — со слотов боец+маг (skeletonOffset 1), как в server.js
    // buildPveEnemies: танковый слот представляет босс (стена «две стены» F40).
    const minions = buildEnemyHeroTeam({}, {
      type: 'pve', floor, difficulty: floor, enemyArt: 'monsters', isBoss: false, forceCount: 2, skeletonOffset: 1,
    });
    return centerFeatured([...boss, ...minions]);
  }
  return centerFeatured(buildEnemyHeroTeam({}, { type: 'pve', floor, difficulty: floor }));
}

function runDungeonWinRateSim(opts = {}) {
  const floors = opts.floors || [5, 10, 15, 20, 25, 30, 40, 50, 70];
  const runs = opts.runs || 200;
  const playerLevel = opts.playerLevel || 25;
  // opts.now фиксирует неделю weekly-модификатора босса (как в tower-winrate-sim) —
  // без него винрейт босс-этажей зависит от календаря.
  const now = opts.now !== undefined ? opts.now : Date.now();
  const team = buildReferencePlayerTeam(playerLevel, opts.playerOptions || {});
  const byFloor = {};

  for (const floor of floors) {
    const enemies = buildDungeonEnemies(floor, playerLevel, now);
    let wins = 0;
    let draws = 0;
    let roundSum = 0;
    for (let i = 0; i < runs; i += 1) {
      const res = simulateBattle(team, enemies, null, { seed: `dungeon-sim-f${floor}-r${i}` });
      if (res.winner === 'A') wins += 1;
      else if (res.winner === 'draw') draws += 1;
      roundSum += (res.log || []).reduce((m, e) => Math.max(m, e.round || 0), 0);
    }
    byFloor[floor] = {
      kind: floor % 10 === 0 ? 'boss' : 'mobs',
      winRate: Math.round((wins / runs) * 1000) / 10,
      drawRate: Math.round((draws / runs) * 1000) / 10,
      avgRounds: Math.round((roundSum / runs) * 10) / 10,
    };
  }
  return { playerLevel, runs, byFloor };
}

if (require.main === module) {
  const playerLevel = Number(process.argv[2]) || 25;
  const runs = Number(process.argv[3]) || 200;
  const report = runDungeonWinRateSim({ playerLevel, runs });
  console.log(`Dungeon win-rate sim · player L${report.playerLevel} · ${report.runs} runs/floor`);
  console.log('floor | kind | win% | draw% | avgRnd');
  for (const [floor, row] of Object.entries(report.byFloor)) {
    console.log(`${String(floor).padStart(5)} | ${row.kind.padEnd(4)} | ${String(row.winRate).padStart(5)}% | ${String(row.drawRate).padStart(5)}% | ${row.avgRounds}`);
  }
}

module.exports = { runDungeonWinRateSim, buildDungeonEnemies, dungeonBossScale };
