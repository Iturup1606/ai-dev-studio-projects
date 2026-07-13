/** Deterministic 30-day cohort model used as a balance gate before releases. */

const { DAILY_QUEST_DEFS } = require('./daily-quests');
const { heroLevelUpCost, resourceProductionPerHour } = require('./economy');
const { SEASON_PASS_DAYS, DIAMOND_PASS_PRICE } = require('./season-pass');

const SEASON_DAYS = 30;
const AVG_PVE_GOLD = 42000;
const COHORTS = {
  newcomer: { label: 'Новичок', count: 20, activeDays: 20, questCompletion: 0.35, pveWins: 1, pvpMatches: 0.5, winRate: 0.45, activeHours: 0.6, heroGoldShare: 0.35, pass: 'free' },
  regular: { label: 'Обычный F2P', count: 20, activeDays: 30, questCompletion: 0.75, pveWins: 3, pvpMatches: 2, winRate: 0.52, activeHours: 1.2, heroGoldShare: 0.48, pass: 'free' },
  active: { label: 'Активный F2P', count: 8, activeDays: 30, questCompletion: 1, pveWins: 10, pvpMatches: 4, winRate: 0.58, activeHours: 2.5, heroGoldShare: 0.62, pass: 'free' },
  payer: { label: 'Платящий', count: 2, activeDays: 30, questCompletion: 1, pveWins: 15, pvpMatches: 6.5, winRate: 0.62, activeHours: 3, heroGoldShare: 0.60, pass: 'diamond' },
};

function seededRandom(seed = 113) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function sumReward(track, key) {
  return SEASON_PASS_DAYS.reduce((sum, day) => sum + (Number(day[track]?.[key]) || 0), 0);
}

function tierForPoints(points) {
  if (points >= 2500) return 'legend';
  if (points >= 1400) return 'platinum';
  if (points >= 700) return 'gold';
  if (points >= 250) return 'silver';
  return 'bronze';
}

function levelFromBudget(budget) {
  let level = 1;
  let spent = 0;
  while (level < 50) {
    const cost = heroLevelUpCost(level);
    if (spent + cost > budget) break;
    spent += cost;
    level += 1;
  }
  return { level, spent };
}

function simulatePlayer(cohortId, index, rng) {
  const cfg = COHORTS[cohortId];
  const activityJitter = 0.9 + rng() * 0.2;
  const skillJitter = 0.94 + rng() * 0.12;
  const days = cfg.activeDays === SEASON_DAYS
    ? SEASON_DAYS
    : Math.max(1, Math.min(SEASON_DAYS, Math.round(cfg.activeDays * activityJitter)));
  const questGold = DAILY_QUEST_DEFS.reduce((sum, quest) => sum + (quest.reward?.gold || 0), 0);
  const passiveGold = resourceProductionPerHour({ gold_mine: { level: 1 } }, 'gold') * 24 * Math.min(1, 0.55 + cfg.activeHours * 0.18);
  const passGold = sumReward(cfg.pass, 'gold') / SEASON_DAYS;
  const dailyGold = (
    questGold * cfg.questCompletion
    + AVG_PVE_GOLD * cfg.pveWins
    + passiveGold
    + passGold
  ) * activityJitter;
  const totalGold = 12000 + dailyGold * days;
  const heroBudget = totalGold * cfg.heroGoldShare;
  const hero = levelFromBudget(heroBudget);

  const dailySeasonPoints = cfg.pvpMatches * (cfg.winRate * 28 + (1 - cfg.winRate) * 2) * skillJitter;
  const pvpPoints = Math.round(dailySeasonPoints * days);
  const epicProgressPerDay = cfg.pveWins * 0.11 + cfg.activeHours * 0.04;
  const legendaryProgressPerDay = cfg.pveWins * 0.012 + cfg.activeHours * 0.008;
  const epicCraftDay = epicProgressPerDay > 0 ? Math.ceil(9 / (epicProgressPerDay * activityJitter)) : null;
  const legendaryCraftDay = legendaryProgressPerDay > 0
    ? Math.max(13, Math.ceil(1.78 / (legendaryProgressPerDay * activityJitter)))
    : null;

  return {
    id: `${cohortId}_${index + 1}`,
    cohort: cohortId,
    daysActive: days,
    totalGold: Math.round(totalGold),
    heroGoldSpent: hero.spent,
    leadHeroLevel: hero.level,
    pvpPoints,
    pvpTier: tierForPoints(pvpPoints),
    epicCraftDay: epicCraftDay <= days ? epicCraftDay : null,
    legendaryCraftDay: legendaryCraftDay <= days ? legendaryCraftDay : null,
  };
}

