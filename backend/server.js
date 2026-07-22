// ============================================================
//  ЭПОХА КРОВИ — Backend (Node.js + Express, in-memory + автосохранение)
//  Зависимости: только express и cors — ничего лишнего!
//  Прогресс: Vercel KV (production) или game-data.json (локально). См. storage.js, DEPLOY.md
// ============================================================
require('./load-env').loadLocalEnv();
require('./env-guard').assertProductionEnv();
require('./env-guard').warnRealShopConfig();

const express = require('express');
const cors    = require('cors');
const fs      = require('fs');
const path    = require('path');
const crypto  = require('crypto');
const { runAssetGuard } = require('./asset-guard');
const storage = require('./storage');
const { applyLordName, isPlaceholderLordName, canRestoreLordName, displayLordName } = require('./lord-name');
const { parseBoundedInt } = require('./validation');
const { equipCosmetic, unlockedCosmetics } = require('./cosmetics');
const { publicAchievements, claimAchievement, completedAchievementsCount } = require('./achievements');
const { unlockedTitles, equipTitle, currentTitle } = require('./titles');
const {
  CRAFT_RECIPES, RECIPE_BY_ID, enrichRecipe,
  calcEquipStatBonus, aggregateEquipSpecials,
} = require('./equipment-data');
const {
  rollEquipmentItem,
  midpointBonus,
  normalizeItemBonus,
  compactCombatBonus,
  normalizeRoll,
  combatBonusToFighterMods,
  formatCombatBonus,
  aggregateRollMeta,
  sellGoldForRecipe,
} = require('./equipment-roll');
const {
  normalizeResourceKey,
  normalizeUserResources,
  getResourceAmount,
  findMissingResource,
  notEnoughRes,
  insufficientCostError,
  unknownResourceTypeError,
  canPayCost,
} = require('./resources');
const { computeUserPower, heroPower: calcHeroPower } = require('./hero-power');
const {
  EXPERTISE_STATS,
  EXPERTISE_MAX_PER_STAT,
  EXPERTISE_FLAT_PER_POINT,
  expertiseCostFor,
  scaleExpertiseCost,
  expertiseResetCrystalCost,
  publicExpertiseConfig,
} = require('./expertise-config');
const {
  ensureAccountExpertise,
  defaultAccountExpertise,
  accountResourceGainMultiplier,
  accountTalentBattleExtras,
  applyAccountTalentsToStats,
  mergeBattleExtras,
  scaleRewardsByAccountTalents,
  addBloodRubies,
  rollBloodRubyDrop,
  resolvePveRubyContext,
  publicAccountTalentsState,
  upgradeAccountTalent,
} = require('./account-talents');
const { inferRole, simulateBattle, estimateBattlerPower, buildCombatReport } = require('./combat-engine');
const { buildSuperMonsterTeam } = require('./pve-bosses');
const { pveMonsterBattleImage, pveMonsterBattleImageById, pveMonsterId, pveMonsterDisplayName, pveMonsterSkills, getMonsterTypeMods, resolvePveEnemyArt, pickMonsterIdForArt, pveEnemyPool, MAP_UNDEAD_BOSS, MONSTER_BASE_STATS } = require('./pve-monsters');
const {
  ensureStarterHeroes,
  ensureActiveHero,
  ensureActiveSquad,
  ensureBattleTeam,
  updateBattleTeam,
  ensureSquads,
  updateSquads,
  resolveBattleTeamUids,
  assertOwnedHero,
} = require('./starter-heroes');
const {
  migrateUserBackpack,
  backpackUsedSlots,
  backpackAddItem,
  backpackRemoveItem,
  backpackCount,
  legacyCardBackpack,
  getBackpackGrid,
} = require('./backpack');
const {
  ECON_SCALE,
  resourceProductionIncome,
  BUILDINGS_META,
  researchCost,
  upgradeCost,
  heroLevelUpCost,
  skillUpgradeCost,
  skillUpgradeCostOptions,
  MAX_SKILL_LEVEL,
  SKILL_GOLD_ALT_MAX_LEVEL,
  amuletUpgradeCost,
  territoryExpandCost,
  backpackExpandCost,
  starUpCost,
  speedupCost,
  expeditionRewards,
  CASTLE_DONATE_MIN,
  CASTLE_DONATE_DAILY_CAP,
  CASTLE_TREASURY_MILESTONES,
  donateTreasuryPoints,
  ensureCastleTreasury,
  publicCastleTreasury,
} = require('./economy');
const {
  ECON_DAY_CRYSTAL_CAP_TOTAL,
  GOLD_SUMMON_DAILY_LIMIT,
  ensureCrystalEconomyDay,
  capRewardCrystals,
  capReferralCrystals,
  ensureGoldSummonDay,
  goldSummonLeft,
  publicGoldSummonStatus,
  referralMeetsQualification,
  capOfflineSeconds,
} = require('./economy-limits');
const buildingsProgression = require('./buildings-progression');
const { RESEARCH_NODES, RESEARCH_CATEGORIES, RESEARCH_UNLOCK_CASTLE_LVL, getResearchEffect } = require('./research');
const {
  publicSolanaConfigSafe,
  registerSolanaRoutesSafe,
} = require('./solana-loader');
const { getSolanaConfig } = require('./solana-config');
const { ensureSolanaUser, publicSolanaState } = require('./token-economy');
// NB: only the LIGHT reconcile is imported here — the heavy on-chain recovery
// must never run on the /api/init path.
const { registerRealShopRoutes, reconcileUserOrders } = require('./shop-routes');
const {
  ensurePvpSeasonUser,
  publicSeasonState,
  pickPvpOpponent: pickPvpOpponentSeason,
  listPvpOpponents: listPvpOpponentsSeason,
  previewPvpOpponent: previewPvpOpponentSeason,
  applyPvpSeasonOutcome,
  currentSeasonCombatModifier,
  buildPvpLeaderboard,
  getSeasonTier,
  formatSeasonCountdown,
  currentSeasonInfo,
  claimSeasonTier,
  applySeasonTierClaim,
} = require('./pvp-season');
const {
  ensureSeasonPassUser,
  publicSeasonPass,
  seasonPassSummary,
  canClaimSeasonPass,
  markSeasonPassClaimed,
  pendingSeasonPassClaims,
  passPrice,
  seasonPassInfo,
} = require('./season-pass');
const {
  DEFAULT_LORD_AVATAR,
  effectiveLordAvatarId,
  buildPowerLeaderboard,
  buildFloorLeaderboard,
  buildWinsLeaderboard,
  buildProsperityLeaderboard,
} = require('./leaderboards');
const { registerAntiCheat, createGameSecurityState, adminAuth, ADMIN_KEY } = require('./anti-cheat');
const { rateLimitMiddleware, authRateLimitMiddleware } = require('./anti-cheat/rate-limiter');
const { maintenanceMiddleware, registerMaintenanceRoutes } = require('./maintenance');
const { registerAdminEconomyRoutes } = require('./admin-economy');
const { registerAdminPlayerRoutes } = require('./admin-players');
const { registerWalletBindRoutes } = require('./wallet-bind');
const {
  ensureMailbox,
  publicMailSummary,
  registerAdminMailRoutes,
  registerPlayerMailRoutes,
} = require('./mail-system');
const { ensureSecurityProfile, appendBattleLog, bumpDailyCounter, getDailyCounter } = require('./anti-cheat/security-profile');
const { registerHealthRoutes } = require('./routes/health');
const { registerPreregisterRoutes } = require('./routes/preregister');
const { registerLeaderboardRoutes } = require('./routes/leaderboard');
const { registerQuestRoutes } = require('./routes/quests');
const { registerBuildingRoutes } = require('./routes/buildings');
const { registerBattleRoutes } = require('./routes/battle');
const { ensureMapDailyAttempts } = require('./battle-context');
const { registerAllianceRoutes } = require('./routes/alliance');
const { registerSocialRoutes } = require('./routes/social');
const { publicSocialSummary } = require('./social');
const alliance = require('./alliance');
const { BUILDINGS: ALLIANCE_BUILDINGS, TECH_TREE: ALLIANCE_TECH_TREE } = require('./alliance-config');
const { questProgress, publicDailyQuests } = require('./daily-quests');
const { persistMiddleware, enqueueSave, enqueueSaveFinalizer, setRequestUserId, getRequestUserId } = require('./request-persist');
const { authMiddleware, createAuthFromInit, resolveAuthUserId, signSession, ALLOW_GUEST, BOT_TOKEN, isGuestUserId, extractGuestIdFromPath } = require('./auth/middleware');
const { sessionVersionOf, sessionRejection } = require('./auth/session');
const { registerAccountRoutes } = require('./auth/accounts');
const { publicBetaRewards, rewardTierForRank, grantTierRewards, REWARDED_LEADERBOARDS } = require('./beta-rewards');
const { ensureGuestSecret, verifyGuestInitAccess, isValidGuestUserId } = require('./guest-auth');
const { initMonitoring, monitoringMiddleware, registerAnalyticsRoutes } = require('./monitoring');
const { startReturningCampaign, publicReturningCampaign } = require('./returning-quests');
const { touchPlayerActivity } = require('./retention-analytics');
const { publicSeasonFinale, attackSeasonFinale } = require('./season-finale');
const {
  updateMapProgressOnWin,
  recordTokenEvent,
  defaultMapProgress,
} = require('./token-events');
const { parseTerritorySlotKey } = require('./validation/schemas');
const { publicCraftConfig, defaultMaterialsMap, BOSS_CHEST_TYPES } = require('./craft-config');
const GAME_CONFIG_VERSION = 'cfg-v3';
const {
  ensureUserMaterials,
  canPayMaterials,
  payMaterials,
  insufficientMaterialsError,
  rollBossChestType,
  getRecipeById,
  isBossChestId,
  openBossChest,
  addMaterial,
} = require('./materials');
const {
  ensureCraftBuffs,
  useCraftedItem,
  consumeCraftBuffBattle,
  applyCraftedBuffsToTeam,
  publicCraftBuffs,
  publicCraftedItemEffects,
  rollBeastLeatherFromBoss,
} = require('./crafted-items');
const {
  migrateMaterialKeys,
  ensureEconomyExtras,
  getDailyDeals,
  applyPriceDiscount,
  convertResourceToMaterial,
  reforgeCommonMaterials,
  reforgeRareToEpic,
  sellMaterials,
  dustExchange,
  canDustExchange,
  startCastleInvestment,
  castleInvestmentBonus,
  publicCastleInvestment,
  checkReferralMilestones,
  maxConstructionSlots,
  activeConstructionQueues,
  freeConstructionSlot,
  territoryCollectBonus,
  territoryIncomeComparison,
  dustPerCard,
  RESOURCE_MATERIAL_CONVERTERS,
  MATERIAL_SELL_GOLD,
  MATERIAL_SELL_RATIO,
  REFORGE_COMMON_COST,
  REFORGE_EPIC_COST,
  DUST_EXCHANGE_COST,
  DUST_EXCHANGE_REWARD,
  tryAutoTreasuryOverflow,
} = require('./economy-features');
const { currentGameSeason, ensureUserGameSeason, buildSeasonResetPreview } = require('./game-season');
const { recordEconomyDelta, publicEconomyTelemetry } = require('./economy-telemetry');
const {
  TERRITORY_TYPES,
  TERRITORY_MAX_SLOTS,
  TERRITORY_CAP_HOURS,
  TERRITORY_GUARD_NAMES,
  TERRITORY_GUARD_MONSTERS,
  applyTerritoryAutoCollect,
  calcTerritoryPassivePerSec,
  computeManualCollectAmount,
  slotIndexFromKey,
  territoryGuardTier,
  territoryRate,
  recallPenaltyPct,
  publicTerritoryState,
  mergeIncomeWithTerritory,
} = require('./territory');
const ts = require('./territory-squads');
const {
  STAT_KEYS,
  MAX_STAT_LEVEL,
  HERO_STAT_DEFS,
  defaultStatLevels,
  ensureHeroStatLevels,
  upgradeCostFor,
  getStatBonusValue,
  getStatBonusLabel,
  applyStatLevelsToStats,
  healthBonusFromLevels,
  battleExtrasFromStatLevels,
  globalResourceBoostMultiplier,
  publicStatLevels,
  publicHeroStatsConfig,
} = require('./hero-stats');

const LORD_XP_PER_BATTLE = 25;
const TERRITORY_COLLECT_ALL_DAILY_MAX = 24;
// Дневной кап наградных алмазов (200) и реферальный потолок (150) живут в
// economy-limits.js — 1.4.2: корзины по источникам удалены, остался единый кап.
const REFERRAL_REWARD_CRYSTALS = 50;
const REFERRAL_REWARD_GOLD = 300;      // ×ECON_SCALE при выдаче
// Барьер квалификации (уровень Лорда 6 + 5 побед) — economy-limits.js:
// REFERRAL_QUALIFY_LEVEL / REFERRAL_QUALIFY_WINS / referralMeetsQualification.
const REFERRAL_DAILY_QUALIFIED_CAP = 10; // не больше N засчитанных рефералов в день на одного

// На Vercel (serverless) нет долгоживущего процесса — данные в KV/Redis (см. storage.js).
const IS_VERCEL = storage.IS_VERCEL;

const app = express();
initMonitoring();

const corsOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',').map((s) => s.trim())
  : null;
let corsOptions;
if (corsOrigins) {
  corsOptions = { origin: corsOrigins, credentials: true };
} else if (process.env.NODE_ENV === 'production') {
  // Production must not reflect arbitrary origins — require an explicit CORS_ORIGINS allowlist.
  corsOptions = { origin: false };
} else {
  corsOptions = undefined;
}
app.use(cors(corsOptions));
app.use(express.json({ limit: '256kb' }));
app.use(persistMiddleware);

// Загрузка сохранения перед обработкой запросов (важно для Vercel cold start)
app.use((req, res, next) => {
  ensureDataLoaded().then(() => next()).catch(next);
});

// Режим обслуживания: игровые маршруты отвечают 503 «Идёт обновление».
// Стоит до анти-чита и авторизации — во время выката незачем трогать профили.
app.use(maintenanceMiddleware);

// ── Central IDOR guard: any :userId path param must match the authenticated caller ──
// Admin/debug/dev routes authenticate via ADMIN_API_KEY (not a user session) and run
// their own adminAuth, so they are exempt here to avoid false 403s.
app.param('userId', (req, res, next, userId) => {
  const path = req.path || req.url?.split('?')[0] || '';
  if (path.startsWith('/api/admin/')
    || path.startsWith('/api/debug/')
    || path.startsWith('/api/dev/')) {
    return next();
  }
  const authed = req.authenticatedUserId;
  if (authed && String(userId) === String(authed)) return next();
  return res.status(403).json({
    error: 'Доступ запрещён',
    code: 'FORBIDDEN_USER_MISMATCH',
  });
});

// Статика: иконки снаряжения и прочие /images/* (из public или из собранного dist)
const imageDirs = [
  path.join(__dirname, '../frontend/public/images'),
  path.join(__dirname, '../frontend/dist/images'),
];
for (const dir of imageDirs) {
  if (fs.existsSync(dir)) {
    app.use('/images', express.static(dir));
    break;
  }
}

// ============================================================
//  СПРАВОЧНИКИ
// ============================================================
const MAX_BUILDING_LEVEL = 20;
const MAX_CASTLE_LEVEL = 20;
function requiredCastleLevelForBuilding(buildingLevel) {
  return Math.ceil((buildingLevel + 1) / 4);
}
function castleGateError(needLvl) {
  return {
    error: `Нужен Замок ${needLvl} уровня — улучшайте во вкладке «Замок»`,
    needCastleLevel: needLvl,
    action: 'castle_upgrade',
  };
}

// ── Таймеры прокачки: длительность растёт с уровнем, ускоряется алмазами ──
function buildingUpgradeDuration(level) { return 30 * level; }               // секунды
function castleUpgradeDuration(castleLevel) { return 600 * castleLevel; }    // секунды
function researchUpgradeDuration(tier) { return 300 * (tier + 1); }          // секунды

// ── Лимит боёв на Арене: 12 максимум, +1 каждые 5 минут ──
const ARENA_ENERGY_MAX = 12;
const ARENA_ENERGY_REGEN_MS = 5 * 60 * 1000;
function getArenaEnergy(user) {
  if (user.arenaEnergy === undefined) { user.arenaEnergy = ARENA_ENERGY_MAX; user.arenaEnergyUpdatedAt = Date.now(); }
  if (user.arenaEnergy >= ARENA_ENERGY_MAX) return ARENA_ENERGY_MAX;
  const elapsed = Date.now() - (user.arenaEnergyUpdatedAt || Date.now());
  const regen = Math.floor(elapsed / ARENA_ENERGY_REGEN_MS);
  if (regen > 0) {
    user.arenaEnergy = Math.min(ARENA_ENERGY_MAX, user.arenaEnergy + regen);
    user.arenaEnergyUpdatedAt += regen * ARENA_ENERGY_REGEN_MS;
  }
  return user.arenaEnergy;
}
function msUntilNextArenaEnergy(user) {
  if (getArenaEnergy(user) >= ARENA_ENERGY_MAX) return 0;
  return ARENA_ENERGY_REGEN_MS - (Date.now() - user.arenaEnergyUpdatedAt);
}

// Если таймер истёк — применяем результат и освобождаем очередь. Вызывается перед любой проверкой "занято ли".
function autoClaimConstruction(user) {
  let claimed = null;
  for (const key of ['constructionQueue', 'constructionQueue2']) {
    const q = user[key];
    if (!q || Date.now() < q.finishAt) continue;
    if (q.type === 'building') user.buildings[q.key].level = q.targetLevel;
    else if (q.type === 'castle') user.castleLevel = q.targetLevel;
    user[key] = null;
    claimed = q;
  }
  return claimed;
}
function autoClaimResearch(user) {
  const q = user.researchQueue;
  if (!q || Date.now() < q.finishAt) return null;
  user.research = user.research || {};
  user.research[q.nodeId] = q.targetTier;
  user.researchQueue = null;
  return q;
}

const heroesConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'shared', 'heroes-config.json'), 'utf8'),
);
const {
  migrateUserHeroData,
  reconcileHeroRoster,
  STARTER_HERO_IDS,
} = require('./hero-migration');

// Design class → combat role. The stat-only inferRole misreads STR-heavy tanks
// (Dragonblood Warden, Blood Titan, Abyssal Leviathan) as assassins, so the class
// field is authoritative for the clear-cut roles; attacker/universal stay
// stat-inferred (flexible DPS). Fixes tanks not being recognised as the front line.
// Explicit per-hero combatRole (heroes-config.json) wins over the class mapping —
// it pins attacker → cavalry/assassin (never tank), stat-tank supports → support
// and Bruiser → tank; универсал without combatRole stays stat-inferred by design.
const CLASS_COMBAT_ROLE = { танк: 'tank', маг: 'mage', лучник: 'archer', ассасин: 'assassin', конница: 'cavalry' };

const HERO_TEMPLATES = heroesConfig.heroes.map((h) => ({
  id: h.heroId,
  name: h.name,
  maxStars: h.maxStars,
  tier: h.tier,
  rarity: h.rarity || 'common',
  role: h.combatRole || CLASS_COMBAT_ROLE[h.class] || undefined,
  element: h.backendElement,
  base: h.base,
  portrait: h.portrait,
  battleSide: h.battleSide,
  combatProfile: h.combatProfile || null,
  skills: h.skills.map((s) => ({
    slot: s.slot,
    icon: s.icon,
    name: s.name,
    unlockLevel: s.unlockLevel,
    desc: s.desc,
    damagePct: s.damagePct ?? 0,
    healPct: s.healPct ?? 0,
    durationTurns: s.durationTurns ?? 0,
    cooldown: s.cooldown ?? 0,
    ...(s.behavior ? { behavior: s.behavior } : {}),
  })),
  mythicTrait: h.mythicTrait || null,
}));

const HERO_TIER_BY_ID = Object.fromEntries(
  HERO_TEMPLATES.map((t) => [t.id, t.tier || 2]),
);
const HERO_ROLE_BY_ID = Object.fromEntries(
  HERO_TEMPLATES.filter((t) => t.role).map((t) => [t.id, t.role]),
);
const HERO_COMBAT_BY_ID = Object.fromEntries(
  HERO_TEMPLATES.filter((t) => t.combatProfile).map((t) => [t.id, t.combatProfile]),
);
const HERO_MYTHIC_TRAIT_BY_ID = Object.fromEntries(
  HERO_TEMPLATES.filter((t) => t.mythicTrait).map((t) => [t.id, t.mythicTrait]),
);
const HERO_SKILLS_BY_ID = Object.fromEntries(
  HERO_TEMPLATES.map((t) => [t.id, t.skills || []]),
);

function syncHeroSkillCombatStats(hero) {
  if (!hero?.skills?.length) return hero?.skills || [];
  const catalogSkills = HERO_SKILLS_BY_ID[hero.templateId] || [];
  const bySlot = Object.fromEntries(catalogSkills.map((s) => [s.slot, s]));
  return hero.skills.map((s) => {
    const cat = bySlot[s.slot];
    if (!cat) return s;
    return {
      ...s,
      desc: s.desc || cat.desc,
      damagePct: cat.damagePct ?? s.damagePct ?? 0,
      healPct: cat.healPct ?? s.healPct ?? 0,
      durationTurns: cat.durationTurns ?? s.durationTurns ?? 0,
      cooldown: cat.cooldown ?? s.cooldown ?? 0,
      icon: s.icon || cat.icon,
      name: s.name || cat.name,
      unlockLevel: s.unlockLevel ?? cat.unlockLevel,
      behavior: cat.behavior || s.behavior,
    };
  });
}

const HERO_PORTRAIT_BY_ID = Object.fromEntries(HERO_TEMPLATES.map((t) => [t.id, t.portrait || `/images/heroes/${t.id}.png`]));
const getHeroTemplateById = (id) => HERO_TEMPLATES.find((t) => t.id === id) || null;
const starterHeroDeps = () => ({
  addHeroToUser,
  getTemplateById: getHeroTemplateById,
  starterTemplateIds: STARTER_HERO_IDS,
});

// ── Враги этажей/карты: герои каталога, редкость растёт со сложностью ──
function pveDifficulty(user, ctx = {}) {
  if (ctx.worldIdx != null && ctx.stageIdx != null) return ctx.worldIdx * 10 + ctx.stageIdx + 1;
  if (ctx.floor != null) return ctx.floor;
  if (ctx.waveNum != null) return 3 + ctx.waveNum * 2;
  return Math.max(0, user.pveTier ?? user.wins ?? 0);
}

function enemyCountForDifficulty(d, ctx = {}) {
  if (ctx.forceCount != null) return ctx.forceCount;
  // Всегда 3 врага, начиная с 1 этажа (в т.ч. боссовые этажи собираются из 3 юнитов).
  return 3;
}

/** Веса редкости врагов по сложности (этаж / карта). Mythic не в пуле. */
function enemyRarityWeights(d) {
  if (d < 8) return { common: 70, uncommon: 30 };
  if (d < 15) return { common: 35, uncommon: 45, rare: 20 };
  if (d < 25) return { uncommon: 25, rare: 45, epic: 30 };
  if (d < 40) return { rare: 20, epic: 50, legendary: 30 };
  return { rare: 10, epic: 40, legendary: 50 };
}

function pickWeightedRarity(weights, seed) {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  if (!entries.length) return 'common';
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let roll = Math.abs(seed * 1103515245 + 12345) % total;
  for (const [rarity, w] of entries) {
    if (roll < w) return rarity;
    roll -= w;
  }
  return entries[entries.length - 1][0];
}

function buildEnemyHeroTeam(user, ctx = {}) {
  const difficulty = ctx.difficulty ?? pveDifficulty(user, ctx);
  const count = enemyCountForDifficulty(difficulty, ctx);
  const used = new Set();
  const monsterIds = [];
  const pool = pveEnemyPool(ctx.enemyArt);

  // Форс-моб в центр (напр. босс-капитан Карты на 10-м этаже).
  if (ctx.forceMonsterId && MONSTER_BASE_STATS[ctx.forceMonsterId]) {
    monsterIds.push(ctx.forceMonsterId);
    used.add(ctx.forceMonsterId);
  }

  for (let i = monsterIds.length; i < count; i++) {
    const seed = difficulty * 17 + i * 31 + (Number(ctx.floor) || 0) * 7 + (Number(ctx.worldIdx) || 0) * 13;
    const candidates = pool.filter((id) => !used.has(id));
    if (!candidates.length) break;
      // если редкость выбрана, но все уже заняты — берём любую доступную из пула
    const id = candidates[Math.abs(seed) % candidates.length];
    monsterIds.push(id);
    used.add(id);
  }

  const level = Math.max(1, Math.floor(2 + difficulty * 0.55));
  const powerMult = 1 + difficulty * 0.042;
  const bossMult = ctx.isBoss ? 1.4 : 1;
  const waveMult = ctx.waveScale || 1;

  return monsterIds.map((monsterId, i) => {
    const lvl = level + i;
    const statMult = (1 + (lvl - 1) * 0.055) * powerMult * bossMult * waveMult;
    const dmgMult = 1 + difficulty * 0.02;
    const base = MONSTER_BASE_STATS[monsterId];
    const stats = {
      str: Math.round(base.str * statMult * dmgMult),
      int: Math.round(base.int * statMult * dmgMult),
      sta: Math.round(base.sta * statMult),
      agi: Math.round(base.agi * statMult),
      acc: Math.round(base.acc * statMult),
    };
    const skillLvl = Math.min(40, Math.max(1, Math.floor(lvl / 2)));
    const monsterSkills = pveMonsterSkills(monsterId);
    const typeMods = getMonsterTypeMods(monsterId);
    const maxHp = Math.round((stats.sta * 40 + 600) * waveMult * (typeMods?.hpMult || 1));
    return {
      templateId: monsterId,
      monsterId,
      unitType: 'monster',
      name: pveMonsterDisplayName(monsterId),
      element: base.element,
      rarity: base.rarity,
      level: lvl,
      stats: {
        ...stats,
        agi: Math.round(stats.agi * (typeMods?.agiMult || 1)),
      },
      maxHp,
      damageMult: (typeMods?.damageMult || 1),
      critChanceBonus: typeMods?.critBonus || 0,
      statBonuses: typeMods?.defPct ? { defensePct: typeMods.defPct } : {},
      role: base.role || inferRole(stats),
      isBoss: !!ctx.isBoss,
      image: pveMonsterBattleImageById(monsterId),
      skills: monsterSkills.map(s => ({
        ...s,
        level: s.unlockLevel <= skillLvl ? skillLvl : 0,
      })),
    };
  });
}

/** Допустимые редкости вражеских героев Башни по этажу (до легендарных, без мификов). */
function towerHeroRarities(floor) {
  const f = Number(floor) || 1;
  if (f < 5) return ['common'];
  if (f < 10) return ['common', 'uncommon'];
  if (f < 15) return ['uncommon', 'rare'];
  if (f < 22) return ['rare', 'epic'];
  if (f < 30) return ['epic'];
  return ['epic', 'legendary'];
}

/** Команда вражеских ГЕРОЕВ для Башни (вместо монстров) — редкость растёт с этажом. */
function buildTowerHeroTeam(user, ctx = {}) {
  const difficulty = ctx.difficulty ?? pveDifficulty(user, ctx);
  const count = ctx.forceCount ?? enemyCountForDifficulty(difficulty, ctx);
  const floor = Number(ctx.floor) || 1;
  const rarities = towerHeroRarities(floor);
  const bossRarity = rarities[rarities.length - 1];
  let pool = HERO_TEMPLATES.filter((t) => t.rarity !== 'mythic' && rarities.includes(t.rarity));
  if (!pool.length) pool = HERO_TEMPLATES.filter((t) => t.rarity !== 'mythic');

  const level = Math.max(1, Math.floor(2 + difficulty * 0.55));
  const powerMult = 1 + difficulty * 0.042;
  const bossMult = ctx.isBoss ? 1.4 : 1;

  const used = new Set();
  const chosen = [];
  for (let i = 0; i < count; i += 1) {
    let candidatePool = pool;
    if (i === 0 && ctx.isBoss) {
      const bossPool = HERO_TEMPLATES.filter((t) => t.rarity === bossRarity && !used.has(t.id));
      if (bossPool.length) candidatePool = bossPool;
    }
    const src = candidatePool.filter((t) => !used.has(t.id));
    const finalSrc = src.length ? src : pool.filter((t) => !used.has(t.id));
    if (!finalSrc.length) break;
    const seed = Math.abs(difficulty * 17 + i * 31 + floor * 7);
    const tpl = finalSrc[seed % finalSrc.length];
    chosen.push(tpl);
    used.add(tpl.id);
  }

  return chosen.map((tpl, i) => {
    const lvl = level + i;
    const statMult = (1 + (lvl - 1) * 0.055) * powerMult * bossMult;
    const dmgMult = 1 + difficulty * 0.02;
    const b = tpl.base || { str: 10, int: 6, sta: 12, agi: 9, acc: 10 };
    const stats = {
      str: Math.round(b.str * statMult * dmgMult),
      int: Math.round(b.int * statMult * dmgMult),
      sta: Math.round(b.sta * statMult),
      agi: Math.round(b.agi * statMult),
      acc: Math.round(b.acc * statMult),
    };
    const skillLvl = Math.min(40, Math.max(1, Math.floor(lvl / 2)));
    return {
      templateId: tpl.id,
      unitType: 'hero',
      name: tpl.name,
      element: tpl.element || 'neutral',
      rarity: tpl.rarity,
      level: lvl,
      stats,
      maxHp: Math.round(stats.sta * 40 + 600),
      role: inferRole(stats),
      isBoss: !!ctx.isBoss && i === 0,
      image: tpl.battleSide || tpl.portrait || `/images/heroes/battle-stance/${tpl.id}.webp`,
      skills: (tpl.skills || []).map((s) => ({ ...s, level: s.unlockLevel <= skillLvl ? skillLvl : 0 })),
    };
  });
}

// Фон арены подземелья меняется каждые 10 этажей — цикл по локациям, включая
// осадные локации альянса. Полоса = floor 1–10, 11–20, … ; после конца цикл.
// Осадные локации альянса чередуются с базовыми — игрок видит все 6 осадных фонов
// на арене уже с ранних этажей, а не только после 40-го.
const DUNGEON_BG_ROTATION = [
  'forest',            // 1–10
  'siege-frost',       // 11–20
  'desert',            // 21–30
  'siege-grove',       // 31–40
  'winter',            // 41–50
  'siege-harbor',      // 51–60
  'ruins',             // 61–70
  'siege-ash',         // 71–80
  'siege-crossroads',  // 81–90
  'siege-throne',      // 91–100
];

