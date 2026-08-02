/** Deterministic 30-day cohort model used as a balance gate before releases. */

const { DAILY_QUEST_DEFS } = require('./daily-quests');
const { heroLevelUpCost, resourceProductionPerHour, speedupCost } = require('./economy');
const { buildingUpgradeDuration } = require('./build-time');

const DAY_SECONDS = 86400;
const { SEASON_PASS_LEVELS, TRACKS: PASS_TRACKS } = require('./season-pass-levels');
const { listRealShopProducts, getRealShopProduct } = require('./shop-catalog');
const { TERRITORY_TIER_YIELD, TERRITORY_CAP_HOURS } = require('./territory');
const { BUILDING_IDS, MAX_BUILDING_LEVEL, upgradeCostFor } = require('./buildings-progression');

const SEASON_DAYS = 30;
const AVG_PVE_GOLD = 42000;
// 1.9.38: сколько ресурсов стройки приносит один бой/сундук/матч арены.
// Подземелье — 70% лестницы этажа на КАЖДЫЙ из трёх ресурсов; берём средний
// этаж когорты как долю от AVG_PVE_GOLD.
const DUNGEON_RESOURCE_PER_WIN = Math.round(AVG_PVE_GOLD * 0.7);
const CHEST_RESOURCE_PER_DAY = 18000;
const ARENA_RESOURCE_PER_MATCH = 2500;
// Территории (1.4.2): tiers — уровни шахт игрока (0 → ур.1, 1 → ур.2),
// collects — сборов в день, startDay — с какого дня сезона когорта сидит на шахтах.
const COHORTS = {
  newcomer: { label: 'Новичок', count: 20, activeDays: 20, questCompletion: 0.35, pveWins: 1, pvpMatches: 0.5, winRate: 0.45, activeHours: 0.6, heroGoldShare: 0.35, pass: 'free', territory: { startDay: 6, tiers: [0], collects: 2 } },
  regular: { label: 'Обычный F2P', count: 20, activeDays: 30, questCompletion: 0.75, pveWins: 3, pvpMatches: 2, winRate: 0.52, activeHours: 1.2, heroGoldShare: 0.48, pass: 'free', territory: { startDay: 4, tiers: [0, 1], collects: 4 } },
  active: { label: 'Активный F2P', count: 8, activeDays: 30, questCompletion: 1, pveWins: 10, pvpMatches: 4, winRate: 0.58, activeHours: 2.5, heroGoldShare: 0.62, pass: 'free', territory: { startDay: 3, tiers: [0, 1, 1], collects: 6 } },
  payer: { label: 'Платящий', count: 2, activeDays: 30, questCompletion: 1, pveWins: 15, pvpMatches: 6.5, winRate: 0.62, activeHours: 3, heroGoldShare: 0.60, pass: 'diamond', speedupCrystalsPerDay: 900, resourcePackPerDay: 3000000, buildSlots: 3, territory: { startDay: 3, tiers: [0, 1, 1], collects: 6 } },
};
// Всего улучшений зданий сезона: 10 зданий × (20 − 1) уровней.
const TOTAL_BUILDING_UPGRADES = BUILDING_IDS.length * (MAX_BUILDING_LEVEL - 1);

function seededRandom(seed = 113) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * Сколько ресурса даёт дорожка за сезон — НАКОПИТЕЛЬНО.
 *
 * Владелец Diamond забирает и free-, и gold-, и diamond-строку каждого дня
 * (см. pendingSeasonPassClaims), поэтому считать только «свою» линию, как
 * делала прежняя версия, значило недооценивать доход платящей когорты.
 */
function sumReward(track, key) {
  const upTo = PASS_TRACKS.slice(0, PASS_TRACKS.indexOf(track) + 1);
  return SEASON_PASS_LEVELS.reduce(
    (sum, row) => sum + upTo.reduce((s, tr) => s + (Number(row[tr]?.[key]) || 0), 0),
    0,
  );
}

