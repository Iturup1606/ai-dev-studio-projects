/**
 * Unified game economy — all upgrade / purchase price formulas.
 * Round numbers (500 / 1000 steps) for sensible progressive scaling.
 */

/**
 * Глобальный множитель «мягких» валют (золото/дерево/камень/железо).
 * Масштабирует ОДНОВРЕМЕННО цены, доход, капы, старт и награды — соотношения
 * (время на покупку, часы оффлайн-капа) не меняются, но числа выглядят весомее.
 * Кристаллы/пыль/карты НЕ масштабируются: кристаллы привязаны к $ в магазине.
 */
const ECON_SCALE = 10;

/** Four dedicated production buildings; level 1 totals 12,000 resources/hour. */
// 1.5.8: стартовый пассивный доход поднят до 3000/час на КАЖДЫЙ ресурс
// (gold/wood/stone/iron), итого 12 000/час на 1 уровне. Доли ресурсов теперь
// равные (по 25%). База НЕ масштабируется — вместо этого прокачка зданий добычи
// ощутимо поднимает доход (см. RESOURCE_BUILDING_GROWTH ниже).
const RESOURCE_PRODUCTION = {
  gold:  { building: 'gold_mine', basePerHour: 3000 },
  wood:  { building: 'sawmill', basePerHour: 3000 },
  stone: { building: 'quarry', basePerHour: 3000 },
  iron:  { building: 'iron_mine', basePerHour: 3000 },
};
// +45% добычи за уровень здания — прокачка заметно поднимает пассивный доход,
// но мягче, чем 1.5. С базой 12 000/ч (1.5.8) на L20 суммарный доход ~13.9М/ч.
// Кривая роста не менялась — вырос только стартовый множитель. Не менять без данных.
const RESOURCE_BUILDING_GROWTH = 1.45;

function resourceProductionPerHour(buildings, resource) {
  const cfg = RESOURCE_PRODUCTION[resource];
  if (!cfg) return 0;
  const level = Math.max(1, Math.floor(buildings?.[cfg.building]?.level || 1));
  return cfg.basePerHour * Math.pow(RESOURCE_BUILDING_GROWTH, level - 1);
}

function resourceProductionIncome(buildings) {
  return Object.fromEntries(
    Object.keys(RESOURCE_PRODUCTION).map((resource) => [resource, resourceProductionPerHour(buildings, resource) / 3600]),
  );
}

/** Round to nearest step (default 500). */
function roundNice(value, step = 500) {
  return Math.round(value / step) * step;
}

// ── Institute (research tiers) ───────────────────────────────
// Tier N cost = 50 000 × 3^N  →  50k, 150k, 450k, 1.35M, 4.05M, 12.15M (6 тиров)
// 1.5.8: +50% (было 5000) — исследования института не должны прокачиваться за сезон.
const RESEARCH_BASE = 7500 * ECON_SCALE;
const RESEARCH_GROWTH = 3;

function researchCost(_node, currentTier) {
  return roundNice(RESEARCH_BASE * Math.pow(RESEARCH_GROWTH, currentTier), 500);
}

// ── Legacy-здания вне карты города (kazarma, sokrovischnitsa, laboratoriya) ──
// Эти три здания НЕ входят в карту города (buildings-progression.js), но живы:
// качаются через /api/building/upgrade из CastleTab и дают реальные бонусы —
// казарма: HP/ATK в бою, сокровищница: +3% золота/уровень в calcIncome,
// лаборатория: скидка на прокачку навыков. Их кривые цен поэтому НЕ удалены.
// Здания карты (gold_mine, sawmill, quarry, iron_mine, kuznitsa→forge,
// akademiya→institute, arena, shop, market) ценой отсюда НЕ пользуются —
// в routes/buildings.js их всегда перехватывает ветка buildings-progression.
// 1.4.2: мёртвая кривая производственных зданий (500×1.65^L) удалена —
// все четыре добывающих здания на карте, двойной системы цен больше нет.
// Level L cost = 2500 × 2^L  →  5k, 10k, 20k, 40k …
const BUILDING_UPGRADE_BASE = 2500 * ECON_SCALE;
const BUILDING_UPGRADE_GROWTH = 2;
const LAB_UPGRADE_BASE = 250;
// Было 1.6 → 1.35 → 1.22. Лаборатория качается за алмазы: при 1.35 кумулятив
// уровней 1→19 составлял 287 800💎 — много лет F2P за одно здание. Рост 1.22
// даёт кумулятив 1→19 = 59 250💎 (порядок исторического балансного документа,
// ~75k💎) — здание остаётся дорогим, но достижимым.
const LAB_UPGRADE_GROWTH = 1.22;