function battleBackgroundTheme(ctx = {}) {
  if (ctx.isPvp) return 'pvp-castle';
  if (ctx.worldIdx === 0) return 'forest';
  if (ctx.worldIdx === 1) return 'desert';
  if (ctx.worldIdx === 2) return 'winter';
  const floor = Number(ctx.floor ?? ctx.difficulty);
  if (Number.isFinite(floor) && floor > 0) {
    const band = Math.floor((floor - 1) / 10) % DUNGEON_BG_ROTATION.length;
    return DUNGEON_BG_ROTATION[band];
  }
  return 'blood-arena';
}

function enemyPreviewFromTeam(team) {
  return team.map(e => ({
    name: e.name,
    templateId: e.templateId,
    monsterId: e.monsterId || null,
    unitType: e.unitType || (e.monsterId ? 'monster' : null),
    rarity: e.rarity || null,
    level: e.level,
    image: e.image || null,
    isBoss: !!e.isBoss,
    featured: !!e.featured,
  }));
}

/** Ранг редкости для выбора «главного» врага (кто встаёт в центр и на картинку). */
const ENEMY_RARITY_RANK = { common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 5, mythic: 6 };

/**
 * Ставит «главного» врага (босс → иначе самый редкий/сильный) в центральный слот
 * строя и помечает его featured:true. Остальные враги расходятся по бокам.
 * renderTeamSlots на фронте кладёт враг[i] в слот i, где слот 1 из 3 — центр.
 */
function centerFeaturedEnemy(team) {
  if (!Array.isArray(team) || !team.length) return team;
  const score = (e) => (ENEMY_RARITY_RANK[e.rarity] || 0) * 1e9
    + (e.level || 0) * 1e5 + (e.maxHp || 0);
  let best = team[0];
  for (const e of team) {
    const better = (!!e.isBoss && !best.isBoss)
      || (!!e.isBoss === !!best.isBoss && score(e) > score(best));
    if (better) best = e;
  }
  const others = team.filter((e) => e !== best);
  const mid = Math.floor(team.length / 2);
  const ordered = [];
  let oi = 0;
  for (let i = 0; i < team.length; i++) {
    ordered.push(i === mid ? best : others[oi++]);
  }
  ordered.forEach((e) => { e.featured = (e === best); });
  return ordered;
}

function buildPveEnemies(user, ctx, teamAvgLevel) {
  const enemyArt = resolvePveEnemyArt(ctx);
  const difficulty = ctx.difficulty ?? pveDifficulty(user, ctx);

  // Боссовый этаж: 1 босс (в центре) + 2 обычных миньона по бокам.
  if (ctx.isBoss) {
    let boss;
    let minions;
    if (enemyArt === 'heroes') {
      boss = buildTowerHeroTeam(user, { ...ctx, difficulty, forceCount: 1 });
      minions = buildTowerHeroTeam(user, { ...ctx, difficulty, isBoss: false, forceCount: 2 });
    } else {
      boss = (enemyArt === 'monsters' && ctx.type === 'pve' && ctx.floor != null)
        ? buildSuperMonsterTeam(ctx.floor, teamAvgLevel)
        : buildEnemyHeroTeam(user, {
          ...ctx, difficulty, enemyArt, forceCount: 1,
          forceMonsterId: enemyArt === 'undead' ? MAP_UNDEAD_BOSS : undefined,
        });
      minions = buildEnemyHeroTeam(user, { ...ctx, difficulty, enemyArt, isBoss: false, forceCount: 2 });
    }
    return centerFeaturedEnemy([...boss, ...minions]);
  }

  if (enemyArt === 'heroes') {
    return centerFeaturedEnemy(buildTowerHeroTeam(user, { ...ctx, difficulty }));
  }
  return centerFeaturedEnemy(buildEnemyHeroTeam(user, { ...ctx, difficulty, enemyArt }));
}

const TIER_POOLS = { 6:[], 5:[], 4:[], 3:[], 2:[] };
const RARITY_POOLS = {};
HERO_TEMPLATES.forEach((h) => {
  TIER_POOLS[h.tier]?.push(h);
  const r = h.rarity || 'common';
  if (!RARITY_POOLS[r]) RARITY_POOLS[r] = [];
  RARITY_POOLS[r].push(h);
});
/** @deprecated alias — gacha pools are by catalog tier, not hero star count */
const STAR_POOLS = TIER_POOLS;

// Summon odds live in ./summon-odds — the single source shared by the roll, the
// /api/summon/odds endpoint and the tests. Per rarity, must sum to 100.
const { SUMMON_ODDS, RARITY_ORDER, SUMMON_PITY_MAX, rollRarity, summonOddsConfig } = require('./summon-odds');

/** @deprecated tier view kept only for pickFromTierPool fallbacks. */
const GACHA_RATES = [
  { tier: 6, chance: 0.4 },
  { tier: 5, chance: 2.6 },
  { tier: 4, chance: 15 },
  { tier: 3, chance: 27 },
  { tier: 2, chance: 55 },
];

function pickFromTierPool(tier) {
  let pool = TIER_POOLS[tier];
  if (!pool || !pool.length) {
    pool = TIER_POOLS[6]?.length ? TIER_POOLS[6]
      : TIER_POOLS[5]?.length ? TIER_POOLS[5]
        : TIER_POOLS[4]?.length ? TIER_POOLS[4]
          : TIER_POOLS[3]?.length ? TIER_POOLS[3] : TIER_POOLS[2];
  }
  if (!pool || !pool.length) return HERO_TEMPLATES[0];
  return pool[Math.floor(Math.random() * pool.length)];
}

function pickFromRarityPool(rarity) {
  const pool = RARITY_POOLS[rarity];
  if (pool?.length) return pool[Math.floor(Math.random() * pool.length)];
  // Legendary pity fallback: any tier-5 if rarity pool empty
  return pickFromTierPool(5);
}

function pickFromStarPool(stars) {
  return pickFromTierPool(stars);
}

function rollHero(forceMin4 = false, forceTier = null, forceRarity = null) {
  if (forceRarity) return pickFromRarityPool(forceRarity);
  if (forceTier) return pickFromTierPool(forceTier);
  let rarity = rollRarity();
  // forceMin4 floors the pull at rare (legacy bonus-summon guarantee).
  if (forceMin4 && RARITY_ORDER.indexOf(rarity) < RARITY_ORDER.indexOf('rare')) rarity = 'rare';
  return pickFromRarityPool(rarity);
}

const SUMMON_LOG_MAX = 50;

/** Keep the actual rarity of each pull — the summon history the client shows. */
function recordSummon(user, template) {
  if (!Array.isArray(user.summonLog)) user.summonLog = [];
  user.summonLog.unshift({
    rarity: template.rarity || 'common',
    templateId: template.id || template.templateId || null,
    at: Date.now(),
  });
  if (user.summonLog.length > SUMMON_LOG_MAX) user.summonLog.length = SUMMON_LOG_MAX;
}


const SKILL_NAMES  = ['Удар клинка','Боевой клич','Защитная стойка','Разрушительный шторм'];
// Слоты 1 и 2 открыты с самого начала (2 навыка сразу), 3-й и 4-й — по уровню.
const SKILL_UNLOCK = [1, 1, 5, 10];

/** Пересинхронизирует unlockLevel навыков героя с текущей лестницей (открывает 2-й навык у старых героев). */
function normalizeHeroSkills(hero) {
  if (!hero || !Array.isArray(hero.skills)) return;
  for (const s of hero.skills) {
    const idx = (s.slot || 1) - 1;
    if (idx >= 0 && idx < SKILL_UNLOCK.length) s.unlockLevel = SKILL_UNLOCK[idx];
  }
}

// ============================================================
//  ХРАНИЛИЩЕ  (объект в памяти + автосохранение)
//  Локально — game-data.json; на Vercel — Upstash Redis / Vercel KV.
// ============================================================

const users = {};
let guildsRef = null; // заполнится ниже, после объявления guilds

registerHealthRoutes(app, { users, guildsRef, IS_VERCEL });
registerPreregisterRoutes(app);
let pendingSave = null;
let gameSecurity = createGameSecurityState();
/** @type {ReturnType<typeof registerAntiCheat> | null} */
let ac = null;

function migratePlayerProfile(u) {
  if (!u || typeof u !== 'object') return;
  ensureSecurityProfile(u);
  ensureSolanaUser(u);
  if (u.castleLevel === undefined) u.castleLevel = 1;
  if (!u.buildings || typeof u.buildings !== 'object') u.buildings = newBuildings();
  for (const key of Object.keys(BUILDINGS_META)) {
    if (!u.buildings[key] || typeof u.buildings[key] !== 'object') u.buildings[key] = { level: 1 };
  }
  if (!u.research) u.research = {};
  if (!u.territory) u.territory = {};
  if (!u.territorySlots) u.territorySlots = { gold: 2, wood: 2, stone: 2, iron: 2 };
  if (!u.heroShards) u.heroShards = {};
  if (u.lifetimeCrystalsPurchased === undefined) u.lifetimeCrystalsPurchased = 0;
  if (u.purchasedCrystalsBalance === undefined) {
    u.purchasedCrystalsBalance = Math.min(
      Math.max(0, Math.floor(u.resources?.crystals || 0)),
      Math.max(0, Math.floor(u.lifetimeCrystalsPurchased || 0)),
    );
  }
  if (!u.ownedCosmetics) u.ownedCosmetics = [];
  if (u.founderBadge == null) u.founderBadge = false;
  if (!u.realShopPurchases) u.realShopPurchases = [];
  if (!u.battlePass) u.battlePass = {};
  if (u.towerFloor === undefined) u.towerFloor = 0;
  if (u.constructionQueue === undefined) u.constructionQueue = null;
  if (u.researchQueue === undefined) u.researchQueue = null;
  if (u.heroDust === undefined) u.heroDust = 0;
  if (!u.amulets) u.amulets = {};
  if (!u.mapProgress) u.mapProgress = defaultMapProgress();
  if (u.lastUpdate == null) u.lastUpdate = Date.now();
  if (u.updatedAt == null) u.updatedAt = u.lastUpdate;
  if (!u.createdAt) u.createdAt = u.lastUpdate;
  ensureMailbox(u);

  // 1.4.1: у старых профилей нет новых зданий карты (магазин, рынок) —
  // добавляем недостающие ключи, иначе улучшение падает на чтении уровня.
  if (!u.buildings) u.buildings = newBuildings();
  for (const key of Object.keys(BUILDINGS_META)) {
    if (!u.buildings[key]) u.buildings[key] = { level: 1 };
  }

  migrateUserBackpack(u);
  ensureUserMaterials(u);
  ensureCraftBuffs(u);
  if (u.arenaEnergy === undefined) { u.arenaEnergy = 12; u.arenaEnergyUpdatedAt = Date.now(); }
  ensureEconomyExtras(u);
  if (u.territorySlots.iron == null) u.territorySlots.iron = 2;
  normalizeUserResources(u);
  if (u.summonPity === undefined) u.summonPity = 0;
  if (u.lordLevel === undefined) u.lordLevel = 1;
  if (u.lordXp === undefined) u.lordXp = 0;
  normalizeEquipment(u);

  const validIds = new Set(HERO_TEMPLATES.map(t => t.id));
  const heroNameById = Object.fromEntries(HERO_TEMPLATES.map((t) => [t.id, t.name]));
  const templatesById = Object.fromEntries(HERO_TEMPLATES.map((t) => [t.id, t]));
  const migrationCtx = { validIds, heroNameById, portraitById: HERO_PORTRAIT_BY_ID, templatesById };
  if (migrateUserHeroData(u, migrationCtx)) {
    console.log(`🔄 Игрок ${u.id}: миграция героев на каталог v${require('./hero-migration').HERO_MIGRATION_VERSION}`);
  }
  reconcileHeroRoster(u, migrationCtx);

  (u.heroes || []).forEach((h) => {
    if (!h) return;
    h.skills = syncHeroSkillCombatStats(h);
    ensureHeroStatLevels(h);
  });

  const seen = {};
  const cleaned = [];
  (u.heroes || []).forEach(h => {
    if (!h?.templateId) return;
    if (!seen[h.templateId]) {
      seen[h.templateId] = h;
      cleaned.push(h);
      return;
    }
    const kept = seen[h.templateId];
    if (h.stars > kept.stars || (h.stars === kept.stars && h.level > kept.level)) {
      const idx = cleaned.indexOf(kept);
      cleaned[idx] = h;
      seen[h.templateId] = h;
    }
    backpackAddItem(u, 'card', h.templateId, 1);
  });
  if (cleaned.length !== (u.heroes || []).length) {
    console.log(`🧹 Игрок ${u.id}: дубликаты → рюкзак (${(u.heroes || []).length - cleaned.length} карт)`);
    u.heroes = cleaned;
  }
  (u.heroes || []).forEach((h) => { ensureHeroStatLevels(h); normalizeHeroSkills(h); });
  if ((u.heroes?.length || 0) > (u._heroesPeakCount || 0)) {
    u._heroesPeakCount = u.heroes.length;
  }
  ensureCatalogSync(u);
  ensureStarterHeroes(u, starterHeroDeps());
  ensureAccountExpertise(u);
  ensureUserGameSeason(u);
}

function applyPersistedState(parsed) {
  if (!parsed) return;
  if (parsed.users) Object.assign(users, parsed.users);
  if (parsed.guilds && guildsRef) {
    if (parsed.guilds._allianceWorld) {
      alliance.loadAllianceWorld(parsed.guilds._allianceWorld);
      delete parsed.guilds._allianceWorld;
    }
    Object.assign(guildsRef, parsed.guilds);
    Object.values(guildsRef).forEach((g) => {
      if (g && g.id) alliance.ensureAllianceGuild(g);
    });
  }
  if (parsed.gameSecurity) {
    Object.assign(gameSecurity, createGameSecurityState(), parsed.gameSecurity);
  }
  Object.values(users).forEach((u) => migratePlayerProfile(u));
  // Сразу сохраняем миграции (catalogSyncVersion, snapshots) — иначе при краше до autosave всё сбросится
  if (Object.keys(users).length > 0 && !storage.IS_VERCEL) {
    saveDataToDisk();
  }
}

async function loadDataFromDisk() {
  try {
    const parsed = await storage.loadAllUsersForStartup();
    applyPersistedState(parsed);
    console.log(`💾  Прогресс загружен (${storage.getStorageMode()}): ${Object.keys(users).length} игрок(ов)`);
  } catch (e) {
    console.error('⚠️  Не удалось загрузить сохранение:', e.message);
  }
}

let loadPromise = null;
function ensureDataLoaded() {
  if (!loadPromise) loadPromise = loadDataFromDisk();
  return loadPromise;
}

function saveDataToDisk(...explicitUserIds) {
  const ids = explicitUserIds.filter(Boolean);
  const requestUserId = getRequestUserId();
  let usersPayload;
  if (ids.length > 0) {
    usersPayload = Object.fromEntries(
      [...new Set(ids)].filter((id) => users[id]).map((id) => [id, users[id]]),
    );
  } else if (requestUserId && users[requestUserId]) {
    usersPayload = { [requestUserId]: users[requestUserId] };
  } else {
    usersPayload = users;
  }

  const guildsPayload = guildsRef
    ? { ...(guildsRef || {}), _allianceWorld: alliance.exportAllianceWorld() }
    : undefined;
  const current = storage.saveGameData({
    users: usersPayload,
    guilds: guildsPayload,
    gameSecurity,
  })
    .catch(async (e) => {
      console.error('⚠️  Не удалось сохранить прогресс:', e.message);
      if (e.code === 'STORAGE_CONFLICT' && e.userId && storage.useKv) {
        const fresh = await storage.loadUser(e.userId);
        if (fresh) {
          users[e.userId] = fresh;
          migratePlayerProfile(users[e.userId]);
        }
      }
      throw e;
    })
    .finally(() => {
      if (pendingSave === current) pendingSave = null;
    });
  pendingSave = current;
  enqueueSave(current);
  return current;
}

async function flushPendingSave() {
  if (pendingSave) await pendingSave;
}

/** Повторная загрузка из KV/файла, если игрок не в памяти. */
async function findUser(userId, { fresh = false } = {}) {
  if (!userId) return null;
  if (users[userId] && !(fresh && storage.useKv)) return users[userId];

  if (storage.useKv) {
    try {
      const fresh = await storage.loadUser(userId);
      if (fresh) {
        users[userId] = fresh;
        migratePlayerProfile(users[userId]);
        return users[userId];
      }
    } catch (e) {
      console.error('⚠️  findUser KV reload:', e.message);
      const err = new Error('STORAGE_LOAD_FAILED');
      err.cause = e;
      throw err;
    }
    return null;
  }

  try {
    await ensureDataLoaded();
    if (users[userId]) return users[userId];
    const parsed = await storage.loadGameData();
    const fresh = parsed?.users?.[userId];
    if (fresh) {
      users[userId] = fresh;
      migratePlayerProfile(users[userId]);
      return users[userId];
    }
  } catch (e) {
    console.error('⚠️  findUser file reload:', e.message);
    const err = new Error('STORAGE_LOAD_FAILED');
    err.cause = e;
    throw err;
  }
  return null;
}

/** Найти игрока в памяти/KV или создать guest (и авторизованного через сессию). */
async function getOrCreateUser(userId, profile = {}) {
  if (!userId) return null;
  let gameUser;
  try {
    gameUser = await findUser(userId);
  } catch (e) {
    if (e.message === 'STORAGE_LOAD_FAILED') throw e;
    throw e;
  }
  if (gameUser) return gameUser;
  if (isGuestUserId(userId)) {
    gameUser = ensureUser(userId, profile);
    ensureStarterHeroes(gameUser, starterHeroDeps());
    saveDataToDisk();
    return gameUser;
  }
  return null;
}

/** После auth: подгрузить игрока из KV в память (критично для Vercel cold start). */
async function preloadUserMiddleware(req, res, next) {
  const path = req.path || req.url?.split('?')[0] || '';
  if (!path.startsWith('/api/')) return next();
  if (path === '/api/health' || path === '/health') return next();
  if (path === '/api/auth/register' || path === '/api/auth/login') return next();
  if (path.startsWith('/api/solana/config') || path.startsWith('/api/solana/health')) return next();
  if (path === '/api/mainnet/readiness') return next();
  if (path === '/api/equipment/catalog') return next();
  if (path.startsWith('/api/admin/')) return next();
  if (path.startsWith('/api/debug/') || path.startsWith('/api/dev/')) return next();

  const uid = req.authenticatedUserId
    || req.body?.userId
    || extractGuestIdFromPath(path)
    || req.params?.userId
    || req.query?.userId;
  if (!uid) return next();

  try {
    const mutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    // Battle previews write their short-lived session directly to KV. They do
    // not change player progress, so a profile lock here only makes repeated
    // preview requests collide with each other.
    const isBattlePreview = path === '/api/battle/pve-preview'
      || path === '/api/battle/waves-preview'
      || path.startsWith('/api/battle/pvp-preview');
    if (mutating && storage.useKv && !isBattlePreview) {
      const lockToken = require('crypto').randomUUID();
      const lock = await storage.acquireUserLock(uid, lockToken);
      if (!lock.ok) {
        return res.status(409).json({
          error: 'The previous action is still saving. Please retry in a moment.',
          code: 'USER_BUSY',
        });
      }
      enqueueSaveFinalizer(() => storage.releaseUserLock(uid, lockToken));
    }

    if (path === '/api/init') {
      setRequestUserId(uid);
      return next();
    }
    let gameUser = await findUser(uid, { fresh: mutating });
    // A session-authed request whose account is missing (deleted/wiped) or whose
    // token predates a logout / password change must be rejected — NEVER resurrect
    // a deleted account as an empty profile, never silently swap accounts.
    const reject = sessionRejection(req.authSource, req.sessionVer, gameUser);
    if (reject === 'ACCOUNT_NOT_FOUND') {
      return res.status(401).json({ error: 'Аккаунт не найден. Войдите снова.', code: 'ACCOUNT_NOT_FOUND' });
    }
    if (reject === 'SESSION_REVOKED') {
      return res.status(401).json({ error: 'Сессия недействительна. Войдите снова.', code: 'SESSION_REVOKED' });
    }
    if (!gameUser && (req.authenticatedUserId || isGuestUserId(uid))) {
      gameUser = ensureUser(uid, {});
      ensureStarterHeroes(gameUser, starterHeroDeps());
      saveDataToDisk();
    }
    if (gameUser) {
      setRequestUserId(gameUser.id);
      const seasonResult = ensureUserGameSeason(gameUser);
      if (seasonResult.reset) saveDataToDisk(gameUser.id);
      ensureActiveHero(gameUser);
      ensureBattleTeam(gameUser);
    }
    if (!gameUser) {
      return res.status(404).json({
        error: 'not found',
        code: 'USER_NOT_INITIALIZED',
        userId: String(uid),
      });
    }
    req.gameUser = gameUser;
    return next();
  } catch (e) {
    if (e.message === 'STORAGE_LOAD_FAILED') {
      return res.status(503).json({
        error: 'Не удалось загрузить сохранение. Повторите через несколько секунд.',
        code: 'STORAGE_LOAD_FAILED',
      });
    }
    return next(e);
  }
}

const EXPEDITION_DURATION_MS = 4 * 60 * 60 * 1000;

function publicExpedition(user) {
  const exp = user?.expedition;
  if (!exp?.readyAt) {
    return { active: false, readyAt: null, ready: false };
  }
  const now = Date.now();
  return { active: true, readyAt: exp.readyAt, ready: now >= exp.readyAt };
}

function newBuildings() {
  const b = {};
  Object.keys(BUILDINGS_META).forEach(k => { b[k] = { level: 1 }; });
  return b;
}

// ============================================================
//  VIP-УРОВНИ — постоянный бонус за общую сумму приобретённых алмазов
//  (задел под реальный донат: как только подключится оплата,
//   каждая покупка алмазов будет увеличивать lifetimeCrystalsPurchased)
// ============================================================
// ============================================================
//  АМУЛЕТЫ — раздел экипировки (Кузница). Не дают статы, дают боевые
//  способности, которые растут по уровню (1-10) и открывают бонус на максимуме.
// ============================================================
const AMULETS = [
  {
    id: 'seal_piercing', name: 'Печать Пробития', icon: '🔺',
    slots: 2,
    unlockLordLevel: 14,
    maxLevel: 10,
    costRes: 'gold',
    effectPerLevel: 0.01, // +1% крита по защите отряда противника за уровень
    desc: (lvl) => `Во время боя даёт +${lvl*1}% крит. удара по отряду противника`,
    bonusAtMax: '🎁 Ур.10: +15% крит. удара по отряду противника вместо обычного бонуса',
  },
  {
    id: 'seal_thorns', name: 'Печать Шипов', icon: '🌵',
    slots: 2,
    unlockLordLevel: 10,
    maxLevel: 10,
    costRes: 'gold',
    effectPerLevel: 0.008, // +0.8% возврата урона атакующему за уровень
    desc: (lvl) => `Возвращает атакующему ${(lvl*0.8).toFixed(1)}% полученного урона`,
    bonusAtMax: '🎁 Ур.10: возврат урона срабатывает даже при уклонении',
  },
  {
    id: 'seal_vampire', name: 'Печать Вампира', icon: '🩸',
    slots: 1,
    unlockLordLevel: 6,
    maxLevel: 10,
    costRes: 'gold',
    effectPerLevel: 0.006, // +0.6% лайфстила от нанесённого урона за уровень
    desc: (lvl) => `Отряд лечится на ${(lvl*0.6).toFixed(1)}% от нанесённого урона`,
    bonusAtMax: '🎁 Ур.10: лечение срабатывает и от урона по площади',
  },
  {
    id: 'seal_endurance', name: 'Печать Стойкости', icon: '🛡️',
    slots: 1,
    unlockLordLevel: 4,
    maxLevel: 10,
    costRes: 'gold',
    effectPerLevel: 0.01, // -1% получаемого урона за уровень
    desc: (lvl) => `Снижает получаемый урон на ${lvl*1}%`,
    bonusAtMax: '🎁 Ур.10: первый смертельный удар в бою оставляет 1 HP (раз за бой)',
  },
];
const AMULET_MAX_SLOTS = 6; // общий пул мест под все надетые амулеты сразу

function getAmuletEffect(user, amuletId) {
  const lvl = (user.amulets && user.amulets[amuletId]) || 0;
  const amulet = AMULETS.find(a => a.id === amuletId);
  return amulet ? lvl * amulet.effectPerLevel : 0;
}
function usedAmuletSlots(user) {
  if (!user.amulets) return 0;
  return Object.entries(user.amulets).reduce((sum, [id, lvl]) => {
    if (lvl <= 0) return sum;
    const a = AMULETS.find(x => x.id === id);
    return sum + (a ? a.slots : 0);
  }, 0);
}

// Two live perks only. shopDiscount was removed — it discounted a gold→diamond
// purchase that does not exist (buy-crystals returns 403), so it advertised a
// dead privilege. bonusIncome multiplies building income (calcIncome +
// territory auto-collect); bonusCombat adds PvE hero damage only (zeroed in PvP
// by applyBuildingCombatBonus). Thresholds unchanged.
const VIP_LEVELS = [
  { level:0, need:0,     bonusIncome:0,    bonusCombat:0    },
  { level:1, need:2000,  bonusIncome:0.03, bonusCombat:0.02 },
  { level:2, need:5000,  bonusIncome:0.06, bonusCombat:0.04 },
  { level:3, need:12000, bonusIncome:0.10, bonusCombat:0.07 },
  { level:4, need:25000, bonusIncome:0.15, bonusCombat:0.10 },
  { level:5, need:50000, bonusIncome:0.20, bonusCombat:0.15 },
];
function getVipTier(user) {
  const spent = user.lifetimeCrystalsPurchased || 0;
  let tier = VIP_LEVELS[0];
  for (const t of VIP_LEVELS) { if (spent >= t.need) tier = t; }
  return tier;
}
function getVipProgress(user) {
  const spent = user.lifetimeCrystalsPurchased || 0;
  const tier = getVipTier(user);
  const nextTier = VIP_LEVELS.find(t => t.level === tier.level + 1);
  return { ...tier, spent, next: nextTier || null };
}

function calcIncome(buildings, user = null) {
  const researchBonus = user ? getResearchEffect(user, 'production') : 0;
  const metallurgyBonus = user ? getResearchEffect(user, 'metallurgy') : 0;
  const vipBonus = user ? getVipTier(user).bonusIncome : 0;
  const resourceBoost = user ? globalResourceBoostMultiplier(user) : 1;
  const talentGain = user ? accountResourceGainMultiplier(user.expertise) : 1;
  const investBonus = user ? castleInvestmentBonus(user) : 0;
  const bonus = (1 + researchBonus + vipBonus + investBonus) * resourceBoost * talentGain;
  const production = resourceProductionIncome(buildings);
  const treasuryGoldBonus = 1 + Math.max(0, (buildings.sokrovischnitsa?.level || 1) - 1) * 0.03;
  return {
    gold:     production.gold * bonus * treasuryGoldBonus,
    wood:     production.wood * bonus,
    stone:    production.stone * bonus,
    iron:     production.iron * bonus * (1 + metallurgyBonus),
    // Пассивной добычи алмазов нет — ключ оставлен нулём для формы объекта дохода.
    crystals: 0,
  };
}

// Капы ресурсов — геометрические (×2.2 за уровень «своего» здания).
// Инвариант: кап уровня L всегда покрывает апгрейд L→L+1 этого здания
// (цена растёт ×2 за уровень), поэтому прогрессия не имеет тупиков складирования.
// 1 уровень сознательно совпадает со старыми линейными капами (150k/230k/180k/130k),
// чтобы стартовый баланс и пороги исследований не сдвинулись (нумерация тиров с
// нуля: тир 0 = 50k, тир 1 = 150k — золотой кап 150k покрывает именно тир 1).
const CAP_GROWTH = 2.2;
// Склады растут от УРОВНЯ ЗАМКА: прежние здания-хранилища (сокровищница)
// не попали на карту города, и потолок ресурсов застыл бы на первом уровне,
// заблокировав накопление под дорогие улучшения.
function goldCapFor(user) {
  const lvl = Math.max(1, user.castleLevel || 1);
  return Math.round(15000 * ECON_SCALE * Math.pow(CAP_GROWTH, lvl - 1) / 1000) * 1000;
}

function woodCapFor(user) {
  const lvl = Math.max(1, user.castleLevel || 1);
  return Math.round(23000 * ECON_SCALE * Math.pow(CAP_GROWTH, lvl - 1) / 1000) * 1000;
}

function stoneCapFor(user) {
  const lvl = Math.max(1, user.castleLevel || 1);
  return Math.round(18000 * ECON_SCALE * Math.pow(CAP_GROWTH, lvl - 1) / 1000) * 1000;
}

function ironCapFor(user) {
  // База 130k на 1 уровне: первый эпик-крафт (≈125k железа) физически
  // помещается в хранилище без обязательного апгрейда кузницы.
  const lvl = Math.max(1, user.castleLevel || 1);
  return Math.round(13000 * ECON_SCALE * Math.pow(CAP_GROWTH, lvl - 1) / 1000) * 1000;
}

const territoryHelpers = () => ({
  getVipTier,
  getResearchEffect,
  woodCapFor,
  stoneCapFor,
  ironCapFor,
  normalizeUserResources,
  normalizeResourceKey,
});

