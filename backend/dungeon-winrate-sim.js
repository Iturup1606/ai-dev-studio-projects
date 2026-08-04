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

// Зеркало server.js: константы босс-этажей подземелья (держать синхронно!).
// Env-оверрайд — для сравнения «до/после» нерфа без правок файла.
// 1.9.59+ (elimination): перекалиброваны вместе с server.js (1.36/2.3 → 0.9/1.1) —
// под боем до уничтожения старые значения давали стартеру 0% уже на F10.
const DUNGEON_BOSS_POWER = Number(process.env.AOB_DUNGEON_BOSS_POWER) || 0.9;
const DUNGEON_BOSS_HP = Number(process.env.AOB_DUNGEON_BOSS_HP) || 1.1;
const DUNGEON_BOSS_LEVEL_BONUS = 4;

function dungeonBossScale(floor) {
  const s = dungeonScaling(floor);
  const level = s.level + DUNGEON_BOSS_LEVEL_BONUS;
  return {
    level,
    statMult: (1 + (level - 1) * 0.055) * s.powerMult * DUNGEON_BOSS_POWER,
    dmgMult: s.dmgMult,
    hpMult: DUNGEON_BOSS_HP,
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
    const minions = buildEnemyHeroTeam({}, {
      type: 'pve', floor, difficulty: floor, enemyArt: 'monsters', isBoss: false, forceCount: 2,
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