const BUILDINGS_META = {
  kazarma:         { resource: 'gold' },
  kuznitsa:        { resource: 'wood' },
  akademiya:       { resource: 'gold' },
  sokrovischnitsa: { resource: 'stone' },
  laboratoriya:    { resource: 'crystals' },
  arena:           { resource: 'gold' },
  gold_mine:       { resource: 'wood', production: 'gold' },
  sawmill:         { resource: 'gold', production: 'wood' },
  quarry:          { resource: 'wood', production: 'stone' },
  iron_mine:       { resource: 'stone', production: 'iron' },
  // 1.4.1: здания карты города. Цена берётся из buildings-progression
  // (два ресурса), поле resource оставлено как совместимый фолбэк.
  shop:            { resource: 'wood' },
  market:          { resource: 'wood' },
};

function upgradeCost(building, level) {
  if (building === 'laboratoriya') {
    // Level L cost = round50(250 × 1.22^L) — см. комментарий у LAB_UPGRADE_GROWTH.
    return roundNice(LAB_UPGRADE_BASE * Math.pow(LAB_UPGRADE_GROWTH, level), 50);
  }
  // Для зданий карты города эта ветка недостижима в игре (их цену считает
  // buildings-progression) — достаётся только legacy-зданиям вне карты.
  return roundNice(BUILDING_UPGRADE_BASE * Math.pow(BUILDING_UPGRADE_GROWTH, level), 500);
}

// ── Castle level (gate for other systems) ────────────────────
// Стоимость апгрейда замка считается в buildings-progression.js
// (BP.upgradeCostFor('castle', …)) — здесь отдельной формулы нет.

// ── Forge / equipment craft ──────────────────────────────────
// Common tier-1 gear ≈ 25k total; scales by rarity × tier within slot line
// 1.5.8: крафт был слишком дешёвым/частым — игроки быстро ковали эпик. Поднимаем
// базу и множители редкости (эпик ×5→×9, легенда ×10→×20). Плюс к цене добавлены
// материалы из боссовых сундуков (GEAR_MATERIAL_REQ ниже) — крафт стал редким.
const GEAR_BASE_TOTAL = 40000;
const GEAR_RARITY_MULT = { common: 1, rare: 3, epic: 9, legendary: 20 };
// Материалы, требуемые для крафта по редкости (фармятся из боссовых сундуков —
// заставляют копить). common — без материалов, дальше по нарастающей.
// 1.7.0 (решение владельца): шмотки были недоступны — материалы удешевлены
// на ~30–40% (эпик: эссенция 6→4, осколок дракона 2→1; легенда: сердце 2→1).
const GEAR_MATERIAL_REQ = {
  common: {},
  uncommon: { magic_essence: 1 },
  rare: { magic_essence: 3, silver_shard: 1 },
  epic: { magic_essence: 4, dragon_shard: 1, dark_relic: 1 },
  legendary: { dragon_shard: 3, boss_heart: 1, ancient_seal: 1 },
};
const GEAR_TIER_STEP = 0.15; // +15% per step within same rarity line
// 1.7.0 (решение владельца): до эпика включительно алмазы за крафт не берём
// (rare/epic → 0), у легендарок цена в алмазах ограничена капом 3000💎.
// Источник истины — сервер: клиент цену крафта не считает.
const GEAR_CRYSTAL_SHARE = { common: 0, rare: 0, epic: 0, legendary: 0.006 };
const GEAR_CRYSTAL_CAP = 3000; // максимум алмазов за один крафт (легендарки)
/** Доля железа в стоимости эпика/легенды (остальное — дерево/камень/золото). */
const GEAR_IRON_SHARE = { common: 0, rare: 0, epic: 0.10, legendary: 0.14 };

const GEAR_SLOT_SPLITS = {
  weapon: { wood: 0.40, stone: 0.40, gold: 0.20 },
  armor:  { stone: 0.50, gold: 0.50 },
  helm:   { wood: 0.25, stone: 0.35, gold: 0.40 },
  boots:  { wood: 0.55, gold: 0.45 },
  ring:   { gold: 0.70, stone: 0.30 },
};

