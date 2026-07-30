/**
 * Monte-Carlo win-rate simulator for tower / monster floors.
 * Run: node backend/tower-winrate-sim.js
 */
const { simulateBattle } = require('./combat-engine');
const { buildSuperMonsterTeam } = require('./pve-bosses');

const REFERENCE_HEROES = [
  {
    id: 'bloodline_militia_spearman',
    name: 'Bloodline Militia Spearman',
    base: { str: 11, int: 6, sta: 17, agi: 8, acc: 9 },
    element: 'neutral',
    skills: [
      { slot: 1, name: 'Village Guard', unlockLevel: 1, healPct: 17, cooldown: 2 },
      { slot: 2, name: 'Spear Thrust', unlockLevel: 1, damagePct: 119, cooldown: 2 },
      { slot: 3, name: 'Hold the Line', unlockLevel: 5, healPct: 22, cooldown: 3 },
    ],
  },
  {
    id: 'graveyard_brawler',
    name: 'Graveyard Brawler',
    base: { str: 14, int: 8, sta: 14, agi: 10, acc: 10 },
    element: 'fire',
    skills: [
      { slot: 1, name: 'Кровавый Удар', unlockLevel: 1, damagePct: 130, cooldown: 2 },
      { slot: 2, name: 'Пламенный Копьё', unlockLevel: 1, damagePct: 120, cooldown: 2 },
      { slot: 3, name: 'Боевой Клич', unlockLevel: 5, healPct: 18, cooldown: 3 },
    ],
  },
  {
    id: 'candle_acolyte',
    name: 'Candle Acolyte',
    base: { str: 8, int: 12, sta: 16, agi: 9, acc: 11 },
    element: 'ice',
    skills: [
      { slot: 1, name: 'Candle Blessing', unlockLevel: 1, healPct: 54, cooldown: 0 },
      { slot: 2, name: 'Warm Light', unlockLevel: 1, healPct: 58, cooldown: 2 },
      { slot: 3, name: 'Purifying Glow', unlockLevel: 5, healPct: 30, cooldown: 3 },
    ],
  },
];

function statsAtLevel(hero, level, stars = 1) {
  const mult = (1 + (level - 1) * 0.06) * (1 + (stars - 1) * 0.12);
  const b = hero.base;
  return {
    str: Math.round(b.str * mult),
    int: Math.round(b.int * mult),
    sta: Math.round(b.sta * mult),
    agi: Math.round(b.agi * mult),
    acc: Math.round(b.acc * mult),
  };
}

function buildReferencePlayerTeam(level = 10, options = {}) {
  const kazarma = options.kazarmaLevel ?? 3;
  const combatMult = 1 + (options.combatResearch || 0.08) + (options.kazarmaLevel || 3) * 0.03;
  const defMult = 1 + (options.defenseResearch || 0.05);
  const synergy = options.synergy !== false ? 1.08 : 1;

  return REFERENCE_HEROES.map((tpl, i) => {
    const stats = statsAtLevel(tpl, level);
    const buffed = {
      str: Math.round(stats.str * combatMult * synergy),
      int: Math.round(stats.int * combatMult * synergy),
      sta: Math.round(stats.sta * combatMult),
      agi: Math.round(stats.agi * combatMult),
      acc: Math.round(stats.acc * combatMult),
    };
    const maxHp = Math.round((buffed.sta * 40 + 600) * (1 + kazarma * 0.05) * defMult);
    return {
      templateId: tpl.id,
      name: tpl.name,
      element: tpl.element,
      level,
      stats: buffed,
      maxHp,
      skills: (tpl.skills || []).map((s) => ({
        ...s,
        level: level >= (s.unlockLevel || 1) ? Math.min(40, Math.max(1, Math.floor(level / 2))) : 0,
      })),
    };
  });
}

