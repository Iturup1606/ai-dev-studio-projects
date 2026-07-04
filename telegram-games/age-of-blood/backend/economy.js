/**
 * Unified game economy — all upgrade / purchase price formulas.
 * Round numbers (500 / 1000 steps) for sensible progressive scaling.
 */

/** Round to nearest step (default 500). */
function roundNice(value, step = 500) {
  return Math.round(value / step) * step;
}

// ── Institute (research tiers) ───────────────────────────────
// Tier N cost = 5000 × 3^N  →  5k, 15k, 45k, 135k, 405k
const RESEARCH_BASE = 5000;
const RESEARCH_GROWTH = 3;

function researchCost(_node, currentTier) {
  return roundNice(RESEARCH_BASE * Math.pow(RESEARCH_GROWTH, currentTier), 500);
}

// ── Castle buildings (kazarma, kuznitsa, …) ────────────────
// Level L cost = 2500 × 2^L  →  5k, 10k, 20k, 40k …
const BUILDING_UPGRADE_BASE = 2500;
const BUILDING_UPGRADE_GROWTH = 2;

const BUILDINGS_META = {
  kazarma:         { resource: 'gold' },
  kuznitsa:        { resource: 'wood' },
  akademiya:       { resource: 'gold' },
  sokrovischnitsa: { resource: 'stone' },
  laboratoriya:    { resource: 'crystals' },
  arena:           { resource: 'gold' },
};

function upgradeCost(_building, level) {
  return roundNice(BUILDING_UPGRADE_BASE * Math.pow(BUILDING_UPGRADE_GROWTH, level), 500);
}

// ── Castle level (gate for other systems) ────────────────────
// Level L cost = 10000 × 2.5^(L−1)  →  10k, 25k, 62.5k, 156k
const CASTLE_UPGRADE_BASE = 10000;
const CASTLE_UPGRADE_GROWTH = 2.5;

function castleUpgradeCost(level) {
  return roundNice(CASTLE_UPGRADE_BASE * Math.pow(CASTLE_UPGRADE_GROWTH, level - 1), 1000);
}

// ── Forge / equipment craft ──────────────────────────────────
// Common tier-1 gear ≈ 25k total; scales by rarity × tier within slot line
const GEAR_BASE_TOTAL = 25000;
const GEAR_RARITY_MULT = { common: 1, rare: 2.5, epic: 5, legendary: 10 };
const GEAR_TIER_STEP = 0.15; // +15% per step within same rarity line
const GEAR_CRYSTAL_SHARE = { common: 0, rare: 0.05, epic: 0.10, legendary: 0.15 };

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
  const crystals = crystalShare > 0 ? roundNice(total * crystalShare, 10) : 0;
  const materialPool = total - crystals;
  const splits = GEAR_SLOT_SPLITS[recipe.slot] || GEAR_SLOT_SPLITS.weapon;
  const splitSum = Object.values(splits).reduce((a, b) => a + b, 0);
  const cost = {};
  Object.entries(splits).forEach(([res, share]) => {
    cost[res] = roundNice(materialPool * (share / splitSum), res === 'crystals' ? 10 : 500);
  });
  if (crystals > 0) cost.crystals = crystals;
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
  }));
}

// ── Hero level (gold) ───────────────────────────────────────
// Level L cost = 2500 × 1.5^L
const HERO_LEVEL_BASE = 2500;
const HERO_LEVEL_GROWTH = 1.5;

function heroLevelUpCost(heroLevel) {
  return roundNice(HERO_LEVEL_BASE * Math.pow(HERO_LEVEL_GROWTH, heroLevel), 500);
}

// ── Hero skill (crystals, before lab discount) ───────────────
// Skill level L cost = 500 × 2^L
const SKILL_UPGRADE_BASE = 500;
const SKILL_UPGRADE_GROWTH = 2;

function skillUpgradeCost(skillLevel) {
  return roundNice(SKILL_UPGRADE_BASE * Math.pow(SKILL_UPGRADE_GROWTH, skillLevel), 50);
}

// ── Amulets (gold) ───────────────────────────────────────────
// Level L cost = 5000 × 2^L
const AMULET_BASE = 5000;
const AMULET_GROWTH = 2;

function amuletUpgradeCost(_amulet, currentLevel) {
  return roundNice(AMULET_BASE * Math.pow(AMULET_GROWTH, currentLevel), 500);
}

// ── Territory slot expansion (gold) ──────────────────────────
// Next slot cost = 10000 × 2.5^(currentSlots − 2)
const TERRITORY_EXPAND_BASE = 10000;
const TERRITORY_EXPAND_GROWTH = 2.5;

function territoryExpandCost(currentSlots) {
  return roundNice(TERRITORY_EXPAND_BASE * Math.pow(TERRITORY_EXPAND_GROWTH, currentSlots - 2), 1000);
}

// ── Backpack expansion (crystals, +10 slots per purchase) ────
// Purchase N cost = 500 × 2^N  (N = (slots − 40) / 10)
const BACKPACK_EXPAND_BASE = 500;
const BACKPACK_EXPAND_GROWTH = 2;

function backpackExpandCost(currentSlots) {
  const purchases = Math.max(0, Math.round((currentSlots - 40) / 10));
  return roundNice(BACKPACK_EXPAND_BASE * Math.pow(BACKPACK_EXPAND_GROWTH, purchases), 50);
}

// ── Hero star-up (dust) ──────────────────────────────────────
const STAR_UP_BASE = 500;

function starUpCost(hero) {
  const rarityMult = hero.maxStars >= 5 ? 3 : hero.maxStars >= 4 ? 2 : 1;
  return STAR_UP_BASE * hero.stars * rarityMult;
}

// ── Timers / speedup ─────────────────────────────────────────
function speedupCost(secondsRemaining) {
  return Math.max(5, Math.ceil(secondsRemaining / 60) * 2);
}

module.exports = {
  roundNice,
  RESEARCH_BASE,
  RESEARCH_GROWTH,
  BUILDING_UPGRADE_BASE,
  BUILDING_UPGRADE_GROWTH,
  BUILDINGS_META,
  CASTLE_UPGRADE_BASE,
  CASTLE_UPGRADE_GROWTH,
  GEAR_BASE_TOTAL,
  GEAR_RARITY_MULT,
  researchCost,
  upgradeCost,
  castleUpgradeCost,
  gearCraftCost,
  attachGearCosts,
  heroLevelUpCost,
  skillUpgradeCost,
  amuletUpgradeCost,
  territoryExpandCost,
  backpackExpandCost,
  starUpCost,
  speedupCost,
};
