/**
 * Monte-Carlo замер ДЛИНЫ боя (раунды, добивание vs таймаут, revive, DoT).
 *
 * Зачем: аудит баланса (250 тыс. боёв) показал «таймаут-мету» — при
 * BATTLE_HP_MULT = 8 младшие PvE-бои шли все 44 раунда и решались по %HP, а
 * не добиванием; revive срабатывал в 7/100 боёв. Этот сим меряет длину боя на
 * живых путях при разных значениях множителя и служит калибровочным замером
 * для combat-scale.js (там же задокументированы числа).
 *
 * Run: node backend/battle-length-sim.js [hpMult]
 *   hpMult — значение BATTLE_HP_MULT для прогона (патчится ДО загрузки
 *   модулей, которые читают константу на старте: pve-monsters,
 *   tower-winrate-sim). Без аргумента — текущее значение из combat-scale.
 */

// Множитель патчим до require: pve-monsters/tower-winrate-sim деструктурируют
// BATTLE_HP_MULT на верхнем уровне модуля и больше не перечитывают.
const hpMultArg = Number(process.argv[2]);
if (hpMultArg > 0) require('./combat-scale').BATTLE_HP_MULT = hpMultArg;

const { simulateBattle, inferRole, estimateBattlerPower } = require('./combat-engine');
const { buildTowerFloorTeam } = require('./pve-tower');
const { buildDungeonEnemies } = require('./dungeon-winrate-sim');
const { buildReferencePlayerTeam } = require('./tower-winrate-sim');
const { WEEKLY_BOSS_MODIFIERS } = require('./pve-bosses');
const { HERO_STAT_SCALE, HP_PER_STA, BATTLE_HP_MULT } = require('./combat-scale');
const HEROES_CFG = require('../shared/heroes-config.json');

// Босс-этажи пиним к нейтральной неделе (armor_break) — как в basic.test.js.
const BOSS_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const NEUTRAL_NOW = WEEKLY_BOSS_MODIFIERS.findIndex((m) => m.id === 'armor_break') * BOSS_WEEK_MS;

// ── Живой путь башни: та же композиция, что buildPveEnemies в server.js ──
// (buildTowerFloorTeam, featured в центр). Шаблоны
// собраны как HERO_TEMPLATES в server.js: element/skills с behavior — иначе
// сим мерил бы «голых» врагов, которых в игре нет.
const towerTemplates = HEROES_CFG.heroes.map((h) => ({
  id: h.heroId,
  name: h.name,
  rarity: h.rarity || 'common',
  base: h.base,
  element: h.backendElement || 'neutral',
  role: h.combatRole || 'attacker',
  battleSide: h.battleSide,
  portrait: h.portrait,
  skills: (h.skills || []).map((s) => ({
    ...s,
    ...(s.passive ? { passive: true } : {}),
    ...(s.behavior ? { behavior: s.behavior } : {}),
  })),
}));
const scaleHeroStats = (s) => ({
  str: Math.round(s.str * HERO_STAT_SCALE), int: Math.round(s.int * HERO_STAT_SCALE),
  sta: Math.round(s.sta * HERO_STAT_SCALE), agi: Math.round(s.agi * HERO_STAT_SCALE),
  acc: Math.round(s.acc * HERO_STAT_SCALE),
});
const towerDeps = { templates: towerTemplates, scaleHeroStats, heroStatScale: HERO_STAT_SCALE, inferRole, enemyCount: 3, estimateBattlerPower };

const RANK = { common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 5, mythic: 6 };
function centerFeatured(team) {
  const score = (e) => (RANK[e.rarity] || 0) * 1e9 + (e.level || 0) * 1e5 + (e.maxHp || 0);
  let best = team[0];
  for (const e of team) {
    const better = (!!e.isBoss && !best.isBoss)
      || (!!e.isBoss === !!best.isBoss && score(e) > score(best));
    if (better) best = e;
  }
  const others = team.filter((e) => e !== best);
  const mid = Math.floor(team.length / 2);
  const out = []; let oi = 0;
  for (let i = 0; i < team.length; i++) out.push(i === mid ? best : others[oi++]);
  return out;
}

function liveTowerFloor(floor) {
  // Та же композиция, что buildPveEnemies в server.js (2.1.x): этаж целиком
  // собирает buildTowerFloorTeam (босс + 2 миньона его редкости на боссовом),
  // featured в центр.
  const ctx = { type: 'tower', floor, difficulty: floor, isBoss: floor % 10 === 0 };
  return centerFeatured(buildTowerFloorTeam(ctx, towerDeps));
}