function summarizeResult(result) {
  const enemyHpLeft = (result.teamBResult || []).reduce((s, h) => s + (h.hpLeft || 0), 0);
  const enemyHpMax = (result.teamBResult || []).reduce((s, h) => s + (h.maxHp || 0), 0);
  const allyHpLeft = (result.teamAResult || []).reduce((s, h) => s + (h.hpLeft || 0), 0);
  const allyHpMax = (result.teamAResult || []).reduce((s, h) => s + (h.maxHp || 0), 0);
  const rounds = (result.log || []).reduce((m, e) => Math.max(m, e.round || 0), 0);
  return {
    winner: result.winner,
    rounds,
    enemyHpPctLeft: enemyHpMax > 0 ? enemyHpLeft / enemyHpMax : 0,
    allyHpPctLeft: allyHpMax > 0 ? allyHpLeft / allyHpMax : 0,
  };
}

/**
 * @param {object} opts
 * @param {number[]} [opts.floors]
 * @param {number} [opts.runs]
 * @param {number} [opts.playerLevel]
 * @param {boolean} [opts.bossOnly]
 * @param {number} [opts.now] — фиксация недели weekly-модификатора босса; без неё
 *   сим зависит от календарной недели (frost_slow просаживал win rate F30 до 9%).
 */
function runTowerWinRateSim(opts = {}) {
  const floors = opts.floors || [10, 12, 15, 20];
  const runs = opts.runs || 300;
  const playerLevel = opts.playerLevel || 10;
  const bossOnly = opts.bossOnly !== false;
  const now = opts.now !== undefined ? opts.now : Date.now();

  const team = buildReferencePlayerTeam(playerLevel, opts.playerOptions || {});
  const byFloor = {};

  for (const floor of floors) {
    if (bossOnly && floor % 10 !== 0) continue;
    let wins = 0;
    let draws = 0;
    let loss = 0;
    let roundSum = 0;
    let enemyHpPctSum = 0;

    for (let i = 0; i < runs; i++) {
      const enemies = floor % 10 === 0
        ? buildSuperMonsterTeam(floor, playerLevel, now)
        : buildSuperMonsterTeam(Math.ceil(floor / 10) * 10, playerLevel, now);
      // opts.seed делает монте-карло детерминированным (один seed на прогон) —
      // иначе коридорные тесты флакают от дисперсии Math.random.
      const battleOpts = opts.seed ? { seed: `${opts.seed}-f${floor}-r${i}` } : {};
      const result = simulateBattle(team, enemies, null, battleOpts);
      const s = summarizeResult(result);
      roundSum += s.rounds;
      enemyHpPctSum += s.enemyHpPctLeft;
      if (result.winner === 'A') wins += 1;
      else if (result.winner === 'draw') draws += 1;
      else loss += 1;
    }

    const boss = buildSuperMonsterTeam(floor % 10 === 0 ? floor : Math.ceil(floor / 10) * 10, playerLevel, now)[0];
    byFloor[floor] = {
      runs,
      wins,
      draws,
      losses: loss,
      winRate: Math.round((wins / runs) * 1000) / 10,
      drawRate: Math.round((draws / runs) * 1000) / 10,
      avgRounds: Math.round((roundSum / runs) * 10) / 10,
      avgEnemyHpLeftPct: Math.round((enemyHpPctSum / runs) * 1000) / 10,
      bossHp: boss.maxHp,
      bossDmg: Math.round(boss.stats.str * 1.8 + boss.stats.int * 1.1),
      playerTeamHp: team.reduce((s, h) => s + h.maxHp, 0),
    };
  }

  return { playerLevel, runs, byFloor };
}

function formatReport(report) {
  const lines = [`Tower win-rate sim · player L${report.playerLevel} · ${report.runs} runs/floor`];
  lines.push('floor | win% | draw% | avgRnd | bossHP | teamHP | enemyHP left%');
  for (const [floor, row] of Object.entries(report.byFloor)) {
    lines.push(
      `${String(floor).padStart(5)} | ${String(row.winRate).padStart(4)}% | ${String(row.drawRate).padStart(4)}% | ${String(row.avgRounds).padStart(5)} | ${row.bossHp} | ${row.playerTeamHp} | ${row.avgEnemyHpLeftPct}%`,
    );
  }
  return lines.join('\n');
}

if (require.main === module) {
  const report = runTowerWinRateSim({ floors: [10, 20, 30], runs: 400 });
  console.log(formatReport(report));
}

module.exports = {
  buildReferencePlayerTeam,
  runTowerWinRateSim,
  formatReport,
  summarizeResult,
};