function gearTierIndex(recipe, recipesInSlot) {
  const line = recipesInSlot
    .filter(r => r.rarity === recipe.rarity)
    .sort((a, b) => a.reqLevel - b.reqLevel);
  const idx = line.findIndex(r => r.id === recipe.id);
  return idx >= 0 ? idx : 0;
}

function gearCraftCost(recipe, tierIndex = 0) {
  const rarityMult = GEAR_RARITY_MULT[recipe.rarity] || 1;
  const total = roundNice(GEAR_BASE_TOTAL * rarityMult * (1 + tierIndex * GEAR_TIER_STEP), 1000);
  const crystalShare = GEAR_CRYSTAL_SHARE[recipe.rarity] || 0;
  const ironShare = GEAR_IRON_SHARE[recipe.rarity] || 0;
  // Кристаллы НЕ масштабируем (привязка к $), считаем от нескалированной базы.
  // 1.7.0: цена в алмазах ограничена капом (легендарки ≤ 3000💎).
  const crystals = crystalShare > 0 ? Math.min(roundNice(total * crystalShare, 10), GEAR_CRYSTAL_CAP) : 0;
  const iron = ironShare > 0 ? roundNice(total * ironShare, 50) : 0;
  const materialPool = total - crystals - iron;
  const splits = GEAR_SLOT_SPLITS[recipe.slot] || GEAR_SLOT_SPLITS.weapon;
  const splitSum = Object.values(splits).reduce((a, b) => a + b, 0);
  const cost = {};
  Object.entries(splits).forEach(([res, share]) => {
    // Мягкие материалы (дерево/камень/золото) масштабируем ×ECON_SCALE.
    cost[res] = roundNice(materialPool * (share / splitSum) * ECON_SCALE, res === 'crystals' ? 10 : 500);
  });
  if (crystals > 0) cost.crystals = crystals;
  if (iron > 0) cost.iron = iron * ECON_SCALE;
  return cost;
}

function attachGearCosts(recipes) {
  const bySlot = {};
  recipes.forEach(r => {
    if (!bySlot[r.slot]) bySlot[r.slot] = [];
    bySlot[r.slot].push(r);
  });
  return recipes.map(r => ({
    ...r,
    cost: gearCraftCost(r, gearTierIndex(r, bySlot[r.slot] || [])),
    materials: GEAR_MATERIAL_REQ[r.rarity] || {},
  }));
}

// ── Hero level (gold) ───────────────────────────────────────
// Сезонная кривая: уровень 20–30 достижим за активный 30-дневный цикл.
const HERO_LEVEL_BASE = 2500 * ECON_SCALE;
const HERO_LEVEL_GROWTH = 1.18;

function heroLevelUpCost(heroLevel) {
  return roundNice(HERO_LEVEL_BASE * Math.pow(HERO_LEVEL_GROWTH, heroLevel), 500);
}

// ── Hero skill (crystals, before lab discount) ───────────────
// Skill level L cost = 500 × 1.35^L
// 1.4.2: рост смягчён 1.5 → 1.35 (навык 0→5 ≈ 3 600💎 ≈ 1–1.5 сезона
// вместо 2–3 — алмазы конкурировали с саммонами и крафтом).
const SKILL_UPGRADE_BASE = 500;
const SKILL_UPGRADE_GROWTH = 1.35;
const SKILL_GOLD_ALT_MAX_LEVEL = 3;
const MAX_SKILL_LEVEL = 5; // навык качается максимум до 5 уровня
// 1.4.2: ×12 → ×120 (ур.0 = 60 000🪙). При экономике ×10 прокачка за 6 000🪙
// была почти бесплатной и обесценивала алмазный путь. Альтернатива для ур.0–2
// СОХРАНЯЕТСЯ (её требуют тесты economy-balance), просто по честной цене.
const SKILL_GOLD_ALT_MULT = 120;

function skillUpgradeCost(skillLevel, currency = 'crystals') {
  const crystalCost = SKILL_UPGRADE_BASE * Math.pow(SKILL_UPGRADE_GROWTH, skillLevel);
  if (currency === 'gold' && skillLevel < SKILL_GOLD_ALT_MAX_LEVEL) {
    return roundNice(crystalCost * SKILL_GOLD_ALT_MULT, 500);
  }
  return roundNice(crystalCost, 50);
}