/** Лучший курс алмазов в магазине, 💎 за доллар. */
function bestCrystalRate() {
  let best = 0;
  for (const product of listRealShopProducts()) {
    const crystals = Number(product?.reward?.crystals) || 0;
    const usd = Number(product?.priceUsd) || 0;
    // Только чистые алмазные наборы: у комплектов в цене сидит ещё и товар.
    if (!crystals || !usd || Object.keys(product.reward || {}).length !== 1) continue;
    best = Math.max(best, crystals / usd);
  }
  return best;
}

/** Цена дорожки пропуска в долларах — из того же каталога, что и продажа. */
function passPriceUsd(productId) {
  return Number(getRealShopProduct(productId)?.priceUsd) || 0;
}

function tierForPoints(points) {
  if (points >= 2500) return 'legend';
  if (points >= 1400) return 'platinum';
  if (points >= 700) return 'gold';
  if (points >= 250) return 'silver';
  return 'bronze';
}

/**
 * 1.9.38: потолок героя равен уровню ЛОРДА, а не жёстким 50. Уровень лорда
 * растёт от боёв, поэтому за сезон когорта поднимает его примерно до
 * lordLevelFor(cfg) — этот потолок и держит разгон, а не цена уровня.
 */
function lordLevelForCohort(cfg) {
  // Опыт лорда идёт с боёв: бои подземелья, арена и квесты. Подобрано так,
  // чтобы активный F2P к концу сезона был примерно на 28–30 уровне лорда.
  const perDay = cfg.pveWins * 0.55 + cfg.pvpMatches * 0.35 + cfg.questCompletion * 0.6;
  return Math.max(1, Math.round(1 + perDay * SEASON_DAYS * 0.12));
}

function levelFromBudget(budget, cap = 50) {
  let level = 1;
  let spent = 0;
  while (level < cap) {
    const cost = heroLevelUpCost(level);
    if (spent + cost > budget) break;
    spent += cost;
    level += 1;
  }
  return { level, spent };
}

/**
 * Прогресс застройки сезона: жадная стройка «самое дешёвое доступное улучшение»
 * по реальным ценам buildings-progression.js (upgradeCostFor).
 *
 * Доход в дереве/камне/железе за активный день:
 *  - пассивка добывающих зданий (по их текущим уровням, растёт вместе с застройкой);
 *  - квест collect1 (wood) и награды сезонного пропуска;
 *  - территории: сбор засчитывает полный цикл TERRITORY_CAP_HOURS, только если
 *    игрок online достаточно долго, — эффективность min(1, activeHours / cap).
 *    Казуал шахту «не дожимает», это и есть главный разделитель когорт.
 *    Добыча назначается на самый дефицитный ресурс.
 * Золото в доход застройки НЕ входит: улучшения зданий стоят только
 * wood/stone/iron, а обмен золота через внутриигровые пакеты в модель не
 * закладываем (консервативное допущение в пользу гейтов).
 */