function applyPassiveIncome(user) {
  ensureUserGameSeason(user);
  normalizeUserResources(user);
  const now = Date.now();
  const rawSec = (now - user.lastUpdate) / 1000;
  if (!Number.isFinite(rawSec) || rawSec <= 0) return;
  // Оффлайн-кап: доход начисляется максимум за PASSIVE_OFFLINE_CAP_HOURS (12ч),
  // новичкам (< NEWCOMER_GRACE_DAYS дней) — за 24ч (1.4.5, newcomer grace).
  // Флаг passiveIncomeCapped уходит в publicState — клиент может показать,
  // что доход обрезан капом.
  const sec = capOfflineSeconds(user, rawSec);
  user.passiveIncomeCapped = rawSec > sec;
  const beforePassive = {
    gold: user.resources.gold || 0,
    wood: user.resources.wood || 0,
    stone: user.resources.stone || 0,
    iron: user.resources.iron || 0,
  };
  const income = calcIncome(user.buildings, user);
  // Пассивный доход начисляется только до капа. Баланс выше капа (награды,
  // сбор с территорий) НЕ срезается — честно заработанное больше не сгорает.
  const creditCapped = (key, delta, cap) => {
    const cur = user.resources[key] || 0;
    if (cur >= cap) return;
    user.resources[key] = Math.min(cap, cur + Math.max(0, delta));
  };
  creditCapped('gold', income.gold * sec, goldCapFor(user));
  creditCapped('iron', (income.iron || 0) * sec, ironCapFor(user));
  applyTerritoryAutoCollect(user, sec, territoryHelpers());
  // Дерево/камень — через сокровищницу: до капа на баланс, переполнение
  // пассивной добычи → 55% в очки сокровищницы (economy-features).
  tryAutoTreasuryOverflow(user, {
    wood: woodCapFor(user),
    stone: stoneCapFor(user),
  }, income, sec);
  recordEconomyDelta(user, {
    gold: Math.max(0, user.resources.gold - beforePassive.gold),
    wood: Math.max(0, user.resources.wood - beforePassive.wood),
    stone: Math.max(0, user.resources.stone - beforePassive.stone),
    iron: Math.max(0, user.resources.iron - beforePassive.iron),
  }, 'passive_income');
  if (user.guildId && guildsRef?.[user.guildId]) {
    alliance.tickFortIncome(alliance.ensureAllianceGuild(guildsRef[user.guildId]));
  }
  user.lastUpdate = now;
  user.updatedAt = now;
}

// Дневной учёт наградных алмазов (ensureCrystalEconomyDay, capRewardCrystals,
// capReferralCrystals) — в economy-limits.js. 1.4.2: единый кап 200💎/день,
// корзин по источникам больше нет.

function tierCombatMult(hero) {
  const tier = hero.tier ?? HERO_TIER_BY_ID[hero.templateId] ?? 2;
  return 1 + Math.max(0, tier - 2) * 0.06;
}

function baseStatsAtLevel(hero) {
  const mult = (1 + (hero.level-1)*0.06) * (1 + (hero.stars-1)*0.12) * tierCombatMult(hero);
  const b = hero.base;
  const exp = hero.expertise || { str:0, int:0, sta:0, agi:0, acc:0 };
  // Экспертиза — ФИКСИРОВАННАЯ прибавка (+EXPERTISE_FLAT_PER_POINT за очко), не проценты.
  const F = EXPERTISE_FLAT_PER_POINT;
  const base = {
    str:Math.round(b.str*mult) + (exp.str||0)*F, int:Math.round(b.int*mult) + (exp.int||0)*F,
    sta:Math.round(b.sta*mult) + (exp.sta||0)*F, agi:Math.round(b.agi*mult) + (exp.agi||0)*F,
    acc:Math.round(b.acc*mult) + (exp.acc||0)*F,
  };
  ensureHeroStatLevels(hero);
  return applyStatLevelsToStats(base, hero.statLevels);
}

function statsAtLevel(hero, user = null) {
  let stats = baseStatsAtLevel(hero);
  if (user) {
    ensureAccountExpertise(user);
    stats = applyAccountTalentsToStats(stats, user.expertise);
  }
  return stats;
}

const { getHeroBalanceMods } = require('./hero-balance');

const MYTHIC_TRAIT_KEY_BY_TEMPLATE = {
  chronarch_of_the_void: 'void_clock',
  first_blood_matriarch: 'first_vein',
  abyssal_crown_leviathan: 'abyssal_dominion',
};

function resolveMythicTraitKey(hero) {
  if (!hero) return null;
  const fromId = MYTHIC_TRAIT_KEY_BY_TEMPLATE[hero.templateId];
  if (fromId) return fromId;
  if (hero.mythicTrait || HERO_MYTHIC_TRAIT_BY_ID[hero.templateId]) {
    return 'generic_mythic';
  }
  return null;
}

function mythicTraitBattleBonus(hero) {
  const key = resolveMythicTraitKey(hero);
  if (!key) return { maxHpMult: 1, damageMult: 1 };
  // Small baseline; unique effects are applied in combat-engine via mythicTraitKey.
  if (key === 'generic_mythic') return { maxHpMult: 1.05, damageMult: 1.03 };
  return { maxHpMult: 1.04, damageMult: 1.04 };
}

function amuletCombatBonuses(user) {
  if (!user) {
    return { lifestealPct: 0, thornsPct: 0, cheatDeath: false };
  }
  const enduranceLvl = (user.amulets && user.amulets.seal_endurance) || 0;
  return {
    lifestealPct: getAmuletEffect(user, 'seal_vampire'),
    thornsPct: getAmuletEffect(user, 'seal_thorns'),
    cheatDeath: enduranceLvl >= 10,
  };
}

function heroToBattler(h, kazarmaLvl, user = null) {
  ensureHeroStatLevels(h);
  const levelExtras = battleExtrasFromStatLevels(h.statLevels);
  const talentExtras = user ? accountTalentBattleExtras(user.expertise) : { statBonuses: {}, critChanceBonus: 0, equipSpecials: {} };
  const extras = mergeBattleExtras(levelExtras, talentExtras);
  const amuletBonuses = amuletCombatBonuses(user);
  const stats = statsAtLevel(h, user);
  const traitBonus = mythicTraitBattleBonus(h);
  const mythicTraitKey = resolveMythicTraitKey(h);
  const balanceMods = getHeroBalanceMods(h.templateId);
  const enduranceDef = user ? getAmuletEffect(user, 'seal_endurance') : 0;
  const cosmetics = new Set(user?.ownedCosmetics || []);
  const cosmeticDamageMult = cosmetics.has('arena_crown') ? 1.03 : 1;
  const cosmeticDefensePct = cosmetics.has('founder_frame') ? 0.05 : 0;
  const maxHp = Math.round(heroMaxHp(h, kazarmaLvl, user) * traitBonus.maxHpMult * balanceMods.hpMult);
  const hp = resolveHeroCurrentHp(h, maxHp);
  return {
    ...h,
    // Authoritative combat role from the hero's design class (falls back to the
    // engine's stat inference for attacker/universal). Ensures STR-heavy tanks
    // are recognised as the front line.
    role: HERO_ROLE_BY_ID[h.templateId] || h.role || undefined,
    skills: syncHeroSkillCombatStats(h),
    stats,
    maxHp,
    hp,
    mythicTraitKey,
    mythicTrait: h.mythicTrait || HERO_MYTHIC_TRAIT_BY_ID[h.templateId] || null,
    statBonuses: {
      ...(extras.statBonuses || {}),
      defensePct: (extras.statBonuses?.defensePct || 0) + enduranceDef + cosmeticDefensePct,
    },
    critChanceBonus: extras.critChanceBonus,
    equipSpecials: {
      ...(h.equipSpecials || {}),
      ...extras.equipSpecials,
    },
    damageMult: traitBonus.damageMult * balanceMods.damageMult * cosmeticDamageMult,
    healMult: balanceMods.healMult,
    lifestealPct: amuletBonuses.lifestealPct,
    thornsPct: amuletBonuses.thornsPct,
    cheatDeath: amuletBonuses.cheatDeath,
  };
}

function sumEquipSpecials(base = {}, add = {}) {
  return {
    critDamage: (base.critDamage || 0) + (add.critDamage || 0),
    attackSpeed: (base.attackSpeed || 0) + (add.attackSpeed || 0),
    finalDamage: (base.finalDamage || 0) + (add.finalDamage || 0),
    damageAbsorb: (base.damageAbsorb || 0) + (add.damageAbsorb || 0),
    // lifesteal с legacy-роллов раньше выбрасывался здесь — боец его не видел
    lifesteal: (base.lifesteal || 0) + (add.lifesteal || 0),
  };
}

// Очков экспертизы — 1 за каждые 5 уровней героя (макс 10 на 50 уровне)
function expertisePointsEarned(level) { return Math.floor(level / 5); }
function expertisePointsSpent(expertise) {
  if (!expertise) return 0;
  return Object.values(expertise).reduce((s,v) => s+v, 0);
}

function heroMaxHp(hero, kazarmaLvl, user = null) {
  const s = statsAtLevel(hero, user);
  const base = Math.round((s.sta * 40 + 600) * (1 + kazarmaLvl * 0.05));
  return base + healthBonusFromLevels(hero.statLevels);
}

function resolveHeroCurrentHp(hero, maxHp, now = Date.now()) {
  const safeMaxHp = Math.max(1, Math.round(maxHp || 1));
  if (!Number.isFinite(hero.hp)) {
    hero.hp = safeMaxHp;
    hero.healAt = 0;
    return safeMaxHp;
  }
  let hp = Math.max(1, Math.min(safeMaxHp, Math.round(hero.hp)));
  const healAt = Number(hero.healAt || 0);
  if (healAt > 0 && now >= healAt) {
    hp = safeMaxHp;
    hero.healAt = 0;
  }
  hero.hp = hp;
  return hp;
}

function lordXpToNext(level) {
  return Math.max(100, (level || 1) * 100);
}

function publicLordState(user) {
  const level = user.lordLevel || 1;
  return { level, xp: user.lordXp || 0, xpToNext: lordXpToNext(level) };
}

function addLordXpServer(user, rawAmount) {
  const akademiyaLevel = user.buildings?.akademiya?.level || 1;
  const bonus = 1 + akademiyaLevel * 0.06;
  const amount = Math.round(Math.max(0, rawAmount) * bonus);
  let level = user.lordLevel || 1;
  let xp = (user.lordXp || 0) + amount;
  let xpToNext = lordXpToNext(level);
  while (xp >= xpToNext) {
    xp -= xpToNext;
    level += 1;
    xpToNext = lordXpToNext(level);
  }
  user.lordLevel = level;
  user.lordXp = xp;
  if (user.referralPending && referralMeetsQualification(user)) {
    qualifyReferral(user);
  }
  return publicLordState(user);
}

function ensureUser(userId, profile = {}, refBy = null) {
  if (users[userId]) return users[userId];
  const gameSeason = currentGameSeason();
  users[userId] = {
    id: userId,
    firstName: profile.first_name || 'Герой',
    resources: { gold:1200 * ECON_SCALE, wood:600 * ECON_SCALE, stone:450 * ECON_SCALE, crystals:80, iron:0, summonCards:0 },
    buildings: newBuildings(),
    heroes: [],
    createdAt: Date.now(),
    lastUpdate: Date.now(),
    updatedAt: Date.now(),
    firstLogin: true,
    guildId: null,
    // ── новая статистика ──
    wins: 0,
    losses: 0,
    referredBy: null,
    referralCount: 0,
    loginStreak: 0,
    lastLoginDay: null,      // строка 'YYYY-MM-DD'
    dailyClaimedToday: false,
    lastSpinAt: 0,
    claimedRankTiers: [],    // сундуки за ранг мощи — ОДНОРАЗОВЫЕ, ролловер сезона список не чистит
    // ── уровень замка (шлюз для остального) ──
    castleLevel: 1,
    // ── исследовательский институт: { nodeId: tier } ──
    research: {},
    // ── территория: { slotKey: { claimed, claimedAt } } ──
    territory: {},
    // ── сколько участков каждого ресурса открыто (расширение территории) ──
    territorySlots: { gold: 2, wood: 2, stone: 2, iron: 2 },
    // ── осколки героев для бесплатного открытия ──
    heroShards: {}, // { templateId: count }
    // ── VIP: сколько алмазов всего приобретено (задел под реальный донат) ──
    lifetimeCrystalsPurchased: 0,
    purchasedCrystalsBalance: 0,
    // ── Башня: максимальный пройденный этаж ──
    towerFloor: 0,
    pveTier: 0,
    // ── Таймеры прокачки: одна стройка (здания+замок) и одно исследование одновременно ──
    constructionQueue: null, // { type:'building'|'castle', key, targetLevel, finishAt }
    researchQueue: null,     // { nodeId, targetTier, finishAt }
    heroDust: 0,
    // ── Реликвии ──
    amulets: {}, // { amuletId: level }
    // ── Рюкзак: карты, снаряжение, сундуки, материалы (ключи "type:id") ──
    backpackItems: {},
    materials: defaultMaterialsMap(),
    backpackSlots: 40,
    // ── Лимит боёв на арене ──
    arenaEnergy: 12,
    arenaEnergyUpdatedAt: Date.now(),
    summonPity: 0,
    tutorialStep: 0,
    lordAvatarTemplateId: DEFAULT_LORD_AVATAR,
    expedition: null, // { readyAt } — поход героев (Маяк)
    solana: null, // wallet, token balance, claims — см. token-economy.js
    lordLevel: 1,
    lordXp: 0,
    arenaRating: 1000,
    seasonId: gameSeason.seasonId,
    gameSeasonId: gameSeason.seasonId,
    gameSeasonStartedAt: gameSeason.startAt,
    seasonPoints: 0,
    seasonRewardsClaimed: [],
    seasonPvpWins: 0,
    seasonPvpLosses: 0,
    mapProgress: defaultMapProgress(),
    bloodRubies: 0,
    expertise: defaultAccountExpertise(),
    mailbox: [],
    activityDays: [new Date().toISOString().slice(0, 10)],
  };
  ensureAccountExpertise(users[userId]);
  ensureSolanaUser(users[userId]);
  ensureSecurityProfile(users[userId]);
  normalizeUserResources(users[userId]);
  ensureUserMaterials(users[userId]);
  // Реферал только ЗАПОМИНАЕТСЯ. Награда рефереру начисляется в qualifyReferral()
  // когда новичок пройдёт барьер квалификации (уровень Лорда 6 + 5 побед в боях,
  // см. referralMeetsQualification в economy-limits.js) — защита от фарма
  // пустыми мультиаккаунтами через гостевой вход.
  if (refBy && users[refBy] && refBy !== userId) {
    users[userId].referredBy = refBy;
    users[userId].referralPending = true;
  }
  return users[userId];
}

/**
 * Начисляет рефереру награду, когда приглашённый игрок реально проходит барьер
 * квалификации (уровень Лорда 6 + 5 побед). Защита: дедуп по устройству
 * (нельзя фармить со своего девайса / повторно), дневной кап засчитанных
 * рефералов, и алмазы через отдельный реферальный потолок 150💎/день
 * (плюс общий дневной кап 200).
 */
function qualifyReferral(newUser) {
  if (!newUser?.referralPending) return;
  newUser.referralPending = false; // срабатывает один раз, независимо от исхода
  const referrer = users[newUser.referredBy];
  if (!referrer || referrer.id === newUser.id) return;

  const dev = String(newUser.guestDeviceId || '').trim();
  if (!Array.isArray(referrer.referralDevices)) referrer.referralDevices = [];
  if (dev) {
    if (dev === String(referrer.guestDeviceId || '').trim()) return; // сам себя со своего девайса
    if (referrer.referralDevices.includes(dev)) return;              // это устройство уже засчитано
  }

  const today = todayStr();
  if (referrer.referralRewardDay !== today) {
    referrer.referralRewardDay = today;
    referrer.referralRewardCount = 0;
  }
  if ((referrer.referralRewardCount || 0) >= REFERRAL_DAILY_QUALIFIED_CAP) return;

  if (dev) referrer.referralDevices.push(dev);
  referrer.referralRewardCount = (referrer.referralRewardCount || 0) + 1;
  referrer.referralCount = (referrer.referralCount || 0) + 1;
  referrer.resources.crystals += capReferralCrystals(referrer, REFERRAL_REWARD_CRYSTALS);
  referrer.resources.gold += REFERRAL_REWARD_GOLD * ECON_SCALE;
  checkReferralMilestones(referrer, (reward) => {
    if (reward.gold) referrer.resources.gold += reward.gold;
    if (reward.crystals) referrer.resources.crystals += reward.crystals;
    if (reward.summonCards) referrer.resources.summonCards = (referrer.resources.summonCards || 0) + reward.summonCards;
  });
}

// ── Дневной вход: строка сегодняшней даты по UTC ──
function todayStr() {
  return new Date().toISOString().slice(0, 10); // 'YYYY-MM-DD'
}

// Обновляет стрик входа при каждом /api/init. Не даёт награду сама — только считает дни.
function touchDailyLogin(user) {
  const today = todayStr();
  if (user.lastLoginDay === today) return; // уже заходил сегодня
  const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (user.lastLoginDay === y) {
    user.loginStreak = (user.loginStreak % 7) + 1; // продолжаем стрик, цикл 7 дней
  } else {
    user.loginStreak = 1; // пропустил день — начинаем заново
  }
  user.lastLoginDay = today;
  user.dailyClaimedToday = false;
}

// ============================================================
//  Anti-cheat middleware + Solana routes (до всех защищённых handlers)
// ============================================================
ac = registerAntiCheat(app, { gameSecurity, users, saveDataToDisk, publicState });
registerMaintenanceRoutes(app, { adminAuth });
registerAdminEconomyRoutes(app, { users, adminAuth });
registerAdminPlayerRoutes(app, { users, adminAuth, ac, saveDataToDisk, storage, getVipProgress, addHeroToUser, heroTemplates: HERO_TEMPLATES });
registerAdminMailRoutes(app, {
  users,
  adminAuth,
  adminSecret: ADMIN_KEY,
  saveDataToDisk,
  currentSeason: currentGameSeason,
});

// ── Admin: actually distribute beta leaderboard rank rewards ──
// Builds the chosen leaderboard from ALL players, resolves each top-100 entry's
// rank tier, and grants it (idempotent per season+leaderboard+tier: игрок в топе
// нескольких рейтингов получает приз за каждый). `dryRun` returns the plan
// without granting anything.
app.post('/api/admin/rewards/distribute', adminAuth, async (req, res) => {
  const body = req.body || {};
  const leaderboard = body.leaderboard;
  const dryRun = !!body.dryRun;

  if (!REWARDED_LEADERBOARDS.includes(leaderboard)) {
    return res.status(400).json({
      error: 'leaderboard должен быть одним из: ' + REWARDED_LEADERBOARDS.join(', '),
    });
  }

  // Full player pool: KV index накрываем свежими in-memory копиями (как в /api/leaderboard).
  let pool = users;
  try {
    const all = await storage.loadAllUsers();
    if (all) pool = { ...all, ...users };
  } catch (e) {
    console.error('⚠️  loadAllUsers reward distribute:', e.message);
  }

  let board;
  switch (leaderboard) {
    case 'power': board = buildPowerLeaderboard(pool, heroPower, 100); break;
    case 'floors': board = buildFloorLeaderboard(pool, 100); break;
    case 'wins': board = buildWinsLeaderboard(pool, 100); break;
    case 'pvp': board = buildPvpLeaderboard(pool, heroPower, 100); break;
    case 'prosperity': board = buildProsperityLeaderboard(pool, 100); break;
    default: board = [];
  }

  const seasonId = currentSeasonInfo().seasonId;
  const distributed = [];
  const touchedIds = [];

  for (const entry of board) {
    const tier = rewardTierForRank(entry.rank);
    if (!tier) continue;

    if (dryRun) {
      distributed.push({ rank: entry.rank, userId: entry.id, tierId: tier.id, granted: null });
      continue;
    }

    // Resolve the live user; register KV-only players into `users` so the grant persists.
    let user = users[entry.id];
    if (!user) {
      user = pool[entry.id];
      if (!user) continue;
      users[entry.id] = user;
    }

    const requestId = ac.makeRequestId();
    const result = grantTierRewards(
      user,
      tier,
      (deltas) => ac.applyResourceChange(user, deltas, {
        actionType: 'beta_rank_reward',
        requestId,
        meta: { tierId: tier.id, rank: entry.rank, leaderboard, seasonId },
      }),
      {
        seasonId,
        leaderboardId: leaderboard,
        assertNotClaimed: ac.assertNotClaimed,
        recordClaim: ac.recordClaim,
        claimMeta: { requestId, leaderboard, rank: entry.rank },
      },
    );

    touchedIds.push(entry.id);
    distributed.push({
      rank: entry.rank,
      userId: entry.id,
      tierId: tier.id,
      granted: result.granted,
      alreadyGranted: !!result.alreadyGranted,
    });
  }

  if (!dryRun && touchedIds.length > 0) saveDataToDisk(...touchedIds);

  return res.json({ leaderboard, seasonId, dryRun, distributed, count: distributed.length });
});

// IP-keyed throttle for public auth endpoints — runs BEFORE authMiddleware since
// these routes have no authenticated user (anti credential-stuffing / mass-register).
app.use(authRateLimitMiddleware());
app.use(authMiddleware);
// Rate limiting runs AFTER auth so it keys strictly on req.authenticatedUserId.
app.use(rateLimitMiddleware());
app.use(preloadUserMiddleware);
registerPlayerMailRoutes(app, { users, ac, publicState, saveDataToDisk });
registerSolanaRoutesSafe(app, { users, saveDataToDisk, publicState, antiCheat: ac });
registerRealShopRoutes(app, {
  users,
  saveDataToDisk,
  publicState,
  antiCheat: ac,
  getVipProgress,
  // Лениво: withIdempotentResult создаётся ниже по файлу (const), но вызывается
  // только в момент запроса — к этому времени инициализация завершена.
  withIdempotentResult: (...args) => withIdempotentResult(...args),
  // function declaration — хойстится, доступна до места определения.
  respondPersistError,
  rewardDeps: {
    addHeroToUser,
    normalizeEquipment,
  },
});
registerAnalyticsRoutes(app, { adminAuth });

registerAccountRoutes(app, {
  users,
  ensureUser,
  ensureStarterHeroes: (u) => ensureStarterHeroes(u, starterHeroDeps()),
  publicState,
  signSession,
  saveDataToDisk,
  storage,
  ac,
});

// Mainnet wallet binding (shop) — needs req.gameUser, so after preloadUser. Every
// bind/unbind is written to the same audit event log used by admin actions.
registerWalletBindRoutes(app, {
  users,
  saveDataToDisk,
  publicState,
  logAudit: (e) => ac.logSuspicious({
    userId: e.gameId,
    action: e.action,
    reason: `${e.oldAddress || '—'} → ${e.newAddress || '—'} (${e.result})`,
    severity: 'info',
    meta: { providerId: e.providerId, oldAddress: e.oldAddress, newAddress: e.newAddress, result: e.result, at: e.at },
  }),
});

// Public beta reward structure (leaderboard rank prizes + special rewards).
app.get('/api/rewards/beta', (_req, res) => res.json(publicBetaRewards()));

registerQuestRoutes(app, {
  users,
  ac,
  publicState,
  saveDataToDisk,
  applyPassiveIncome,
  scaleRewardsByAccountTalents,
  rollBloodRubyDrop,
  addBloodRubies,
  ensureAccountExpertise,
  getResearchEffect,
  capRewardCrystals,
  awardAllianceGlory: (user, source) => alliance.awardAllianceGlory(user, source, guildsRef, user?.guildId),
});

// registerBuildingRoutes — после объявления guilds (см. ниже)

// ── Общая мощь игрока — герои + прокачка статов + снаряжение лорда ──
function heroPower(user) {
  return calcHeroPower(user, (h) => statsAtLevel(h, user), getEquippedItems);
}

function battleTeamPower(user) {
  const uids = resolveBattleTeamUids(user);
  if (!uids.length) return heroPower(user);
  const teamUser = {
    ...user,
    heroes: (user.heroes || []).filter((h) => uids.includes(h.uid)),
  };
  return calcHeroPower(teamUser, (h) => statsAtLevel(h, user), getEquippedItems);
}

// Мощь конкретного отряда (для панели трёх отрядов на главной).
function squadPowerFor(user, uids) {
  const ids = (uids || []).filter(Boolean);
  if (!ids.length) return 0;
  const teamUser = {
    ...user,
    heroes: (user.heroes || []).filter((h) => ids.includes(h.uid)),
  };
  return calcHeroPower(teamUser, (h) => statsAtLevel(h, user), getEquippedItems);
}

function userPowerBreakdown(user) {
  return computeUserPower(user, (h) => statsAtLevel(h, user), getEquippedItems);
}

// ============================================================
//  ИССЛЕДОВАТЕЛЬСКИЙ ИНСТИТУТ — постоянные % бонусы, несколько тиров
//  (вынесено в backend/research.js для тестов и модулей)
// ============================================================

function ensureLordAvatar(user) {
  if (!user.lordAvatarTemplateId) {
    user.lordAvatarTemplateId = user.heroes?.[0]?.templateId || DEFAULT_LORD_AVATAR;
  }
}

function requireServerBattleTeam(user) {
  // Отряд 1 = боевой. Если он копает на шахте — воевать им нельзя, пока не
  // заберёшь его с карты территорий (или не переключишься на свободный).
  const mining = ts.requireSquadNotMining(user, 0);
  if (!mining.ok) return mining;
  const heroUids = resolveBattleTeamUids(user);
  if (!heroUids.length) {
    return {
      ok: false,
      status: 400,
      error: 'Сначала собери боевой отряд во вкладке «Герои»',
      code: 'BATTLE_TEAM_EMPTY',
    };
  }
  return { ok: true, heroUids };
}

function avgBattleTeamLevel(user) {
  const uids = resolveBattleTeamUids(user);
  const team = (user.heroes || []).filter((h) => uids.includes(h.uid));
  if (!team.length) {
    const all = user.heroes || [];
    if (!all.length) return 5;
    return all.reduce((s, h) => s + (h.level || 1), 0) / all.length;
  }
  return team.reduce((s, h) => s + (h.level || 1), 0) / team.length;
}

function mapHeroForPublic(h, user, { lite = false } = {}) {
  ensureHeroStatLevels(h);
  const computedStats = statsAtLevel(h, user);
  const maxHp = heroMaxHp(h, user.buildings.kazarma?.level || 1, user);
  const hp = resolveHeroCurrentHp(h, maxHp);
  const role = String(h.role || inferRole(computedStats) || '').toLowerCase();
  const magePrimary = role === 'mage' || role === 'support'
    || (computedStats.int || 0) > (computedStats.str || 0) * 1.05;
  const combatProfile = {
    ...(HERO_COMBAT_BY_ID[h.templateId] || {}),
    hp: maxHp,
    atk: Math.round(
      magePrimary
        ? (computedStats.int || 0) * 1.8 + (computedStats.str || 0) * 1.1
        : (computedStats.str || 0) * 1.8 + (computedStats.int || 0) * 1.1
    ),
    def: Math.round((computedStats.acc || 0) * 0.6 + (computedStats.sta || 0) * 0.4),
    // Реальное снижение урона в бою от вложений героя в защиту (стат «Защита»),
    // с тем же капом 0.80, что и в combat-engine — чтобы число не вводило в заблуждение.
    mitigationPct: Math.round(Math.min(0.80, battleExtrasFromStatLevels(h.statLevels || {})?.statBonuses?.defensePct || 0) * 100),
    spd: computedStats.agi || 0,
    crit: Math.round(Math.max(0, Math.min(50, (computedStats.acc || 0) * 0.4))),
    int: Math.round(computedStats.int || 0),
  };
  const row = {
    ...h,
    skills: syncHeroSkillCombatStats(h),
    stats: computedStats,
    maxHp,
    hp,
    combatProfile,
    statLevels: { ...h.statLevels },
    progression: heroProgressionCosts(h, user),
  };
  if (!lite) {
    row.mythicTrait = HERO_MYTHIC_TRAIT_BY_ID[h.templateId] || null;
    row.statUpgrades = publicStatLevels(h);
  }
  return row;
}

/** Стоимость прокачки уровня и навыков — с теми же скидками, что и в эндпоинтах. */
// Прокачка героя теперь стоит золото + дерево (задействуем дерево, которое иначе копится).
const HERO_LEVELUP_WOOD_SHARE = 0.5;
function heroLevelUpWood(goldCost) {
  return goldCost ? Math.round(goldCost * HERO_LEVELUP_WOOD_SHARE) : 0;
}

const { heroProgressionCosts } = require('./hero-progression');