function skillUpgradeCostOptions(skillLevel) {
  if (skillLevel >= MAX_SKILL_LEVEL) return { maxed: true };
  const crystals = skillUpgradeCost(skillLevel, 'crystals');
  const opts = { crystals };
  if (skillLevel < SKILL_GOLD_ALT_MAX_LEVEL) {
    opts.gold = skillUpgradeCost(skillLevel, 'gold');
  }
  return opts;
}

// ── Amulets (gold) ───────────────────────────────────────────
// 1.5.8: 1-й уровень = 500K (было 50K — слишком дёшево), дальше ×1.9 по нарастающей.
// Level L cost = 50000 × ECON_SCALE × 1.9^L
const AMULET_BASE = 50000 * ECON_SCALE;
const AMULET_GROWTH = 1.9;

function amuletUpgradeCost(_amulet, currentLevel) {
  return roundNice(AMULET_BASE * Math.pow(AMULET_GROWTH, currentLevel), 500);
}

// ── Territory slot expansion (gold) ──────────────────────────
// Next slot cost = 10000 × 2.5^(currentSlots − 2)
const TERRITORY_EXPAND_BASE = 10000 * ECON_SCALE;
const TERRITORY_EXPAND_GROWTH = 2.5;

function territoryExpandCost(currentSlots) {
  return roundNice(TERRITORY_EXPAND_BASE * Math.pow(TERRITORY_EXPAND_GROWTH, currentSlots - 2), 1000);
}

// ── Backpack expansion (crystals, +10 slots per purchase) ────
// Purchase N cost = 500 × 2^N  (N = (slots − 40) / 10)
const BACKPACK_EXPAND_BASE = 500;
const BACKPACK_EXPAND_GROWTH = 2;

// Потолок расширений: без него цена удваивалась бесконечно (7-я покупка —
// 32 000 алмазов). 100 слотов — практический максимум для инвентаря.
const BACKPACK_MAX_SLOTS = 100;

function backpackExpandCost(currentSlots) {
  if (currentSlots >= BACKPACK_MAX_SLOTS) return null;
  const purchases = Math.max(0, Math.round((currentSlots - 40) / 10));
  return roundNice(BACKPACK_EXPAND_BASE * Math.pow(BACKPACK_EXPAND_GROWTH, purchases), 50);
}

// ── Hero star-up (dust) ──────────────────────────────────────
// 1.4.2: звёзды стали дешевле (500 → 200) — трек legendary 1→5 занимал 11–22
// сезона при доходе пыли 30–60/день (мёртвая ветка), теперь ~4–8 сезонов.
const STAR_UP_BASE = 200;

function starUpCost(hero) {
  const rarity = String(hero?.rarity || '').toLowerCase();
  const tier = hero?.tier || 2;
  let rarityMult = 1.0;
  if (rarity === 'rare') rarityMult = 1.35;
  else if (rarity === 'epic') rarityMult = 1.9;
  else if (rarity === 'legendary') rarityMult = 2.6;
  else if (rarity === 'mythic') rarityMult = 3.4;
  else if (!rarity) {
    if (tier >= 6) rarityMult = 3.4;
    else if (tier >= 5) rarityMult = 2.6;
    else if (tier >= 4) rarityMult = 1.9;
    else if (tier >= 3) rarityMult = 1.35;
  }
  return Math.round(STAR_UP_BASE * Math.max(1, hero.stars) * rarityMult);
}

// Пыль за слияние эпик+ героев (карты + пыль). Чем выше звезда — тем больше
// пыли. Обычные/редкие (maxStars ≤ 5) слияние пылью не облагается (у них своя
// «пыльная» альтернатива starUpCost).
const FUSION_DUST_BASE = 60;
// Курс докупки пыли за кристаллы: 1💎 = DUST_PER_CRYSTAL пыли.
const FUSION_DUST_PER_CRYSTAL = 20;

function fusionDustCost(hero) {
  if (!hero || (hero.maxStars || 5) <= 5) return 0;
  const rarity = String(hero.rarity || '').toLowerCase();
  let mult = 1.6; // epic
  if (rarity === 'legendary') mult = 2.4;
  else if (rarity === 'mythic') mult = 3.4;
  else if (!rarity) {
    const tier = hero.tier || 4;
    mult = tier >= 6 ? 3.4 : tier >= 5 ? 2.4 : 1.6;
  }
  const nextStar = Math.max(1, (hero.stars || 0) + 1);
  return Math.round(FUSION_DUST_BASE * Math.pow(nextStar, 1.7) * mult);
}

