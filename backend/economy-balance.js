/**
 * F2P economy projections — synced with daily-quests and economy.js.
 */
const { DAILY_QUEST_DEFS } = require('./daily-quests');
const { skillUpgradeCost, skillUpgradeCostOptions } = require('./economy');

const SUMMON_COST_SINGLE = 100;

// Колесо выключено, пока не задан WHEEL_ENABLED=1 — раньше модель F2P всё
// равно закладывала его доход и завышала дневной бюджет алмазов.
const WHEEL_ENABLED = process.env.WHEEL_ENABLED === '1';
const ESTIMATED_DAILY_CRYSTALS_WHEEL = WHEEL_ENABLED ? 3 : 0;
const ESTIMATED_DAILY_CRYSTALS_PVE = 25;

function dailyQuestCrystalTotal() {
  return DAILY_QUEST_DEFS.reduce((sum, q) => sum + (Number(q.reward?.crystals) || 0), 0);
}

function f2pDailyCrystalBudget() {
  const quests = dailyQuestCrystalTotal();
  return {
    quests,
    wheel: ESTIMATED_DAILY_CRYSTALS_WHEEL,
    pveEstimate: ESTIMATED_DAILY_CRYSTALS_PVE,
    total: quests + ESTIMATED_DAILY_CRYSTALS_WHEEL + ESTIMATED_DAILY_CRYSTALS_PVE,
  };
}

/** Can F2P afford one summon per day after completing all quests?
 * Assumes the single daily crystal cap (200) leaves room for the quest total
 * (see ECON_DAY_CRYSTAL_CAP_TOTAL in economy-limits.js).
 */
function f2pSummonAffordability() {
  const budget = f2pDailyCrystalBudget();
  return {
    dailyCrystals: budget.total,
    summonCost: SUMMON_COST_SINGLE,
    summonsPerDay: budget.total / SUMMON_COST_SINGLE,
    affordable: budget.total >= SUMMON_COST_SINGLE * 0.75,
  };
}

/** Early skill levels have a soft-currency route; premium route remains a deliberate choice. */
function earlySkillUpgradeAffordability() {
  const questPerDay = dailyQuestCrystalTotal();
  const costs = [0, 1, 2].map((lv) => ({
    level: lv,
    crystals: skillUpgradeCost(lv),
    gold: skillUpgradeCostOptions(lv).gold || null,
  }));
  const threeDayIncome = questPerDay * 3;
  return {
    questCrystalsPerDay: questPerDay,
    threeDayQuestIncome: threeDayIncome,
    firstUpgradeAffordable: Boolean(costs[0].gold),
    firstCrystalUpgradeDays: Math.ceil(costs[0].crystals / Math.max(1, questPerDay)),
    costs,
  };
}

module.exports = {
  ESTIMATED_DAILY_CRYSTALS_WHEEL,
  ESTIMATED_DAILY_CRYSTALS_PVE,
  dailyQuestCrystalTotal,
  f2pDailyCrystalBudget,
  f2pSummonAffordability,
  earlySkillUpgradeAffordability,
};