function median(values) {
  const sorted = values.filter((value) => value != null).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function summarizeCohort(players, cohortId) {
  const rows = players.filter((player) => player.cohort === cohortId);
  return {
    label: COHORTS[cohortId].label,
    players: rows.length,
    medianLeadHeroLevel: median(rows.map((row) => row.leadHeroLevel)),
    medianPvpPoints: median(rows.map((row) => row.pvpPoints)),
    medianEpicCraftDay: median(rows.map((row) => row.epicCraftDay)),
    medianLegendaryCraftDay: median(rows.map((row) => row.legendaryCraftDay)),
    legendPlayers: rows.filter((row) => row.pvpTier === 'legend').length,
  };
}

function simulateSeasonEconomy({ seed = 113 } = {}) {
  const rng = seededRandom(seed);
  const players = [];
  for (const [cohortId, cfg] of Object.entries(COHORTS)) {
    for (let i = 0; i < cfg.count; i += 1) players.push(simulatePlayer(cohortId, i, rng));
  }
  const cohorts = Object.fromEntries(Object.keys(COHORTS).map((id) => [id, summarizeCohort(players, id)]));
  const legendSharePct = players.filter((row) => row.pvpTier === 'legend').length / players.length * 100;
  const diamondRefund = sumReward('diamond', 'crystals');
  const diamondRefundRatio = diamondRefund / DIAMOND_PASS_PRICE;
  const gates = [
    { id: 'regular_level', label: 'Обычный F2P: герой 18–24', value: cohorts.regular.medianLeadHeroLevel, pass: cohorts.regular.medianLeadHeroLevel >= 18 && cohorts.regular.medianLeadHeroLevel <= 24 },
    { id: 'active_level', label: 'Активный F2P: герой 25–30', value: cohorts.active.medianLeadHeroLevel, pass: cohorts.active.medianLeadHeroLevel >= 25 && cohorts.active.medianLeadHeroLevel <= 30 },
    { id: 'legend_share', label: 'Легенда: 3–7% популяции', value: Number(legendSharePct.toFixed(1)), pass: legendSharePct >= 3 && legendSharePct <= 7 },
    { id: 'active_epic', label: 'Первый эпик активного F2P: день 7–12', value: cohorts.active.medianEpicCraftDay, pass: cohorts.active.medianEpicCraftDay >= 7 && cohorts.active.medianEpicCraftDay <= 12 },
    { id: 'first_legendary', label: 'Первый легендарный предмет активного F2P: день 13–14', value: cohorts.active.medianLegendaryCraftDay, pass: cohorts.active.medianLegendaryCraftDay >= 13 && cohorts.active.medianLegendaryCraftDay <= 14 },
    { id: 'diamond_refund', label: 'Возврат Diamond Pass ≤25%', value: Number((diamondRefundRatio * 100).toFixed(1)), pass: diamondRefundRatio <= 0.25 },
  ];
  return {
    seasonDays: SEASON_DAYS,
    population: players.length,
    seed,
    assumptions: { avgPveGold: AVG_PVE_GOLD, cohorts: COHORTS },
    cohorts,
    legendSharePct: Number(legendSharePct.toFixed(1)),
    diamondPass: { price: DIAMOND_PASS_PRICE, crystalRefund: diamondRefund, refundPct: Number((diamondRefundRatio * 100).toFixed(1)) },
    gates,
    passed: gates.every((gate) => gate.pass),
    players,
  };
}

module.exports = { COHORTS, SEASON_DAYS, simulateSeasonEconomy };