function simulateBuildingProgress(cfg, days, activityJitter) {
  const levels = Object.fromEntries(BUILDING_IDS.map((id) => [id, 1]));
  const balance = { wood: 0, stone: 0, iron: 0 };
  const onlineFactor = Math.min(1, 0.55 + cfg.activeHours * 0.18);
  const questWood = DAILY_QUEST_DEFS.reduce((sum, quest) => sum + (quest.reward?.wood || 0), 0);
  const passWood = sumReward(cfg.pass, 'wood') / SEASON_DAYS;
  const passStone = sumReward(cfg.pass, 'stone') / SEASON_DAYS;
  const territoryEfficiency = Math.min(1, cfg.activeHours / TERRITORY_CAP_HOURS);
  const territoryPerCollect = cfg.territory.tiers.reduce((sum, tier) => sum + TERRITORY_TIER_YIELD[tier], 0);

  let upgrades = 0;
  let fullUpgradeDay = null;
  // Когда каждый слот стройки освободится (в днях сезона). Третий слот
  // покупается за алмазы — у платящего он есть с первого дня.
  const slotFreeAtDay = cfg.buildSlots === 3 ? [0, 0, 0] : [0, 0];
  for (let day = 1; day <= days; day += 1) {
    balance.wood += resourceProductionPerHour({ sawmill: { level: levels.sawmill } }, 'wood') * 24 * onlineFactor * activityJitter;
    balance.stone += resourceProductionPerHour({ quarry: { level: levels.quarry } }, 'stone') * 24 * onlineFactor * activityJitter;
    balance.iron += resourceProductionPerHour({ iron_mine: { level: levels.iron_mine } }, 'iron') * 24 * onlineFactor * activityJitter;
    balance.wood += (questWood * cfg.questCompletion + passWood) * activityJitter;
    balance.stone += passStone * activityJitter;
    // 1.9.38: подземелье платит ТРЕМЯ ресурсами стройки (золото ушло в башню),
    // поэтому бои теперь реально кормят город — раньше модель их игнорировала.
    const dungeonEach = DUNGEON_RESOURCE_PER_WIN * cfg.pveWins * activityJitter;
    balance.wood += dungeonEach;
    balance.stone += dungeonEach;
    balance.iron += dungeonEach;
    // Платящий раз в несколько дней берёт набор ресурсов из магазина.
    if (cfg.resourcePackPerDay) {
      balance.wood += cfg.resourcePackPerDay;
      balance.stone += cfg.resourcePackPerDay;
      balance.iron += cfg.resourcePackPerDay;
    }
    // Сундуки (дневные + недельные альянса) и арена — тоже в стройку.
    balance.wood += CHEST_RESOURCE_PER_DAY * cfg.questCompletion * activityJitter;
    balance.stone += CHEST_RESOURCE_PER_DAY * cfg.questCompletion * activityJitter;
    balance.iron += ARENA_RESOURCE_PER_MATCH * cfg.pvpMatches * activityJitter;
    if (day >= cfg.territory.startDay) {
      const gain = territoryPerCollect * territoryEfficiency * cfg.territory.collects * activityJitter;
      const deficit = Object.keys(balance).sort((a, b) => balance[a] - balance[b])[0];
      balance[deficit] += gain;
    }
    // Сколько раз за сутки игрок вообще заходит поставить стройку.
    let queueActionsToday = 0;
    const maxQueueActions = Math.max(2, Math.round(2 + cfg.activeHours * 2));
    // Платящий покупает время: дневной бюджет алмазов уходит в мгновенную
    // достройку. Это и есть его способ обогнать F2P — не ресурсами, а очередью.
    let speedupBudget = (cfg.speedupCrystalsPerDay || 0) * activityJitter;
    // Стройка идёт в ДВЕ очереди и занимает время (1.9.38): слот занят до
    // slotFreeAtDay, и пока таймер не вышел, следующее улучшение в него не
    // положить. Стройка идёт и офлайн — онлайн нужен только чтобы поставить её
    // в очередь. Раньше симулятор считал одни ресурсы, и после ввода таймеров
    // его цифры были бы враньём.
    for (;;) {
      let best = null;
      for (const id of BUILDING_IDS) {
        if (levels[id] >= MAX_BUILDING_LEVEL) continue;
        const cost = upgradeCostFor(id, levels[id] + 1);
        const total = Object.values(cost).reduce((sum, value) => sum + value, 0);
        if (!best || total < best.total) best = { id, cost, total };
      }
      if (!best) break;
      const affordable = Object.entries(best.cost).every(([res, value]) => balance[res] >= value);
      if (!affordable) break;
      // Берём слот, который освободится раньше. Если он занят ЗА пределы
      // сегодняшних суток — на сегодня стройка кончилась.
      let slot = 0;
      for (let i = 1; i < slotFreeAtDay.length; i += 1) {
        if (slotFreeAtDay[i] < slotFreeAtDay[slot]) slot = i;
      }
      if (slotFreeAtDay[slot] >= day + 1) {
        // Слот занят за пределы суток — платящий может выкупить оставшееся время.
        const leftSeconds = (slotFreeAtDay[slot] - day) * DAY_SECONDS;
        const price = speedupCost(leftSeconds);
        if (speedupBudget < price) break;
        speedupBudget -= price;
        slotFreeAtDay[slot] = day;
      }
      // Ставить новую стройку игрок может только когда заходит в игру: число
      // постановок за сутки ограничено активностью, а не бесконечно.
      if (queueActionsToday >= maxQueueActions) break;
      queueActionsToday += 1;
      const seconds = buildingUpgradeDuration(levels[best.id]);
      slotFreeAtDay[slot] = Math.max(day, slotFreeAtDay[slot]) + seconds / DAY_SECONDS;
      for (const [res, value] of Object.entries(best.cost)) balance[res] -= value;
      levels[best.id] += 1;
      upgrades += 1;
    }
    if (upgrades >= TOTAL_BUILDING_UPGRADES && fullUpgradeDay == null) fullUpgradeDay = day;
  }
  return { upgrades, fullUpgradeDay };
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
  // Потолок героя = уровень лорда, но не ниже 20 (стартовый пол).
  const heroCap = Math.max(20, lordLevelForCohort(cfg));
  const hero = levelFromBudget(heroBudget, heroCap);

  const dailySeasonPoints = cfg.pvpMatches * (cfg.winRate * 28 + (1 - cfg.winRate) * 2) * skillJitter;
  const pvpPoints = Math.round(dailySeasonPoints * days);
  const epicProgressPerDay = cfg.pveWins * 0.11 + cfg.activeHours * 0.04;
  const legendaryProgressPerDay = cfg.pveWins * 0.012 + cfg.activeHours * 0.008;
  const epicCraftDay = epicProgressPerDay > 0 ? Math.ceil(9 / (epicProgressPerDay * activityJitter)) : null;
  const legendaryCraftDay = legendaryProgressPerDay > 0
    ? Math.max(13, Math.ceil(1.78 / (legendaryProgressPerDay * activityJitter)))
    : null;
  const buildings = simulateBuildingProgress(cfg, days, activityJitter);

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
    buildingUpgrades: buildings.upgrades,
    buildingUpgradesPct: buildings.upgrades / TOTAL_BUILDING_UPGRADES * 100,
    fullUpgradeDay: buildings.fullUpgradeDay,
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
    medianBuildingUpgradesPct: median(rows.map((row) => row.buildingUpgradesPct)),
    medianFullUpgradeDay: median(rows.map((row) => row.fullUpgradeDay)),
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
  // Гейт «пропуск не печатает алмазы» (1.9.30). Раньше он сравнивал выдачу с
  // условным 💎-бюджетом дорожки, причём по МЁРТВОЙ таблице, которую сервер уже
  // не отдавал. Теперь сравниваем с тем, что игрок купил бы на те же деньги
  // прямым набором: пропуск не должен быть выгоднее алмазного пака.
  const crystalRate = bestCrystalRate();
  const passRates = {
    gold: sumReward('gold', 'crystals') / (passPriceUsd('season_pass_gold') || 1),
    diamond: sumReward('diamond', 'crystals') / (passPriceUsd('season_pass_diamond') || 1),
  };
  const worstPassRate = Math.max(passRates.gold, passRates.diamond);
  const diamondRefund = sumReward('diamond', 'crystals');
  // Эталон 1.4.2 (расчёт на реальных функциях): newcomer ~15%, regular ~64%,
  // active ~94% улучшений за сезон; 100% (190/190) не достигает никто.
  const maxBuildingPct = Math.max(...Object.values(cohorts).map((cohort) => cohort.medianBuildingUpgradesPct));
  const gates = [
    { id: 'regular_level', label: 'Обычный F2P: герой 18–24', value: cohorts.regular.medianLeadHeroLevel, pass: cohorts.regular.medianLeadHeroLevel >= 18 && cohorts.regular.medianLeadHeroLevel <= 24 },
    { id: 'active_level', label: 'Активный F2P: герой 25–30', value: cohorts.active.medianLeadHeroLevel, pass: cohorts.active.medianLeadHeroLevel >= 25 && cohorts.active.medianLeadHeroLevel <= 30 },
    { id: 'legend_share', label: 'Легенда: 3–7% популяции', value: Number(legendSharePct.toFixed(1)), pass: legendSharePct >= 3 && legendSharePct <= 7 },
    { id: 'active_epic', label: 'Первый эпик активного F2P: день 7–12', value: cohorts.active.medianEpicCraftDay, pass: cohorts.active.medianEpicCraftDay >= 7 && cohorts.active.medianEpicCraftDay <= 12 },
    { id: 'first_legendary', label: 'Первый легендарный предмет активного F2P: день 13–14', value: cohorts.active.medianLegendaryCraftDay, pass: cohorts.active.medianLegendaryCraftDay >= 13 && cohorts.active.medianLegendaryCraftDay <= 14 },
    { id: 'pass_crystal_rate', label: `Алмазы пропуска не дешевле магазина (≤${crystalRate.toFixed(0)} 💎/$)`, value: Number(worstPassRate.toFixed(1)), pass: worstPassRate <= crystalRate },
    { id: 'buildings_no_full', label: 'Здания: 100% улучшений недостижимо ни для одной когорты', value: Number(maxBuildingPct.toFixed(1)), pass: maxBuildingPct < 100 },
    { id: 'buildings_newcomer_min', label: 'Здания: новичок ≥10% улучшений за сезон', value: Number(cohorts.newcomer.medianBuildingUpgradesPct.toFixed(1)), pass: cohorts.newcomer.medianBuildingUpgradesPct >= 10 },
    { id: 'buildings_regular_max', label: 'Здания: обычный F2P ≤85% улучшений за сезон', value: Number(cohorts.regular.medianBuildingUpgradesPct.toFixed(1)), pass: cohorts.regular.medianBuildingUpgradesPct <= 85 },
    // 1.9.38 (задача владельца): активный F2P ≈80%, платящий 90–100%.
    { id: 'buildings_payer_target', label: 'Здания: платящий 90–100% улучшений за сезон', value: Number(cohorts.payer.medianBuildingUpgradesPct.toFixed(1)), pass: cohorts.payer.medianBuildingUpgradesPct >= 90 && cohorts.payer.medianBuildingUpgradesPct <= 100 },
    { id: 'buildings_active_target', label: 'Здания: активный F2P ≈80% (75–85%) улучшений за сезон', value: Number(cohorts.active.medianBuildingUpgradesPct.toFixed(1)), pass: cohorts.active.medianBuildingUpgradesPct >= 75 && cohorts.active.medianBuildingUpgradesPct <= 85 },
  ];
  return {
    seasonDays: SEASON_DAYS,
    population: players.length,
    seed,
    assumptions: { avgPveGold: AVG_PVE_GOLD, cohorts: COHORTS },
    cohorts,
    legendSharePct: Number(legendSharePct.toFixed(1)),
    diamondPass: {
      priceUsd: passPriceUsd('season_pass_diamond'),
      crystalRefund: diamondRefund,
      crystalRatePerUsd: Number(passRates.diamond.toFixed(1)),
      shopRatePerUsd: Number(crystalRate.toFixed(1)),
    },
    gates,
    passed: gates.every((gate) => gate.pass),
    players,
  };
}

module.exports = { COHORTS, SEASON_DAYS, TOTAL_BUILDING_UPGRADES, simulateSeasonEconomy };