function publicState(user, { lite = false } = {}) {
  applyPassiveIncome(user);
  ensureAccountExpertise(user);
  autoClaimConstruction(user);
  autoClaimResearch(user);
  ensurePvpSeasonUser(user);
  ensureLordAvatar(user);
  ensureActiveHero(user);
  ensureBattleTeam(user);
  return {
    id:        user.id,
    firstName: displayLordName(user),
    resources: {
      gold:     Math.floor(user.resources.gold),
      wood:     Math.floor(user.resources.wood),
      stone:    Math.floor(user.resources.stone),
      iron:     Math.floor(user.resources.iron || 0),
      crystals: Math.floor(user.resources.crystals),
      purchasedCrystals: Math.floor(user.purchasedCrystalsBalance || 0),
      earnedCrystals: Math.max(0, Math.floor((user.resources.crystals || 0) - (user.purchasedCrystalsBalance || 0))),
      summonCards: Math.floor(user.resources.summonCards || 0),
    },
    income: mergeIncomeWithTerritory(
      calcIncome(user.buildings, user),
      calcTerritoryPassivePerSec(user, territoryHelpers()),
    ),
    buildings: user.buildings,
    heroes: user.heroes.map((h) => mapHeroForPublic(h, user, { lite })),
    activeHeroId: user.activeHeroId || user.heroes[0]?.uid || null,
    battleTeam: user.battleTeam || [],
    squads: ensureSquads(user).map((sq) => [...sq]),
    squadPowers: ensureSquads(user).map((sq) => squadPowerFor(user, sq)),
    activeSquad: user.activeSquad || [null, null, null],
    firstLogin: user.firstLogin,
    guildId: user.guildId || null,
    gender: user.gender || 'male',
    // ── новое ──
    wins: user.wins || 0,
    losses: user.losses || 0,
    power: battleTeamPower(user),
    prosperity: buildingsProgression.calcProsperity(user),
    prosperityTotal: buildingsProgression.PROSPERITY_TOTAL,
    townBuildings: buildingsProgression.BUILDING_IDS.map(
      (id) => buildingsProgression.publicBuildingInfo(user, id),
    ),
    rosterPower: heroPower(user),
    battleTeamPower: battleTeamPower(user),
    powerBreakdown: userPowerBreakdown(user),
    referralCount: user.referralCount || 0,
    loginStreak: user.loginStreak || 0,
    dailyClaimedToday: !!user.dailyClaimedToday,
    // Остаток дневного лимита золотого алтаря и флаг обрезки оффлайн-дохода капом 12ч.
    goldSummonLeft: goldSummonLeft(user),
    passiveIncomeCapped: !!user.passiveIncomeCapped,
    claimedRankTiers: user.claimedRankTiers || [],
    lastSpinAt: user.lastSpinAt || 0,
    // ── замок / институт / территория / осколки ──
    castleLevel: user.castleLevel || 1,
    research: user.research || {},
    territory: user.territory || {},
    territorySlots: user.territorySlots || { gold: 2, wood: 2, stone: 2, iron: 2 },
    territoryStats: publicTerritoryState(user, territoryHelpers()),
    // Какой отряд на какой шахте — интерфейсу нужно, чтобы предлагать только
    // свободные отряды и подписывать занятые.
    territorySquads: ts.squadAssignments(user),
    freeSquads: ts.freeSquadIndexes(user),
    heroShards: user.heroShards || {},
    expeditionBonus: getResearchEffect(user, 'expedition'),
    expedition: publicExpedition(user),
    vip: getVipProgress(user),
    towerFloor: user.towerFloor || 0,
    pveTier: user.pveTier || 0,
    heroDust: Math.floor(user.heroDust || 0),
    mail: publicMailSummary(user),
    social: publicSocialSummary(user),
    amulets: user.amulets || {},
    amuletSlotsUsed: usedAmuletSlots(user),
    amuletSlotsMax: AMULET_MAX_SLOTS,
    backpack: legacyCardBackpack(user),
    backpackItems: { ...(user.backpackItems || {}) },
    backpackGrid: getBackpackGrid(user).slots,
    backpackUsed: backpackUsedSlots(user),
    backpackSlots: user.backpackSlots || 40,
    materials: { ...(user.materials || defaultMaterialsMap()) },
    dailyQuests: publicDailyQuests(user),
    returningCampaign: publicReturningCampaign(user),
    tutorialStep: user.tutorialStep ?? -1,
    arenaEnergy: getArenaEnergy(user),
    arenaEnergyMax: ARENA_ENERGY_MAX,
    msUntilNextArenaEnergy: msUntilNextArenaEnergy(user),
    constructionQueue: user.constructionQueue || null,
    constructionQueue2: user.constructionQueue2 || null,
    constructionSlotsMax: maxConstructionSlots(user),
    researchQueue: user.researchQueue || null,
    summonPity: user.summonPity || 0,
    summonLog: Array.isArray(user.summonLog) ? user.summonLog.slice(0, 20) : [],
    equipped: user.equipped || {},
    equipmentInventory: user.equipmentInventory || [],
    equipmentRolls: user.equipmentRolls || {},
    equipmentBonus: calcEquipStatBonus(getEquippedItems(user)),
    equipmentSpecials: aggregateEquipSpecials(getEquippedItems(user)),
    // Общие (отрядные) % бонусы — display-only для разделения «личное vs общее» в профиле.
    squadBonuses: {
      research: {
        combat_power: getResearchEffect(user, 'combat_power'),
        defense: getResearchEffect(user, 'defense'),
        precision: getResearchEffect(user, 'precision'),
        evasion: getResearchEffect(user, 'evasion'),
      },
      buildings: {
        kazarmaAtkPct: Math.round((user.buildings?.kazarma?.level || 1) * 3),
        arenaAtkPct: Math.round((user.buildings?.arena?.level || 1) * 4),
      },
      vip: getVipTier(user).bonusCombat,
    },
    lordAvatarTemplateId: effectiveLordAvatarId(user),
    locale: user.locale || 'ru',
    castleTreasury: publicCastleTreasury(user),
    castleInvestment: publicCastleInvestment(user),
    dailyShopDeals: getDailyDeals(),
    lord: publicLordState(user),
    mapProgress: user.mapProgress || defaultMapProgress(),
    mapDailyAttempts: ensureMapDailyAttempts(user),
    solana: publicSolanaState(user),
    arenaRating: user.arenaRating ?? 1000,
    season: publicSeasonState(user),
    gameSeason: currentGameSeason(),
    seasonPass: seasonPassSummary(user),
    seasonFinale: publicSeasonFinale(user, battleTeamPower(user)),
    bloodRubies: user.bloodRubies || 0,
    allianceGlory: user.allianceGlory || 0,
    allianceGloryDonated: user.allianceGloryDonated || 0,
    accountTalents: publicAccountTalentsState(user),
    realShopPurchases: user.realShopPurchases || [],
    ownedCosmetics: user.ownedCosmetics || [],
    equippedFrame: user.equippedFrame || 'frame_none',
    equippedCrown: user.equippedCrown || 'crown_none',
    unlockedCosmetics: unlockedCosmetics(user),
    achievements: publicAchievements(user),
    achievementsCompleted: completedAchievementsCount(user),
    equippedTitle: currentTitle(user),
    unlockedTitles: unlockedTitles(user),
    nickChanges: user.nickChanges || 0,
    founderBadge: !!user.founderBadge,
    battlePass: user.battlePass || {},
    craftBuffs: publicCraftBuffs(user),
    username: user.username || null,
    email: user.email || null,
    emailVerified: user.emailVerified !== false,
    registered: !!user.registered,
    avatarImage: user.avatarImage || null,
    boundWallet: user.boundWallet || null,
    updatedAt: user.updatedAt || user.lastUpdate || Date.now(),
  };
}

function pickPvpOpponent(userId) {
  return pickPvpOpponentSeason(userId, users, battleTeamPower);
}

function listPvpOpponents(userId, opts) {
  return listPvpOpponentsSeason(userId, users, battleTeamPower, opts);
}

function previewPvpOpponent(userId, opponentId) {
  return previewPvpOpponentSeason(userId, opponentId, users, battleTeamPower);
}

function addHeroToUser(user, template) {
  const existing = user.heroes.find(h => h.templateId === template.id);
  if (existing) {
    // Дубликат идёт в рюкзак — игрок сам решает, сливать ли его в звезду или разрушить на пыль (common/rare)
    const add = backpackAddItem(user, 'card', template.id, 1);
    if (!add.ok) {
      const fallbackDust = 15;
      user.heroDust = (user.heroDust || 0) + fallbackDust;
      return { ...existing, stats: statsAtLevel(existing), isDuplicate: true, wentToBackpack: false, backpackFull: true, dustGained: fallbackDust };
    }
    return { ...existing, stats: statsAtLevel(existing), isDuplicate: true, wentToBackpack: true, dustGained: 0 };
  }
  const hero = {
    uid:        template.id + '_' + Math.random().toString(36).slice(2, 9),
    templateId: template.id,
    name:       template.name,
    maxStars:   template.maxStars,
    tier:       template.tier || 2,
    rarity:     template.rarity || 'common',
    stars:      1,
    level:      1,
    hp:         1000,
    healAt:     0,
    image:      HERO_PORTRAIT_BY_ID[template.id] || `/images/heroes/${template.id}.png`,
    base:       template.base,
    element:    template.element || 'neutral',
    skills:     (template.skills || SKILL_NAMES.map((n,i) => ({ name:n, slot:i+1, unlockLevel:SKILL_UNLOCK[i] })))
                  .map(s => ({ ...s, level: 0 })),
    expertise:  { str:0, int:0, sta:0, agi:0, acc:0 },
    statLevels: defaultStatLevels(),
  };
  user.heroes.push(hero);
  return { ...hero, stats: statsAtLevel(hero), isDuplicate: false, dustGained: 0 };
}

// Сколько карт-дублей нужно слить, чтобы поднять героя с текущей звезды на следующую (растёт: 2,3,4,5,6...)
function fusionCardsNeeded(currentStars) {
  return currentStars + 1;
}

// Цена звезды растёт с текущим числом звёзд и редкостью героя (легендарки дороже)

// ============================================================
//  РОУТЫ
// ============================================================

app.post('/api/init', async (req, res) => {
  let userId;
  let profile = {};
  let ref = req.body.ref;
  let sessionToken = null;

  // ── The ONLY thing that selects an account is a proven identity, in this order:
  //   1) a valid SESSION token (login) — authoritative, ignores body.userId entirely;
  //   2) Telegram initData (inside Telegram);
  //   3) an EXISTING guest re-entering with its secret/device (grandfathered);
  //   4) an EXPLICIT "play as guest" request (createGuest:true) — mints a new guest.
  // A stale local guest id, a wallet address, or boundWallet NEVER pick an account.
  let mode; // 'session' | 'telegram' | 'guest'
  const sessionAuth = resolveAuthUserId(req);
  if (sessionAuth?.userId) {
    mode = 'session';
    userId = sessionAuth.userId; // login decides — body.userId is ignored
    profile = {};
  } else if (req.body.initData && BOT_TOKEN) {
    const auth = createAuthFromInit(req.body.initData);
    if (!auth.ok) return res.status(401).json({ error: auth.error, code: 'INIT_DATA_INVALID' });
    mode = 'telegram';
    userId = auth.userId;
    profile = auth.profile || {};
    sessionToken = auth.sessionToken;
    if (auth.startParam?.startsWith('ref_')) ref = auth.startParam.slice(4);
  } else if (ALLOW_GUEST && req.body.userId) {
    mode = 'guest';
    userId = String(req.body.userId);
    if (!isValidGuestUserId(userId)) {
      return res.status(400).json({ error: 'Некорректный идентификатор гостя', code: 'GUEST_ID_INVALID' });
    }
    profile = req.body.profile || {};
  } else {
    return res.status(401).json({ error: 'Войдите в аккаунт, чтобы играть', code: 'AUTH_REQUIRED' });
  }

  let user;
  try {
    user = await findUser(userId);
  } catch (e) {
    if (e.message === 'STORAGE_LOAD_FAILED') {
      return res.status(503).json({
        error: 'Не удалось загрузить сохранение. Повторите через несколько секунд.',
        code: 'STORAGE_LOAD_FAILED',
      });
    }
    throw e;
  }

  if (mode === 'session') {
    // The session proves the account. If it's gone (deleted) or the token predates a
    // logout/password change, send the player to the login screen — never resurrect
    // a deleted account and never fall back to a guest.
    const reject = sessionRejection('session', sessionAuth.ver, user);
    if (reject === 'ACCOUNT_NOT_FOUND') {
      return res.status(401).json({ error: 'Аккаунт не найден. Войдите снова.', code: 'ACCOUNT_NOT_FOUND' });
    }
    if (reject === 'SESSION_REVOKED') {
      return res.status(401).json({ error: 'Сессия недействительна. Войдите снова.', code: 'SESSION_REVOKED' });
    }
  } else if (mode === 'guest') {
    if (user) {
      // A REGISTERED account can be entered ONLY via its session (login) — never via
      // the guest secret. An expired/absent token → send them to the login screen.
      if (user.registered) {
        return res.status(401).json({ error: 'Войдите в аккаунт', code: 'AUTH_REQUIRED' });
      }
      // Grandfather: an existing guest re-enters with its secret (or legacy device).
      const guestCheck = verifyGuestInitAccess(user, req.body.guestSecret || req.headers['x-guest-secret'], {
        deviceId: req.body.deviceId,
      });
      if (!guestCheck.ok) {
        return res.status(403).json({ error: guestCheck.error, code: guestCheck.code });
      }
      if (guestCheck.migrated) {
        try {
          await saveDataToDisk(userId);
        } catch (e) {
          if (e.code === 'STORAGE_CONFLICT') {
            return res.status(503).json({ error: 'Конфликт сохранения — повторите вход', code: 'STORAGE_CONFLICT' });
          }
          throw e;
        }
      }
    } else if (req.body.createGuest !== true) {
      // No session, an unknown guest id, and NOT an explicit "Play as guest" tap.
      // Do NOT silently create a guest — send the player to the login screen.
      return res.status(401).json({ error: 'Войдите или начните новую игру', code: 'AUTH_REQUIRED' });
    }
    // else: createGuest === true and no such user → mint a fresh guest below.
  }

  const isNewUser = !user;
  if (!user) {
    // Brand-new guest → assign a clean sequential numeric id (guest_100001, …)
    // instead of the random one the browser generated. Existing players keep theirs.
    if (isGuestUserId(userId)) {
      try {
        userId = await storage.mintPlayerId(Object.keys(users).length);
      } catch (e) {
        console.error('⚠️  mintPlayerId failed, keeping client id:', e.message);
      }
    }
    user = ensureUser(userId, profile, ref);
  } else {
    // Не пересоздаём существующего игрока; только мягко обновляем профиль.
    if (profile?.first_name && isPlaceholderLordName(user.firstName)) {
      applyLordName(user, profile.first_name, { force: true });
    }
    migratePlayerProfile(user);
  }

  // Ник из интро / localStorage — иначе рейтинг показывает «Герой».
  const clientNick = req.body.nick || req.body.firstName;
  if (clientNick) {
    applyLordName(user, clientNick, { force: isPlaceholderLordName(user.firstName) });
  }

  // Пол выбирается в интро и раньше жил только в localStorage — сохраняем на сервере.
  if (req.body.gender === 'male' || req.body.gender === 'female') {
    user.gender = req.body.gender;
  }

  if (isGuestUserId(userId)) {
    ensureGuestSecret(user);
    // Bind the device on first use only — never silently rebind an already-bound
    // guest. Combined with verifyGuestInitAccess (which requires the guest secret,
    // or device proof for unmigrated legacy ids), this prevents an arbitrary client
    // from squatting/hijacking an existing guest id.
    if (req.body.deviceId && !user.guestDeviceId) {
      user.guestDeviceId = String(req.body.deviceId).trim();
    }
    sessionToken = signSession(userId, sessionVersionOf(user));
  } else if (!sessionToken) {
    sessionToken = signSession(userId, sessionVersionOf(user));
  }

  // ── Офлайн-доход: сколько ресурсов накопилось, пока игрока не было ──
  const beforeGold = user.resources.gold, beforeWood = user.resources.wood;
  const beforeStone = user.resources.stone, beforeCrystals = user.resources.crystals;
  const beforeIron = user.resources.iron || 0;
  const initNow = Date.now();
  const elapsedMs = initNow - user.lastUpdate;
  startReturningCampaign(user, { now: initNow, awayMs: elapsedMs });
  touchPlayerActivity(user, initNow);
  applyPassiveIncome(user);
  const offlineGain = {
    gold:     Math.floor(user.resources.gold     - beforeGold),
    wood:     Math.floor(user.resources.wood     - beforeWood),
    stone:    Math.floor(user.resources.stone    - beforeStone),
    crystals: Math.floor(user.resources.crystals - beforeCrystals),
    iron:     Math.floor((user.resources.iron || 0) - beforeIron),
  };
  const showOfflinePopup = !isNewUser && elapsedMs > 2 * 60 * 1000 &&
    (offlineGain.gold > 0 || offlineGain.wood > 0 || offlineGain.stone > 0
      || offlineGain.crystals > 0 || offlineGain.iron > 0);

  // ── Дневной вход ──
  touchDailyLogin(user);
  ensurePvpSeasonUser(user);

  let starterPulls = ensureStarterHeroes(user, starterHeroDeps());
  migratePlayerProfile(user);
  ensureCatalogSync(user);

  // Server-side self-heal — LIGHT ONLY. KV reads, bounded to a few orders, no RPC
  // and no treasury scan: /api/init must return fast even with 100 pending orders.
  // Anything needing an on-chain lookup is reported via shopRecoveryPending and
  // handled by the background POST /api/real-shop/reconcile after the game loads.
  let shopRecoveryPending = false;
  try {
    const shopDeps = { antiCheat: ac, saveDataToDisk, rewardDeps: { addHeroToUser, normalizeEquipment } };
    const light = await reconcileUserOrders(user, user.id, shopDeps);
    shopRecoveryPending = !!light.recoveryPending;
  } catch (e) {
    console.error('[init-reconcile]', e.message);
  }

  saveDataToDisk(user.id, user.referredBy || null);
  res.json({
    user: publicState(user, { lite: true }),
    sessionToken,
    guestSecret: isGuestUserId(userId) ? user.guestSecret : undefined,
    starterPulls,
    offline: showOfflinePopup ? { ...offlineGain, awaySeconds: Math.round(elapsedMs/1000) } : null,
    configVersion: GAME_CONFIG_VERSION,
    authMode: BOT_TOKEN ? 'telegram' : 'guest',
    // A purchase needs an on-chain lookup — the client runs it in the background
    // (never blocking the game) via POST /api/real-shop/reconcile.
    shopRecoveryPending,
  });
});

app.get('/api/game-config', (req, res) => {
  const clientVer = req.query.v;
  if (clientVer === GAME_CONFIG_VERSION) {
    return res.json({ version: GAME_CONFIG_VERSION, notModified: true });
  }
  res.json({
    version: GAME_CONFIG_VERSION,
    equipmentCatalog: CRAFT_RECIPES.map(enrichRecipe),
    craftConfig: enrichedCraftConfig(),
  });
});

/** publicCraftConfig + эффект/бои на рецептах-расходниках (чтобы игрок видел, что даёт крафт). */
function enrichedCraftConfig() {
  const cfg = publicCraftConfig();
  const effects = publicCraftedItemEffects();
  cfg.recipes = (cfg.recipes || []).map((r) => {
    const fx = r.outputType === 'crafted' ? effects[r.outputId] : null;
    return fx ? { ...r, effectDesc: fx.description, battles: fx.battles } : r;
  });
  return cfg;
}

app.get('/api/economy/telemetry/:userId', async (req, res) => {
  const user = req.gameUser || await findUser(req.params.userId);
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);
  const day = ensureCrystalEconomyDay(user);
  res.json({
    crystalCaps: {
      // 1.4.2: единый дневной кап; корзины по источникам удалены.
      total: ECON_DAY_CRYSTAL_CAP_TOTAL,
    },
    crystalToday: day,
    resources: {
      gold: Math.floor(user.resources.gold || 0),
      wood: Math.floor(user.resources.wood || 0),
      stone: Math.floor(user.resources.stone || 0),
      iron: Math.floor(user.resources.iron || 0),
      crystals: Math.floor(user.resources.crystals || 0),
      summonCards: Math.floor(user.resources.summonCards || 0),
      heroDust: Math.floor(user.heroDust || 0),
    },
    incomePerSec: calcIncome(user.buildings, user),
    seasonTotals: publicEconomyTelemetry(user),
  });
});

app.get('/api/season/finale', (req, res) => {
  const user = users[req.query.userId || req.authenticatedUserId];
  if (!user) return res.status(404).json({ error: 'not found' });
  return res.json({ finale: publicSeasonFinale(user, battleTeamPower(user)) });
});

app.post('/api/season/finale/attack', async (req, res) => {
  try {
    const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
      if (!user) return { status: 404, body: { error: 'not found' } };
      const lock = ac.assertActionAllowed(user, 'battle');
      if (!lock.ok) return { status: 403, body: lock };
      const result = attackSeasonFinale(user, battleTeamPower(user));
      if (!result.ok) return { status: 400, body: { error: result.error } };
      await saveDataToDisk(user.id);
      return { status: 200, body: { ...result, user: publicState(user) } };
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.get('/api/season/reset-preview/:userId', async (req, res) => {
  const user = req.gameUser || await findUser(req.params.userId);
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json({ preview: buildSeasonResetPreview(user, currentGameSeason().endAt + 1) });
});

app.get('/api/user/:userId', async (req, res) => {
  const userId = req.params.userId;
  let user = req.gameUser || await getOrCreateUser(userId);
  if (!user) {
    return res.status(404).json({
      error: 'not found',
      code: 'USER_NOT_INITIALIZED',
      userId: String(userId),
    });
  }
  ensureStarterHeroes(user, starterHeroDeps());
  applyPassiveIncome(user);
  // This endpoint is polled frequently. Persisting from a read causes KV lock
  // contention with battle previews; passive income is replayed on mutation.
  res.json({ user: publicState(user, { lite: true }) });
});

app.post('/api/hero/select', (req, res) => {
  const { userId, heroUid } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!heroUid) return res.status(400).json({ error: 'heroUid required' });
  const hero = assertOwnedHero(user, heroUid);
  if (!hero) {
    return res.status(403).json({ error: 'Герой не получен', code: 'HERO_NOT_OWNED' });
  }
  user.activeHeroId = heroUid;
  saveDataToDisk();
  res.json({ user: publicState(user), activeHeroId: user.activeHeroId });
});

app.post('/api/squad/set', (req, res) => {
  const { userId, squad, activeHeroId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!Array.isArray(squad) || squad.length !== 3) {
    return res.status(400).json({ error: 'squad must be array of 3 slots' });
  }
  const heroIds = squad.filter(Boolean);
  const result = updateBattleTeam(user, heroIds);
  if (!result.ok) return res.status(400).json({ error: result.error, code: result.code });
  const validUids = new Set((user.heroes || []).map((h) => h.uid));
  if (activeHeroId && validUids.has(activeHeroId)) user.activeHeroId = activeHeroId;
  ensureActiveHero(user);
  saveDataToDisk();
  res.json({ user: publicState(user) });
});

// Три отряда по 3: отряд 1 — боевой, герой может стоять только в одном.
app.post('/api/hero/squads/update', (req, res) => {
  const { userId, squads } = req.body;
  const user = req.gameUser || users[userId];
  if (!user) return res.status(404).json({ error: 'not found', code: 'USER_NOT_FOUND' });
  const result = updateSquads(user, squads);
  if (!result.ok) return res.status(400).json({ error: result.error, code: result.code });
  saveDataToDisk();
  res.json({ ok: true, squads: result.squads, user: publicState(user) });
});

app.post('/api/hero/team/update', (req, res) => {
  const { userId, heroIds } = req.body;
  const user = req.gameUser || users[userId];
  if (!user) return res.status(404).json({ error: 'not found', code: 'USER_NOT_FOUND' });
  const result = updateBattleTeam(user, heroIds);
  if (!result.ok) return res.status(400).json({ error: result.error, code: result.code });
  saveDataToDisk();
  res.json({ ok: true, battleTeam: result.battleTeam, user: publicState(user) });
});

// Lord XP is granted server-side after battles — client cannot add XP directly.
app.post('/api/lord/add-xp', (_req, res) => {
  res.status(403).json({
    error: 'Опыт лорда начисляется автоматически после боёв',
    code: 'LORD_XP_SERVER_ONLY',
  });
});

// ── Поход героев (Маяк в Замке) ──
app.get('/api/expedition/status/:userId', async (req, res) => {
  const user = await findUser(req.params.userId);
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json({ expedition: publicExpedition(user) });
});

app.post('/api/expedition/start', async (req, res) => {
  const { userId } = req.body;
  const user = await findUser(userId);
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);
  const current = publicExpedition(user);
  if (current.active && !current.ready) {
    return res.status(400).json({ error: 'Отряд уже в походе' });
  }
  user.expedition = { readyAt: Date.now() + EXPEDITION_DURATION_MS };
  saveDataToDisk();
  res.json({ expedition: publicExpedition(user), user: publicState(user) });
});

app.post('/api/expedition/claim', async (req, res) => {
  const { userId } = req.body;
  const user = await findUser(userId);
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);
  const current = publicExpedition(user);
  if (!current.active) return res.status(400).json({ error: 'Нет активного похода' });
  if (!current.ready) return res.status(400).json({ error: 'Поход ещё не завершён' });

  const claimId = `exp_${user.expedition.readyAt}`;
  const dup = ac.assertNotClaimed(user, 'expedition', claimId);
  if (!dup.ok) return res.status(409).json(dup);

  const bonus = getResearchEffect(user, 'expedition');
  const reward = expeditionRewards(bonus);
  const requestId = req.securityContext?.requestId;
  ac.applyResourceChange(user, {
    gold: reward.gold,
    iron: reward.iron,
    summonCards: reward.summonCards || 0,
    heroDust: reward.heroDust,
  }, {
    actionType: 'expedition_claim',
    requestId,
    meta: { claimId },
  });
  ac.recordClaim(user, 'expedition', claimId, { requestId });
  user.expedition = null;
  saveDataToDisk();
  res.json({ reward, expedition: publicExpedition(user), user: publicState(user) });
});

// Single avatar endpoint — accepts EITHER a hero portrait (templateId) OR a
// custom uploaded image (data URL). Previously a second handler in auth/accounts
// registered first on the same path and shadowed this one, so every hero-portrait
// pick 400'd ("Avatar must be a data URL"). Merged here; accounts.js route removed.
const AVATAR_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,/;
const AVATAR_MAX_CHARS = 60000; // ≈45KB
const HERO_TEMPLATE_IDS = new Set(HERO_TEMPLATES.map((t) => t.id));

app.post('/api/profile/avatar', (req, res) => {
  const { userId, templateId, image } = req.body || {};
  const user = req.gameUser || users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  // Custom uploaded image (data URL).
  if (image != null) {
    if (typeof image !== 'string' || !AVATAR_DATA_URL_RE.test(image) || image.length > AVATAR_MAX_CHARS) {
      return res.status(400).json({ error: 'Avatar must be a data URL (png/jpeg/webp) under 45KB', code: 'BAD_AVATAR_IMAGE' });
    }
    user.avatarImage = image;
    saveDataToDisk(user.id);
    return res.json({ ok: true, user: publicState(user) });
  }

  // Reset to default (empty templateId).
  if (templateId == null || templateId === '') {
    user.lordAvatarTemplateId = user.heroes?.[0]?.templateId || DEFAULT_LORD_AVATAR;
    saveDataToDisk();
    return res.json({ user: publicState(user) });
  }

  // Idempotent: re-selecting the current avatar is a safe no-op (200, not 400).
  if (user.lordAvatarTemplateId === templateId) {
    return res.json({ user: publicState(user) });
  }

  const owned = (user.heroes || []).some((h) => h.templateId === templateId);
  if (!owned) {
    // A real hero you don't own → 403; a templateId that isn't a hero at all → 400.
    if (HERO_TEMPLATE_IDS.has(templateId)) {
      return res.status(403).json({ error: 'Герой не в вашей коллекции', code: 'HERO_NOT_OWNED' });
    }
    return res.status(400).json({ error: 'Неизвестный герой', code: 'BAD_TEMPLATE' });
  }
  user.lordAvatarTemplateId = templateId;
  saveDataToDisk();
  res.json({ user: publicState(user) });
});

// Восстановление ника на свежем аккаунте (гость пересоздался, локальный ник
// остался в localStorage — useGameLoader). Бесплатно ТОЛЬКО пока серверный ник —
// плейсхолдер/автогенерат: иначе это обход платного /api/profile/rename (500💎).
app.post('/api/profile/nick', (req, res) => {
  const { userId, nick, firstName } = req.body || {};
  const user = req.gameUser || users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!canRestoreLordName(user)) {
    return res.status(403).json({
      error: 'Ник уже установлен. Смена имени — через платный /api/profile/rename',
      code: 'NICK_ALREADY_SET',
    });
  }
  const result = applyLordName(user, nick || firstName, { force: true });
  if (!result.ok) return res.status(400).json({ error: result.error, code: result.code });
  saveDataToDisk();
  res.json({ firstName: user.firstName, displayName: displayLordName(user), user: publicState(user) });
});