// Сколько кристаллов нужно, чтобы покрыть нехватку пыли dustShort.
function fusionDustTopUpCrystals(dustShort) {
  return Math.max(0, Math.ceil(Math.max(0, dustShort) / FUSION_DUST_PER_CRYSTAL));
}

// ── Timers / speedup ─────────────────────────────────────────
function speedupCost(secondsRemaining) {
  // 1.5.8: цена ускорения поднята (была 2💎/мин — слишком дёшево). Теперь ~6💎 за
  // минуту, минимум 10💎: мгновенная достройка ощутимо стоит алмазов.
  return Math.max(10, Math.ceil(secondsRemaining / 10));
}

// ── Поход героев (Маяк) ─────────────────────────────────────
const EXPEDITION_BASE = {
  gold: 900 * ECON_SCALE,
  iron: 120 * ECON_SCALE,
  heroDust: 10,
  // 1.4.5: доход пыли ×1.5 (было 14–24) — трек звёзд legendary был самым медленным.
  heroDustMin: 21,
  heroDustMax: 36,
  summonCardChance: 0.06,
};

function expeditionRewards(bonusMultiplier = 1) {
  const mult = 1 + (bonusMultiplier || 0);
  const reward = {
    gold: roundNice(EXPEDITION_BASE.gold * mult, 50),
    iron: roundNice(EXPEDITION_BASE.iron * mult, 10),
    heroDust: Math.max(EXPEDITION_BASE.heroDustMin, Math.round((EXPEDITION_BASE.heroDustMin + EXPEDITION_BASE.heroDustMax) / 2 * mult)),
    summonCards: Math.random() < EXPEDITION_BASE.summonCardChance ? 1 : 0,
  };
  return reward;
}

// ── Казна замка: слив излишков дерева/камня ───────────────────
const CASTLE_DONATE_MIN = 500 * ECON_SCALE;
const CASTLE_DONATE_DAILY_CAP = 30000 * ECON_SCALE;
const CASTLE_TREASURY_MILESTONES = [
  { id: 'w100',  points: 100,  reward: { gold: 200 * ECON_SCALE, crystals: 8 } },
  { id: 'w250',  points: 250,  reward: { gold: 500 * ECON_SCALE, crystals: 15, iron: 40 * ECON_SCALE } },
  { id: 'w500',  points: 500,  reward: { gold: 1000 * ECON_SCALE, crystals: 25, iron: 80 * ECON_SCALE } },
  { id: 'w1000', points: 1000, reward: { gold: 2000 * ECON_SCALE, crystals: 40, heroDust: 25 } },
  { id: 'w1800', points: 1800, reward: { gold: 4000 * ECON_SCALE, crystals: 50, heroDust: 50, iron: 120 * ECON_SCALE, summonCards: 1 } },
];

function treasuryWeekKey(now = Date.now()) {
  const d = new Date(now);
  const day = d.getUTCDay();
  const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), diff));
  return monday.toISOString().slice(0, 10);
}

function donateTreasuryPoints(resType, amount) {
  // Делители масштабированы, чтобы очки казны копились в том же темпе, что и раньше.
  if (resType === 'wood') return Math.floor(amount / (50 * ECON_SCALE));
  if (resType === 'stone') return Math.floor(amount / (40 * ECON_SCALE));
  return 0;
}

function ensureCastleTreasury(user) {
  const weekKey = treasuryWeekKey();
  const dayKey = new Date().toISOString().slice(0, 10);
  if (!user.castleTreasury || user.castleTreasury.weekKey !== weekKey) {
    user.castleTreasury = {
      weekKey,
      points: 0,
      dayKey,
      woodToday: 0,
      stoneToday: 0,
      claimedMilestones: [],
    };
  }
  if (user.castleTreasury.dayKey !== dayKey) {
    user.castleTreasury.dayKey = dayKey;
    user.castleTreasury.woodToday = 0;
    user.castleTreasury.stoneToday = 0;
  }
  return user.castleTreasury;
}

