/**
 * Monte-Carlo win-rate simulator for tower / monster floors.
 * Run: node backend/tower-winrate-sim.js
 */
const { simulateBattle } = require('./combat-engine');
// buildSuperMonsterTeam больше не используется: сим переведён на живой путь башни.

const REFERENCE_HEROES = [
  {
    id: 'ba_dawnguard',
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
    id: 'ba_briarback',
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
    id: 'ba_dawnacolyte',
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

// 1.9.1: зеркало scaleHeroStats из server.js. Без этого симулятор считал бы
// игрока по старому масштабу против уже поднятых монстров.
// 2.0.19: берём число из pve-monsters, а не дублируем — зеркало уже разъезжалось
// с сервером при каждом подъёме шкалы.
const SIM_STAT_SCALE = require('./combat-scale').HERO_STAT_SCALE;
const { HP_PER_STA, BATTLE_HP_MULT } = require('./combat-scale');

function statsAtLevel(hero, level, stars = 1) {
  // 2.0.10: звёзды растут мультипликативно (×1.20 за звезду) — берём ту же
  // формулу, что в server.js starStatMultiplier, иначе симулятор башни начнёт
  // считать игрока слабее, чем он есть, и прогноз винрейта поедет.
  const mult = (1 + (level - 1) * 0.06) * Math.pow(1.20, Math.max(1, stars) - 1) * SIM_STAT_SCALE;
  const b = hero.base;
  return {
    str: Math.round(b.str * mult),
    int: Math.round(b.int * mult),
    sta: Math.round(b.sta * mult),
    agi: Math.round(b.agi * mult),
    acc: Math.round(b.acc * mult),
  };
}

/**
 * @param {number} level
 * @param {object} options
 * @param {number} [options.gearMult] — 1.9.1: снаряжение теперь процентное, и
 *   полный комплект множит статы героя (обычный ×1.15, редкий ×1.38, эпик ×1.51,
 *   легендарный ×1.94). Без него сим считает ГОЛОГО героя и занижает игрока.
 */
// 1.9.1: эталон конца игры — три легендарных героя из каталога. Стартовая тройка
// (REFERENCE_HEROES) годится для калибровки входа, но на глубоких этажах она
// занижает игрока в разы: там у людей легендарки, а не ополченец с копьём.
const HEROES_CFG = require('../shared/heroes-config.json');
const LEGENDARY_REFERENCE = ['velvet_hellblade', 'ba_stonehoof', 'grave_king_malachar']
  .map((id) => HEROES_CFG.heroes.find((h) => h.heroId === id))
  .filter(Boolean)
  .map((h) => ({
    id: h.heroId,
    name: h.name,
    base: h.base,
    element: h.backendElement || 'neutral',
    rarity: h.rarity,
    tier: h.tier,
    skills: (h.skills || []).map((sk) => ({
      slot: sk.slot, name: sk.name, unlockLevel: sk.unlockLevel,
      damagePct: sk.damagePct ?? 0, healPct: sk.healPct ?? 0, cooldown: sk.cooldown ?? 0,
    })),
  }));

function buildReferencePlayerTeam(level = 10, options = {}) {
  const kazarma = options.kazarmaLevel ?? 3;
  const gearMult = options.gearMult || 1;
  const combatMult = (1 + (options.combatResearch || 0.08) + (options.kazarmaLevel || 3) * 0.03) * gearMult;
  const defMult = 1 + (options.defenseResearch || 0.05);
  const synergy = options.synergy !== false ? 1.08 : 1;

  const roster = options.heroSet === 'legendary' && LEGENDARY_REFERENCE.length
    ? LEGENDARY_REFERENCE
    : REFERENCE_HEROES;
  const stars = options.stars || 1;
  return roster.map((tpl, i) => {
    // Редкость и звёзды тоже считаем — у легендарки они дают кратный вклад.
    const tierMult = 1 + Math.max(0, (tpl.tier || 2) - 2) * 0.10;
    const rarityBoost = { legendary: 1.6, mythic: 1.7 }[tpl.rarity] || 1;
    const raw = statsAtLevel(tpl, level, stars);
    const stats = {
      str: Math.round(raw.str * tierMult * rarityBoost),
      int: Math.round(raw.int * tierMult * rarityBoost),
      sta: Math.round(raw.sta * tierMult),
      agi: Math.round(raw.agi * tierMult * rarityBoost),
      acc: Math.round(raw.acc * tierMult * rarityBoost),
    };
    const buffed = {
      str: Math.round(stats.str * combatMult * synergy),
      int: Math.round(stats.int * combatMult * synergy),
      sta: Math.round(stats.sta * combatMult),
      agi: Math.round(stats.agi * combatMult),
      acc: Math.round(stats.acc * combatMult),
    };
    const maxHp = Math.round((buffed.sta * HP_PER_STA + 600 * SIM_STAT_SCALE)
      * (1 + kazarma * 0.05) * defMult * BATTLE_HP_MULT);
    return {
      templateId: tpl.id,
      name: tpl.name,
      element: tpl.element,
      // Эталонный отряд — это отряд ИГРОКА (2026-09-13): бой считает его
      // вложения без стен, как у настоящих героев (server.js heroToBattler).
      // Без флага коридорные тесты башни мерили старые правила и не видели,
      // что реальным игрокам башня стала легче.
      playerHero: true,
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

// ── Живой путь башни (2.1.x) ──
// Сим меряет ТОТ ЖЕ билдер, что и боевая игра (server.js buildPveEnemies →
// buildTowerFloorTeam с теми же deps). До миграции сим ходил по «мёртвому»
// пути buildSuperMonsterTeam, который в игре не вызывался: коридорные тесты
// были зелёными, а живая башня — непроходимой (замер аудита: F10 = 0% для
// референс-отряда 10 уровня). Зеркало держим здесь, а не тянем server.js:
// server при require поднимает интервалы/listen (не Vercel), тестам это не
// нужно. Расхождение с server.js проверяется тем, что deps собраны из тех же
// источников: HERO_TEMPLATES ← heroes-config, scaleHeroStats ← combat-scale,
// inferRole/estimateBattlerPower ← combat-engine.
const { buildTowerFloorTeam } = require('./pve-tower');
const { simulateTowerBattle } = require('./pve-pace');
const { inferRole, estimateBattlerPower } = require('./combat-engine');

const TOWER_TEMPLATES = HEROES_CFG.heroes.map((h) => ({
  id: h.heroId,
  name: h.name,
  rarity: h.rarity || 'common',
  role: h.combatRole || 'attacker',
  base: h.base,
  element: h.backendElement || 'neutral',
  battleSide: h.battleSide,
  portrait: h.portrait,
  skills: (h.skills || []).map((s) => ({
    ...s,
    ...(s.passive ? { passive: true } : {}),
    ...(s.behavior ? { behavior: s.behavior } : {}),
  })),
}));

const SIM_TOWER_DEPS = {
  templates: TOWER_TEMPLATES,
  scaleHeroStats: (s) => ({
    str: Math.round(s.str * SIM_STAT_SCALE), int: Math.round(s.int * SIM_STAT_SCALE),
    sta: Math.round(s.sta * SIM_STAT_SCALE), agi: Math.round(s.agi * SIM_STAT_SCALE),
    acc: Math.round(s.acc * SIM_STAT_SCALE),
  }),
  heroStatScale: SIM_STAT_SCALE,
  inferRole,
  enemyCount: 3,
  estimateBattlerPower,
};

/** Отряд этажа башни ровно так, как его строит боевая игра (без центровки — на исход не влияет). */
function buildLiveTowerFloor(floor) {
  return buildTowerFloorTeam({ type: 'tower', floor, difficulty: floor, isBoss: floor % 10 === 0 }, SIM_TOWER_DEPS);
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

  const team = buildReferencePlayerTeam(playerLevel, opts.playerOptions || {});
  const byFloor = {};

  for (const floor of floors) {
    if (bossOnly && floor % 10 !== 0) continue;
    let wins = 0;
    let draws = 0;
    let loss = 0;
    let roundSum = 0;
    let enemyHpPctSum = 0;

    const enemies = buildLiveTowerFloor(floor);
    for (let i = 0; i < runs; i++) {
      // opts.seed делает монте-карло детерминированным (один seed на прогон) —
      // иначе коридорные тесты флакают от дисперсии Math.random.
      const battleOpts = opts.seed ? { seed: `${opts.seed}-f${floor}-r${i}` } : {};
      // Бой — как в живой башне, с темпом (pve-pace.js, routes/battle.js).
      // opts.towerPace === false — без темпа (замеры «до/после»).
      const result = opts.towerPace === false
        ? simulateBattle(team, enemies, null, battleOpts)
        : simulateTowerBattle(team, enemies, null, battleOpts);
      const s = summarizeResult(result);
      roundSum += s.rounds;
      enemyHpPctSum += s.enemyHpPctLeft;
      if (result.winner === 'A') wins += 1;
      else if (result.winner === 'draw') draws += 1;
      else loss += 1;
    }

    const boss = enemies.find((e) => e.isBoss) || enemies[0];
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