// ── Стартовый отряд свежего гостя (зеркало dungeon-lowfloor.test.js) ──
function buildStarterTeam() {
  const ids = ['ba_dawnguard', 'ba_silverwind', 'ba_dawnacolyte'];
  return ids.map((id) => {
    const tpl = HEROES_CFG.heroes.find((h) => h.heroId === id);
    const b = tpl.base;
    const mult = 1.03 * 1.04 * HERO_STAT_SCALE;
    const stats = {
      str: Math.round(b.str * mult), int: Math.round(b.int * mult),
      sta: b.sta * HERO_STAT_SCALE, agi: b.agi * HERO_STAT_SCALE, acc: b.acc * HERO_STAT_SCALE,
    };
    return {
      templateId: id,
      name: tpl.name || id,
      // Отряд игрока — бой считает вложения без стен, как у настоящих героев
      // (server.js heroToBattler, 13.09); без флага замер мерил старые правила.
      playerHero: true,
      element: tpl.backendElement || tpl.element || 'neutral',
      rarity: tpl.rarity,
      level: 1,
      stats,
      maxHp: Math.round((stats.sta * HP_PER_STA + 600 * HERO_STAT_SCALE) * 1.05 * BATTLE_HP_MULT),
      role: (tpl.combatRole || 'attacker').toLowerCase(),
      skills: (tpl.skills || []).map((s) => ({
        ...s,
        ...(s.passive ? { passive: true } : {}),
        ...(s.behavior ? { behavior: s.behavior } : {}),
        level: s.unlockLevel <= 1 ? 1 : 0,
      })),
    };
  });
}

function measure(teamA, teamBFn, runs, seedPrefix) {
  const rounds = [];
  let elim = 0; let reviveBattles = 0; let dotTicks = 0; let winsA = 0; let draws = 0;
  for (let i = 0; i < runs; i += 1) {
    const res = simulateBattle(teamA, teamBFn(), null, { seed: `${seedPrefix}-r${i}` });
    const lastRound = (res.log || []).reduce((m, e) => Math.max(m, e.round || 0), 0);
    rounds.push(lastRound);
    const deadA = res.teamAResult.every((h) => h.hpLeft <= 0);
    const deadB = res.teamBResult.every((h) => h.hpLeft <= 0);
    if (deadA || deadB) elim += 1;
    if ((res.log || []).some((e) => e.actionType === 'revive')) reviveBattles += 1;
    dotTicks += res.dotTicksTotal || 0;
    if (res.winner === 'A') winsA += 1;
    else if (res.winner === 'draw') draws += 1;
  }
  rounds.sort((x, y) => x - y);
  const pct = (p) => rounds[Math.min(runs - 1, Math.floor(runs * p))];
  return {
    p50: pct(0.5), p90: pct(0.9), max: rounds[runs - 1],
    elimPct: Math.round((elim / runs) * 1000) / 10,
    revivePct: Math.round((reviveBattles / runs) * 1000) / 10,
    avgDotTicks: Math.round((dotTicks / runs) * 10) / 10,
    winA: Math.round((winsA / runs) * 1000) / 10,
    drawPct: Math.round((draws / runs) * 1000) / 10,
  };
}

function fmt(label, m) {
  return `${label.padEnd(22)} p50=${String(m.p50).padStart(2)} p90=${String(m.p90).padStart(2)} max=${String(m.max).padStart(2)}`
    + ` | добивание ${String(m.elimPct).padStart(5)}% | revive ${String(m.revivePct).padStart(5)}%`
    + ` | DoT-тиков/бой ${m.avgDotTicks} | побед A ${m.winA}% | ничьих ${m.drawPct}%`;
}

if (require.main === module) {
  const RUNS = 200;
  console.log(`Battle-length sim · BATTLE_HP_MULT = ${BATTLE_HP_MULT} · ${RUNS} боёв на замер`);

  console.log('\n— Подземелье (стартовый отряд L1, живой путь buildDungeonEnemies) —');
  const starters = buildStarterTeam();
  for (const floor of [1, 3, 5, 8, 10]) {
    console.log(fmt(`данж F${floor}`, measure(starters, () => buildDungeonEnemies(floor, 1, NEUTRAL_NOW), RUNS, `bl-d${floor}`)));
  }

  console.log('\n— Башня (референс-отряд L10, ЖИВОЙ путь buildTowerHeroTeam) —');
  const ref10 = buildReferencePlayerTeam(10);
  for (const floor of [1, 3, 5, 8, 10]) {
    console.log(fmt(`башня F${floor}`, measure(ref10, () => liveTowerFloor(floor), RUNS, `bl-t${floor}`)));
  }

  console.log('\n— PvP 3v3 L40 (развитый отряд против зеркала) —');
  const pvpOpts = { gearMult: 1.51, stars: 2, kazarmaLevel: 6, combatResearch: 0.15, heroSet: 'legendary' };
  const pvpA = buildReferencePlayerTeam(40, pvpOpts);
  const pvpB = buildReferencePlayerTeam(40, { ...pvpOpts, synergy: true });
  console.log(fmt('pvp L40 mirror', measure(pvpA, () => pvpB, RUNS, 'bl-pvp')));
}
