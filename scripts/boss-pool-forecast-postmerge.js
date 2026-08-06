/**
 * Прогноз дневного урона по мировому боссу ПОСЛЕ капа DoT (fix/boss-dot-cap)
 * и пересчёт HP_PER_PARTICIPANT ДО выката. Читает прод через KV (read-only),
 * прогоняет РЕАЛЬНЫЕ отряды участников через simulateBattle этой ветки
 * (кап активен только у цели с capDotTicks — два прогона: как сейчас / с капом).
 *
 * Метод:
 *   perCarrier: U = средний урон за бой БЕЗ капа (как прод сейчас),
 *               C = средний урон за бой С капом (60 сидов каждый);
 *   attacks_i  = min(9, observedDaily_i / U_i)  — нормализация гасит
 *               систематическую погрешность сборки (нет зданий/синергий);
 *   daily_post_i = C × attacks_i (p10/p90 — разброс burn-лотереи).
 *   Не-носители: daily_post = observed.
 *
 * ПОСТМЕРЖ-вариант (после rebase поверх 1.9.68): те же 35 участников и observed
 * из docs/boss-baseline-2026-08-04.json, движок — объединённый main (стаки DoT,
 * потолок 4.5% maxHp, per-caster кап босса). Ростры — живые из KV.
 * Пишет docs/boss-baseline-2026-08-04-postmerge.json. В KV ничего не пишет.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'backend/load-env')).loadLocalEnv();

const { simulateBattle, skillsPowerFactor, inferRole, applySquadElementBonus, applyMythicRivalry } = require(path.join(ROOT, 'backend/combat-engine'));
const { applyFormation } = require(path.join(ROOT, 'backend/formation'));
const { getHeroBalanceMods } = require(path.join(ROOT, 'backend/hero-balance'));
const { applyStatLevelsToStats, ensureHeroStatLevels, healthBonusFromLevels } = require(path.join(ROOT, 'backend/hero-stats'));
const { ensureAccountExpertise, applyAccountTalentsToStats } = require(path.join(ROOT, 'backend/account-talents'));
const { RECIPE_BY_ID, enrichRecipe } = require(path.join(ROOT, 'backend/equipment-data'));
const { normalizeRoll, gearBonusForWearer, combatBonusToFighterMods } = require(path.join(ROOT, 'backend/equipment-roll'));
const { WORLD_BOSSES, HP_PER_PARTICIPANT, DAILY_NORM_PER_POWER, ATTACKS_PER_WINDOW, WINDOW_HOURS_UTC } = require(path.join(ROOT, 'backend/world-boss'));
const { resolveSkillFx } = require(path.join(ROOT, 'backend/battle-effects'));
const heroesConfig = require(path.join(ROOT, 'shared/heroes-config.json'));

const HERO_BY_ID = new Map(heroesConfig.heroes.map((h) => [h.heroId, h]));
const CLASS_ROLE = { танк: 'tank', маг: 'mage', лучник: 'archer', ассасин: 'assassin', конница: 'cavalry' };
const RARITY_BOOST = { legendary: 1.95, mythic: 2.26 };
const SEEDS = 60;
const MAX_ATTACKS_PER_DAY = ATTACKS_PER_WINDOW * WINDOW_HOURS_UTC.length; // 9

// ── statsAtLevel (server.js:1796-1819) + таланты аккаунта ──
function statsAtLevel(hero, user) {
  const t = HERO_BY_ID.get(hero.templateId) || {};
  const mult = (1 + (hero.level - 1) * 0.06) * (1 + (hero.stars - 1) * 0.12)
    * (1 + Math.max(0, (hero.tier ?? t.tier ?? 2) - 2) * 0.10);
  const rb = RARITY_BOOST[String(hero.rarity || t.rarity || '').toLowerCase()] || 1.5;
  const exp = hero.expertise || {};
  const b = hero.base;
  const base = {
    str: Math.round(b.str * mult * rb) + (exp.str || 0) * 2,
    int: Math.round(b.int * mult * rb) + (exp.int || 0) * 2,
    sta: Math.round(b.sta * mult) + (exp.sta || 0) * 2,
    agi: Math.round(b.agi * mult * rb) + (exp.agi || 0) * 2,
    acc: Math.round(b.acc * mult * rb) + (exp.acc || 0) * 2,
  };
  ensureHeroStatLevels(hero);
  const withLv = applyStatLevelsToStats(base, hero.statLevels);
  let s = {};
  for (const k of ['str', 'int', 'sta', 'agi', 'acc']) s[k] = Math.round((withLv[k] || 0) * 3);
  if (user) {
    ensureAccountExpertise(user);
    s = applyAccountTalentsToStats(s, user.expertise);
  }
  return s;
}

// Навыки: продовый syncHeroSkillCombatStats — каталожные поля по слоту поверх
// профильных (уровень навыка из профиля).
function skillsOf(hero) {
  const cat = HERO_BY_ID.get(hero.templateId);
  const bySlot = new Map((cat?.skills || []).map((s) => [s.slot, s]));
  return (hero.skills || []).map((s) => {
    const c = bySlot.get(s.slot) || {};
    return { ...c, ...s, damagePct: c.damagePct ?? 0, healPct: c.healPct ?? 0, cooldown: c.cooldown ?? 0, behavior: c.behavior };
  });
}

function buildFighter(user, hero) {
  const t = HERO_BY_ID.get(hero.templateId) || {};
  const stats = statsAtLevel(hero, user);
  const mods = getHeroBalanceMods(hero.templateId);
  const kazarmaLvl = user?.buildings?.kazarma?.level || 1;
  let maxHp = Math.round(Math.round((stats.sta * 40 + 600 * 3) * (1 + kazarmaLvl * 0.05)) * mods.hpMult)
    + healthBonusFromLevels(hero.statLevels);
  // Экипировка (персональная, 1.7.0): процентные роллы от «чистых» статов носителя
  const role = t.combatRole || CLASS_ROLE[t.class] || inferRole(stats);
  const usesInt = role === 'mage' || role === 'support';
  const wearer = {
    hp: maxHp,
    atk: Math.round((usesInt ? stats.int : stats.str) * 1.8 + (usesInt ? stats.str : stats.int) * 1.1),
    def: Math.round(stats.acc * 0.6 + stats.sta * 0.4),
    spd: stats.agi, int: Math.round(stats.int), crit: 0,
  };
  const bonus = {};
  for (const [slot, id] of Object.entries(hero.gear || {})) {
    if (!id || !RECIPE_BY_ID[id]) continue;
    const roll = normalizeRoll(user.equipmentRolls?.[id], RECIPE_BY_ID[id]);
    const b = roll ? gearBonusForWearer(roll, wearer) : enrichRecipe(RECIPE_BY_ID[id]).bonus;
    for (const [k, v] of Object.entries(b || {})) bonus[k] = (bonus[k] || 0) + (v || 0);
  }
  const fm = combatBonusToFighterMods(bonus);
  for (const k of ['str', 'int', 'sta', 'agi', 'acc']) stats[k] += fm.stats[k] || 0;
  maxHp += fm.flatHp || 0;
  return {
    templateId: hero.templateId, name: hero.name, role, element: hero.element || t.backendElement,
    rarity: hero.rarity, level: hero.level, skills: skillsOf(hero),
    stats, maxHp, hp: maxHp,
    statBonuses: {}, critChanceBonus: fm.critChanceBonus || 0, equipSpecials: {},
    damageMult: mods.damageMult, healMult: mods.healMult,
  };
}

function buildTeam(user) {
  const bt = (user.battleTeam || []).filter(Boolean);
  const as = (user.activeSquad || []).filter(Boolean);
  const uids = bt.length ? bt : as;
  const heroes = user.heroes || [];
  const squad = uids.length
    ? heroes.filter((h) => new Set(uids).has(h.uid))
    : heroes.slice(0, 3);
  // Как у сервера: стихия → соперничество мификов → строй. Без зданий/синергии
  // ролей/витрины/крафта — погрешность гасится нормализацией attacks_i.
  const team = squad.map((h) => buildFighter(user, h));
  return applyFormation(applyMythicRivalry(applySquadElementBonus(team)));
}

function buildBoss(bossDef, capDotTicks) {
  return {
    templateId: bossDef.id, monsterId: bossDef.id, unitType: 'monster', name: bossDef.name,
    role: bossDef.role, element: bossDef.element, rarity: 'mythic', level: 26, skills: [],
    stats: {
      str: bossDef.role === 'mage' ? 3200 : 6400,
      int: bossDef.role === 'mage' ? 6400 : 3200,
      sta: 48000, agi: 4000, acc: 4000,
    },
    maxHp: 30_000_000, hp: 30_000_000,
    weakTo: bossDef.weakTo, isBoss: true, capDotTicks,
    statBonuses: {}, critChanceBonus: 0, equipSpecials: {}, damageMult: 1, healMult: 1,
  };
}

function squadHasDot(user) {
  const bt = (user.battleTeam || []).filter(Boolean);
  const as = (user.activeSquad || []).filter(Boolean);
  const uids = new Set(bt.length ? bt : as);
  const squad = (user.heroes || []).filter((h) => (uids.size ? uids.has(h.uid) : true)).slice(0, uids.size ? 99 : 3);
  for (const h of squad) {
    const cat = HERO_BY_ID.get(h.templateId);
    for (const s of cat?.skills || []) {
      if ((h.level || 1) < (s.unlockLevel ?? 1)) continue;
      const fx = resolveSkillFx(s.name, 'power', 'skill', s);
      if (fx && ['burn', 'poison', 'dot'].includes(fx.statusApply)) return true;
    }
  }
  return false;
}

// Та же линейка мощи, что в boss-dot-baseline.js (без зданий) — для normReach.
function approxTeamPower(user) {
  const team = buildTeam(user);
  return team.reduce((sum, f) => {
    const s = f.stats;
    const core = s.str * 2.2 + s.int * 1.4 + s.sta + s.agi * 0.9 + s.acc;
    return sum + core * (1 + skillsPowerFactor(f));
  }, 0);
}

const pct = (arr, p) => {
  const v = [...arr].sort((a, b) => a - b);
  return v[Math.min(v.length - 1, Math.floor(v.length * p))] || 0;
};

(async () => {
  const storage = require(path.join(ROOT, 'backend/storage'));
  // Участники и observed — из снимка 2026-08-04 (после rebase live-ключ
  // aob:world_boss уже указывает на другие сутки). Ростры грузятся живыми
  // из KV — за два дня могли немного измениться, погрешность гасится
  // нормализацией attacks_i тем же способом, что в исходном прогоне.
  const baseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'boss-baseline-2026-08-04.json'), 'utf8'));
  const state = { date: baseline.date, bossId: baseline.boss };
  const bossDef = WORLD_BOSSES.find((b) => b.id === state.bossId) || WORLD_BOSSES[0];
  console.log(`Сутки: ${state.date}, босс: ${bossDef.id} (role ${bossDef.role}, weakTo ${bossDef.weakTo})`);

  const damage = baseline.perPlayer
    .map((p) => ({ userId: p.userId, dmg: Number(p.observed) || 0 }))
    .filter((r) => r.dmg > 0)
    .sort((a, b) => b.dmg - a.dmg);

  const perPlayer = [];
  let simmed = 0;
  for (const row of damage) {
    const user = await storage.loadUser(row.userId);
    if (!user || !(user.heroes || []).length) {
      perPlayer.push({ userId: row.userId, observed: row.dmg, carrier: null, dailyPost: row.dmg, note: 'no profile' });
      continue;
    }
    const carrier = squadHasDot(user);
    if (!carrier) {
      perPlayer.push({ userId: row.userId, observed: row.dmg, carrier: false, dailyPost: row.dmg, dailyLow: row.dmg, dailyHigh: row.dmg });
      continue;
    }
    const team = buildTeam(user);
    const runs = { uncapped: [], capped: [] };
    for (let i = 0; i < SEEDS; i++) {
      const seed = 60000 + simmed * 1000 + i;
      const ru = simulateBattle(team.map((f) => ({ ...f, stats: { ...f.stats }, hp: f.maxHp })), [buildBoss(bossDef, false)], null, { maxRounds: 24, seed });
      runs.uncapped.push(30_000_000 - ru.teamBResult[0].hpLeft);
      const rc = simulateBattle(team.map((f) => ({ ...f, stats: { ...f.stats }, hp: f.maxHp })), [buildBoss(bossDef, true)], null, { maxRounds: 24, seed });
      runs.capped.push(30_000_000 - rc.teamBResult[0].hpLeft);
    }
    simmed += 1;
    const meanU = runs.uncapped.reduce((a, b) => a + b, 0) / SEEDS;
    const meanC = runs.capped.reduce((a, b) => a + b, 0) / SEEDS;
    const attacks = meanU > 0 ? Math.min(MAX_ATTACKS_PER_DAY, row.dmg / meanU) : MAX_ATTACKS_PER_DAY;
    const tp = approxTeamPower(user);
    perPlayer.push({
      userId: row.userId, observed: row.dmg, carrier: true,
      simUncapped: Math.round(meanU), simCapped: Math.round(meanC),
      attacks: Number(attacks.toFixed(2)),
      dailyPost: Math.round(meanC * attacks),
      dailyLow: Math.round(pct(runs.capped, 0.1) * attacks),
      dailyHigh: Math.round(pct(runs.capped, 0.9) * attacks),
      teamPower: Math.round(tp),
      normRatioPost: tp > 0 ? Number((meanC * attacks / (tp * DAILY_NORM_PER_POWER)).toFixed(2)) : null,
    });
    console.log(`  [${simmed}] ${row.userId}: observed ${row.dmg} | sim ${Math.round(meanU)}→${Math.round(meanC)} | attacks ${attacks.toFixed(1)} | post ${Math.round(meanC * attacks)}`);
  }

  const totalObserved = perPlayer.reduce((s, p) => s + p.observed, 0);
  const totalPost = perPlayer.reduce((s, p) => s + (p.dailyPost ?? p.observed), 0);
  const totalLow = perPlayer.reduce((s, p) => s + (p.dailyLow ?? p.observed), 0);
  const totalHigh = perPlayer.reduce((s, p) => s + (p.dailyHigh ?? p.observed), 0);
  const n = perPlayer.length;
  const ratios = perPlayer.map((p) => p.normRatioPost).filter((r) => r != null);
  const capabilityPerParticipant = totalPost / n;

  const report = {
    date: state.date,
    boss: bossDef.id,
    participants: n,
    observedTotal: totalObserved,
    forecast: {
      totalPost, totalLow, totalHigh,
      meanPerParticipantPost: Math.round(capabilityPerParticipant),
      // Семантика константы: пул = 175% замеренной способности (2.46M × 1.75).
      hpPerParticipantNew: Math.round(capabilityPerParticipant * 1.75),
      hpPerParticipantNow: HP_PER_PARTICIPANT,
      poolExampleAt35: Math.round(capabilityPerParticipant * 1.75 * 35),
    },
    normReachPost: {
      medianRatio: Number(pct(ratios, 0.5).toFixed(2)),
      below1: ratios.filter((r) => r < 1).length,
      measured: ratios.length,
    },
    perPlayer,
    caveats: [
      'Сборка отряда без зданий/синергии ролей/витрины/крафта — погрешность гасится нормализацией attacks_i.',
      'attacks_i зажаты в 9 (3 окна × 3 атаки): у топов возможно занижение daily_post.',
      'Симуляция на ОБЪЕДИНЁННОМ движке (rebase поверх 1.9.68: стаки DoT + потолок 4.5% maxHp + per-caster кап босса). Участники и observed — снимок 2026-08-04, ростры живые из KV на день прогона.',
    ],
  };
  const out = path.join(ROOT, 'docs', `boss-baseline-${state.date}-postmerge.json`);
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log('\n=== ПРОГНОЗ ===');
  console.log('участники:', n, '| наблюдаемый total:', totalObserved);
  console.log('постфикс total:', totalPost, `(p10-сценарий ${totalLow}, p90-сценарий ${totalHigh})`);
  console.log('HP_PER_PARTICIPANT: сейчас', HP_PER_PARTICIPANT, '→ новый', report.forecast.hpPerParticipantNew);
  console.log('пул при 35 участниках:', report.forecast.poolExampleAt35);
  console.log('норма постфикс: медиана ratio', report.normReachPost.medianRatio, '| ниже 1.0:', report.normReachPost.below1, 'из', report.normReachPost.measured);
  console.log('снимок записан:', out);
  process.exit(0);
})().catch((e) => { console.error('Ошибка:', e); process.exit(1); });