function publicCastleTreasury(user) {
  const t = ensureCastleTreasury(user);
  const claimed = t.claimedMilestones || [];
  return {
    weekKey: t.weekKey,
    points: t.points,
    woodToday: t.woodToday,
    stoneToday: t.stoneToday,
    dailyCap: CASTLE_DONATE_DAILY_CAP,
    minBatch: CASTLE_DONATE_MIN,
    milestones: CASTLE_TREASURY_MILESTONES.map((m) => ({
      ...m,
      unlocked: t.points >= m.points,
      claimed: claimed.includes(m.id),
      claimable: t.points >= m.points && !claimed.includes(m.id),
    })),
  };
}

/**
 * Целевые ориентиры баланса (F2P, ~1 ч активной игры в день) — СПРАВОЧНАЯ
 * АНАЛИТИКА, а НЕ игровой гейт. Эти числа НЕ читаются ни движком, ни наградами,
 * ни магазином, ни симуляциями, ни сезонными гейтами — они экспортируются только
 * как документированные ожидания и не влияют на прогресс игрока. Менять их можно
 * свободно: см. tests/balance-targets.test.js (доказывает инертность).
 *
 * Пересчитаны под коэффициент RESOURCE_BUILDING_GROWTH=1.45 (рост дохода).
 * Цены апгрейдов добывающих зданий с 1.4.2 живут в buildings-progression.js
 * (карта города) и на эти ориентиры не влияют. Доход = 12000×1.45^(level−1)
 * (база 1.5.8 — по 3000/ч на ресурс), доли равные по 25%. Диапазоны, а не числа.
 */
const BALANCE_TARGETS = {
  // day1 — точная база на L1 (обоими коэффициентами не масштабируется).
  day1:  { buildingLevel: '1',     passiveTotalPerHour: [12000, 12000],     passiveGoldPerHour: [3000, 3000],      passiveIronPerHour: [3000, 3000],      freeCrystalsPerDay: 75,  summonsPerDay: 0.75 },
  day7:  { buildingLevel: '5–7',   passiveTotalPerHour: [53000, 111500],    passiveGoldPerHour: [13250, 27875],    passiveIronPerHour: [13250, 27875],    freeCrystalsPerDay: 90,  summonsPerDay: 0.9 },
  day14: { buildingLevel: '8–10',  passiveTotalPerHour: [161500, 340000],   passiveGoldPerHour: [40375, 85000],    passiveIronPerHour: [40375, 85000],    freeCrystalsPerDay: 95,  summonsPerDay: 0.95 },
  day30: { buildingLevel: '12–14', passiveTotalPerHour: [714500, 1503000],  passiveGoldPerHour: [178625, 375750],  passiveIronPerHour: [178625, 375750],  freeCrystalsPerDay: 100, summonsPerDay: 1.0 },
};

// ── Процветание (очки замка) ────────────────────────────────
// Живая реализация — buildings-progression.js (calcProsperity): её используют
// лидерборды и publicState. Здесь дубликат удалён, чтобы формулы не расходились.

module.exports = {
  ECON_SCALE,
  RESOURCE_PRODUCTION,
  RESOURCE_BUILDING_GROWTH,
  resourceProductionPerHour,
  resourceProductionIncome,
  roundNice,
  RESEARCH_BASE,
  RESEARCH_GROWTH,
  BUILDING_UPGRADE_BASE,
  BUILDING_UPGRADE_GROWTH,
  BUILDINGS_META,
  GEAR_BASE_TOTAL,
  GEAR_RARITY_MULT,
  researchCost,
  upgradeCost,
  gearCraftCost,
  attachGearCosts,
  heroLevelUpCost,
  skillUpgradeCost,
  skillUpgradeCostOptions,
  SKILL_GOLD_ALT_MAX_LEVEL,
  MAX_SKILL_LEVEL,
  amuletUpgradeCost,
  territoryExpandCost,
  backpackExpandCost,
  BACKPACK_MAX_SLOTS,
  starUpCost,
  fusionDustCost,
  fusionDustTopUpCrystals,
  FUSION_DUST_PER_CRYSTAL,
  speedupCost,
  EXPEDITION_BASE,
  expeditionRewards,
  CASTLE_DONATE_MIN,
  CASTLE_DONATE_DAILY_CAP,
  CASTLE_TREASURY_MILESTONES,
  donateTreasuryPoints,
  ensureCastleTreasury,
  publicCastleTreasury,
  treasuryWeekKey,
  BALANCE_TARGETS,
  GEAR_IRON_SHARE,
  GEAR_MATERIAL_REQ,
  GEAR_CRYSTAL_CAP,
};