// Платная смена ника: первая смена бесплатно, далее NICK_RENAME_COST алмазов.
const NICK_RENAME_COST = 500;
app.post('/api/profile/rename', async (req, res) => {
  try {
    const { status, body } = await withConflictRetry(req.body?.userId, async (user) => {
      const { nick } = req.body || {};
      if (!user) return { status: 404, body: { error: 'not found' } };

      const changes = user.nickChanges || 0;
      const cost = changes === 0 ? 0 : NICK_RENAME_COST;
      if (cost > 0 && (user.resources?.crystals || 0) < cost) {
        return { status: 400, body: { error: `Нужно ${cost} алмазов для смены имени`, code: 'INSUFFICIENT_CRYSTALS', cost } };
      }

      const result = applyLordName(user, nick, { force: true });
      if (!result.ok) return { status: 400, body: { error: result.error, code: result.code } };

      if (cost > 0) {
        const charge = ac.chargeResources(user, { crystals: cost }, {
          actionType: 'profile_rename',
          requestId: req.securityContext?.requestId,
        });
        if (!charge.ok) return { status: 400, body: { error: charge.error } };
      }
      user.nickChanges = changes + 1;
      await saveDataToDisk(user.id);
      return {
        status: 200,
        body: {
          firstName: user.firstName,
          displayName: displayLordName(user),
          charged: cost,
          nextCost: NICK_RENAME_COST,
          user: publicState(user),
        },
      };
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

// Надеть рамку/корону профиля (slot: 'frame' | 'crown').
app.post('/api/profile/cosmetic', (req, res) => {
  const { userId, slot, id } = req.body || {};
  const user = req.gameUser || users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const result = equipCosmetic(user, slot, id);
  if (!result.ok) return res.status(400).json({ error: result.error, code: result.code });
  saveDataToDisk();
  res.json({ user: publicState(user) });
});

// Забрать награду за достижение (все достигнутые, но не полученные тиры сразу).
app.post('/api/achievements/claim', (req, res) => {
  const { userId, id } = req.body || {};
  const user = req.gameUser || users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const result = claimAchievement(user, id);
  if (!result.ok) return res.status(400).json({ error: result.error });
  const reward = result.reward || {};
  if (reward.gold) {
    ac.applyResourceChange(user, { gold: reward.gold }, {
      actionType: 'achievement_reward',
      requestId: ac.makeRequestId(),
      meta: { achievement: id, tier: result.tier },
    });
  }
  // Кристаллы — одноразовая награда за веху, начисляем напрямую (не фарм-источник).
  if (reward.crystals) user.resources.crystals = (user.resources.crystals || 0) + reward.crystals;
  saveDataToDisk();
  res.json({ reward, user: publicState(user) });
});

// Выбрать титул (показывается под ником).
app.post('/api/profile/title', (req, res) => {
  const { userId, id } = req.body || {};
  const user = req.gameUser || users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const result = equipTitle(user, id);
  if (!result.ok) return res.status(400).json({ error: result.error, code: result.code });
  saveDataToDisk();
  res.json({ user: publicState(user) });
});

const SUPPORTED_LOCALES = new Set(['ru', 'en', 'zh']);

app.post('/api/profile/locale', (req, res) => {
  const { userId, locale } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!SUPPORTED_LOCALES.has(locale)) {
    return res.status(400).json({ error: 'Unsupported locale' });
  }
  user.locale = locale;
  saveDataToDisk();
  res.json({ locale, user: publicState(user) });
});

const SUMMON_COST = { single: { cards: 1, crystals: 100 }, multi: { cards: 10, crystals: 900 } };

// Золотой алтарь: та же лестница common/uncommon/rare (55/27/15), но верхний тир — эпик 3% вместо тир5+6 (легенда/мифик недоступны).
const GOLD_SUMMON_COST = { single: 50000, multi: 500000 };
const GOLD_SUMMON_RATES = [
  { rarity: 'epic', chance: 3 },
  { tier: 4, chance: 15 },
  { tier: 3, chance: 27 },
  { tier: 2, chance: 55 },
];

// Tier→rarity for DISPLAY only (rolling still uses the tier pool above).
const GOLD_TIER_RARITY = { 2: 'common', 3: 'uncommon', 4: 'rare' };
function goldOddsDisplay() {
  return GOLD_SUMMON_RATES.map((r) => ({
    rarity: r.rarity || GOLD_TIER_RARITY[r.tier],
    chance: r.chance,
  }));
}

function rollGoldHero() {
  let roll = Math.random() * 100, acc = 0;
  for (const t of GOLD_SUMMON_RATES) {
    acc += t.chance;
    if (roll <= acc) return t.rarity ? pickFromRarityPool(t.rarity) : pickFromTierPool(t.tier);
  }
  return pickFromTierPool(2);
}

// Single source of truth for summon odds — the client renders exactly this.
app.get('/api/summon/odds', (_req, res) => {
  res.json({ ...summonOddsConfig(), goldOdds: goldOddsDisplay() });
});

app.post('/api/summon', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { count } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      applyPassiveIncome(user);

      const n = count === 10 ? 10 : 1;
      const costs = n === 10 ? SUMMON_COST.multi : SUMMON_COST.single;
      const cards = user.resources.summonCards || 0;
      let paidWith = null;
      const requestId = req.securityContext?.requestId;

      if (cards >= costs.cards) {
        const charge = ac.chargeResources(user, { summonCards: costs.cards }, {
          actionType: 'summon_pay_cards',
          requestId,
          meta: { count: n },
        });
        if (!charge.ok) return { status: 400, body: { error: charge.error } };
        paidWith = 'card';
      } else if (user.resources.crystals >= costs.crystals) {
        const charge = ac.chargeResources(user, { crystals: costs.crystals }, {
          actionType: 'summon_pay_crystals',
          requestId,
          meta: { count: n },
        });
        if (!charge.ok) return { status: 400, body: { error: charge.error } };
        paidWith = 'crystals';
      } else if (cards > 0) {
        return { status: 400, body: { error: `Нужно ${costs.cards} карт призыва или ${costs.crystals} алмазов` } };
      } else {
        return { status: 400, body: { error: `Нужно ${costs.crystals} алмазов` } };
      }

      const pulls = [];
      for (let i = 0; i < n; i += 1) {
        user.summonPity = (user.summonPity || 0) + 1;
        const forceLegendary = user.summonPity >= SUMMON_PITY_MAX;
        // Pity guarantees legendary rarity (not any tier-5 epic).
        const template = rollHero(false, null, forceLegendary ? 'legendary' : null);
        // Reset rule: only a LEGENDARY clears the counter. A mythic (rarer than
        // legendary) does NOT reset it — so a mythic at pull 29 still leaves the
        // guaranteed legendary at 30 intact. This is deliberately in the player's
        // favour; changing it would change the economy.
        if (template.rarity === 'legendary') user.summonPity = 0;
        recordSummon(user, template);
        pulls.push(addHeroToUser(user, template));
        if (template.tier === 5 && user.guildId && guilds[user.guildId]) {
          const ag = alliance.ensureAllianceGuild(guilds[user.guildId]);
          // Guild blob пишется вне CAS игрока: при STORAGE_CONFLICT op
          // выполняется повторно, и без дедупа сундук задвоится. Ключ —
          // requestId запроса + номер пулла: ретрай того же HTTP-запроса
          // повторно сундук не создаст. Дедуп двухуровневый: ключи в памяти
          // и guild blob (могут быть затёрты last-write-wins при гонке
          // инстансов) + атомарный SET NX в KV, переживающий cold start.
          const chestKey = `legendary_summon:${requestId || 'noreq'}:${i}`;
          ag.chestSpawnKeys = (ag.chestSpawnKeys || []).slice(-50);
          if (!ag.chestSpawnKeys.includes(chestKey)) {
            const claim = await storage.claimGuildChestSpawn(chestKey);
            // claim.claimed=false → тот же requestId уже создал сундук (retry
            // после конфликта/таймаута): повторно не спавним. При недоступном
            // KV claim деградирует до claimed=true — старое best-effort поведение.
            if (claim.claimed) {
              ag.chestSpawnKeys.push(chestKey);
              alliance.spawnAllianceChest(ag, 'legendary_summon', { gold: 800 * ECON_SCALE, wood: 300 * ECON_SCALE, stone: 300 * ECON_SCALE, crystals: 5 });
            }
          }
        }
      }

      questProgress(user, 'summons', n);
      const result = { status: 200, body: { user: publicState(user), pulls, paidWith, summonPity: user.summonPity || 0 } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.post('/api/summon/gold', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { count } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      applyPassiveIncome(user);

      const n = count === 10 ? 10 : 1;
      // Дневной лимит: не больше GOLD_SUMMON_DAILY_LIMIT (30) призывов в день суммарно,
      // ×10 считается как 10. Иначе эпики фармятся за золото без ограничений.
      const summonDay = ensureGoldSummonDay(user);
      const left = GOLD_SUMMON_DAILY_LIMIT - summonDay.pulls;
      if (n > left) {
        return {
          status: 400,
          body: {
            error: `Дневной лимит золотого алтаря: ${GOLD_SUMMON_DAILY_LIMIT} призывов в день (осталось: ${left})`,
            code: 'GOLD_SUMMON_DAILY_LIMIT',
            goldSummon: publicGoldSummonStatus(user),
          },
        };
      }
      const cost = n === 10 ? GOLD_SUMMON_COST.multi : GOLD_SUMMON_COST.single;
      const charge = ac.chargeResources(user, { gold: cost }, {
        actionType: 'summon_gold_pay',
        requestId: req.securityContext?.requestId,
        meta: { count: n },
      });
      if (!charge.ok) return { status: 400, body: { error: charge.error } };

      const pulls = [];
      for (let i = 0; i < n; i += 1) {
        pulls.push(addHeroToUser(user, rollGoldHero()));
      }
      summonDay.pulls += n;

      questProgress(user, 'summons', n);
      const result = { status: 200, body: { user: publicState(user), pulls, paidWith: 'gold', goldSummon: publicGoldSummonStatus(user) } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.get('/api/equipment/catalog', (_req, res) => {
  res.json({ recipes: CRAFT_RECIPES.map(enrichRecipe) });
});

app.post('/api/equipment/craft', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { recipeId } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      applyPassiveIncome(user);
      normalizeEquipment(user);

      const recipe = RECIPE_BY_ID[recipeId];
      if (!recipe) return { status: 400, body: { error: 'unknown recipe' } };

      const discount = kuznitsaDiscount(user);
      const cost = applyCraftCost(recipe.cost, discount);
      if (!canPayCost(user, cost)) return { status: 400, body: { error: insufficientCostError(user, cost) } };

      const alreadyOwned = user.equipmentInventory.includes(recipeId);
      if (alreadyOwned) {
        return { status: 409, body: { error: 'Такой предмет уже создан. Продайте его перед повторным крафтом.' } };
      }
      const add = backpackAddItem(user, 'equip', recipeId, 1);
      if (!add.ok) return { status: 400, body: { error: 'Рюкзак полон — освободите место' } };

      // chargeResources (а не payCost): requestId-дедуп списания + audit-лог,
      // как в соседних тратах. canPayCost выше уже дал человеческую ошибку.
      const charge = ac.chargeResources(user, cost, {
        actionType: 'equipment_craft',
        requestId: req.securityContext?.requestId,
        meta: { recipeId },
      });
      if (!charge.ok) return { status: 400, body: { error: charge.error } };
      const roll = rollEquipmentItem(enrichRecipe(recipe));
      user.equipmentRolls[recipeId] = roll;
      user.equipmentInventory.push(recipeId);
      questProgress(user, 'crafts');
      const item = {
        ...enrichRecipe(recipe),
        roll,
        bonus: roll.bonus,
        bonusText: formatCombatBonus(roll.bonus),
        power: roll.power,
        rolled: true,
      };
      const result = {
        status: 200,
        body: {
          user: publicState(user),
          item,
          costPaid: cost,
        },
      };
      markResult(result);
      await saveDataToDisk();
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.post('/api/equipment/equip', (req, res) => {
  const { userId, recipeId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  normalizeEquipment(user);

  const recipe = RECIPE_BY_ID[recipeId];
  if (!recipe) return res.status(400).json({ error: 'unknown recipe' });
  if (!user.equipmentInventory.includes(recipeId)) return res.status(400).json({ error: 'item not owned' });

  user.equipped[recipe.slot] = recipeId;
  saveDataToDisk();
  res.json({ user: publicState(user) });
});

app.post('/api/equipment/unequip', (req, res) => {
  const { userId, slot } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  normalizeEquipment(user);

  if (!user.equipped[slot]) return res.status(400).json({ error: 'slot empty' });
  delete user.equipped[slot];
  saveDataToDisk();
  res.json({ user: publicState(user) });
});

app.post('/api/equipment/sell', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { recipeId } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      normalizeEquipment(user);

      const recipe = RECIPE_BY_ID[recipeId];
      if (!recipe) return { status: 400, body: { error: 'unknown recipe' } };
      if (!user.equipmentInventory.includes(recipeId)) {
        return { status: 400, body: { error: 'Предмет не найден' } };
      }
      if (user.equipped[recipe.slot] === recipeId) {
        delete user.equipped[recipe.slot];
      }
      user.equipmentInventory = user.equipmentInventory.filter((id) => id !== recipeId);
      delete user.equipmentRolls[recipeId];
      backpackRemoveItem(user, 'equip', recipeId, 1);
      const gold = sellGoldForRecipe(recipe);
      user.resources.gold = (user.resources.gold || 0) + gold;
      const result = { status: 200, body: { user: publicState(user), gold, recipeId } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.post('/api/hero/levelup', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { heroUid } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      applyPassiveIncome(user);

      const hero = user.heroes.find(h => h.uid === heroUid);
      if (!hero) return { status: 404, body: { error: 'hero not found' } };
      if (hero.level >= 50) return { status: 400, body: { error: 'max level' } };

      const trainingDiscount = getResearchEffect(user, 'training');
      const cost = Math.round(heroLevelUpCost(hero.level) * (1 - trainingDiscount));
      const woodCost = heroLevelUpWood(cost);
      const charge = ac.chargeResources(user, { gold: cost, wood: woodCost }, {
        actionType: 'hero_levelup',
        requestId: req.securityContext?.requestId,
        meta: { heroUid },
      });
      if (!charge.ok) return { status: 400, body: { error: charge.error } };

      hero.level += 1;
      questProgress(user, 'heroLevelUps');
      const result = { status: 200, body: { user: publicState(user) } };
      markResult(result);
      await saveDataToDisk();
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.post('/api/hero/skill/upgrade', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { heroUid, slot, currency = 'crystals' } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      applyPassiveIncome(user);

      const hero  = user.heroes.find(h => h.uid === heroUid);
      if (!hero)  return { status: 404, body: { error: 'hero not found' } };
      const skill = hero.skills.find(s => s.slot === slot);
      if (!skill) return { status: 400, body: { error: 'no such skill' } };
      if (hero.level < skill.unlockLevel) return { status: 400, body: { error: 'skill locked' } };
      if ((skill.level || 0) >= MAX_SKILL_LEVEL) {
        return { status: 400, body: { error: `Максимальный уровень навыка — ${MAX_SKILL_LEVEL}`, costOptions: { maxed: true } } };
      }

      const labLevel = user.buildings.laboratoriya?.level || 1;
      const labDiscount = Math.min(0.6, labLevel * 0.04);
      const payCurrency = currency === 'gold' ? 'gold' : 'crystals';
      if (payCurrency === 'gold' && skill.level >= SKILL_GOLD_ALT_MAX_LEVEL) {
        return { status: 400, body: { error: 'Золотом можно улучшать только навыки до 3 уровня' } };
      }
      const baseCost = skillUpgradeCost(skill.level, payCurrency);
      const cost = Math.round(baseCost * (1 - labDiscount));
      const charge = ac.chargeResources(user, { [payCurrency]: cost }, {
        actionType: 'hero_skill_upgrade',
        requestId: req.securityContext?.requestId,
        meta: { heroUid, slot, currency: payCurrency },
      });
      if (!charge.ok) return { status: 400, body: { error: charge.error, costOptions: skillUpgradeCostOptions(skill.level) } };

      skill.level += 1;
      const result = {
        status: 200,
        body: {
          user: publicState(user),
          costPaid: cost,
          currency: payCurrency,
          labDiscountPct: Math.round(labDiscount * 100),
          nextCost: skillUpgradeCostOptions(skill.level),
        },
      };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.get('/api/hero/stats/config', (req, res) => {
  res.json(publicHeroStatsConfig());
});

app.post('/api/hero/stats/upgrade', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { heroUid, heroId, stat } = req.body;
      const uid = heroUid || heroId;
      if (!user) return { status: 404, body: { ok: false, error: 'not found' } };

      const lock = ac.assertActionAllowed(user, 'hero_upgrade');
      if (!lock.ok) return { status: 403, body: { ok: false, ...lock } };

      if (!uid || !stat || !STAT_KEYS.includes(stat)) {
        return { status: 400, body: { ok: false, error: 'invalid stat or heroId' } };
      }

      const hero = user.heroes.find((h) => h.uid === uid);
      if (!hero) return { status: 404, body: { ok: false, error: 'hero not found' } };

      applyPassiveIncome(user);
      ensureHeroStatLevels(hero);
      const currentLevel = hero.statLevels[stat];
      if (currentLevel >= MAX_STAT_LEVEL) {
        return { status: 400, body: { ok: false, error: 'max level' } };
      }

      const cost = upgradeCostFor(stat, currentLevel);
      const trainingDiscount = getResearchEffect(user, 'training');
      const scaledCost = {};
      Object.entries(cost).forEach(([k, v]) => {
        scaledCost[k] = Math.max(1, Math.round(v * (1 - trainingDiscount)));
      });
      const miss = findMissingResource(user, scaledCost);
      if (miss) {
        const missing = {};
        if (miss.invalid) {
          return { status: 400, body: { ok: false, error: `unknown resource: ${miss.key}` } };
        }
        missing[miss.key] = miss.need - miss.have;
        for (const [k, need] of Object.entries(scaledCost)) {
          const have = getResourceAmount(user, k);
          if (have < need) missing[k] = need - have;
        }
        return {
          status: 400,
          body: {
            ok: false,
            error: 'NOT_ENOUGH_RESOURCES',
            missing,
            message: insufficientCostError(user, scaledCost),
          },
        };
      }

      // chargeResources (а не payCost): requestId-дедуп списания + audit-лог.
      const charge = ac.chargeResources(user, scaledCost, {
        actionType: 'hero_stat_upgrade',
        requestId: req.securityContext?.requestId,
        meta: { heroUid: uid, stat },
      });
      if (!charge.ok) return { status: 400, body: { ok: false, error: charge.error } };
      hero.statLevels[stat] = currentLevel + 1;
      const newLevel = hero.statLevels[stat];
      questProgress(user, 'heroLevelUps');
      ac.runAntiAbuseChecks(user, 'hero_upgrade', req, { stat, level: newLevel });

      const result = {
        status: 200,
        body: {
          ok: true,
          hero: {
            ...hero,
            stats: statsAtLevel(hero),
            maxHp: heroMaxHp(hero, user.buildings.kazarma?.level || 1),
            statLevels: { ...hero.statLevels },
            statUpgrades: publicStatLevels(hero),
          },
          resources: {
            gold: Math.floor(user.resources.gold),
            wood: Math.floor(user.resources.wood),
            stone: Math.floor(user.resources.stone),
            iron: Math.floor(user.resources.iron || 0),
            crystals: Math.floor(user.resources.crystals),
          },
          upgradedStat: {
            stat,
            level: newLevel,
            bonus: getStatBonusValue(stat, newLevel),
            bonusLabel: getStatBonusLabel(stat, newLevel),
          },
          user: publicState(user),
        },
      };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

// ── Снаряжение лорда ──
function normalizeEquipment(user) {
  if (!user.equipped) user.equipped = {};
  if (!Array.isArray(user.equipmentInventory)) user.equipmentInventory = [];
  user.equipmentInventory = [...new Set(user.equipmentInventory.filter((id) => RECIPE_BY_ID[id]))];
  if (!user.equipmentRolls || typeof user.equipmentRolls !== 'object') user.equipmentRolls = {};
  if (user.backpackItems) {
    const owned = new Set(user.equipmentInventory);
    for (const key of Object.keys(user.backpackItems)) {
      if (!key.startsWith('equip:')) continue;
      const recipeId = key.slice('equip:'.length);
      if (!owned.has(recipeId)) delete user.backpackItems[key];
      else user.backpackItems[key] = 1;
    }
    for (const recipeId of owned) user.backpackItems[`equip:${recipeId}`] = 1;
  }
  // Миграция: старые фиксированные шмотки → mid-roll, чтобы UI/бой видели combat-статы.
  for (const recipeId of user.equipmentInventory) {
    if (user.equipmentRolls[recipeId]?.sharpen && user.equipmentRolls[recipeId]?.itemUid) continue;
    const recipe = RECIPE_BY_ID[recipeId];
    if (!recipe) continue;
    if (user.equipmentRolls[recipeId]?.bonus) {
      user.equipmentRolls[recipeId] = normalizeRoll(user.equipmentRolls[recipeId], recipe);
    } else {
      user.equipmentRolls[recipeId] = normalizeRoll({ bonus: midpointBonus(enrichRecipe(recipe)) }, recipe);
    }
    if (!user.equipmentRolls[recipeId].itemUid) {
      user.equipmentRolls[recipeId].itemUid = `eq_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    }
  }
}

function getRolledEquipBonus(user, recipeId) {
  normalizeEquipment(user);
  const recipe = RECIPE_BY_ID[recipeId];
  const roll = normalizeRoll(user.equipmentRolls?.[recipeId], recipe);
  if (roll) {
    user.equipmentRolls[recipeId] = roll;
    return roll.bonus || compactCombatBonus({});
  }
  return recipe ? midpointBonus(enrichRecipe(recipe)) : null;
}

function getRollData(user, recipeId) {
  normalizeEquipment(user);
  const recipe = RECIPE_BY_ID[recipeId];
  const roll = normalizeRoll(user.equipmentRolls?.[recipeId], recipe);
  if (roll) user.equipmentRolls[recipeId] = roll;
  return roll;
}

function getEquippedItems(user) {
  normalizeEquipment(user);
  const out = {};
  Object.entries(user.equipped).forEach(([slot, id]) => {
    if (!id) return;
    const recipe = RECIPE_BY_ID[id];
    if (!recipe) return;
    const base = enrichRecipe(recipe);
    const roll = getRollData(user, id);
    const bonus = roll?.bonus || base.bonus;
    out[slot] = {
      ...base,
      bonus,
      meta: roll?.meta || {},
      roll,
      bonusText: formatCombatBonus(bonus),
      rolled: true,
      power: roll?.power || 0,
    };
  });
  return out;
}

function applyEquipmentToTeam(team, user) {
  const equipped = getEquippedItems(user);
  const combatBonus = calcEquipStatBonus(equipped);
  const mods = combatBonusToFighterMods(combatBonus);
  const equipSpecials = aggregateEquipSpecials(equipped);
  const rollMeta = aggregateRollMeta(equipped);
  return team.map(f => ({
    ...f,
    stats: {
      str: f.stats.str + mods.stats.str,
      int: f.stats.int + mods.stats.int,
      sta: f.stats.sta + mods.stats.sta,
      agi: f.stats.agi + mods.stats.agi,
      acc: f.stats.acc + mods.stats.acc,
    },
    maxHp: f.maxHp + mods.flatHp,
    critChanceBonus: (f.critChanceBonus || 0) + mods.critChanceBonus,
    equipSpecials: sumEquipSpecials(sumEquipSpecials(f.equipSpecials || {}, equipSpecials), rollMeta),
  }));
}

function kuznitsaDiscount(user) {
  const lvl = user.buildings?.kuznitsa?.level || 1;
  return Math.min(0.6, (lvl - 1) * 0.04);
}

function applyCraftCost(cost, discount) {
  const out = {};
  Object.entries(cost).forEach(([k, v]) => {
    out[k] = Math.round(v * (1 - discount));
  });
  return out;
}

function applyBattleDmg(user, heroUids, severity = 1, outcome = {}) {
  // Every battle starts at full health. Clear legacy injury state rather than
  // applying synthetic damage unrelated to the actual combat result.
  heroUids.forEach(uid => {
    const h = user.heroes.find(h => h.uid === uid);
    if (!h) return;
    const maxHp = heroMaxHp(h, user.buildings?.kazarma?.level || 1, user);
    h.hp = maxHp;
    delete h.healAt;
  });
}

// Казарма даёт +ATK в любом бою, Арена даёт дополнительный бонус только в PvP,
// Институт добавляет Защиту (HP), Точность (крит) и Уклонение (AGI)
function allianceCombatBonusForUser(user) {
  if (!user?.guildId || !guilds[user.guildId]) return 0;
  const g = alliance.ensureAllianceGuild(guilds[user.guildId]);
  return (alliance.allianceCombatBonus(g) || 0) / 100;
}

function applyBuildingCombatBonus(team, buildings, isPvp, researchBonus = 0, vipBonus = 0, extra = {}) {
  const kazarmaBonus = 1 + ((buildings.kazarma?.level || 1) * 0.03);
  const arenaBonus   = isPvp ? 1 + ((buildings.arena?.level || 1) * 0.04) : 1;
  const allianceBonus = extra.allianceBonus || 0;
  // VIP combat bonus is PvE-only — ranked PvP must stay pay-to-win-free.
  const effectiveVip = isPvp ? 0 : vipBonus;
  const mult = kazarmaBonus * arenaBonus * (1 + researchBonus + effectiveVip + allianceBonus);
  const defMult = 1 + (extra.defense || 0);
  const accMult = 1 + (extra.precision || 0);
  const agiMult = 1 + (extra.evasion || 0);
  return team.map(f => ({
    ...f,
    stats: {
      ...f.stats,
      str: Math.round(f.stats.str * mult),
      int: Math.round(f.stats.int * mult),
      acc: Math.round(f.stats.acc * accMult),
      agi: Math.round(f.stats.agi * agiMult),
    },
    maxHp: f.maxHp ? Math.round(f.maxHp * defMult) : f.maxHp,
  }));
}

// ── Синергия отряда: 2+ героя одной стихии ИЛИ одной роли в команде дают бонус +8% (за каждый тип, суммируется) ──
// Парные классовые синергии (обещаны в тултипах CLASS_SYNERGY): дополняющие
// роли в одном отряде — танк прикрывает дамагеров, маг/лучник/конница добивают.
// +4% к str/int, складывается с однородной синергией.
const SYNERGY_ROLE_PAIRS = [
  ['tank', 'mage'], ['tank', 'archer'], ['tank', 'assassin'],
  ['mage', 'archer'], ['mage', 'cavalry'], ['archer', 'cavalry'],
];
function applySquadSynergy(team) {
  if (!team || team.length < 2) return team;
  const elemCounts = {};
  const roleCounts = {};
  team.forEach(h => {
    const el = h.element || 'neutral';
    if (el !== 'neutral') elemCounts[el] = (elemCounts[el] || 0) + 1;
    const role = h.role || inferRole(h.stats);
    roleCounts[role] = (roleCounts[role] || 0) + 1;
  });
  const hasElemSynergy = Object.values(elemCounts).some(c => c >= 2);
  const hasRoleSynergy = Object.values(roleCounts).some(c => c >= 2);
  const hasPairSynergy = SYNERGY_ROLE_PAIRS.some(([r1, r2]) => roleCounts[r1] && roleCounts[r2]);
  if (!hasElemSynergy && !hasRoleSynergy && !hasPairSynergy) return team;

  const mult = 1 + (hasElemSynergy ? 0.08 : 0) + (hasRoleSynergy ? 0.08 : 0) + (hasPairSynergy ? 0.04 : 0);
  return team.map(f => ({
    ...f,
    stats: { ...f.stats, str: Math.round(f.stats.str * mult), int: Math.round(f.stats.int * mult) },
    synergyBonus: Math.round((mult - 1) * 100), // отдаём фронту для честного отображения
  }));
}

function teamPowerSum(team) {
  return (team || []).reduce((s, h) => s + estimateBattlerPower(h), 0);
}

// heroUids передаётся, когда бой ведёт не боевой отряд, а конкретный отряд
// со вкладки «Герои» — например при захвате шахты вторым или третьим отрядом.
function buildPlayerBattleTeam(user, { isPvp = false, heroUids: forcedUids = null } = {}) {
  let heroUids = forcedUids;
  if (!heroUids) {
    const teamCheck = requireServerBattleTeam(user);
    if (!teamCheck.ok) {
      return { ok: false, error: teamCheck.error, code: teamCheck.code, status: teamCheck.status };
    }
    heroUids = teamCheck.heroUids;
  }
  let team = user.heroes
    .filter((h) => heroUids.includes(h.uid))
    .map((h) => heroToBattler(h, user.buildings.kazarma.level, user));
  if (!team.length) return { ok: false, error: 'no heroes selected', status: 400 };
  team = applyBuildingCombatBonus(team, user.buildings, isPvp, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat, {
    defense: getResearchEffect(user, 'defense'),
    precision: getResearchEffect(user, 'precision') + getAmuletEffect(user, 'seal_piercing'),
    evasion: getResearchEffect(user, 'evasion'),
    allianceBonus: allianceCombatBonusForUser(user),
  });
  team = applyEquipmentToTeam(team, user);
  team = applyCraftedBuffsToTeam(team, user);
  team = applySquadSynergy(team);
  return { ok: true, team, heroUids };
}

function buildBattleTeamSnapshot(user, { isPvp = false } = {}) {
  const teamCheck = requireServerBattleTeam(user);
  if (!teamCheck.ok) {
    return { ok: false, error: teamCheck.error, code: teamCheck.code, status: teamCheck.status };
  }
  const heroUids = teamCheck.heroUids;
  const base = user.heroes
    .filter((h) => heroUids.includes(h.uid))
    .map((h) => heroToBattler(h, user.buildings.kazarma.level, user));
  if (!base.length) return { ok: false, error: 'no heroes selected', status: 400 };

  const buildingOpts = {
    defense: getResearchEffect(user, 'defense'),
    precision: getResearchEffect(user, 'precision') + getAmuletEffect(user, 'seal_piercing'),
    evasion: getResearchEffect(user, 'evasion'),
  };
  const afterBuildings = applyBuildingCombatBonus(base, user.buildings, isPvp, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat, {
    ...buildingOpts,
    allianceBonus: allianceCombatBonusForUser(user),
  });
  const afterEquipment = applyEquipmentToTeam(afterBuildings, user);
  const afterCrafted = applyCraftedBuffsToTeam(afterEquipment, user);
  const final = applySquadSynergy(afterCrafted);
  const equipped = getEquippedItems(user);
  const kazarmaLvl = user.buildings?.kazarma?.level || 1;
  const arenaLvl = user.buildings?.arena?.level || 1;

  return {
    ok: true,
    heroUids,
    isPvp,
    power: {
      base: teamPowerSum(base),
      afterBuildings: teamPowerSum(afterBuildings),
      afterEquipment: teamPowerSum(afterEquipment),
      final: teamPowerSum(final),
      accountBattleTeam: battleTeamPower(user),
      deltas: {
        buildings: teamPowerSum(afterBuildings) - teamPowerSum(base),
        equipment: teamPowerSum(afterEquipment) - teamPowerSum(afterBuildings),
        synergy: teamPowerSum(final) - teamPowerSum(afterEquipment),
      },
    },
    bonuses: {
      buildings: {
        kazarmaLevel: kazarmaLvl,
        arenaLevel: arenaLvl,
        kazarmaAtkPct: Math.round(kazarmaLvl * 3),
        arenaAtkPct: isPvp ? Math.round(arenaLvl * 4) : 0,
      },
      research: {
        combat_power: getResearchEffect(user, 'combat_power'),
        defense: getResearchEffect(user, 'defense'),
        precision: getResearchEffect(user, 'precision'),
        evasion: getResearchEffect(user, 'evasion'),
      },
      vip: getVipTier(user).bonusCombat,
      equipment: {
        statBonus: calcEquipStatBonus(equipped),
        specials: aggregateEquipSpecials(equipped),
      },
      synergyPct: final[0]?.synergyBonus || 0,
    },
    heroes: final.map((h) => ({
      name: h.name,
      templateId: h.templateId,
      level: h.level,
      stars: h.stars,
      role: h.role,
      element: h.element,
      stats: h.stats,
      maxHp: h.maxHp,
      power: estimateBattlerPower(h),
      equipSpecials: h.equipSpecials || {},
      statBonuses: h.statBonuses || {},
      critChanceBonus: h.critChanceBonus || 0,
      synergyBonus: h.synergyBonus || 0,
    })),
  };
}

// ============================================================
//  СУНДУКИ — дроп из боёв, открытие через вкладку «Сундук»
// ============================================================
const CHEST_TYPES = {
  wood: { id: 'wood', name: 'Деревянный сундук' },
  iron: { id: 'iron', name: 'Железный сундук' },
  gold: { id: 'gold', name: 'Золотой сундук' },
  ...Object.fromEntries(
    Object.entries(BOSS_CHEST_TYPES).map(([id, c]) => [id, { id, name: c.name, icon: c.icon, isBossChest: true }]),
  ),
};

const CLASSIC_CHEST_IDS = new Set(['wood', 'iron', 'gold']);

// Какой ТИП сундука может выпасть на этаже (без учёта шанса).
function chestTypeForFloor(floor, isBoss) {
  if (isBoss) return 'gold';
  if (floor % 5 === 0) return 'iron';
  return 'wood';
}

// Шанс выпадения сундука в бою подземелья. Боссы (вехи) — гарантия; обычные
// этажи — вероятностный дроп, чтобы сундук не сыпался каждый раунд.
function chestDropChance(isBoss, isNewFloor) {
  if (isBoss && isNewFloor) return 1; // первый проход босса — гарантированный сундук
  return isNewFloor ? 0.5 : 0.22;     // остальное — шанс (повтор босса не фармится)
}

// Фактический дроп за победу на этаже (с учётом шанса). null = не выпал.
function chestDropForFloor(floor, isBoss, isNewFloor) {
  if (Math.random() >= chestDropChance(isBoss, isNewFloor)) return null;
  return chestTypeForFloor(floor, isBoss);
}

// Содержимое масштабируется от прогресса игрока, чтобы сундуки не устаревали
function rollChestRewards(user, chestId) {
  const tier = Math.max(1, user.pveTier || 1);
  const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
  const tierBand = tier < 15 ? 1 : tier < 35 ? 1.2 : 1.4;
  const rewards = { gold: 0, wood: 0, stone: 0, crystals: 0, heroDust: 0, summonCards: 0 };

  if (chestId === 'wood') {
    rewards.gold = Math.round((rand(280, 520) + tier * 45) * tierBand) * ECON_SCALE;
    rewards.wood = Math.round((rand(100, 180) + tier * 20) * tierBand) * ECON_SCALE;
    rewards.stone = Math.round((rand(80, 140) + tier * 15) * tierBand) * ECON_SCALE;
    rewards.heroDust = rand(6, 15); // 1.4.5: ×1.5 (было 4–10)
    if (Math.random() < 0.18) rewards.crystals = rand(3, 8);
  } else if (chestId === 'iron') {
    rewards.gold = Math.round((rand(820, 1450) + tier * 115) * tierBand) * ECON_SCALE;
    rewards.wood = Math.round((rand(260, 420) + tier * 45) * tierBand) * ECON_SCALE;
    rewards.stone = Math.round((rand(220, 340) + tier * 38) * tierBand) * ECON_SCALE;
    rewards.crystals = rand(8, 18);
    rewards.heroDust = rand(18, 38); // 1.4.5: ×1.5 (было 12–25)
    if (Math.random() < 0.3) rewards.summonCards = 1;
  } else if (chestId === 'gold') {
    rewards.gold = Math.round((rand(2200, 3900) + tier * 260) * tierBand) * ECON_SCALE;
    rewards.wood = Math.round((rand(620, 1020) + tier * 95) * tierBand) * ECON_SCALE;
    rewards.stone = Math.round((rand(520, 880) + tier * 85) * tierBand) * ECON_SCALE;
    rewards.crystals = rand(20, 45);
    rewards.heroDust = rand(45, 83); // 1.4.5: ×1.5 (было 30–55)
    rewards.summonCards = rand(1, 2);
  }
  // 1.3.5: сундуки давали слишком много базовых ресурсов — режем золото/дерево/
  // камень вдвое (кристаллы/пыль/карты не трогаем), чтобы не разгонять экономику.
  rewards.gold = Math.round(rewards.gold * 0.5);
  rewards.wood = Math.round(rewards.wood * 0.5);
  rewards.stone = Math.round(rewards.stone * 0.5);
  return rewards;
}

function applyChestRewards(user, rewards) {
  normalizeUserResources(user);
  const grantedCrystals = capRewardCrystals(user, rewards.crystals || 0);
  rewards.crystals = grantedCrystals;
  user.resources.gold += rewards.gold;
  user.resources.wood += rewards.wood;
  user.resources.stone += rewards.stone;
  user.resources.crystals += grantedCrystals;
  user.resources.summonCards = (user.resources.summonCards || 0) + rewards.summonCards;
  user.heroDust = (user.heroDust || 0) + rewards.heroDust;
}

app.post('/api/chest/open', async (req, res) => {
  try {
    const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
      const { chestId, count } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      if (!CHEST_TYPES[chestId]) return { status: 400, body: { error: 'Неизвестный тип сундука' } };

      const lock = ac.assertActionAllowed(user, 'rewards');
      if (!lock.ok) return { status: 403, body: lock };

      applyPassiveIncome(user);
      ensureUserMaterials(user);

      const requestId = req.securityContext?.requestId;

      if (isBossChestId(chestId)) {
        const openClaimId = `boss_chest_open_${requestId}_${chestId}`;
        const dup = ac.assertNotClaimed(user, 'boss_chest_open', openClaimId);
        if (!dup.ok) return { status: 400, body: dup };

        const result = openBossChest(user, chestId);
        if (!result.ok) return { status: 400, body: { error: result.error } };

        ensureAccountExpertise(user);
        const bloodRubiesDrop = rollBloodRubyDrop('boss_chest', user.expertise);
        if (bloodRubiesDrop > 0) addBloodRubies(user, bloodRubiesDrop, 'boss_chest');

        ac.recordClaim(user, 'boss_chest_open', openClaimId, { requestId, chestId });
        questProgress(user, 'chestsOpened', 1);
        ac.runAntiAbuseChecks(user, 'reward', req, { chestId, type: 'boss_chest' });
        await saveDataToDisk(user.id);

        const chestDef = CHEST_TYPES[chestId];
        return {
          status: 200,
          body: {
            chestId,
            chestName: chestDef?.name || chestId,
            isBossChest: true,
            drops: result.drops,
            bloodRubiesDrop,
            materials: { ...(user.materials || {}) },
            user: publicState(user),
          },
        };
      }

      if (!CLASSIC_CHEST_IDS.has(chestId)) {
        return { status: 400, body: { error: 'Неизвестный тип сундука' } };
      }

      const have = backpackCount(user, 'chest', chestId);
      const parsedCount = count == null ? 1 : parseBoundedInt(count, { min: 1, max: 10 });
      if (parsedCount == null) {
        return { status: 400, body: { error: 'Некорректное количество', code: 'INVALID_AMOUNT' } };
      }
      const toOpen = Math.min(parsedCount, have);
      if (have < 1) return { status: 400, body: { error: 'Нет такого сундука в рюкзаке' } };

      const openClaimId = `chest_open_${requestId}`;
      const dup = ac.assertNotClaimed(user, 'chest_open', openClaimId);
      if (!dup.ok) return { status: 400, body: dup };

      const total = { gold: 0, wood: 0, stone: 0, crystals: 0, heroDust: 0, summonCards: 0 };
      const opened = [];
      for (let i = 0; i < toOpen; i++) {
        const r = rollChestRewards(user, chestId);
        opened.push(r);
        for (const k of Object.keys(total)) total[k] += r[k];
      }
      backpackRemoveItem(user, 'chest', chestId, toOpen);
      ensureAccountExpertise(user);
      const scaledTotal = scaleRewardsByAccountTalents({
        gold: total.gold,
        wood: total.wood,
        stone: total.stone,
        crystals: total.crystals,
        summonCards: total.summonCards,
        heroDust: total.heroDust,
      }, user.expertise);
      ac.applyResourceChange(user, scaledTotal, {
        actionType: 'chest_open',
        requestId,
        meta: { chestId, count: toOpen, openClaimId },
      });
      const chestRubyKey = chestId === 'gold' ? 'chest_gold' : chestId === 'iron' ? 'chest_iron' : 'chest_wood';
      let bloodRubiesDrop = 0;
      for (let i = 0; i < toOpen; i++) {
        bloodRubiesDrop += rollBloodRubyDrop(chestRubyKey, user.expertise);
      }
      if (bloodRubiesDrop > 0) addBloodRubies(user, bloodRubiesDrop, chestRubyKey);
      ac.recordClaim(user, 'chest_open', openClaimId, { requestId, chestId, count: toOpen });
      questProgress(user, 'chestsOpened', toOpen);
      ac.runAntiAbuseChecks(user, 'reward', req, { chestId, count: toOpen });
      await saveDataToDisk(user.id);

      return { status: 200, body: { chestId, chestName: CHEST_TYPES[chestId].name, opened: toOpen, rewards: scaledTotal, bloodRubiesDrop, perChest: opened, user: publicState(user) } };
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

function resolveBossTier(ctx) {
  if (ctx.worldIdx != null && ctx.stageIdx === 9) return 'enhanced';
  if (ctx.floor != null && ctx.floor % 30 === 0) return 'world';
  return 'normal';
}

function grantBossChestDrop(user, bossTier) {
  const chestId = rollBossChestType(bossTier);
  const add = backpackAddItem(user, 'chest', chestId, 1);
  if (!add.ok) return null;
  const chestDef = publicCraftConfig().bossChests[chestId];
  return { id: chestId, name: chestDef?.name || chestId, bossTier };
}

registerBattleRoutes(app, {
  users,
  ac,
  publicState,
  saveDataToDisk,
  applyPassiveIncome,
  pickPvpOpponent,
  listPvpOpponents,
  previewPvpOpponent,
  ensurePvpSeasonUser,
  pveDifficulty,
  avgBattleTeamLevel,
  buildPveEnemies,
  enemyPreviewFromTeam,
  battleBackgroundTheme,
  chestDropForFloor,
  chestTypeForFloor,
  chestDropChance,
  CHEST_TYPES,
  requireServerBattleTeam,
  heroToBattler,
  applyBuildingCombatBonus,
  applyEquipmentToTeam,
  applySquadSynergy,
  getResearchEffect,
  getVipTier,
  getAmuletEffect,
  simulateBattle,
  applyBattleDmg,
  questProgress,
  addLordXpServer,
  LORD_XP_PER_BATTLE,
  updateMapProgressOnWin,
  recordTokenEvent,
  scaleRewardsByAccountTalents,
  ensureAccountExpertise,
  rollBloodRubyDrop,
  addBloodRubies,
  resolvePveRubyContext,
  backpackAddItem,
  grantBossChestDrop,
  resolveBossTier,
  appendBattleLog,
  findUser,
  resolveBattleTeamUids,
  getArenaEnergy,
  msUntilNextArenaEnergy,
  applyPvpSeasonOutcome,
  currentSeasonCombatModifier,
  buildEnemyHeroTeam,
  ensureUserMaterials,
  capRewardCrystals,
  buildPlayerBattleTeam,
  buildBattleTeamSnapshot,
  buildCombatReport,
  awardAllianceGlory: (user, source) => alliance.awardAllianceGlory(user, source, guilds, user?.guildId),
  spawnAllianceChest: (guild, reason, rewards) => alliance.spawnAllianceChest(guild, reason, rewards),
  allianceCombatBonusForUser: (u) => allianceCombatBonusForUser(u),
  consumeCraftBuffBattle,
  addMaterial,
  rollBeastLeatherFromBoss,
});

app.get('/api/craft/config', (_req, res) => {
  res.json({
    ...enrichedCraftConfig(),
    converters: RESOURCE_MATERIAL_CONVERTERS,
    sellPrices: MATERIAL_SELL_GOLD,
    sellRatio: MATERIAL_SELL_RATIO,
    reforgeCost: REFORGE_COMMON_COST,
    epicReforgeCost: REFORGE_EPIC_COST,
    dustExchangeCost: DUST_EXCHANGE_COST,
    dustExchangeReward: DUST_EXCHANGE_REWARD,
    craftedItemEffects: publicCraftedItemEffects(),
  });
});

// Обмен ресурсов замка на материалы кузницы отключён: он делал материалы
// бесконечными (золото/дерево есть всегда), обесценивая и сундуки боссов, и
// покупку материалов. Материалы теперь добываются боями или покупаются.
app.post('/api/craft/convert-resource', (_req, res) => {
  res.status(410).json({
    error: 'Обмен ресурсов на материалы отключён. Материалы выпадают из сундуков боссов.',
    code: 'RESOURCE_CONVERT_DISABLED',
  });
});

app.post('/api/craft/reforge', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { materialId, times } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      ensureUserMaterials(user);
      const forged = reforgeCommonMaterials(user, materialId, times);
      if (!forged.ok) return { status: 400, body: { error: forged.error } };
      const result = { status: 200, body: { results: forged.results, user: publicState(user) } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.post('/api/craft/reforge-epic', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { materialId, targetMaterialId, times } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      ensureUserMaterials(user);
      const forged = reforgeRareToEpic(user, materialId, targetMaterialId, times);
      if (!forged.ok) return { status: 400, body: { error: forged.error } };
      const result = { status: 200, body: { ...forged, user: publicState(user) } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.post('/api/craft/sell-material', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { materialId, amount } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      ensureUserMaterials(user);
      const sold = sellMaterials(user, materialId, amount);
      if (!sold.ok) return { status: 400, body: { error: sold.error } };
      const result = { status: 200, body: { gold: sold.gold, user: publicState(user) } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.post('/api/dust/exchange', async (req, res) => {
  try {
    const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
      if (!user) return { status: 404, body: { error: 'not found' } };
      const result = dustExchange(user);
      if (!result.ok) return { status: 400, body: { error: result.error } };
      await saveDataToDisk(user.id);
      return { status: 200, body: { reward: result.reward, user: publicState(user) } };
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.post('/api/castle/invest', async (req, res) => {
  try {
    const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
      if (!user) return { status: 404, body: { error: 'not found' } };
      applyPassiveIncome(user);
      const result = startCastleInvestment(user);
      if (!result.ok) return { status: 400, body: { error: result.error } };
      await saveDataToDisk(user.id);
      return { status: 200, body: { until: result.until, user: publicState(user) } };
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.get('/api/shop/status/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const deals = getDailyDeals().map((d) => {
    const pkg = SHOP_CATALOG[d.packId];
    return {
      ...d,
      name: pkg?.name || d.packId,
      icon: pkg?.icon || '🛒',
      desc: pkg?.desc || '',
      give: pkg?.give || {},
      price: applyPriceDiscount(pkg?.price || {}, d.discount, d.packId),
      originalPrice: pkg?.price || {},
    };
  });
  // Внутриигровой золотой магазин: каталог пакетов + состояние кулдаунов
  // (hero_shards — 1/день, material_starter — 1/3 дня). Пакеты за алмазы
  // (isCrystalPurchase) отключены и в UI не показываются.
  const now = Date.now();
  const packs = Object.entries(SHOP_CATALOG)
    .filter(([, pkg]) => !pkg.isCrystalPurchase)
    .map(([id, pkg]) => {
      const cooldownMs = (pkg.cooldownDays || 0) * 24 * 60 * 60 * 1000;
      const lastAt = user.shopPackLastAt?.[id] || 0;
      const cooldownUntil = cooldownMs && lastAt && lastAt + cooldownMs > now
        ? lastAt + cooldownMs
        : null;
      return {
        id,
        price: pkg.price,
        give: pkg.give,
        cooldownDays: pkg.cooldownDays || 0,
        cooldownUntil,
      };
    });
  res.json({ deals, packs });
});

function executeMaterialCraft(user, recipeId) {
  ensureUserMaterials(user);
  normalizeEquipment(user);

  const recipe = getRecipeById(recipeId);
  if (!recipe) return { ok: false, status: 400, error: 'Неизвестный рецепт' };

  if (!canPayMaterials(user, recipe.cost)) {
    return { ok: false, status: 400, error: insufficientMaterialsError(user, recipe.cost) };
  }

  if (recipe.outputType === 'equip') {
    const equipRecipe = RECIPE_BY_ID[recipe.outputId];
    if (!equipRecipe) return { ok: false, status: 400, error: 'Снаряжение не найдено' };
    if (user.equipmentInventory.includes(recipe.outputId)) {
      return { ok: false, status: 409, error: 'Такой предмет уже создан. Продайте его перед повторным крафтом.' };
    }
    const add = backpackAddItem(user, 'equip', recipe.outputId, 1);
    if (!add.ok) return { ok: false, status: 400, error: 'Рюкзак полон — освободите место' };
    payMaterials(user, recipe.cost);
    const roll = rollEquipmentItem(enrichRecipe(equipRecipe));
    user.equipmentRolls[recipe.outputId] = roll;
    if (!user.equipmentInventory.includes(recipe.outputId)) {
      user.equipmentInventory.push(recipe.outputId);
    }
    questProgress(user, 'crafts');
    return {
      ok: true,
      recipeId,
      itemName: recipe.name,
      outputType: recipe.outputType,
      outputId: recipe.outputId,
      item: {
        ...enrichRecipe(equipRecipe),
        roll,
        bonus: roll.bonus,
        bonusText: formatCombatBonus(roll.bonus),
        power: roll.power,
        rolled: true,
      },
      costPaid: recipe.cost,
    };
  } else if (recipe.outputType === 'crafted') {
    const add = backpackAddItem(user, 'crafted', recipe.outputId, 1);
    if (!add.ok) return { ok: false, status: 400, error: 'Рюкзак полон — освободите место' };
    payMaterials(user, recipe.cost);
  } else {
    return { ok: false, status: 400, error: 'Неизвестный тип результата' };
  }

  questProgress(user, 'crafts');
  return {
    ok: true,
    recipeId,
    itemName: recipe.name,
    outputType: recipe.outputType,
    outputId: recipe.outputId,
    costPaid: recipe.cost,
  };
}

app.post('/api/craft/create', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { recipeId } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };

      const lock = ac.assertActionAllowed(user, 'rewards');
      if (!lock.ok) return { status: 403, body: lock };

      applyPassiveIncome(user);
      const crafted = executeMaterialCraft(user, recipeId);
      if (!crafted.ok) return { status: crafted.status || 400, body: { error: crafted.error } };

      const result = { status: 200, body: { ...crafted, user: publicState(user) } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.post('/api/craft/material', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { recipeId } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };

      const lock = ac.assertActionAllowed(user, 'rewards');
      if (!lock.ok) return { status: 403, body: lock };

      applyPassiveIncome(user);
      const crafted = executeMaterialCraft(user, recipeId);
      if (!crafted.ok) return { status: crafted.status || 400, body: { error: crafted.error } };

      const result = { status: 200, body: { ...crafted, user: publicState(user) } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.post('/api/crafted/use', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { itemId } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };

      const lock = ac.assertActionAllowed(user, 'rewards');
      if (!lock.ok) return { status: 403, body: lock };

      applyPassiveIncome(user);
      ensureCraftBuffs(user);
      const used = useCraftedItem(user, itemId);
      if (!used.ok) return { status: 400, body: { error: used.error } };

      const result = { status: 200, body: { ...used, user: publicState(user) } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

const IS_DEV_SERVER = process.env.NODE_ENV !== 'production'
  && process.env.DEV_TOOLS !== '0';

app.post('/api/dev/boss-victory', (req, res) => {
  if (!IS_DEV_SERVER) return res.status(403).json({ error: 'Dev only' });

  const { userId, tier, bossType, chestId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  applyPassiveIncome(user);
  ensureUserMaterials(user);

  let drop = null;
  if (chestId && isBossChestId(chestId)) {
    const add = backpackAddItem(user, 'chest', chestId, 1);
    if (add.ok) {
      const chestDef = publicCraftConfig().bossChests[chestId];
      drop = { id: chestId, name: chestDef?.name || chestId };
    }
  } else {
    const bossTier = ['normal', 'enhanced', 'world'].includes(tier)
      ? tier
      : (['normal', 'enhanced', 'world'].includes(bossType) ? bossType : 'normal');
    drop = grantBossChestDrop(user, bossTier);
  }

  saveDataToDisk();
  res.json({ tier: tier || bossType || 'normal', chestDrop: drop, user: publicState(user) });
});

// ============================================================
//  ГИЛЬДИИ  +  ПОДЗЕМЕЛЬЕ (совместный рейд-босс)
// ============================================================
const guilds = {};        // guildId -> guild object
guildsRef = guilds;        // связываем с автосохранением, объявленным выше

// Повтор операции при STORAGE_CONFLICT: перечитываем игрока из KV и
// выполняем валидацию+мутацию+сохранение заново (см. backend/save-retry.js).
const { createConflictRetry } = require('./save-retry');
const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile });
// Идемпотентность выдачи: повтор requestId возвращает сохранённый ответ
// без повторной выдачи (см. backend/request-replay.js).
const { createRequestReplay } = require('./request-replay');
const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });

// Ошибка сохранения после исчерпания retry — честный 503 клиенту.
// (function declaration — хойстится, доступна роутам, зарегистрированным выше.)
function respondPersistError(res, e) {
  if (e?.code === 'STORAGE_CONFLICT') {
    return res.status(503).json({ error: 'Конфликт сохранения. Повторите действие.', code: 'STORAGE_CONFLICT' });
  }
  console.error('⚠️  route persist:', e.message);
  return res.status(503).json({ error: 'Прогресс не удалось сохранить. Повторите действие.', code: 'PERSISTENCE_FAILED' });
}

registerBuildingRoutes(app, {
  users,
  guilds,
  ac,
  publicState,
  saveDataToDisk,
  withConflictRetry,
  withIdempotentResult,
  applyPassiveIncome,
  BUILDINGS_META,
  MAX_BUILDING_LEVEL,
  MAX_CASTLE_LEVEL,
  getResourceAmount,
  notEnoughRes,
  upgradeCost,
  buildingUpgradeDuration,
  castleUpgradeDuration,
  getResearchEffect,
  freeConstructionSlot,
  activeConstructionQueues,
  autoClaimConstruction,
  autoClaimResearch,
  requiredCastleLevelForBuilding,
  castleGateError,
  speedupCost,
  ensureCastleTreasury,
  donateTreasuryPoints,
  CASTLE_DONATE_MIN,
  CASTLE_DONATE_DAILY_CAP,
  normalizeResourceKey,
  addLordXpServer,
  publicCastleTreasury,
});

const GUILD_MAX_MEMBERS = 20;
const GUILD_EMBLEMS = ['🛡️','⚔️','🐉','🦅','🔥','⚡','💀','👑','🌙','🗡️'];

const RAID_BOSS_CYCLE_MS = 7 * 24 * 60 * 60 * 1000;
const RAID_BOSS_ACTIVE_MS = 4 * 24 * 60 * 60 * 1000;
// Текущий первый рейд открыт сразу; далее Вархан возвращается раз в неделю.
const RAID_BOSS_EPOCH = Date.UTC(2026, 6, 12);

function newRaidBoss(level) {
  const maxHp = Math.round(80000 * Math.pow(1.35, level - 1));
  const cycle = Math.max(0, Math.floor((Date.now() - RAID_BOSS_EPOCH) / RAID_BOSS_CYCLE_MS));
  const startsAt = RAID_BOSS_EPOCH + cycle * RAID_BOSS_CYCLE_MS;
  return {
    level,
    name: 'Вархан, Кровавый Колосс',
    icon: '/images/alliance/boss/varkhan-battle.webp',
    cycle,
    startsAt,
    endsAt: startsAt + RAID_BOSS_ACTIVE_MS,
    maxHp,
    hp: maxHp,
    damageLog: {},   // userId -> total damage dealt this cycle
    defeatedCount: 0,
  };
}

function refreshRaidBoss(guild, now = Date.now()) {
  const cycle = Math.max(0, Math.floor((now - RAID_BOSS_EPOCH) / RAID_BOSS_CYCLE_MS));
  if (!guild.boss || guild.boss.cycle !== cycle) guild.boss = newRaidBoss(Math.max(1, guild.boss?.level || 1));
  guild.boss.active = now >= guild.boss.startsAt && now < guild.boss.endsAt && guild.boss.hp > 0;
  guild.boss.nextStartsAt = guild.boss.startsAt + RAID_BOSS_CYCLE_MS;
  return guild.boss;
}

function createGuild(name, icon, ownerId, opts = {}) {
  const id = 'g_' + Math.random().toString(36).slice(2, 9);
  const emblem = opts.emblem || alliance.defaultEmblem(icon);
  guilds[id] = {
    id,
    name: (name || 'Безымянный Альянс').slice(0, 24),
    icon: emblem.symbol || icon || GUILD_EMBLEMS[0],
    tag: alliance.validateTag(opts.tag) || alliance.validateTag(name) || 'AOB',
    emblem,
    joinMode: opts.joinMode || alliance.JOIN_MODES.OPEN,
    minLordLevel: opts.minLordLevel ?? 1,
    ownerId,
    members: [ownerId],
    createdAt: Date.now(),
    level: 1,
    gloryXp: 0,
    buildings: { council_hall: 1, barracks: 1, treasury: 1, academy: 1 },
    tech: {},
    memberRoles: { [ownerId]: alliance.ALLIANCE_ROLES.MAGISTER },
    memberStats: { [ownerId]: { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() } },
    applications: [],
    treasury: { gold: 0, wood: 0, stone: 0, iron: 0 },
    helpRequests: [],
    chests: [],
    activeWar: null,
    warHistory: [],
    boss: newRaidBoss(1),
    _allianceV2: true,
  };
  return guilds[id];
}

function publicGuild(guild) {
  refreshRaidBoss(guild);
  return alliance.publicAlliance(alliance.ensureAllianceGuild(guild), users, heroPower);
}

// Список гильдий для просмотра/вступления
app.get('/api/guild/list', (req, res) => {
  const list = Object.values(guilds)
    .filter((g) => g.id)
    .map((g) => {
      const ag = alliance.ensureAllianceGuild(g);
      return {
        id: g.id,
        name: g.name,
        tag: ag.tag,
        icon: ag.emblem?.symbol || g.icon,
        emblem: ag.emblem,
        memberCount: g.members.length,
        maxMembers: alliance.maxMembersForAlliance(ag),
        bossLevel: g.boss.level,
        level: ag.level,
        joinMode: ag.joinMode,
        minLordLevel: ag.minLordLevel,
      };
    })
    .sort((a, b) => b.memberCount - a.memberCount);
  res.json({ guilds: list });
});

// Инфо о своей гильдии
app.get('/api/guild/mine/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!user.guildId || !guilds[user.guildId]) return res.json({ guild: null });
  res.json({ guild: publicGuild(guilds[user.guildId]) });
});

// Создать альянс
app.post('/api/guild/create', async (req, res) => {
  try {
    const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
      const { name, icon, tag, emblem, joinMode } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      // Только реально существующая гильдия блокирует создание. «Висячий» guildId
      // (гильдия пропала из хранилища — напр. после clobber blob'а на serverless)
      // самоисцеляем: чистим ссылку, чтобы игрок не застревал между «создай заново»
      // (mine/guildOf видят null) и «already in guild» (старый guard видел truthy).
      if (user.guildId && guilds[user.guildId]) return { status: 400, body: { error: 'already in guild' } };
      if (user.guildId && !guilds[user.guildId]) user.guildId = null;
      if (!name || !name.trim()) return { status: 400, body: { error: 'name required' } };

      alliance.ensureUserAllianceFields(user);
      const lordLevel = user.lordLevel || 1;
      const freeCreate = lordLevel >= alliance.CREATE_FREE_LORD_LEVEL;
      if (!freeCreate) {
        const charge = ac.chargeResources(user, { crystals: alliance.CREATE_COST_CRYSTALS }, {
          actionType: 'guild_create',
          requestId: req.securityContext?.requestId,
        });
        if (!charge.ok) {
          return {
            status: 400,
            body: {
              error: `Нужно ${alliance.CREATE_COST_CRYSTALS}💎 или уровень Лорда ${alliance.CREATE_FREE_LORD_LEVEL}+`,
              code: 'ALLIANCE_CREATE_COST',
            },
          };
        }
      }

      const guild = createGuild(name.trim(), icon, user.id, { tag, emblem, joinMode });
      user.guildId = guild.id;
      await saveDataToDisk(user.id);
      return { status: 200, body: { guild: publicGuild(guild), user: publicState(user) } };
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

// Вступить в альянс
app.post('/api/guild/join', (req, res) => {
  const { userId, guildId } = req.body;
  const user = users[userId];
  const guild = guilds[guildId];
  if (!user) return res.status(404).json({ error: 'user not found' });
  if (!guild) return res.status(404).json({ error: 'guild not found' });
  if (user.guildId) return res.status(400).json({ error: 'already in guild' });

  const ag = alliance.ensureAllianceGuild(guild);
  if ((user.lordLevel || 1) < (ag.minLordLevel || 1)) {
    return res.status(400).json({ error: `Минимальный уровень Лорда: ${ag.minLordLevel}` });
  }
  if (guild.members.length >= alliance.maxMembersForAlliance(ag)) {
    return res.status(400).json({ error: 'guild full' });
  }

  if (ag.joinMode === alliance.JOIN_MODES.APPLICATION) {
    if ((ag.applications || []).some((a) => a.userId === userId)) {
      return res.status(400).json({ error: 'Заявка уже отправлена' });
    }
    ag.applications.push({ userId, at: Date.now() });
    saveDataToDisk();
    return res.json({ pending: true, message: 'Заявка отправлена' });
  }

  guild.members.push(userId);
  user.guildId = guild.id;
  ag.memberRoles[userId] = alliance.ALLIANCE_ROLES.RECRUIT;
  ag.memberStats[userId] = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
  saveDataToDisk();
  res.json({ guild: publicGuild(guild) });
});

// Покинуть гильдию
app.post('/api/guild/leave', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const guild = guilds[user.guildId];
  if (!guild) return res.status(400).json({ error: 'not in a guild' });

  guild.members = guild.members.filter(id => id !== userId);
  user.guildId = null;

  // передаём владение следующему участнику, если владелец ушёл
  if (guild.ownerId === userId && guild.members.length > 0) {
    guild.ownerId = guild.members[0];
  }
  // если гильдия опустела — удаляем
  if (guild.members.length === 0) {
    delete guilds[guild.id];
  }

  saveDataToDisk();
  res.json({ ok: true });
});

// Атаковать гильд-босса подземелья
const GUILD_BOSS_COOLDOWN_MS = 60 * 1000;
const GUILD_BOSS_DAILY_MAX = 5;

app.post('/api/guild/boss/attack', (req, res) => {
  const { userId } = req.body;
  const user = req.gameUser || users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const guild = guilds[user.guildId];
  if (!guild) return res.status(400).json({ error: 'not in a guild' });

  const teamCheck = requireServerBattleTeam(user);
  if (!teamCheck.ok) return res.status(teamCheck.status).json({ error: teamCheck.error, code: teamCheck.code });

  const now = Date.now();
  const boss = refreshRaidBoss(guild, now);
  if (!boss.active) {
    return res.status(409).json({ error: boss.hp <= 0 ? 'Босс уже повержен. Новый рейд начнётся позже' : 'Рейдовый босс сейчас отсутствует', code: 'GUILD_BOSS_INACTIVE' });
  }
  user.guildBossStats = user.guildBossStats || { lastAt: 0, dailyCount: 0, dailyDate: '' };
  const today = new Date().toISOString().slice(0, 10);
  if (user.guildBossStats.dailyDate !== today) {
    user.guildBossStats.dailyCount = 0;
    user.guildBossStats.dailyDate = today;
  }
  if (user.guildBossStats.dailyCount >= GUILD_BOSS_DAILY_MAX) {
    return res.status(429).json({ error: 'Дневной лимит ударов по боссу исчерпан', code: 'GUILD_BOSS_DAILY_LIMIT' });
  }
  if (now - (user.guildBossStats.lastAt || 0) < GUILD_BOSS_COOLDOWN_MS) {
    const waitSec = Math.ceil((GUILD_BOSS_COOLDOWN_MS - (now - user.guildBossStats.lastAt)) / 1000);
    return res.status(429).json({ error: `Подождите ${waitSec} сек перед следующим ударом`, code: 'GUILD_BOSS_COOLDOWN' });
  }

  applyPassiveIncome(user);

  const built = buildPlayerBattleTeam(user, { isPvp: false });
  if (!built.ok) return res.status(built.status || 400).json({ error: built.error, code: built.code });
  const { team: buffedTeamSyn, heroUids } = built;

  const bossTeam = [{
    name: boss.name,
    stats: { str: 40 + boss.level * 22, int: 20 + boss.level * 14, sta: 60 + boss.level * 30, agi: 15 + boss.level * 8, acc: 15 + boss.level * 8 },
    maxHp: boss.hp, // текущее HP босса — общий пул на всю гильдию
    role: 'boss',
    level: 99,
    skills: [
      { slot: 1, name: 'Кровокованный раскол', icon: '🪓', unlockLevel: 1, damagePct: 175, healPct: 0, cooldown: 2, level: Math.min(20, boss.level) },
      { slot: 2, name: 'Цепи погибели', icon: '⛓️', unlockLevel: 1, damagePct: 120, healPct: 0, cooldown: 3, level: Math.min(20, boss.level) },
    ],
  }];

  const result = simulateBattle(buffedTeamSyn, bossTeam, null, {
    seed: crypto.randomBytes(8).toString('hex'),
  });
  applyBattleDmg(user, heroUids, 0.7, { won: true });

  // Считаем реальный урон, нанесённый боссу в этом бою (по логу — все удары от игрока по цели-боссу)
  const dmgDealt = result.log
    .filter(e => e.target === boss.name)
    .reduce((s, e) => s + e.damage, 0);

  const actualDmg = Math.min(dmgDealt, boss.hp);
  boss.hp = Math.max(0, boss.hp - dmgDealt);
  boss.damageLog[userId] = (boss.damageLog[userId] || 0) + actualDmg;

  let defeated = false;
  let rewardAll = null;
  let bossChestDrop = null;

  if (boss.hp <= 0) {
    defeated = true;
    boss.defeatedCount += 1;
    rewardAll = { gold: (500 + boss.level * 150) * ECON_SCALE, crystals: 10 + boss.level * 2, bloodRubies: 15 + boss.level * 3 };
    Object.keys(boss.damageLog).forEach(uid => {
      const m = users[uid];
      if (!m) return;
      m.resources.gold     += rewardAll.gold;
      m.resources.crystals += capRewardCrystals(m, rewardAll.crystals);
      addBloodRubies(m, rewardAll.bloodRubies, 'guild_boss_kill');
    });
    ensureUserMaterials(user);
    bossChestDrop = grantBossChestDrop(user, 'enhanced');
    boss.active = false;
  }

  const reward = { gold: Math.round(actualDmg / 8) * ECON_SCALE, crystals: capRewardCrystals(user, Math.round(actualDmg / 300)) };
  user.resources.gold     += reward.gold;
  user.resources.crystals += reward.crystals;

  const bossAttackId = `guild_boss_${userId}_${now}`;
  user.guildBossStats.lastAt = now;
  user.guildBossStats.dailyCount += 1;
  alliance.awardAllianceGlory(user, 'boss_hit', guilds, guild.id);
  recordTokenEvent(user, 'guild_boss', bossAttackId, { damage: actualDmg });
  ac.runAntiAbuseChecks(user, 'battle', req, { route: 'guild_boss', damage: actualDmg, defeated });
  // Сохраняем не только атакующего, но и всех из damageLog — при убийстве
  // босса им уже начислены rewardAll, а босс в guild blob умирает персистентно.
  // При CAS-конфликте чужого профиля persistMiddleware ответит честным 503
  // (без молчаливого «успеха»), конфликтный профиль перечитывается свежим.
  saveDataToDisk(userId, ...Object.keys(boss.damageLog));

  res.json({
    result,
    reward,
    damageDealt: actualDmg,
    bossAttackId,
    defeated,
    rewardAll,
    bossChestDrop,
    attacksRemaining: Math.max(0, GUILD_BOSS_DAILY_MAX - user.guildBossStats.dailyCount),
    guild: publicGuild(guild),
    user: publicState(user),
  });
});

registerAllianceRoutes(app, {
  users,
  guilds,
  heroPower,
  publicState,
  saveDataToDisk,
  requireServerBattleTeam,
  buildPlayerBattleTeam,
  simulateBattle,
  applyBattleDmg,
  withIdempotentResult,
  respondPersistError,
  BUILDINGS: ALLIANCE_BUILDINGS,
  TECH_TREE: ALLIANCE_TECH_TREE,
});

// ============================================================
//  PvP СЕЗОН И РЕЙТИНГ АРЕНЫ
// ============================================================
app.get('/api/pvp/season/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  ensurePvpSeasonUser(user);
  res.json({
    season: publicSeasonState(user),
    countdownLabel: formatSeasonCountdown(publicSeasonState(user).msRemaining),
  });
});

app.get('/api/pvp/leaderboard', async (req, res) => {
  const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));
  // На KV собираем всех игроков из индекса, накрывая свежими in-memory копиями.
  let pool = users;
  try {
    const all = await storage.loadAllUsers();
    if (all) pool = { ...all, ...users };
  } catch (e) {
    console.error('⚠️  loadAllUsers pvp leaderboard:', e.message);
  }
  const leaderboard = buildPvpLeaderboard(pool, heroPower, limit);
  res.json({ leaderboard, season: currentSeasonInfo() });
});

app.post('/api/pvp/season/claim', (req, res) => {
  const { userId, tierId, track = 'free' } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const lock = ac.assertActionAllowed(user, 'rewards');
  if (!lock.ok) return res.status(403).json(lock);
  ensurePvpSeasonUser(user);

  const normalizedTrack = ['free', 'premium', 'elite'].includes(track) ? track : 'free';
  const result = claimSeasonTier(user, tierId, normalizedTrack);
  if (!result.ok) return res.status(result.status || 400).json({ error: result.error });

  const dup = ac.assertNotClaimed(user, 'season_tier', result.claimId);
  if (!dup.ok) return res.status(400).json(dup);

  applySeasonTierClaim(user, tierId, normalizedTrack);
  const requestId = req.securityContext?.requestId;
  ac.applyResourceChange(user, result.reward, {
    actionType: 'season_tier_claim',
    requestId,
    meta: { tierId, seasonId: user.seasonId, claimId: result.claimId, track: normalizedTrack },
  });
  ac.recordClaim(user, 'season_tier', result.claimId, { requestId, tierId, track: normalizedTrack });
  ac.runAntiAbuseChecks(user, 'reward', req, { tierId, track: normalizedTrack });
  saveDataToDisk();

  res.json({
    tierId,
    track: normalizedTrack,
    reward: result.reward,
    season: publicSeasonState(user),
    user: publicState(user),
  });
});

// ── Дневной сезонный пропуск (Season Pass) ─────────────────────────────
const SEASON_GEAR_BY_RARITY = {};
for (const r of CRAFT_RECIPES) {
  (SEASON_GEAR_BY_RARITY[r.rarity] = SEASON_GEAR_BY_RARITY[r.rarity] || []).push(r);
}

function grantSeasonGear(user, rarity) {
  normalizeEquipment(user);
  const owned = new Set(user.equipmentInventory || []);
  const pool = (SEASON_GEAR_BY_RARITY[rarity] || []).filter((recipe) => !owned.has(recipe.id));
  if (!pool.length) {
    const fallbackDust = rarity === 'legendary' ? 250 : rarity === 'epic' ? 120 : 50;
    user.heroDust = (user.heroDust || 0) + fallbackDust;
    return { fallbackDust };
  }
  const recipe = pool[Math.floor(Math.random() * pool.length)];
  const add = backpackAddItem(user, 'equip', recipe.id, 1);
  if (!add.ok) {
    user.heroDust = (user.heroDust || 0) + 30; // рюкзак полон — компенсация пылью
    return { fallbackDust: 30 };
  }
  const roll = rollEquipmentItem(enrichRecipe(recipe));
  user.equipmentRolls[recipe.id] = roll;
  user.equipmentInventory.push(recipe.id);
  return { id: recipe.id, name: recipe.name, rarity };
}

/** Выдаёт одну награду пропуска (ресурсы + герой + шмот). */
function grantSeasonPassReward(user, reward, requestId, meta) {
  const out = { resources: {}, hero: null, gear: null };
  const resDelta = {};
  for (const k of ['gold', 'wood', 'stone', 'crystals', 'heroDust', 'summonCards']) {
    if (reward[k]) resDelta[k] = reward[k];
  }
  if (Object.keys(resDelta).length) {
    ac.applyResourceChange(user, resDelta, { actionType: 'season_pass_claim', requestId, meta });
    out.resources = resDelta;
  }
  if (reward.bloodRubies) {
    const grantedRubies = addBloodRubies(user, reward.bloodRubies, 'season_pass');
    out.resources.bloodRubies = grantedRubies;
  }
  if (reward.hero) {
    const tpl = pickFromRarityPool(reward.hero);
    if (tpl) {
      const added = addHeroToUser(user, tpl);
      out.hero = { templateId: tpl.id, name: tpl.name, rarity: reward.hero, isDuplicate: !!added.isDuplicate };
    }
  }
  if (reward.gear) out.gear = grantSeasonGear(user, reward.gear);
  return out;
}

app.get('/api/season-pass/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  ensureSeasonPassUser(user);
  res.json({ seasonPass: publicSeasonPass(user), user: publicState(user) });
});

app.post('/api/season-pass/buy', async (req, res) => {
  try {
    const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
      const { tier } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      ensureSeasonPassUser(user);
      if (!['gold', 'diamond'].includes(tier)) return { status: 400, body: { error: 'Неизвестный пропуск' } };

      const current = user.seasonPass.tier;
      if (current === tier || (current === 'diamond')) {
        return { status: 400, body: { error: 'Пропуск уже активен' } };
      }
      const price = passPrice(tier);
      // Если у игрока Gold и он покупает Diamond — берём разницу.
      const cost = (current === 'gold' && tier === 'diamond') ? Math.max(0, price - passPrice('gold')) : price;
      const charge = ac.chargeResources(user, { crystals: cost }, {
        actionType: 'season_pass_buy',
        requestId: req.securityContext?.requestId,
        meta: { tier },
      });
      if (!charge.ok) return { status: 400, body: { error: charge.error } };

      user.seasonPass.tier = tier;
      await saveDataToDisk(user.id);
      return { status: 200, body: { tier, seasonPass: publicSeasonPass(user), user: publicState(user) } };
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.post('/api/season-pass/claim', (req, res) => {
  const { userId, day, track = 'free' } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const lock = ac.assertActionAllowed(user, 'rewards');
  if (!lock.ok) return res.status(403).json(lock);
  ensureSeasonPassUser(user);

  const check = canClaimSeasonPass(user, day, track);
  if (!check.ok) return res.status(check.status || 400).json({ error: check.error });

  const info = seasonPassInfo();
  const claimId = `seasonpass_${info.seasonPassId}_${track}_${check.day}`;
  const dup = ac.assertNotClaimed(user, 'season_pass', claimId);
  if (!dup.ok) return res.status(400).json(dup);

  const requestId = req.securityContext?.requestId;
  const granted = grantSeasonPassReward(user, check.reward, requestId, { claimId, day: check.day, track });
  markSeasonPassClaimed(user, check.day, track);
  ac.recordClaim(user, 'season_pass', claimId, { requestId, day: check.day, track });
  saveDataToDisk();

  res.json({ day: check.day, track, reward: check.reward, granted, seasonPass: publicSeasonPass(user), user: publicState(user) });
});

app.post('/api/season-pass/claim-all', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const lock = ac.assertActionAllowed(user, 'rewards');
  if (!lock.ok) return res.status(403).json(lock);
  ensureSeasonPassUser(user);

  const pending = pendingSeasonPassClaims(user);
  if (!pending.length) return res.status(400).json({ error: 'Нет доступных наград' });

  const requestId = req.securityContext?.requestId;
  const grantedList = [];
  for (const p of pending) {
    const granted = grantSeasonPassReward(user, p.reward, requestId, { day: p.day, track: p.track, bulk: true });
    markSeasonPassClaimed(user, p.day, p.track);
    grantedList.push({ day: p.day, track: p.track, granted });
  }
  saveDataToDisk();

  res.json({ claimedCount: pending.length, granted: grantedList, seasonPass: publicSeasonPass(user), user: publicState(user) });
});

registerLeaderboardRoutes(app, {
  users,
  getGuilds: () => guilds,
  heroPower,
  ac,
  publicState,
  saveDataToDisk,
  storage,
});

registerSocialRoutes(app, {
  users,
  ac,
  publicState,
  saveDataToDisk,
  storage,
  heroPower,
});

// ============================================================
//  КОЛЕСО ФОРТУНЫ
// ============================================================
const WHEEL_SEGMENTS = [
  { id:'gold_s',  label:`${200 * ECON_SCALE} 🪙`,   weight:28, reward:{ gold:200 * ECON_SCALE } },
  { id:'gold_m',  label:`${650 * ECON_SCALE} 🪙`,   weight:16, reward:{ gold:650 * ECON_SCALE } },
  { id:'wood',    label:`${300 * ECON_SCALE} 🪵`,   weight:18, reward:{ wood:300 * ECON_SCALE } },
  { id:'stone',   label:`${250 * ECON_SCALE} 🪨`,   weight:18, reward:{ stone:250 * ECON_SCALE } },
  { id:'cryst_s', label:'3 💎',     weight:10, reward:{ crystals:3 } },
  { id:'cryst_m', label:'8 💎',     weight:7,  reward:{ crystals:8 } },
  { id:'cryst_l', label:'15 💎',    weight:2,  reward:{ crystals:15 } },
  { id:'jackpot', label:'💥 ДЖЕКПОТ 30💎', weight:1, reward:{ crystals:30, gold:1200 * ECON_SCALE } },
];
const WHEEL_COOLDOWN_MS = 20 * 60 * 60 * 1000; // 20 часов на бесплатный спин (чуть меньше суток — прощает опоздание)

function isWheelEnabled() {
  return process.env.WHEEL_ENABLED === '1';
}

function rollWheelSegment() {
  const total = WHEEL_SEGMENTS.reduce((s, seg) => s + seg.weight, 0);
  let roll = Math.random() * total;
  for (const seg of WHEEL_SEGMENTS) {
    roll -= seg.weight;
    if (roll <= 0) return seg;
  }
  return WHEEL_SEGMENTS[0];
}

app.get('/api/wheel/status/:userId', (req, res) => {
  if (!isWheelEnabled()) return res.status(404).json({ error: 'not found' });
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const msLeft = Math.max(0, (user.lastSpinAt || 0) + WHEEL_COOLDOWN_MS - Date.now());
  res.json({
    segments: WHEEL_SEGMENTS.map(s => ({ id:s.id, label:s.label })),
    freeReady: msLeft <= 0,
    msLeft,
    paidSpinEnabled: false, // платный спин отключён, цены нет — клиенту не отдаём заглушку
  });
});

app.post('/api/wheel/spin', (req, res) => {
  if (!isWheelEnabled()) return res.status(404).json({ error: 'not found' });
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const msLeft = (user.lastSpinAt || 0) + WHEEL_COOLDOWN_MS - Date.now();
  const isFree = msLeft <= 0;
  const requestId = req.securityContext?.requestId;

  if (!isFree) {
    return res.status(400).json({ error: 'Платный спин отключён. Дождитесь бесплатного.' });
  }
  user.lastSpinAt = Date.now();

  const segment = rollWheelSegment();
  const r = { ...segment.reward };
  if (r.crystals) r.crystals = Math.round(r.crystals * (1 + getResearchEffect(user, 'fortune')));
  if (r.crystals) r.crystals = capRewardCrystals(user, r.crystals);
  const rewardDeltas = {};
  if (r.gold) rewardDeltas.gold = r.gold;
  if (r.wood) rewardDeltas.wood = r.wood;
  if (r.stone) rewardDeltas.stone = r.stone;
  if (r.crystals) rewardDeltas.crystals = r.crystals;
  if (Object.keys(rewardDeltas).length > 0) {
    ac.applyResourceChange(user, rewardDeltas, {
      actionType: 'wheel_spin_reward',
      requestId,
      meta: { segmentId: segment.id, wasFree: isFree },
    });
  }

  saveDataToDisk();
  res.json({
    segmentId: segment.id,
    reward: r,
    wasFree: isFree,
    user: publicState(user),
  });
});

// ============================================================
//  DEBUG — только для тестирования, потом можно убрать
// ============================================================
app.post('/api/debug/give-resources', (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ error: 'not found' });
  }
  const { userId, gold=0, wood=0, stone=0, crystals=0, bloodRubies=0 } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  user.resources.gold     += gold;
  user.resources.wood     += wood;
  user.resources.stone    += stone;
  user.resources.crystals += crystals;
  if (bloodRubies) addBloodRubies(user, bloodRubies, 'debug');
  res.json({ user: publicState(user) });
});

app.get('/api/debug/user/:userId', async (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ error: 'not found' });
  }
  const userId = String(req.params.userId || '');
  const user = users[userId] || await findUser(userId);
  if (!user) return res.status(404).json({ error: 'not found' });
  ensureAccountExpertise(user);
  ensureSolanaUser(user);
  const kvUser = storage.useKv ? await storage.loadUser(userId) : null;
  const wallet = user.solana?.walletAddress || null;
  const claimHistoryCount = (user.solana?.rewardHistory || []).length + (user.solana?.txHistory || []).length;
  res.json({
    userId: user.id,
    existsInKV: storage.useKv ? !!kvUser : false,
    storageProvider: storage.getStorageMode(),
    level: user.lordLevel || 1,
    exp: user.lordXp || 0,
    resources: {
      ...(user.resources || {}),
      diamonds: user.resources?.crystals || 0,
      bloodRubies: user.bloodRubies || 0,
    },
    diamonds: user.resources?.crystals || 0,
    bloodRubies: user.bloodRubies || 0,
    heroesCount: user.heroes?.length || 0,
    heroes: (user.heroes || []).map((h) => ({ uid: h.uid, templateId: h.templateId, level: h.level, stars: h.stars })),
    activeHero: user.activeHeroId || null,
    battleTeam: user.battleTeam || [],
    expertise: user.expertise || {},
    towerProgress: {
      towerFloor: user.towerFloor || 0,
      pveTier: user.pveTier || 0,
    },
    walletAddress: wallet ? `${wallet.slice(0, 6)}...${wallet.slice(-4)}` : null,
    claimHistoryCount,
    claimHistoryRawCount: Object.keys(user.solana?.claimedRewards || {}).length,
    updatedAt: user.updatedAt || user.lastUpdate || null,
  });
});

app.get('/api/debug/storage', async (_req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ error: 'not found' });
  }
  let ping = { ok: false, error: 'ping_failed' };
  try {
    ping = await storage.pingStorage();
  } catch (e) {
    ping = { ok: false, error: e.message };
  }
  const mode = storage.getStorageMode();
  res.json({
    ok: true,
    storageProvider: mode,
    useKv: storage.useKv,
    vercel: storage.IS_VERCEL,
    fallbackMemoryEnabled: mode === 'memory-only',
    kvConfigured: !!storage.useKv,
    storageInfo: storage.getStorageInfo(),
    ping,
    env: {
      KV_REST_API_URL: !!process.env.KV_REST_API_URL || !!process.env.UPSTASH_REDIS_REST_URL,
      KV_REST_API_TOKEN: !!process.env.KV_REST_API_TOKEN || !!process.env.UPSTASH_REDIS_REST_TOKEN,
      VERCEL: !!process.env.VERCEL,
      NODE_ENV: process.env.NODE_ENV || 'development',
    },
  });
});

function restoreCatalogHeroes(user) {
  const { purgeInvalidHeroes, syncHeroFromTemplate } = require('./hero-migration');
  const validIds = new Set(HERO_TEMPLATES.map((t) => t.id));
  const byId = Object.fromEntries(HERO_TEMPLATES.map((t) => [t.id, t]));

  const removed = purgeInvalidHeroes(user, validIds);
  for (const hero of user.heroes || []) {
    syncHeroFromTemplate(hero, byId[hero.templateId]);
  }

  let added = 0;
  const addedIds = [];
  for (const tpl of HERO_TEMPLATES) {
    const already = (user.heroes || []).some((h) => h.templateId === tpl.id);
    if (already) continue;
    addHeroToUser(user, tpl);
    added += 1;
    addedIds.push(tpl.id);
  }
  ensureBattleTeam(user);
  return {
    removed,
    added,
    addedIds,
    heroesCount: user.heroes?.length || 0,
  };
}

/** Синхронизация каталога после обновления — только навыки/имена, без удаления героев. */
function ensureCatalogSync(user) {
  const catalogVersion = heroesConfig.version || 1;
  const migrationCtx = {
    validIds: new Set(HERO_TEMPLATES.map((t) => t.id)),
    heroNameById: Object.fromEntries(HERO_TEMPLATES.map((t) => [t.id, t.name])),
    portraitById: HERO_PORTRAIT_BY_ID,
    templatesById: Object.fromEntries(HERO_TEMPLATES.map((t) => [t.id, t])),
  };

  const { snapshotHeroRoster, reconcileHeroRoster, recoverHeroRosterIfNeeded } = require('./hero-migration');
  snapshotHeroRoster(user);
  reconcileHeroRoster(user, migrationCtx);
  const recovered = recoverHeroRosterIfNeeded(user, migrationCtx);

  if ((user.catalogSyncVersion || 0) >= catalogVersion) return recovered;

  user.catalogSyncVersion = catalogVersion;
  if (recovered) {
    console.log(`♻️  Игрок ${user.id}: восстановлен ростер после обновления каталога v${catalogVersion}`);
  }
  return recovered;
}

app.post('/api/debug/restore-new-heroes', (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ error: 'not found' });
  }
  const { userId } = req.body || {};
  const user = users[String(userId || '')];
  if (!user) return res.status(404).json({ error: 'not found' });

  const result = restoreCatalogHeroes(user);
  user.heroMigrationVersion = require('./hero-migration').HERO_MIGRATION_VERSION;
  saveDataToDisk();
  res.json({
    ok: true,
    userId: user.id,
    catalogVersion: heroesConfig.version,
    ...result,
    user: publicState(user),
  });
});

// ============================================================
//  УРОВЕНЬ ЗАМКА (шлюз для остального)
// ============================================================

app.post('/api/castle/treasury/claim', (req, res) => {
  const { userId, milestoneId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const lock = ac.assertActionAllowed(user, 'rewards');
  if (!lock.ok) return res.status(403).json(lock);

  const treasury = ensureCastleTreasury(user);
  const milestone = CASTLE_TREASURY_MILESTONES.find((m) => m.id === milestoneId);
  if (!milestone) return res.status(400).json({ error: 'Неизвестная награда казны' });
  if (treasury.points < milestone.points) {
    return res.status(400).json({ error: 'Недостаточно очков казны за неделю' });
  }
  if ((treasury.claimedMilestones || []).includes(milestoneId)) {
    return res.status(400).json({ error: 'Награда уже получена' });
  }

  const claimId = `castle_treasury_${treasury.weekKey}_${milestoneId}`;
  const dup = ac.assertNotClaimed(user, 'castle_treasury', claimId);
  if (!dup.ok) return res.status(400).json(dup);

  treasury.claimedMilestones.push(milestoneId);
  const requestId = req.securityContext?.requestId;
  ac.applyResourceChange(user, milestone.reward, {
    actionType: 'castle_treasury_claim',
    requestId,
    meta: { milestoneId, claimId },
  });
  ac.recordClaim(user, 'castle_treasury', claimId, { requestId, milestoneId });
  saveDataToDisk();
  res.json({ milestoneId, reward: milestone.reward, treasury: publicCastleTreasury(user), user: publicState(user) });
});

// ============================================================
//  ИССЛЕДОВАТЕЛЬСКИЙ ИНСТИТУТ
// ============================================================
app.get('/api/research/list/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const unlocked = (user.castleLevel || 1) >= RESEARCH_UNLOCK_CASTLE_LVL;
  const nodes = RESEARCH_NODES.map(n => {
    const tier = (user.research && user.research[n.id]) || 0;
    return {
      ...n,
      tier,
      maxed: tier >= n.maxTier,
      nextCost: tier < n.maxTier ? researchCost(n, tier) : null,
      currentEffect: tier * n.effectPerTier,
    };
  });
  res.json({ nodes, unlocked, unlockCastleLevel: RESEARCH_UNLOCK_CASTLE_LVL, categories: RESEARCH_CATEGORIES });
});

app.post('/api/research/upgrade', async (req, res) => {
  try {
    const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
      const { nodeId } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      if ((user.castleLevel || 1) < RESEARCH_UNLOCK_CASTLE_LVL) {
        return { status: 400, body: castleGateError(RESEARCH_UNLOCK_CASTLE_LVL) };
      }
      applyPassiveIncome(user);
      autoClaimResearch(user);
      if (user.researchQueue) return { status: 400, body: { error: 'Исследование уже идёт', queue: user.researchQueue } };

      const node = RESEARCH_NODES.find(n => n.id === nodeId);
      if (!node) return { status: 400, body: { error: 'unknown node' } };

      const tier = (user.research && user.research[nodeId]) || 0;
      if (tier >= node.maxTier) return { status: 400, body: { error: 'max tier' } };

      const cost = researchCost(node, tier);
      const resKey = node.costRes;
      const have = getResourceAmount(user, resKey);
      if (have < cost) return { status: 400, body: { error: notEnoughRes(resKey, cost, have), missingResource: resKey } };

      user.resources[node.costRes] -= cost;
      const duration = researchUpgradeDuration(tier);
      user.researchQueue = { nodeId, targetTier: tier+1, finishAt: Date.now() + duration*1000 };
      if (user.guildId && guilds[user.guildId]) {
        // pushHelpRequest идемпотентен по (userId, kind): повтор при retry
        // заменяет заявку, а не плодит дубли в guild blob.
        alliance.pushHelpRequest(user, alliance.ensureAllianceGuild(guilds[user.guildId]), 'research', nodeId);
      }

      await saveDataToDisk(user.id);
      return { status: 200, body: { user: publicState(user) } };
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.post('/api/research/claim', async (req, res) => {
  try {
    const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
      if (!user) return { status: 404, body: { error: 'not found' } };
      const q = user.researchQueue;
      if (!q || Date.now() < q.finishAt) return { status: 400, body: { error: 'not ready' } };

      const claimId = `research_${q.nodeId}_${q.targetTier}_${q.finishAt}`;
      const dup = ac.assertNotClaimed(user, 'research', claimId);
      if (!dup.ok) return { status: 409, body: dup };

      const claimed = autoClaimResearch(user);
      if (!claimed) return { status: 400, body: { error: 'not ready' } };

      ac.recordClaim(user, 'research', claimId, {
        requestId: req.securityContext?.requestId,
        nodeId: claimed.nodeId,
        targetTier: claimed.targetTier,
      });
      await saveDataToDisk(user.id);
      return { status: 200, body: { claimed, user: publicState(user) } };
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

// ============================================================
//  ТЕРРИТОРИЯ (шахты без алмазов + расширение + автосбор)
// ============================================================

app.get('/api/territory/status/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);
  const caps = { wood: woodCapFor(user), stone: stoneCapFor(user) };
  const helpers = territoryHelpers();
  res.json({
    territory: user.territory || {},
    territorySlots: user.territorySlots || { gold: 2, wood: 2, stone: 2, iron: 2 },
    maxSlots: TERRITORY_MAX_SLOTS,
    incomeComparison: territoryIncomeComparison(user.buildings, user.territorySlots),
    collectBonus: territoryCollectBonus(user, caps),
    territoryStats: publicTerritoryState(user, helpers),
    warehouseFillPct: {
      wood: caps.wood > 0 ? Math.round((user.resources.wood || 0) / caps.wood * 100) : 0,
      stone: caps.stone > 0 ? Math.round((user.resources.stone || 0) / caps.stone * 100) : 0,
    },
  });
});

app.post('/api/territory/expand', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { resType: rawResType, resource } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      const resType = normalizeResourceKey(rawResType || resource);
      if (!resType || !TERRITORY_TYPES[resType]) {
        return { status: 400, body: { error: unknownResourceTypeError(rawResType || resource) } };
      }

      const slots = user.territorySlots[resType] || 2;
      if (slots >= TERRITORY_MAX_SLOTS) return { status: 400, body: { error: 'max slots' } };

      const cost = territoryExpandCost(slots);
      const charge = ac.chargeResources(user, { gold: cost }, {
        actionType: 'territory_expand',
        requestId: req.securityContext?.requestId,
        meta: { resType },
      });
      if (!charge.ok) return { status: 400, body: { error: charge.error } };

      user.territorySlots[resType] = slots + 1;
      const result = { status: 200, body: { user: publicState(user) } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

// Превью атаки на участок — создаёт battle session (как waves/pve)
app.post('/api/territory/attack-preview', async (req, res) => {
  const { userId, slotKey, resType: rawResType, resource, slotIndex } = req.body;
  const user = req.gameUser || users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const resType = normalizeResourceKey(rawResType || resource);
  if (!resType || !TERRITORY_TYPES[resType]) {
    return res.status(400).json({ error: unknownResourceTypeError(rawResType || resource) });
  }

  const maxSlots = user.territorySlots?.[resType] || 2;
  const parsedSlot = parseTerritorySlotKey(slotKey, resType, maxSlots);
  if (!parsedSlot.ok) return res.status(400).json({ error: parsedSlot.error });
  if (parsedSlot.value.index !== slotIndex) {
    return res.status(400).json({ error: 'slotIndex does not match slotKey' });
  }

  const ownedCount = Object.values(user.territory || {}).filter(
    (s) => s?.claimed && s.resType === resType,
  ).length;
  const slotAlreadyOwned = user.territory?.[slotKey]?.claimed;
  if (!slotAlreadyOwned && ownedCount >= maxSlots) {
    return res.status(400).json({ error: 'Достигнут лимит участков для этого ресурса' });
  }

  const squadCheck = ts.requireFreeSquad(user, req.body.squadIndex);
  if (!squadCheck.ok) return res.status(squadCheck.status).json({ error: squadCheck.error, code: squadCheck.code });

  const session = await ac.createPveBattleSession(user, {
    type: 'territory',
    slotKey,
    resType,
    slotIndex,
    squadIndex: Number(req.body.squadIndex),
  });
  saveDataToDisk();
  res.json({
    battleId: session.battleId,
    battleExpiresAt: session.expiresAt,
    slotKey,
    resType,
    slotIndex,
  });
});

// Атака на участок (побеждаем "стража", захватываем)
app.post('/api/territory/attack', async (req, res) => {
  const { userId, slotKey, resType: rawResType, resource, slotIndex, battleId } = req.body;
  const user = req.gameUser || users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!battleId) {
    return res.status(400).json({ error: 'battleId required — обновите превью атаки', code: 'BATTLE_ID_REQUIRED' });
  }

  const resType = normalizeResourceKey(rawResType || resource);
  if (!resType || !TERRITORY_TYPES[resType]) {
    return res.status(400).json({ error: unknownResourceTypeError(rawResType || resource) });
  }

  const maxSlots = user.territorySlots?.[resType] || 2;
  const parsedSlot = parseTerritorySlotKey(slotKey, resType, maxSlots);
  if (!parsedSlot.ok) return res.status(400).json({ error: parsedSlot.error });
  if (parsedSlot.value.index !== slotIndex) {
    return res.status(400).json({ error: 'slotIndex does not match slotKey' });
  }

  const ownedCount = Object.values(user.territory || {}).filter(
    (s) => s?.claimed && s.resType === resType,
  ).length;
  const slotAlreadyOwned = user.territory?.[slotKey]?.claimed;
  if (!slotAlreadyOwned && ownedCount >= maxSlots) {
    return res.status(400).json({ error: 'Достигнут лимит участков для этого ресурса' });
  }

  const squadCheck = ts.requireFreeSquad(user, req.body.squadIndex);
  if (!squadCheck.ok) return res.status(squadCheck.status).json({ error: squadCheck.error, code: squadCheck.code });

  const sessionResult = await ac.consumePveBattleSession(user, battleId);
  if (!sessionResult.ok) return res.status(400).json(sessionResult);
  if (sessionResult.session.type !== 'territory') {
    return res.status(400).json({ error: 'Неверный тип сессии боя', code: 'BATTLE_TYPE_MISMATCH' });
  }
  if (
    sessionResult.session.slotKey !== slotKey
    || sessionResult.session.resType !== resType
    || sessionResult.session.slotIndex !== slotIndex
  ) {
    return res.status(400).json({ error: 'Участок не совпадает с сессией боя', code: 'BATTLE_SLOT_MISMATCH' });
  }

  applyPassiveIncome(user);
  ac.runAntiAbuseChecks(user, 'battle', req, { route: 'territory', battleId, slotKey });

  const built = buildPlayerBattleTeam(user, { isPvp: false, heroUids: squadCheck.heroUids });
  if (!built.ok) return res.status(built.status || 400).json({ error: built.error, code: built.code });
  const { team: buffedSyn, heroUids } = built;

  // Внутри шахты — не одинокий страж, а логово: ур.1 средние монстры,
  // ур.2 сильные. Состав и сила берутся из TERRITORY_GUARD_TIERS.
  const tier = territoryGuardTier(slotIndex);
  const type = TERRITORY_TYPES[resType];
  const lordScale = 1 + (user.lordLevel || 1) * 0.02;
  const guardName = TERRITORY_GUARD_NAMES[slotIndex % TERRITORY_GUARD_NAMES.length];
  const guard = Array.from({ length: tier.count }, (_, i) => {
    const nameIdx = (slotIndex + i) % TERRITORY_GUARD_NAMES.length;
    const sm = tier.statMult * (i === 0 ? 1 : 0.85);
    return {
      name: i === 0 ? guardName : TERRITORY_GUARD_NAMES[nameIdx],
      role: i === 0 ? 'tank' : 'dps',
      // Боевой спрайт из имеющихся монстров — без него страж был чёрным квадратом.
      monsterId: TERRITORY_GUARD_MONSTERS[nameIdx % TERRITORY_GUARD_MONSTERS.length],
      unitType: 'monster',
      level: Math.round(tier.levelBase + i * 2),
      stats: {
        str: Math.round((48 + i * 6) * sm), int: Math.round(30 * sm), sta: Math.round((62 + i * 5) * sm),
        agi: Math.round(28 * sm), acc: Math.round(28 * sm),
      },
      maxHp: Math.round(type.guardBaseHp * tier.hpMult * (i === 0 ? 1 : 0.8) * lordScale),
      skills: [
        { slot: 1, name: 'Удар стража', unlockLevel: 1, damagePct: 130, healPct: 0, cooldown: 2, level: 6 },
        { slot: 3, name: 'Стойка', desc: 'Raises own DEF', unlockLevel: 1, damagePct: 0, healPct: 0, durationTurns: 2, cooldown: 3, level: 4 },
      ],
    };
  });

  const result = simulateBattle(buffedSyn, guard, null, { seed: sessionResult.session.seed });
  applyBattleDmg(user, heroUids, 0.5, { won: result.winner === 'A' });
  if (result.winner === 'A') { user.wins = (user.wins||0)+1; user.heroDust = (user.heroDust||0) + 3; } else user.losses = (user.losses||0)+1; // 1.4.5: пыль ×1.5 (было +2)

  let captured = false;
  let captureReward = 0;
  if (result.winner === 'A') {
    captured = true;
    user.territory = user.territory || {};
    user.territory[slotKey] = { claimed: true, claimedAt: Date.now(), resType, squadIndex: Number(req.body.squadIndex) };
    captureReward = Math.round(territoryRate(slotIndex) * 0.5);
    ac.applyResourceChange(user, { [resType]: captureReward }, {
      actionType: 'territory_capture_reward',
      requestId: req.securityContext?.requestId,
      meta: { slotKey, resType },
    });
    addLordXpServer(user, 20);
  }

  ac.recordClaim(user, 'battle', battleId, { requestId: req.securityContext?.requestId, territory: true, captured });
  saveDataToDisk();
  res.json({
    result,
    captured,
    captureReward: captured ? { resource: resType, amount: captureReward } : null,
    battleMeta: { mode: 'territory', resType, slotIndex, guardName, captured, battleId },
    user: publicState(user),
  });
});

app.post('/api/territory/collect-all', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const collectAllToday = getDailyCounter(user, 'territoryCollectAll');
  if (collectAllToday >= TERRITORY_COLLECT_ALL_DAILY_MAX) {
    return res.status(429).json({
      error: 'Дневной лимит сбора со всех участков исчерпан',
      code: 'TERRITORY_COLLECT_ALL_DAILY_LIMIT',
      dailyCap: TERRITORY_COLLECT_ALL_DAILY_MAX,
    });
  }

  applyPassiveIncome(user);
  const helpers = territoryHelpers();
  const collected = {};
  let slotsCollected = 0;
  const requestId = req.securityContext?.requestId;

  for (const [slotKey, slot] of Object.entries(user.territory || {})) {
    if (!slot?.claimed) continue;
    const resType = normalizeResourceKey(slot.resType);
    if (!resType || !TERRITORY_TYPES[resType]) continue;
    const amount = computeManualCollectAmount(user, slot, resType, helpers, slotIndexFromKey(slotKey));
    if (amount <= 0) continue;
    collected[resType] = (collected[resType] || 0) + amount;
    slot.claimedAt = Date.now();
    slotsCollected += 1;
  }

  if (Object.keys(collected).length > 0) {
    ac.applyResourceChange(user, collected, {
      actionType: 'territory_collect_all',
      requestId,
      meta: { slotsCollected },
    });
  }

  if (slotsCollected > 0) {
    bumpDailyCounter(user, 'territoryCollectAll');
    questProgress(user, 'territoryCollects');
  }
  saveDataToDisk();

  res.json({ collected, slotsCollected, user: publicState(user) });
});

app.post('/api/territory/collect', (req, res) => {
  const { userId, slotKey } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const slot = user.territory && user.territory[slotKey];
  if (!slot || !slot.claimed) return res.status(400).json({ error: 'not captured' });

  const resType = normalizeResourceKey(slot.resType);
  if (!resType || !TERRITORY_TYPES[resType]) {
    return res.status(400).json({ error: unknownResourceTypeError(slot.resType) });
  }

  applyPassiveIncome(user);
  const amount = computeManualCollectAmount(user, slot, resType, territoryHelpers(), slotIndexFromKey(slotKey));
  if (amount <= 0) return res.json({ amount: 0, user: publicState(user) });

  ac.applyResourceChange(user, { [resType]: amount }, {
    actionType: 'territory_collect',
    requestId: req.securityContext?.requestId,
    meta: { slotKey, resType },
  });
  slot.claimedAt = Date.now();
  slot.resType = resType;
  questProgress(user, 'territoryCollects');
  saveDataToDisk();

  res.json({ amount, user: publicState(user) });
});

// Отзыв отряда с шахты. Досрочно — часть добытого сгорает: до 2 ч теряется
// 50%, на 3-м часу 35%, на последнем 25%. Отработавший полный цикл отряд
// уходит без потерь и забирает всё.
app.post('/api/territory/release', (req, res) => {
  const { userId, slotKey } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const slot = user.territory?.[slotKey];
  if (!slot?.claimed) {
    if (user.territory) delete user.territory[slotKey];
    return res.json({ collected: null, penaltyPct: 0, user: publicState(user) });
  }

  applyPassiveIncome(user);
  const resType = normalizeResourceKey(slot.resType);
  const penaltyPct = recallPenaltyPct(slot);
  let paid = 0;
  if (resType && TERRITORY_TYPES[resType]) {
    const pending = computeManualCollectAmount(
      user, slot, resType, territoryHelpers(), slotIndexFromKey(slotKey),
    );
    paid = Math.floor(pending * (1 - penaltyPct));
    if (paid > 0) {
      ac.applyResourceChange(user, { [resType]: paid }, {
        actionType: 'territory_recall',
        requestId: req.securityContext?.requestId,
        meta: { slotKey, resType, penaltyPct },
      });
    }
  }

  delete user.territory[slotKey];
  saveDataToDisk();
  res.json({
    collected: paid > 0 ? { resource: resType, amount: paid } : null,
    penaltyPct,
    user: publicState(user),
  });
});

// ============================================================
//  ОСКОЛКИ ГЕРОЕВ — бесплатный путь получения героя (без доната)
// ============================================================
const SHARD_HEROES = {
  0: { templateId: 'candle_acolyte', need: 100 },
  1: { templateId: 'graveyard_brawler', need: 100 },
  2: { templateId: 'grave_mist_adept', need: 150 },
};

app.post('/api/shards/claim-boss', (req, res) => {
  const { userId, worldIdx, battleId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!battleId) return res.status(400).json({ error: 'battleId required — победите босса на карте', code: 'BATTLE_ID_REQUIRED' });

  const cfg = SHARD_HEROES[worldIdx];
  if (!cfg) return res.status(400).json({ error: 'unknown world' });

  const { consumeTokenEvent } = require('./token-events');
  const ev = consumeTokenEvent(user, 'shard_boss', battleId);
  if (!ev.ok) return res.status(400).json({ error: ev.error });
  if (ev.event?.worldIdx != null && ev.event.worldIdx !== worldIdx) {
    return res.status(400).json({ error: 'worldIdx не совпадает с боем' });
  }

  const gained = 4 + Math.floor(Math.random() * 5);
  user.heroShards = user.heroShards || {};
  user.heroShards[cfg.templateId] = (user.heroShards[cfg.templateId] || 0) + gained;

  let unlockedHero = null;
  if (user.heroShards[cfg.templateId] >= cfg.need && !user.heroes.find(h => h.templateId === cfg.templateId)) {
    const template = HERO_TEMPLATES.find(t => t.id === cfg.templateId);
    if (template) {
      unlockedHero = addHeroToUser(user, template);
      user.heroShards[cfg.templateId] = 0;
    }
  }

  saveDataToDisk(userId);
  res.json({ gained, totalShards: user.heroShards[cfg.templateId] || 0, need: cfg.need, unlockedHero, user: publicState(user) });
});

// ============================================================
//  ПОКУПКА АЛМАЗОВ (только этот путь копит VIP-прогресс)
// ============================================================
const SHOP_CATALOG = {
  wood_pack: { price: { gold: 300 * ECON_SCALE }, give: { wood: 500 * ECON_SCALE } },
  stone_pack: { price: { gold: 300 * ECON_SCALE }, give: { stone: 400 * ECON_SCALE } },
  iron_pack: { price: { gold: 400 * ECON_SCALE }, give: { iron: 350 * ECON_SCALE } },
  resource_box: { price: { crystals: 20 }, give: { wood: 220 * ECON_SCALE, stone: 180 * ECON_SCALE } },
  material_starter: { price: { crystals: 35 }, give: { materials: { iron_ore: 8, wood_mat: 6, stone_dust: 6 } }, cooldownDays: 3 },
  // Цены были написаны до ECON_SCALE и остались в «старых» числах: карта призыва
  // за 50 000 выходила дешевле пула золотого алтаря, а xp_boost стоил копейки.
  hero_shards: { price: { gold: 20000 * ECON_SCALE }, give: { summonCards: 1 }, cooldownDays: 1 },
  // 1.4.5: xp_boost получил дневной кулдаун — иначе уровни Лорда скупались за золото без предела.
  xp_boost: { price: { gold: 400 * ECON_SCALE }, give: { lordXp: 50 }, cooldownDays: 1 },

};

app.post('/api/shop/buy-crystals', (req, res) => {
  res.status(403).json({
    error: 'Покупка алмазов за золото отключена. Используйте Real Shop (USDC/SOL Mainnet) в магазине.',
    code: 'CRYSTALS_GOLD_DISABLED',
  });
});

app.post('/api/shop/buy-pack', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { packId, dealId } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      const pkg = SHOP_CATALOG[packId];
      if (!pkg || pkg.isCrystalPurchase) return { status: 400, body: { error: 'unknown pack' } };
      applyPassiveIncome(user);

      let cost = { ...pkg.price };
      if (dealId) {
        const deal = getDailyDeals().find((d) => d.id === dealId && d.packId === packId);
        if (!deal) return { status: 400, body: { error: 'Сделка дня недоступна' } };
        cost = applyPriceDiscount(pkg.price, deal.discount, packId);
      }

      if (pkg.cooldownDays) {
        const minGap = pkg.cooldownDays * 24 * 60 * 60 * 1000;
        const lastAt = user.shopPackLastAt?.[packId] || 0;
        if (lastAt && Date.now() - lastAt < minGap) {
          return { status: 400, body: { error: 'Набор будет доступен позже' } };
        }
      }

      for (const [k, v] of Object.entries(cost)) {
        if (getResourceAmount(user, k) < v) {
          return { status: 400, body: { error: notEnoughRes(k, v, getResourceAmount(user, k)) } };
        }
      }

      const requestId = req.securityContext?.requestId;
      // Результат списания ОБЯЗАТЕЛЬНО проверяем: без этого при ошибке
      // chargeResources товар выдавался бы бесплатно (зона денег).
      const charge = ac.chargeResources(user, cost, { actionType: 'shop_buy_pack', requestId, meta: { packId, dealId } });
      if (!charge.ok) return { status: 402, body: { error: charge.error || 'Не удалось списать ресурсы' } };
      const { lordXp, materials, bloodRubies, ...resourceGive } = pkg.give;
      ac.applyResourceChange(user, resourceGive, {
        actionType: 'shop_buy_pack_grant',
        requestId,
        meta: { packId },
      });
      if (materials) {
        ensureUserMaterials(user);
        Object.entries(materials).forEach(([mid, qty]) => addMaterial(user, mid, qty));
      }
      // Купленные рубины не должны съедаться дневным потолком заработка.
      if (bloodRubies) addBloodRubies(user, bloodRubies, 'shop_purchase');
      if (pkg.cooldownDays) {
        if (!user.shopPackLastAt) user.shopPackLastAt = {};
        user.shopPackLastAt[packId] = Date.now();
      }
      if (lordXp) addLordXpServer(user, lordXp);

      const result = { status: 200, body: { packId, dealId: dealId || null, user: publicState(user) } };
      markResult(result);
      await saveDataToDisk();
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.get('/api/vip/status/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json({ vip: getVipProgress(user), levels: VIP_LEVELS });
});

// ============================================================
//  БАШНЯ — много этажей ПвЕ, отдельно от карты мира.
//  Новый этаж даёт алмазы (мало, но честно), старые можно фармить на золото/дерево/камень.
// ============================================================
// ============================================================
//  ЭКСПЕРТИЗА АККАУНТА — таланты за Кровавые рубины
// ============================================================
app.get('/api/expertise', (req, res) => {
  const userId = req.query.userId || req.body?.userId;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  ensureAccountExpertise(user);
  res.json(publicAccountTalentsState(user));
});

// Идемпотентность: рубины — не ledger-ресурс (поле user.bloodRubies с
// дневным капом), поэтому exactly-once даёт replay-кэш обёртки —
// upgradeAccountTalent при повторе requestId не исполняется.
app.post('/api/expertise/upgrade', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { talentId } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };

      const lock = ac.assertActionAllowed(user, 'progression');
      if (!lock.ok) return { status: 403, body: lock };

      const upgraded = upgradeAccountTalent(user, talentId);
      if (!upgraded.ok) return { status: 400, body: { error: upgraded.error } };

      ac.runAntiAbuseChecks(user, 'progression', req, { talentId, newLevel: upgraded.newLevel });
      const result = {
        status: 200,
        body: {
          ...publicAccountTalentsState(user),
          upgraded: upgraded.talentId,
          newLevel: upgraded.newLevel,
          spent: upgraded.spent,
          user: publicState(user),
        },
      };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

// ============================================================
//  ЭКСПЕРТИЗА ГЕРОЯ — усиление статов за ресурсы
// ============================================================
app.get('/api/hero/expertise/config', (_req, res) => {
  res.json(publicExpertiseConfig());
});

app.post('/api/hero/expertise/allocate', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { heroUid, stat } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      if (!EXPERTISE_STATS.includes(stat)) return { status: 400, body: { error: 'unknown stat' } };

      const hero = user.heroes.find(h => h.uid === heroUid);
      if (!hero) return { status: 404, body: { error: 'hero not found' } };

      hero.expertise = hero.expertise || { str:0, int:0, sta:0, agi:0, acc:0 };
      const current = hero.expertise[stat] || 0;
      if (current >= EXPERTISE_MAX_PER_STAT) {
        return { status: 400, body: { error: 'max expertise for this stat' } };
      }

      applyPassiveIncome(user);
      const trainingDiscount = getResearchEffect(user, 'training');
      const cost = scaleExpertiseCost(expertiseCostFor(stat, current), trainingDiscount);
      const miss = findMissingResource(user, cost);
      if (miss) {
        const missing = {};
        if (miss.invalid) {
          return { status: 400, body: { error: `unknown resource: ${miss.key}` } };
        }
        missing[miss.key] = miss.need - miss.have;
        for (const [k, need] of Object.entries(cost)) {
          const have = getResourceAmount(user, k);
          if (have < need) missing[k] = need - have;
        }
        return {
          status: 400,
          body: {
            error: 'NOT_ENOUGH_RESOURCES',
            missing,
            message: insufficientCostError(user, cost),
          },
        };
      }

      // chargeResources (а не payCost): requestId-дедуп списания + audit-лог.
      const charge = ac.chargeResources(user, cost, {
        actionType: 'hero_expertise_allocate',
        requestId: req.securityContext?.requestId,
        meta: { heroUid, stat },
      });
      if (!charge.ok) return { status: 400, body: { error: charge.error } };
      hero.expertise[stat] = current + 1;
      questProgress(user, 'heroLevelUps');
      const result = { status: 200, body: { cost, user: publicState(user) } };
      markResult(result);
      await saveDataToDisk();
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

app.post('/api/hero/expertise/reset', async (req, res) => {
  try {
    const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
      const { heroUid } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };

      const hero = user.heroes.find(h => h.uid === heroUid);
      if (!hero) return { status: 404, body: { error: 'hero not found' } };

      const spent = expertisePointsSpent(hero.expertise);
      if (spent === 0) return { status: 400, body: { error: 'nothing to reset' } };

      const cost = expertiseResetCrystalCost(spent);
      const charge = ac.chargeResources(user, { crystals: cost }, {
        actionType: 'expertise_reset',
        requestId: req.securityContext?.requestId,
        meta: { heroUid },
      });
      if (!charge.ok) {
        return { status: 400, body: { error: notEnoughRes('crystals', cost, getResourceAmount(user, 'crystals')) } };
      }

      hero.expertise = { str:0, int:0, sta:0, agi:0, acc:0 };
      await saveDataToDisk();
      return { status: 200, body: { cost, user: publicState(user) } };
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

// ============================================================
//  ЗВЁЗДЫ ГЕРОЯ ЗА ПЫЛЬ — вручную, вместо автослияния дублей
// ============================================================
app.post('/api/hero/star-up', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { heroUid } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };

      const hero = user.heroes.find(h => h.uid === heroUid);
      if (!hero) return { status: 404, body: { error: 'hero not found' } };
      if (hero.stars >= hero.maxStars) return { status: 400, body: { error: 'max stars' } };
      // Пыль работает только для обычных/редких (maxStars=5). Эпические и легендарные качаются только слиянием реальных дублей.
      if (hero.maxStars > 5) return { status: 400, body: { error: 'Эпических и легендарных героев можно улучшать только слиянием карт из рюкзака' } };

      const cost = starUpCost(hero);
      const charge = ac.chargeResources(user, { heroDust: cost }, {
        actionType: 'hero_star_up',
        requestId: req.securityContext?.requestId,
        meta: { heroUid },
      });
      if (!charge.ok) return { status: 400, body: { error: 'Недостаточно пыли героев' } };

      hero.stars += 1;
      const result = { status: 200, body: { user: publicState(user) } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

// ============================================================
//  РЮКЗАК — дубликаты героев, слияние в звёзды, разрушение на пыль
// ============================================================

app.get('/api/backpack/status/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const grid = getBackpackGrid(user);
  res.json({
    backpack: legacyCardBackpack(user),
    backpackItems: user.backpackItems || {},
    backpackGrid: grid.slots,
    slotsUsed: grid.used,
    slotsMax: grid.max,
    expandCost: backpackExpandCost(user.backpackSlots || 40),
  });
});

app.post('/api/backpack/expand', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      if (!user) return { status: 404, body: { error: 'not found' } };
      const cost = backpackExpandCost(user.backpackSlots || 40);
      if (cost == null) {
        return { status: 400, body: { error: 'Рюкзак расширен до максимума', code: 'BACKPACK_MAX_SLOTS' } };
      }
      const charge = ac.chargeResources(user, { crystals: cost }, {
        actionType: 'backpack_expand',
        requestId: req.securityContext?.requestId,
      });
      if (!charge.ok) {
        return { status: 400, body: { error: notEnoughRes('crystals', cost, getResourceAmount(user, 'crystals')) } };
      }
      user.backpackSlots = (user.backpackSlots || 40) + 10;
      const result = { status: 200, body: { cost, user: publicState(user) } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

// Слияние: тратим (currentStars+1) карт этого героя из рюкзака, звезда +1.
// До 5 звёзд (золото) можно всем, дальше (синие, до 10) — только maxStars>5 (эпик/легендарный).
app.post('/api/hero/fuse', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { heroUid } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };

      const hero = user.heroes.find(h => h.uid === heroUid);
      if (!hero) return { status: 404, body: { error: 'hero not found' } };
      if (hero.stars >= hero.maxStars) return { status: 400, body: { error: 'max stars' } };

      const need = fusionCardsNeeded(hero.stars);
      const have = backpackCount(user, 'card', hero.templateId);
      if (have < need) return { status: 400, body: { error: `Нужно ${need} карт в рюкзаке, есть ${have}` } };

      backpackRemoveItem(user, 'card', hero.templateId, need);
      hero.stars += 1;
      const result = { status: 200, body: { user: publicState(user), cardsUsed: need } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

// Разрушение дублей на пыль — только для обычных/редких (у эпиков/легендарок ценность выше, только слияние)
app.post('/api/backpack/destroy', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { templateId, amount } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };

      const template = HERO_TEMPLATES.find(t => t.id === templateId);
      if (!template) return { status: 400, body: { error: 'unknown hero' } };
      if (template.maxStars > 5) return { status: 400, body: { error: 'Эпических и легендарных нельзя разрушать — только сливать' } };

      const have = backpackCount(user, 'card', templateId);
      const n = amount == null ? 1 : parseBoundedInt(amount, { min: 1, max: 10000 });
      if (n == null) {
        return { status: 400, body: { error: 'Некорректное количество', code: 'INVALID_AMOUNT' } };
      }
      if (have < n) return { status: 400, body: { error: 'Недостаточно карт в рюкзаке' } };

      backpackRemoveItem(user, 'card', templateId, n);
      const dustPer = dustPerCard(template);
      const dustGained = n * dustPer;
      user.heroDust = (user.heroDust || 0) + dustGained;
      const result = { status: 200, body: { dustGained, user: publicState(user) } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

// ============================================================
//  АМУЛЕТЫ (раздел экипировки — Кузница)
// ============================================================
app.get('/api/amulets/list/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const amulets = AMULETS.map(a => {
    const level = (user.amulets && user.amulets[a.id]) || 0;
    return {
      ...a,
      image: `/images/amulets/${a.id}.webp`,
      desc: a.desc(level),
      level,
      maxed: level >= a.maxLevel,
      nextCost: level < a.maxLevel ? amuletUpgradeCost(a, level) : null,
    };
  });
  res.json({ amulets, slotsUsed: usedAmuletSlots(user), maxSlots: AMULET_MAX_SLOTS });
});

app.post('/api/amulets/upgrade', async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { amuletId } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };

      const amulet = AMULETS.find(a => a.id === amuletId);
      if (!amulet) return { status: 400, body: { error: 'unknown amulet' } };

      const level = (user.amulets && user.amulets[amuletId]) || 0;
      if (level === 0 && (user.lordLevel || 1) < amulet.unlockLordLevel) {
        return { status: 400, body: { error: `Нужен Лорд ${amulet.unlockLordLevel} уровня` } };
      }
      // При первой покупке (level 0 → 1) проверяем, хватает ли свободных слотов
      if (level === 0) {
        const used = usedAmuletSlots(user);
        if (used + amulet.slots > AMULET_MAX_SLOTS) {
          return { status: 400, body: { error: `Не хватает мест (нужно ${amulet.slots}, свободно ${AMULET_MAX_SLOTS - used})` } };
        }
      }
      if (level >= amulet.maxLevel) return { status: 400, body: { error: 'max level' } };

      const cost = amuletUpgradeCost(amulet, level);
      const resKey = amulet.costRes;
      const have = getResourceAmount(user, resKey);
      if (have < cost) return { status: 400, body: { error: notEnoughRes(resKey, cost, have), missingResource: resKey } };

      const charge = ac.chargeResources(user, { [amulet.costRes]: cost }, {
        actionType: 'amulet_upgrade',
        requestId: req.securityContext?.requestId,
        meta: { amuletId, level: level + 1 },
      });
      if (!charge.ok) return { status: 400, body: { error: charge.error } };
      user.amulets = user.amulets || {};
      user.amulets[amuletId] = level + 1;

      const result = { status: 200, body: { user: publicState(user) } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
});

// ============================================================
//  ВОЛНЫ БОЯ — сражаешься с усложняющимися волнами подряд, пока не проиграешь.
//  Между волнами отряд восстанавливается (каждая волна — отдельный честный бой),
//  но противники с каждой волной сильнее. Награда растёт с числом пройденных волн.
// ============================================================
app.use(monitoringMiddleware());

// JSON fallback для неизвестных /api/* — не отдаём HTML Express 404 на Vercel
app.use('/api', (req, res) => {
  res.status(404).json({
    ok: false,
    error: 'API route not found',
    path: req.originalUrl || req.url,
  });
});

// ── Глобальный обработчик ошибок: любая необработанная ошибка в хендлере
//    (в т.ч. проброшенная через next(err)) возвращает JSON, а не падает. ──
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('❌  Необработанная ошибка запроса:', err?.stack || err?.message || err);
  if (res.headersSent) return;
  if (err?.code === 'STORAGE_CONFLICT') {
    return res.status(503).json({ error: 'Save conflict. Please retry the action.', code: 'STORAGE_CONFLICT' });
  }
  if (err?.code === 'STORAGE_LOAD_FAILED' || err?.message === 'STORAGE_LOAD_FAILED') {
    return res.status(503).json({ error: 'Storage temporarily unavailable. Please retry.', code: 'STORAGE_UNAVAILABLE' });
  }
  res.status(500).json({ error: 'Internal server error', code: 'INTERNAL_ERROR' });
});

// ── Не даём одному отклонённому промису/исключению уронить процесс (в т.ч.
//    serverless-функцию). Логируем и продолжаем работать. ──
process.on('unhandledRejection', (reason) => {
  console.error('❌  unhandledRejection:', reason?.stack || reason?.message || reason);
});
process.on('uncaughtException', (err) => {
  console.error('❌  uncaughtException:', err?.stack || err?.message || err);
});

const PORT = process.env.PORT || 3001;

// ── Загружаем сохранённый прогресс перед стартом сервера ──
const storageLabel = {
  kv: 'Upstash Redis / Vercel KV',
  file: 'game-data.json',
  'memory-only': 'только память (KV не настроен!)',
}[storage.getStorageMode()] || storage.getStorageMode();

function afterStorageReady() {
  Object.values(users).forEach((u) => ensureSolanaUser(u));
  runAssetGuard(heroesConfig);
}

if (IS_VERCEL) {
  // Vercel serverless: без listen и без фоновых интервалов —
  // приложение экспортируется и вызывается функцией api/[...path].js.
  ensureDataLoaded().then(afterStorageReady);
  module.exports = app;
} else {
  // ── Автосохранение каждые 15 секунд, пока сервер работает ──
  setInterval(() => { saveDataToDisk(); }, 15000);
  // ── Сохраняем прогресс перед остановкой сервера (Ctrl+C, перезапуск и т.д.) ──
  function gracefulShutdown() {
    console.log('\n💾  Сохраняем прогресс перед выходом…');
    saveDataToDisk()
      .finally(() => process.exit(0));
  }
  process.on('SIGINT',  gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);

  ensureDataLoaded().then(() => {
    afterStorageReady();
    app.listen(PORT, () => {
      const sol = getSolanaConfig();
      console.log(`⚔️  Age of Blood — сервер запущен на порту ${PORT}`);
      console.log(`📦  Хранилище: in-memory + автосохранение в ${storageLabel}`);
      if (sol.tokenMint) {
        console.log(`⛓️  Solana ${sol.network}: ${sol.tokenSymbol} · mint ${sol.tokenMint}`);
        if (!sol.treasurySecret) {
          console.log('   ℹ️  Treasury не задан — кошелёк подключится, выплаты off-chain отключены');
        }
      } else {
        console.log('   ℹ️  Solana: SOLANA_TOKEN_MINT не задан (см. backend/.env)');
      }
    }).on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.error(`\n❌  Порт ${PORT} уже занят — старый сервер всё ещё работает.`);
        console.error('   Останови его: Ctrl+C в том терминале, или выполни:');
        console.error(`   lsof -ti :${PORT} | xargs kill -9`);
        console.error('   Затем снова: node server.js\n');
      } else {
        console.error('❌  Ошибка запуска сервера:', err.message);
      }
      process.exit(1);
    });
  });
}
