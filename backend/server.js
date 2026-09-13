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
const {
  publicAchievements, claimAchievement, completedAchievementsCount,
  showcaseAchievements, setShowcaseAchievements, SHOWCASE_MAX,
} = require('./achievements');
const { unlockedTitles, equipTitle, currentTitle } = require('./titles');
const {
  CRAFT_RECIPES, RECIPE_BY_ID, enrichRecipe,
  calcEquipStatBonus, aggregateEquipSpecials,
} = require('./equipment-data');
const {
  RANDOM_CRAFT_SLOTS, RANDOM_CRAFT_RARITIES, craftPool, poolCost, poolMaterials, poolRubies,
} = require('./craft-pool');
const {
  rollEquipmentItem,
  gearBonusForWearer,
  midpointBonus,
  compactCombatBonus,
  normalizeRoll,
  combatBonusToFighterMods,
  formatCombatBonus,
  aggregateRollMeta,
  aggregateBossDamage,
  sellGoldForRecipe,
  ROLL_VERSION,
} = require('./equipment-roll');
const {
  GEAR_SLOTS,
  ensureHeroGear,
  migrateLordGearV1,
  equipHeroGear,
  unequipHeroGear,
  equippedGearItemIds,
} = require('./hero-gear');
const {
  normalizeResourceKey,
  normalizeUserResources,
  getResourceAmount,
  findMissingResource,
  notEnoughRes,
  insufficientCostError,
  canPayCost,
} = require('./resources');
const {
  computeUserPower, heroPower: calcHeroPower, weightedStatsPower, statLevelsPower, heroRoleForPower,
  // 1.9.80: вклад предмета в мощь — им же считается «Апгрейд» в рюкзаке.
  equipmentStatPower, equipmentSpecialPower,
} = require('./hero-power');
const { backpackUpgrades, wearerOfItem } = require('./backpack-upgrades');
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
  refundExpertiseTree,
} = require('./account-talents');
const {
  fusionRequirements,
  checkStarUpOtherCards,
  canSacrifice,
  fusionCandidates,
  SACRIFICE_REASONS,
} = require('./hero-fusion');
// Урон навыка на карточке — теми же множителями, что в бою: редкость героя
// (до ×1.4 у мифика) и надбавка за «мёртвые» перки. Без них карточка занижала
// урон у 94 навыков, а подсказка улучшения расходилась с чипом урона.
const { skillRarityMult, deadPerkDamageMult } = require('./combat/skill-levels');
const { utilityTargetScope } = require('./combat/actions');
const {
  inferRole, roleFamily, baseDodgeChance, simulateBattle, estimateBattlerPower, buildCombatReport,
  // 1.9.73: экран прокачки показывает проценты навыка по уровню — считаем их
  // теми же функциями, что и бой, а не копией шага в интерфейсе.
  skillLevelScale, SKILL_STEP_HERO, SKILL_STEP_SOFT,
  // 2.0.11: крит на карточке считаем боевыми константами, а не копией формулы —
  // витрина резала шанс по 50% и вовсе не знала о купленном крит-шансе.
  ACC_CRIT_COEF, ACC_CRIT_SOFT_CAP, accCritDamageBonus,
  baseCritMultiplier,
} = require('./combat-engine');
// 2026-09-13 («вложения без стен»): карточка считает крит и защиту героя теми же
// функциями, что бой у героя игрока — без потолков 0.65 / ×4.0 / 0.80.
const { playerCritChance, softBudget } = require('./combat/crit-defense');
const { buildSuperMonsterTeam } = require('./pve-bosses');
const { pveMonsterBattleImageById, pveMonsterDisplayName, pveMonsterSkills, getMonsterTypeMods, resolvePveEnemyArt, pveEnemyPool, mapWorldBossId, MONSTER_BASE_STATS, pveDifficulty, enemyCountForDifficulty, buildEnemyHeroTeam, dungeonScaling } = require('./pve-monsters');
const {
  ensureStarterHeroes,
  ensureActiveHero,
  ensureBattleTeam,
  updateBattleTeam,
  ensureSquads,
  updateSquads,
  activateSquad,
  resolveBattleTeamUids,
  assertOwnedHero,
} = require('./starter-heroes');
const {
  migrateUserBackpack,
  backpackUsedSlots,
  backpackAddItem,
  backpackHasGearSpace,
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
  backpackExpandCost,
  starUpCost,
  starUpCards,
  starUpOtherCards,
  fusionDustCost,
  fusionDustTopUpCrystals,
  speedupCost,
  expeditionRewards,
  CASTLE_DONATE_MIN,
  CASTLE_DONATE_DAILY_CAP,
  CASTLE_TREASURY_MILESTONES,
  donateTreasuryPoints,
  ensureCastleTreasury,
  publicCastleTreasury,
  // Ковка с шансом (2.0.22): вероятность по редкости и «камень верной руки».
  gearCraftChance,
  craftChanceTable,
  // «Мастерская легенд» (02.09): первая легендарная ковка недели — 100%.
  legendaryWeeklyGuaranteeAvailable,
  markLegendaryWeeklyCraft,
  canPayRubies,
  payRubies,
  LUCK_STONE_ID,
} = require('./economy');
const {
  ECON_DAY_CRYSTAL_CAP_TOTAL,
  GOLD_SUMMON_DAILY_LIMIT,
  ensureCrystalEconomyDay,
  capRewardCrystals,
  crystalDayRemaining,
  ensureGoldSummonDay,
  goldSummonLeft,
  publicGoldSummonStatus,
  referralMeetsQualification,
  REFERRAL_QUALIFY_LEVEL,
  REFERRAL_QUALIFY_WINS,
  capOfflineSeconds,
} = require('./economy-limits');
const {
  GOLD_SUMMON_COST,
  GOLD_SUMMON_PITY_MAX,
  GOLD_CARD_COST,
  GOLD_CARD_COOLDOWN_MS,
  goldOddsDisplay,
  rollGoldHeroWithPity,
  goldCardStatus,
} = require('./gold-altar');
const buildingsProgression = require('./buildings-progression');
const { RESEARCH_NODES, RESEARCH_CATEGORIES, RESEARCH_UNLOCK_CASTLE_LVL, getResearchEffect } = require('./research');
const {
  registerSolanaRoutesSafe,
} = require('./solana-loader');
const { getSolanaConfig } = require('./solana-config');
const { ensureSolanaUser, publicSolanaState } = require('./token-economy');
// NB: only the LIGHT reconcile is imported here — the heavy on-chain recovery
// must never run on the /api/init path.
const { registerRealShopRoutes, reconcileUserOrders } = require('./shop-routes');
const { registerTelegramWebhook } = require('./telegram-webhook');
const { registerAdminShopRefundRoute } = require('./admin-shop-refund');
const {
  ensurePvpSeasonUser,
  publicSeasonState,
  pickPvpOpponent: pickPvpOpponentSeason,
  listPvpOpponents: listPvpOpponentsSeason,
  previewPvpOpponent: previewPvpOpponentSeason,
  applyPvpSeasonOutcome,
  currentSeasonCombatModifier,
  buildPvpLeaderboard,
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
  seasonPassInfo,
} = require('./season-pass');
const seasonPassModule = require('./season-pass');
const {
  DEFAULT_LORD_AVATAR,
  effectiveLordAvatarId,
  buildPowerLeaderboard,
  buildFloorLeaderboard,
  buildWinsLeaderboard,
  buildProsperityLeaderboard,
  getPvpLeaderboardZset,
  getPvpNeighbours,
  getZsetLeaderboard,
  backfillLeaderboards,
  updateUserLeaderboards,
} = require('./leaderboards');
// Версия баланса: рейтинг пересчитывается всем при смене боевых формул.
const { syncBalanceVersion, balanceVersion } = require('./balance-version');
const { registerAntiCheat, createGameSecurityState, adminAuth, requireRole, ROLES, ADMIN_KEY } = require('./anti-cheat');
const { createAdminAudit } = require('./admin-audit');
const { loadAdminUsers, loadAdminCards, dataQuality } = require('./admin-users-source');
const {
  updatePlayerCard, loadPlayerCards, registerCardBackfillDeps,
} = require('./player-cards');
// Самозалечивание индекса карточек: если он отстал от базы, читатели переходят на
// профили, а индекс догоняется в фоне из того же чанкованного снапшота.
registerCardBackfillDeps({
  loadAllUsers: () => (storage.loadAllUsers ? storage.loadAllUsers().catch(() => null) : null),
  heroPowerFn: (u) => heroPower(u),
});
const { liveopsMiddleware, buildLiveops } = require('./admin-liveops');
const remoteConfig = require('./remote-config');
const { registerAdminAllianceRoutes } = require('./admin-alliances');
const { buildRevenue, addTicket, listTickets, closeTicket } = require('./admin-revenue');
const { rateLimitMiddleware, authRateLimitMiddleware, checkRateLimit } = require('./anti-cheat/rate-limiter');
const { maintenanceMiddleware, registerMaintenanceRoutes } = require('./maintenance');
const { registerAdminEconomyRoutes } = require('./admin-economy');
const { registerAdminStatsRoutes } = require('./admin-stats');
const { registerAdminPlayerRoutes } = require('./admin-players');
const { registerAdminEquipmentRoutes } = require('./admin-equipment');
const { createClientErrorLog, normalizeReport } = require('./client-errors');
const { registerWalletBindRoutes } = require('./wallet-bind');
const {
  ensureMailbox,
  deliverRewardMail,
  publicMailSummary,
  registerAdminMailRoutes,
  registerPlayerMailRoutes,
} = require('./mail-system');
const { ensureSecurityProfile, appendBattleLog, getDailyCounter } = require('./anti-cheat/security-profile');
const { registerHealthRoutes } = require('./routes/health');
const { registerPreregisterRoutes } = require('./routes/preregister');
const { registerLeaderboardRoutes, leaderboardResponseCache } = require('./routes/leaderboard');
const { registerQuestRoutes } = require('./routes/quests');
const { registerBuildingRoutes } = require('./routes/buildings');
const { registerBattleRoutes } = require('./routes/battle');
const { ensureMapDailyAttempts, mapStageAttemptsAllowed } = require('./battle-context');
const { registerAllianceRoutes } = require('./routes/alliance');
const { registerAllianceWarRoutes } = require('./routes/alliance-war');
const { registerDailyBossRoutes } = require('./routes/daily-boss');
const { registerWorldBossRoutes } = require('./routes/world-boss');
const worldBossModule = require('./world-boss');
// Состояние мирового босса общее для всех игроков и едет в блобе гильдий
// (как мир альянсов) — отдельного хранилища событию не нужно. Держатель следит
// за свежестью (сквозное чтение из KV) и за тем, чтобы ссылка на состояние не
// подменялась под запросом в полёте — см. backend/world-boss-ref.js.
const { createWorldBossRef } = require('./world-boss-ref');
const worldBossHolder = createWorldBossRef({
  refreshState: (local) => storage.refreshWorldBossState(local),
});
const refreshWorldBoss = (opts) => worldBossHolder.refresh(opts);
/**
 * Записать состояние события в его собственный ключ KV. Результат слияния
 * принимаем в живую копию: инстанс обязан продолжать считать от того, что
 * реально лежит в KV, а не от своей версии.
 */
/**
 * Перенести состояние из блоба гильдий в выделенный ключ, если тот пуст.
 * Идемпотентно: непустой ключ — источник истины, копия из блоба игнорируется
 * (иначе урон сложился бы сам с собой).
 */
async function seedWorldBossKey() {
  if (!storage.useKv) return;
  try {
    const local = worldBossHolder.get();
    if (!local?.current?.date) return;
    const fresh = await storage.refreshWorldBossState(null);
    if (fresh?.current?.date) return; // в ключе уже есть состояние — не трогаем
    await storage.saveWorldBossState(local);
    console.log('💾  Мировой босс: состояние перенесено в выделенный ключ');
  } catch (e) {
    console.warn('⚠️  seedWorldBossKey:', e.message);
  }
}

async function persistWorldBoss() {
  const res = await storage.saveWorldBossState(worldBossHolder.get());
  if (res?.state) worldBossHolder.set(res.state);
  return res;
}

const { buildTowerHeroTeam: buildTowerUnits, buildTowerFloorTeam } = require('./pve-tower');
const { registerSocialRoutes } = require('./routes/social');
const { registerChatModerationRoutes } = require('./routes/chat-moderation');
const { registerCraftRoutes } = require('./routes/craft');
const { registerGuildRoutes } = require('./routes/guild');
const { registerTerritoryRoutes, TERRITORY_COLLECT_DAILY_MAX } = require('./routes/territory');
const { publicSocialSummary } = require('./social');
const alliance = require('./alliance');
const { BUILDINGS: ALLIANCE_BUILDINGS, TECH_TREE: ALLIANCE_TECH_TREE } = require('./alliance-config');
const { questProgress, publicDailyQuests, ensureDailyQuests } = require('./daily-quests');
const { publicActivity } = require('./daily-activity');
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
  ensureMapProgress,
  isWorldUnlocked,
  isWorldClosed,
  bestHeroLevel,
  MAP_WORLD_UNLOCK_HERO_LEVEL,
  WORLD_IDS,
} = require('./token-events');

/**
 * Состояние замков карт для UI: какой уровень героя нужен и открыта ли карта.
 * Считается ровно тем же isWorldUnlocked, что и проверка входа в бой, — иначе
 * экран и сервер разошлись бы в том, что игроку доступно.
 */
function publicMapWorldUnlock(user) {
  const best = bestHeroLevel(user);
  const out = {};
  WORLD_IDS.forEach((worldId, idx) => {
    out[worldId] = {
      need: MAP_WORLD_UNLOCK_HERO_LEVEL[worldId] || 1,
      unlocked: isWorldUnlocked(user, idx),
      // 1.9.71: закрытая карта — не то же самое, что «не хватает уровня».
      // Экран обязан различать это, иначе игрок 30 уровня видит замок с
      // требованием 30 уровня и считает его багом.
      closed: isWorldClosed(idx),
      bestHeroLevel: best,
    };
  });
  return out;
}
const { publicCraftConfig, defaultMaterialsMap, BOSS_CHEST_TYPES, MATERIALS_BY_RARITY } = require('./craft-config');
const { announceHeroDrops } = require('./world-chat-announce');
const { recordSummonStat, buildSummonStats } = require('./summon-stats');
const { orderByFormation, applyFormation } = require('./formation');
const {
  applySquadElementBonus, SAME_ELEMENT_BONUS, applyMythicRivalry, mythicCount, MYTHIC_RIVALRY_HP_PENALTY,
} = require('./combat-engine');
const { publicDefenseSquad, updateDefenseSquad, resolveDefenders } = require('./defense-squad');
const { touchStreak, streakMultiplier, publicStreak, pendingMilestone, markMilestone } = require('./daily-streak');
const { publicWeeklyGoals, weeklyProgress, claimWeeklyGoal, ensureWeeklyGoals } = require('./weekly-goals');
const GAME_CONFIG_VERSION = 'cfg-v4';
const {
  ensureUserMaterials,
  rollPlainChestMaterial,
  applyMaterialDrops,
  mergeMaterialDrops,
  rollBossChestType,
  isBossChestId,
  openBossChest,
  openBossChests,
  addMaterial,
  canPayMaterials,
  payMaterials,
  insufficientMaterialsError,
} = require('./materials');
const { REFORGE_MATERIAL, salvageRunes } = require('./gear-reforge');
// 1.9.81: множитель ковки. Он был написан и экспортирован, но не вызывался
// НИОТКУДА — уровень +N стоил ядер и рисовался в интерфейсе, а на статы не
// влиял вовсе. Отсюда жалоба «в ковке не засчитывается процент».
const { applyForgeToBonus, forgeBonusFromBase } = require('./gear-forging');
// Рынок игроков: правила доступа, что продаётся, комиссия и торговые места.
const market = require('./market');
const marketListings = require('./market-listings');
const heroReset = require('./hero-reset');
const freeSkillReset = require('./free-skill-reset');
const exchange = require('./exchange');
const {
  newItemUid, recipeIdOf, recipeOf, migrateEquipmentToUids,
} = require('./equipment-items');
const {
  ensureCraftBuffs,
  consumeCraftBuffBattle,
  applyCraftedBuffsToTeam,
  publicCraftBuffs,
  publicCraftedItemEffects,
  rollBeastLeatherFromBoss,
} = require('./crafted-items');
const {
  ensureEconomyExtras,
  startCastleInvestment,
  castleInvestmentBonus,
  publicCastleInvestment,
  maxConstructionSlots,
  THIRD_SLOT_CRYSTALS,
  SECOND_SLOT_CASTLE_LEVEL,
  activeConstructionQueues,
  freeConstructionSlot,
  dustPerCard,
  duplicateOverflowDust,
  tryAutoTreasuryOverflow,
} = require('./economy-features');
const { currentGameSeason, ensureUserGameSeason } = require('./game-season');
const limitedOffer = require('./limited-offer');
const { createReferralQualifier } = require('./referral-qualify');
const { recordEconomyDelta, publicEconomyTelemetry } = require('./economy-telemetry');
const {
  settleTerritory,
  calcTerritoryPassivePerSec,
  publicTerritoryState,
  mergeIncomeWithTerritory,
} = require('./territory');
const ts = require('./territory-squads');
const {
  STAT_KEYS,
  MAX_STAT_LEVEL,
  defaultStatLevels,
  ensureHeroStatLevels,
  mergeHeroExpertise,
  upgradeCostFor,
  applyStatLevelsToStats,
  healthBonusFromLevels,
  healthBonusBattleExtra,
  battleExtrasFromStatLevels,
  globalResourceBoostMultiplier,
  publicStatLevels,
} = require('./hero-stats');

const LORD_XP_PER_BATTLE = 25;
// Дневной кап наградных алмазов (200) и реферальный потолок (150) живут в
// economy-limits.js — 1.4.2: корзины по источникам удалены, остался единый кап.
const REFERRAL_REWARD_CRYSTALS = 150;  // 1.9.44: 50 → 150 (решение владельца)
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
// Корреляция логов: каждому запросу — id. Клиентский x-request-id принимаем
// только в безопасной форме (та же логика, что у anti-cheat sanitizeRequestId),
// иначе генерируем свой. Печатается в логе необработанных ошибок (500), чтобы
// стек в логах можно было связать с конкретным запросом.
const REQUEST_ID_SAFE_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
app.use((req, _res, next) => {
  const clientId = req.headers['x-request-id'];
  req.id = (typeof clientId === 'string' && REQUEST_ID_SAFE_PATTERN.test(clientId))
    ? clientId
    : crypto.randomBytes(12).toString('hex');
  next();
});
// Счётчики запросов/ошибок для раздела Live-ops (в памяти инстанса).
app.use(liveopsMiddleware());
app.use(persistMiddleware);

// Загрузка сохранения перед обработкой запросов (важно для Vercel cold start)
app.use((req, res, next) => {
  // /api/telegram/webhook — исключение: Telegram даёт 10с на pre_checkout_query
  // (BOT_PRECHECKOUT_TIMEOUT), а loadAllUsersForStartup() на холодном инстансе
  // может сжечь это окно сама по себе. Роуту это и не нужно: getOrder читает один
  // KV-ключ заказа (shop-orders.js), а findUser/storage.loadUser в
  // handleSuccessfulPayment делают точечный запрос по userId — оба не полагаются
  // на прогретый bulk-кэш users. Строго путь, не префикс — другим будущим
  // /api/telegram/* роутам это послабление автоматически не наследуется.
  if (req.path === '/api/telegram/webhook') return next();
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
const { MAX_BUILDING_LEVEL, buildingDiscount, publicCastleBonuses } = require('./building-bonuses');
const MAX_CASTLE_LEVEL = 20;
// Крафт по редкости открывается уровнем ЗДАНИЯ КУЗНИЦЫ (user.buildings.kuznitsa),
// не замка (1.5.8): common@1, uncommon@3, rare@5, epic@7, legendary@10, mythic@13.
// Мифического яруса снаряжения НЕТ (02.09, подтверждено владельцем):
// легендарное — максимальная редкость в игре, мифик из гейтов убран,
// чтобы не обещать игроку несуществующий ярус.
const CRAFT_RARITY_FORGE_LVL = { common: 1, uncommon: 3, rare: 5, epic: 7, legendary: 15 };
// 1.5.8: мягкий пороговый гейт зданий по замку. До 5 уровня — свободно; чтобы
// поднять здание выше 5 (до 10) — нужен Замок 5; выше 10 — нужен Замок 10, после
// чего лимитов нет. buildingLevel — текущий уровень здания (апаем до +1).
function requiredCastleLevelForBuilding(buildingLevel) {
  const target = buildingLevel + 1;
  if (target <= 5) return 1;   // 1–5: без требований
  if (target <= 10) return 5;  // 6–10: нужен замок 5
  return 10;                   // 11+: нужен замок 10 (дальше без ограничений)
}
function castleGateError(needLvl) {
  return {
    error: `Нужен Замок ${needLvl} уровня — улучшайте во вкладке «Замок»`,
    needCastleLevel: needLvl,
    action: 'castle_upgrade',
  };
}

// ── Таймеры прокачки: длительность растёт с уровнем, ускоряется алмазами ──
// 1.5: первое улучшение — 1 минута, замок — 5 минут; время растёт ×1.35 за
// уровень (20-й уровень здания ≈ 6.4 ч, замка ≈ 32 ч — ускорение за алмазы).
// 1.9.38: кривые времени вынесены в build-time.js — теперь именно время, а не
// ресурсы, ограничивает застройку (см. docs/economy-audit-2026-08.md).
const { buildingUpgradeDuration, castleUpgradeDuration } = require('./build-time');
function researchUpgradeDuration(tier) { return 300 * (tier + 1); }          // секунды

// ── Лимиты боёв: PvP (10), Подземелье (12, реген +1/10 мин = 6/час), Башня (12, +1/5 мин = 12/час) ──
const { pvpEnergy, dungeonEnergy, towerEnergy } = require('./battle-energy');
const ARENA_ENERGY_MAX = pvpEnergy.max;
const getArenaEnergy = (user) => pvpEnergy.get(user);
const msUntilNextArenaEnergy = (user) => pvpEnergy.msUntilNext(user);

// Если таймер истёк — применяем результат и освобождаем очередь. Вызывается перед любой проверкой "занято ли".
function autoClaimConstruction(user) {
  let claimed = null;
  for (const key of ['constructionQueue', 'constructionQueue2', 'constructionQueue3']) {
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
  refreshHeroRosterSnapshot,
  STARTER_HERO_IDS,
} = require('./hero-migration');
const { STAR_CAP_VERSION, setEpicLegendaryOneStar } = require('./star-cap-migration');
const { STAT_ROLE_VERSION, applyStatRoleMigration } = require('./stat-role-migration');

// Правка перелива (баг пустого uncommon-пула): epic/legendary → 1 звезда (stars=2)
// + карты-дубли epic/legendary оставляем по 1, лишние убираем. Одноразово на
// игрока (флаг starCapVersion). Применяется и лениво (при загрузке), и кнопкой в
// админке (bulk по всей базе). Необратимо.
function trimEpicLegendaryCards(user, apply) {
  let removed = 0;
  for (const tpl of Object.keys(RARITY_BY_TEMPLATE)) {
    const r = RARITY_BY_TEMPLATE[tpl];
    if (r !== 'epic' && r !== 'legendary') continue;
    const have = backpackCount(user, 'card', tpl);
    if (have > 1) { if (apply) backpackRemoveItem(user, 'card', tpl, have - 1); removed += have - 1; }
  }
  return removed;
}
function countStarRemediation(u) {
  let heroes = 0;
  for (const h of (u.heroes || [])) {
    if (!h) continue;
    const r = h.rarity || RARITY_BY_TEMPLATE[h.templateId];
    if ((r === 'epic' || r === 'legendary') && (Number(h.stars) || 0) !== 2) heroes += 1;
  }
  return { heroes, cards: trimEpicLegendaryCards(u, false) };
}
const { planStarUpBugRollback, applyStarUpBugRollbackOnce, isStarUpRollbackDone } = require('./star-up-bug-rollback');
function applyStarRemediationOnce(u) {
  if ((u.starCapVersion || 0) >= STAR_CAP_VERSION) return { heroes: 0, cards: 0, applied: false };
  const heroes = setEpicLegendaryOneStar(u, RARITY_BY_TEMPLATE);
  const cards = trimEpicLegendaryCards(u, true);
  u.starCapVersion = STAR_CAP_VERSION;
  return { heroes, cards, applied: true };
}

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
  // Пыль за разрушение дубликата — из общего конфига, чтобы интерфейс обещал
  // ровно столько, сколько начислит сервер (см. dustPerCard).
  dustPerCard: h.dustPerCard,
  rarity: h.rarity || 'common',
  role: h.combatRole || CLASS_COMBAT_ROLE[h.class] || undefined,
  element: h.backendElement,
  base: h.base,
  portrait: h.portrait,
  battleSide: h.battleSide,
  combatProfile: h.combatProfile || null,
  skills: h.skills.map((s) => ({
    slot: s.slot,
    // Флаг пассивки (слот 4): без него движок не распознаёт навык как
    // пассивный — applyPassives в combat-engine смотрит именно на него.
    ...(s.passive ? { passive: true } : {}),
    icon: s.icon,
    name: s.name,
    unlockLevel: s.unlockLevel,
    desc: s.desc,
    damagePct: s.damagePct ?? 0,
    healPct: s.healPct ?? 0,
    durationTurns: s.durationTurns ?? 0,
    cooldown: s.cooldown ?? 0,
    nameKey: s.nameKey,
    descKey: s.descKey,
    ...(s.behavior ? { behavior: s.behavior } : {}),
    // Стихия удара — явным полем каталога, а не из имени (battle-effects explicitFx).
    ...(s.fx ? { fx: s.fx } : {}),
    // Цена ульты в ярости (слот 3 заряжается яростью, а не перезарядкой).
    ...(s.rageCost ? { rageCost: s.rageCost } : {}),
    // Множитель урона навыка по редкости героя — карточка умножает на него,
    // своей копии таблицы редкостей у клиента нет.
    rarityMult: skillRarityMult(h.rarity),
    // Кому достаются баффы навыка — правило боя (utilityTargetScope), чтобы
    // текст навыка на карточке говорил ровно то, что делает бой.
    ...(s.passive ? {} : { scope: utilityTargetScope(s, h.combatRole || CLASS_COMBAT_ROLE[h.class]) }),
  })),
  // Пассивная способность донора на уровне героя (id механики + тексты).
  passive: h.passive || null,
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
    const level = Math.max(0, Number(s.level) || 0);
    const damagePct = cat.damagePct ?? s.damagePct ?? 0;
    const healPct = cat.healPct ?? s.healPct ?? 0;
    return {
      ...s,
      // Флаг пассивки — из каталога, а не из сохранённого навыка: у героев,
      // выданных до появления пассивок, в профиле его нет, и без этой строки
      // движок не увидел бы пассивку у старых записей (самозалечивание §17).
      ...(cat.passive ? { passive: true } : {}),
      desc: s.desc || cat.desc,
      damagePct,
      healPct,
      // 1.9.73 (жалоба игрока: «прокачал навыки за 60К, а разницы не видно»):
      // экран прокачки показывал только номер уровня. Сервер считает, во что
      // уровень превращается — сколько навык бьёт сейчас и сколько будет после
      // следующего улучшения. Клиент эти проценты не выводит сам: шаг роста
      // живёт в движке боя (skillLevelScale) и уже менялся дважды.
      rarityMult: cat.rarityMult ?? skillRarityMult(hero.rarity),
      effDamagePct: Math.round(damagePct * skillLevelScale({ level }, SKILL_STEP_HERO)
        * deadPerkDamageMult(hero, { ...cat, level }) * (cat.rarityMult ?? skillRarityMult(hero.rarity))),
      // Лечение героя игрока растёт тем же шагом, что урон (бой — combat-engine
      // applySupportHeal, 13.09); мягкий шаг здесь отдавал API неверные числа.
      effHealPct: Math.round(healPct * skillLevelScale({ level }, SKILL_STEP_HERO)),
      nextDamagePct: Math.round(damagePct * skillLevelScale({ level: level + 1 }, SKILL_STEP_HERO)
        * deadPerkDamageMult(hero, { ...cat, level: level + 1 }) * (cat.rarityMult ?? skillRarityMult(hero.rarity))),
      nextHealPct: Math.round(healPct * skillLevelScale({ level: level + 1 }, SKILL_STEP_HERO)),
      durationTurns: cat.durationTurns ?? s.durationTurns ?? 0,
      cooldown: cat.cooldown ?? s.cooldown ?? 0,
      icon: s.icon || cat.icon,
      name: s.name || cat.name,
      unlockLevel: s.unlockLevel ?? cat.unlockLevel,
      behavior: cat.behavior || s.behavior,
      // Имя навыка — из профиля (может быть старым), поэтому стихию удара несём
      // из каталога явно: иначе визуал выводился бы из устаревшего имени.
      ...(cat.fx ? { fx: cat.fx } : {}),
      ...(cat.rageCost ? { rageCost: cat.rageCost } : {}),
    };
  });
}

/** Редкость по шаблону: первая звезда требует именно легендарную жертву. */
const RARITY_BY_TEMPLATE = Object.fromEntries(
  HERO_TEMPLATES.map((t) => [t.id, t.rarity || 'common']),
);
const HERO_PORTRAIT_BY_ID = Object.fromEntries(HERO_TEMPLATES.map((t) => [t.id, t.portrait || `/images/heroes/${t.id}.png`]));
const getHeroTemplateById = (id) => HERO_TEMPLATES.find((t) => t.id === id) || null;
const starterHeroDeps = () => ({
  addHeroToUser,
  getTemplateById: getHeroTemplateById,
  starterTemplateIds: STARTER_HERO_IDS,
});

// ── Враги этажей/карты/башни ──
// pveDifficulty / enemyCountForDifficulty / buildEnemyHeroTeam перенесены
// в pve-monsters.js (1.5.0) — там же низкоэтажный демпфер подземелья.
// Мёртвые enemyRarityWeights/pickWeightedRarity удалены (1.5.0): редкость
// монстров не взвешивалась — этот код никогда не вызывался и вводил в
// заблуждение.

/**
 * Враги Башни переехали в pve-tower.js (1.9.13) — там же лечение «стены» на
 * боссовых этажах (жалоба: «на 49 у врагов 6К мощи, на 50 — 13К»).
 * Здесь остаётся только связка с данными сервера.
 */
const towerDeps = () => ({
  templates: HERO_TEMPLATES,
  scaleHeroStats,
  heroStatScale: HERO_STAT_SCALE,
  inferRole,
  enemyCount: 3,
  // 2.1.x: доводка врага до целевой мощи этажа (pve-tower.towerTargetPower) —
  // без неё билдер работает в прежнем статном режиме, и живая кривая едет.
  estimateBattlerPower,
});

function buildTowerHeroTeam(user, ctx = {}) {
  const difficulty = ctx.difficulty ?? pveDifficulty(user, ctx);
  const count = ctx.forceCount ?? enemyCountForDifficulty(difficulty, ctx);
  return buildTowerUnits({ ...ctx, difficulty, forceCount: count }, towerDeps());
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
  // Карта (1.9.39, решение владельца): фоны как у осады альянса — три карты
  // перестали быть «лес/пустыня/зима» и стали полем боя со своим бестиарием.
  if (ctx.worldIdx === 0) return 'siege-grove';
  if (ctx.worldIdx === 1) return 'siege-ash';
  if (ctx.worldIdx === 2) return 'siege-frost';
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
    nameKey: e.nameKey || null,
    templateId: e.templateId,
    monsterId: e.monsterId || null,
    unitType: e.unitType || (e.monsterId ? 'monster' : null),
    rarity: e.rarity || null,
    level: e.level,
    image: e.image || null,
    isBoss: !!e.isBoss,
    featured: !!e.featured,
    role: e.role || null,
    // 1.9.1: слабость к классу героев — игрок должен видеть её, иначе менять
    // состав ради неё некому и незачем.
    weakTo: e.weakTo || null,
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

// 1.5.8: боссы подземелья идут по той же пологой кривой (dungeonScaling), что и
// обычные этажи — усиленный «шаг», а не экспоненциальный шип. Это чинит непроходимый
// F10-босс для новичка и убирает 118М-HP боссов на глубине. Калибровка (симуляция):
// F10 лёгкий (L5 ~100%), стена макс-игрока ~F320-340. Башня/симы/тесты зовут
// buildSuperMonsterTeam без scale — их прежняя формула не меняется.
// 1.6.0: боссы были острыми «шипами» мид-гейма (стартовый отряд: F20 92% → F30 2%).
// Смягчены вместе с общим нёрфом монстров: POWER 1.9→1.6, HP 2.7→2.3.
// 1.7.0: общий нёрф «монстры −15%» коснулся и боссов (владелец: «боссов считай
// монстрами»): POWER 1.6→1.36 (= ×0.85). HP-бюджет сознательно сохранён (2.3) —
// босс-файты не должны схлопнуться по длительности; снижается только сила ударов.
// 1.9.59+ (elimination, бой до уничтожения): босса надо ДОБИТЬ, «пережить по
// очкам» больше нельзя. Старые константы под добиванием давали стену уже на
// входе: стартовый отряд (L1–L7) проигрывал босс-этаж F10 в 100% боёв
// (замер dungeon-winrate-sim, в бюджетном режиме было 79%). Перекалибровано:
// POWER 1.36→0.9, HP 2.3→1.1. Замеры после (стартеры, elimination): F10 L1 ≈ 88%,
// F20 L3 ≈ 100%, F30 L7 ≈ 53%, F50 L10 ≈ 9% — вход снова лёгкий, глубина
// остаётся проверкой. POWER < 1 не «слабее моба»: у босса базовые статы шаблона
// и +4 уровня (DUNGEON_BOSS_LEVEL_BONUS), файт держится ~25 раундов против ~21
// у обычного этажа. Ежедневный/мировой/гильд-боссы не затронуты — у них свои
// модули (daily-boss.js, routes/world-boss.js, routes/guild.js).
// 2.1.x: константы и dungeonBossScale переехали в pve-monsters — единый
// источник для боевой игры и симов; прежнее дублирование расходилось
// (сим мерил босса на 28% слабее живого: 0.9 против 0.82×BUMP=1.25).
const { DUNGEON_BOSS_POWER, DUNGEON_BOSS_HP, DUNGEON_BOSS_LEVEL_BONUS, dungeonBossScale } = require('./pve-monsters');

function buildPveEnemies(user, ctx, teamAvgLevel) {
  const enemyArt = resolvePveEnemyArt(ctx);
  const difficulty = ctx.difficulty ?? pveDifficulty(user, ctx);

  // Боссовый этаж: 1 босс (в центре) + 2 обычных миньона по бокам.
  if (ctx.isBoss) {
    let boss;
    let minions;
    if (enemyArt === 'heroes') {
      // 2.1.x: боссовый этаж башни собирается целиком в pve-tower
      // (buildTowerFloorTeam — босс + 2 миньона его редкости, целевая мощь
      // боссового этажа). Тем же билдером пользуются коридорные тесты и
      // симы — тест меряет ровно то, что видит игрок, расхождение «мёртвого»
      // и живого пути устранено.
      return centerFeaturedEnemy(buildTowerFloorTeam({ ...ctx, difficulty }, towerDeps()));
    }
    boss = (enemyArt === 'monsters' && ctx.type === 'pve' && ctx.floor != null)
      ? buildSuperMonsterTeam(ctx.floor, teamAvgLevel, Date.now(), { scale: dungeonBossScale(ctx.floor) })
      : buildEnemyHeroTeam(user, {
        ...ctx, difficulty, enemyArt, forceCount: 1,
        // Босс каждой карты — мировой босс (1.9.39). Раньше на всех трёх
        // картах стоял один и тот же капитан проклятых.
        forceMonsterId: ctx.type === 'map' ? mapWorldBossId(ctx.worldIdx) : undefined,
      });
    // Миньоны босс-этажа подземелья — со слотов боец+маг скелета
    // (skeletonOffset 1): танковый слот представляет сам босс, иначе
    // босс-танк + танк скелета собирали архетип «две стены» (стена F40).
    const dungeonMinions = enemyArt === 'monsters' && ctx.type === 'pve' && ctx.floor != null;
    minions = buildEnemyHeroTeam(user, {
      ...ctx, difficulty, enemyArt, isBoss: false, forceCount: 2,
      ...(dungeonMinions ? { skeletonOffset: 1 } : {}),
    });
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
const { RARITY_ORDER, SUMMON_PITY_MAX, rollRarity, resolveSummonOdds, summonOddsConfig } = require('./summon-odds');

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

function rollHero(forceMin4 = false, forceTier = null, forceRarity = null) {
  if (forceRarity) return pickFromRarityPool(forceRarity);
  if (forceTier) return pickFromTierPool(forceTier);
  // 1.9.69: ролл идёт по ДЕЙСТВУЮЩЕЙ таблице — с учётом админских ручек
  // summon.mythicChance / summon.legendaryChance. Раньше они не читались вовсе.
  let rarity = rollRarity(Math.random, resolveSummonOdds({
    mythicChance: remoteConfig.cfg('summon.mythicChance', undefined),
    legendaryChance: remoteConfig.cfg('summon.legendaryChance', undefined),
  }));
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
  // Древо мастерства закрыто (2.0.21): возвращаем вложенные рубины и снимаем
  // его бонусы, обнуляя таланты. Одноразово — отметка внутри функции.
  refundExpertiseTree(u);
  if (u.castleLevel === undefined) u.castleLevel = 1;
  if (!u.buildings || typeof u.buildings !== 'object') u.buildings = newBuildings();
  // Заодно закрывает 1.4.1: у старых профилей нет новых зданий карты (магазин,
  // рынок) — добавляем недостающие ключи, иначе улучшение падает на чтении уровня.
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
  // 1.9.39: не просто «создать, если нет», а привести к текущей модели —
  // у старых профилей вторая и третья карты лежат как -1 (наследие цепочки) и
  // без миграции остаются запертыми даже при открытом по уровню героя мире.
  ensureMapProgress(u);
  if (u.lastUpdate == null) u.lastUpdate = Date.now();
  if (u.updatedAt == null) u.updatedAt = u.lastUpdate;
  if (!u.createdAt) u.createdAt = u.lastUpdate;
  ensureMailbox(u);

  // 1.5.8: расписание слотов витрины изменилось (пороги замка 1/1/4/7/10/13).
  // Одноразово сбрасываем ранее выставленных героев, чтобы игроки переставили их
  // заново под новые правила (иначе герои «застревали» в теперь-закрытых ячейках).
  if (!u.displaySlotsResetV2) {
    u.displaySlots = {};
    u.displaySlotsResetV2 = true;
  }
  // 2.0.27: витрина могла остаться с записями для закрытых слотов и удалённых
  // героев (вайп сбрасывает замок и сносит мификов, а её не трогал). Чистим при
  // каждом чтении профиля — застрявшие аккаунты чинятся сами.
  ensureDisplaySlots(u);

  migrateUserBackpack(u);
  ensureUserMaterials(u);
  ensureCraftBuffs(u);
  // arenaEnergyUpdatedAt — legacy-поле старого реген-пула арены: дневной пул
  // (battle-energy.js makeDailyPool) его не читает, записи удалены в 1.5.2.
  if (u.arenaEnergy === undefined) { u.arenaEnergy = 10; }
  if (u.dungeonEnergy === undefined) { u.dungeonEnergy = 12; u.dungeonEnergyUpdatedAt = Date.now(); }
  if (u.towerEnergy === undefined) { u.towerEnergy = 12; u.towerEnergyUpdatedAt = Date.now(); }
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

  // Авто-правка перелива (баг пустого uncommon-пула): epic/legendary → 1 звезда
  // + карты-дубли по 1. Одноразово на игрока (флаг), сразу при загрузке, без
  // ручного действия. Кнопка в админке — немедленный проход по всей базе.
  const starFix = applyStarRemediationOnce(u);
  if (starFix.heroes || starFix.cards) {
    console.log(`⭐ Игрок ${u.id}: 1 звезда у epic/legendary — героев ${starFix.heroes}, карт убрано ${starFix.cards}`);
  }
  // 2026-09-13: звёзды, поднятые на баге «только пыль, без карт», снимаются,
  // пыль за них возвращается. Одноразово (флаг starUpBugRollbackV1).
  const starBug = applyStarUpBugRollbackOnce(u);
  if (starBug.stars) {
    console.log('[star-up-bug-rollback]', JSON.stringify({ userId: u.id, heroes: starBug.heroes, stars: starBug.stars, dust: starBug.dust }));
  }

  // Перераспределение базовых статов по роли (танк→sta, маг→int, атакер→str),
  // с сохранением мощи. База заморожена в сейве при призыве, поэтому уже
  // полученным героям расклад чиним здесь. Одноразово (флаг statRoleVersion).
  const statFix = applyStatRoleMigration(u, HERO_ROLE_BY_ID, RARITY_BY_TEMPLATE);
  if (statFix.heroes) {
    console.log(`📊 Игрок ${u.id}: перераспределение статов по роли — героев ${statFix.heroes}`);
  }

  (u.heroes || []).forEach((h) => {
    if (!h) return;
    h.skills = syncHeroSkillCombatStats(h);
    ensureHeroStatLevels(h);
  });

  const seen = {};
  const cleaned = [];
  // Какую копию дубликата оставить: звёзды важнее всего, затем ПРОКАЧКА НАВЫКОВ
  // (раньше навыки не считались — оставлялась копия с skills=0, и игрок терял
  // прокачку), затем уровень.
  const skillScore = (hero) =>
    (hero.skills || []).reduce((sum, s) => sum + (Number(s?.level) || 0), 0);
  const progressionScore = (hero) =>
    (Number(hero?.stars) || 0) * 1_000_000
    + skillScore(hero) * 10_000
    + (Number(hero?.level) || 0);
  (u.heroes || []).forEach(h => {
    if (!h?.templateId) return;
    if (!seen[h.templateId]) {
      seen[h.templateId] = h;
      cleaned.push(h);
      return;
    }
    const kept = seen[h.templateId];
    // Кто бы ни проиграл, его уровни навыков НЕ выбрасываем: переносим максимум
    // по каждому слоту в оставшегося героя (с потолком MAX_SKILL_LEVEL). Иначе
    // пара «1★ с прокачанными навыками» vs «2★ без навыков» молча хоронила все
    // вложенные в навыки алмазы одной картой в рюкзак.
    const mergeSkillLevels = (winner, loser) => {
      for (const ls of loser.skills || []) {
        const ws = (winner.skills || []).find((x) => x.slot === ls.slot);
        if (ws) ws.level = Math.min(MAX_SKILL_LEVEL, Math.max(Number(ws.level) || 0, Number(ls.level) || 0));
      }
    };
    if (progressionScore(h) > progressionScore(kept)) {
      mergeSkillLevels(h, kept);
      const idx = cleaned.indexOf(kept);
      cleaned[idx] = h;
      seen[h.templateId] = h;
    } else {
      mergeSkillLevels(kept, h);
    }
    backpackAddItem(u, 'card', h.templateId, 1);
  });
  if (cleaned.length !== (u.heroes || []).length) {
    console.log(`🧹 Игрок ${u.id}: дубликаты → рюкзак (${(u.heroes || []).length - cleaned.length} карт)`);
    u.heroes = cleaned;
    // Легальное сжатие ростера: снимок и пик обязаны сдвинуться, иначе
    // recoverHeroRosterIfNeeded откатит ростер на дедуп при каждой загрузке.
    refreshHeroRosterSnapshot(u);
  }
  // 1.9.18: очки экспертизы переезжают в общий список характеристик (1 очко =
  // 2 уровня строки), после чего экспертизы как отдельной прокачки больше нет.
  (u.heroes || []).forEach((h) => { ensureHeroStatLevels(h); mergeHeroExpertise(h); normalizeHeroSkills(h); });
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
    if (parsed.guilds._worldBoss) {
      worldBossHolder.set(parsed.guilds._worldBoss);
      delete parsed.guilds._worldBoss;
      // Разовый сид выделенного ключа: если события там ещё нет, переносим
      // копию из блоба. Без этого первый же инстанс, поднявшийся после
      // переезда, показал бы игрокам чистого босса вместо накопленного урона.
      seedWorldBossKey();
    }
    Object.assign(guildsRef, parsed.guilds);
    Object.values(guildsRef).forEach((g) => {
      if (g && g.id) alliance.ensureAllianceGuild(g);
    });
  }
  if (parsed.gameSecurity) {
    // sanitizeSecurityState выбрасывает легаси globalResourceLog (схема v1,
    // 10 000 записей ≈ 5 МБ): иначе он затянулся бы в память и уехал обратно в
    // KV при первом же сохранении. Блоб из KV уже очищен в loadSecurityBlob —
    // здесь закрываем вторую дверь, монолит в файловом режиме.
    const { sanitizeSecurityState } = require('./anti-cheat/suspicious-log');
    const { state, legacyCount } = sanitizeSecurityState(parsed.gameSecurity);
    Object.assign(gameSecurity, createGameSecurityState(), state);
    if (legacyCount) {
      console.log('[security-blob][migrate-v1][startup]', JSON.stringify({ droppedResourceLogEntries: legacyCount }));
    }
  }
  Object.values(users).forEach((u) => migratePlayerProfile(u));
  // Сразу сохраняем миграции (catalogSyncVersion, snapshots) — иначе при краше до autosave всё сбросится
  if (Object.keys(users).length > 0 && !storage.IS_VERCEL) {
    saveDataToDisk();
  }
}

async function loadDataFromDisk() {
  // СНАЧАЛА эпоха сезона (кнопка «Start Beta Test» в maintenance-блобе), и ТОЛЬКО
  // ПОТОМ профили и гильдии. Раньше порядок был обратный: applyPersistedState
  // гонял ensureAllianceGuild по каждой гильдии, эпоха ещё не была загружена,
  // seasonId считался по дефолту и расходился с тем, что в KV, —
  // resetAllianceProgress ВАЙПИЛ казну и XP альянсов на КАЖДОМ холодном старте
  // serverless-инстанса (прод 23–30.08: донаты ~4.2кк золота и XP 250/528 → 0/528).
  // С ретраями: если чтение блоба на холодном старте молча падает, инстанс
  // остаётся на дефолтной эпохе и считает ДРУГОЙ seasonId — такие инстансы
  // пересбрасывали сезон гильдиям по кругу (мигание/гибель рейд-босса).
  try {
    const { setGameSeasonEpoch, markGameSeasonEpochResolved } = require('./game-season');
    let blob = null;
    let readFailed = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        blob = await storage.loadMaintenanceBlobStrict();
        readFailed = false;
        break;
      } catch {
        readFailed = true;
        if (attempt < 2) await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
    }
    if (blob && blob.betaStartAt) {
      setGameSeasonEpoch(blob.betaStartAt);
      console.log(`🧪  Бета-старт из блоба: ${new Date(blob.betaStartAt).toISOString()}`);
    }
    if (!readFailed) {
      // Блоб ПРОЧИТАН (пустой — тоже исход: кнопку беты не нажимали, дефолтная
      // эпоха окончательна) — сезонным сбросам можно работать. Отложенный
      // сброс переживёт запрос; вайп по неверной эпохе необратим.
      markGameSeasonEpochResolved();
    } else {
      console.error('⚠️  maintenance-блоб не прочитан после 3 попыток — эпоха сезона по дефолту/env, сезонные сбросы ОТЛОЖЕНЫ');
    }
  } catch (e) {
    console.error('⚠️  beta start load:', e.message);
  }
  try {
    const parsed = await storage.loadAllUsersForStartup();
    applyPersistedState(parsed);
    console.log(`💾  Прогресс загружен (${storage.getStorageMode()}): ${Object.keys(users).length} игрок(ов)`);
  } catch (e) {
    console.error('⚠️  Не удалось загрузить сохранение:', e.message);
  }

  // Автораздача призов конкурса «Кровавый Призыв» за ЗАВЕРШЁННЫЙ месяц (идемпотентно
  // по contestLastMonth в maintenance-blob). Ранжируем ВСЕХ игроков из KV.
  try {
    const blob = (await storage.loadMaintenanceBlob().catch(() => null)) || {};
    const prevMonth = limitedOffer.monthIndex(Date.now()) - 1;
    // Полный скан игроков делаем ТОЛЬКО когда месяц сменился и приз ещё не роздан.
    // ?? -1: индекс первого цикла — 0, и дефолт «0» означал бы «уже роздан».
    const contestLastDone = Number.isFinite(blob.contestLastMonth) ? blob.contestLastMonth : -1;
    if (contestLastDone >= prevMonth) throw { __skip: true };
    const state = { lastDistributedMonth: contestLastDone };
    /**
     * Ранжировать ОБЯЗАТЕЛЬНО по всей базе из KV (2.0.21).
     *
     * Раньше при сбое загрузки молча подставлялась память инстанса — а на
     * холодном старте она почти пуста. Победителей находилось ноль, призы
     * никому не уходили, но цикл всё равно помечался розданным: второй попытки
     * уже не будет никогда. Похоже, именно так и пропали награды первого
     * «Кровавого Призыва».
     *
     * Теперь при недоступной базе раздача откладывается до следующего запуска.
     */
    const loadedUsers = storage.loadAllUsers ? await storage.loadAllUsers().catch(() => null) : null;
    if (!loadedUsers && storage.useKv) {
      console.error('⚠️  Кровавый Призыв: база игроков недоступна — раздача отложена');
      throw { __skip: true };
    }
    const allUsers = loadedUsers || users;
    const pickRandomHero = (pool) => pool[Math.floor(Math.random() * pool.length)];
    const awardFn = (u, { crystals, heroId }) => {
      // Отметка «приз за этот цикл выдан» живёт В ПРОФИЛЕ ИГРОКА (2.0.21).
      // Раньше защита от повторной выдачи была только одна — общая на всех, в
      // maintenance-blob. Из-за этого повторить раздачу после сбоя было нельзя:
      // второй проход выдал бы призы заново тем, кому они уже дошли. Отметка в
      // профиле делает выдачу безопасной для повтора, а значит — восстановимой.
      /**
       * `|| -1` здесь врал ровно там, где защита нужнее всего: у ПЕРВОГО цикла
       * индекс 0, а `0 || -1` даёт -1 — «приз не выдавался». Отметка сама себя
       * стирала, и каждый холодный старт слал победителю ещё одно письмо с
       * призом. Та же ошибка уже ловилась в limited-offer (2.0.21), здесь
       * осталась.
       */
      const rawCycle = u.contestPrizeCycle;
      // null/undefined = «не выдавался» (Number(null) даёт 0, то есть «цикл 0
      // уже оплачен» — ровно противоположный смысл).
      const paidCycle = rawCycle == null || !Number.isFinite(Number(rawCycle)) ? -1 : Number(rawCycle);
      if (paidCycle >= prevMonth) return;
      u.contestPrizeCycle = prevMonth;
      u.resources = u.resources || {};
      // 1.5.8: приз приходит письмом с кнопкой «Забрать» (игрок офлайн). Герой
      // добавляется сразу в коллекцию, но упомянут в письме — чтобы игрок понимал,
      // откуда у него герой (клейм-почта не умеет выдавать героев).
      let heroName = null;
      if (heroId) { const tpl = HERO_TEMPLATES.find((t) => t.id === heroId); if (tpl) { addHeroToUser(u, tpl); heroName = tpl.name || tpl.id; } }
      if (crystals || heroName) {
        const body = heroName
          ? `Награда за место в месячном конкурсе рефералов «Кровавый Призыв»: ${crystals ? crystals + '💎 и ' : ''}герой «${heroName}» (уже в вашей коллекции)${crystals ? '. Заберите алмазы!' : '.'}`
          : 'Награда за место в месячном конкурсе рефералов «Кровавый Призыв». Заберите приз!';
        deliverRewardMail(u, { title: 'Приз «Кровавый Призыв»', body, rewards: crystals ? { crystals } : {}, source: 'contest' });
      }
    };
    const result = limitedOffer.distributeContestPrizes(allUsers, pickRandomHero, awardFn, state, Date.now());
    if (result.distributed) {
      // Призы победителей сохраняем ПО-НАСТОЯЩЕМУ: сбой записи означает, что
      // игрок остался без приза (профиль живёт в KV, а память инстанса умрёт
      // вместе с ним). Раньше ошибка глоталась как best-effort, а цикл всё
      // равно помечался розданным — приз в 5000 💎 и мифического героя терялся
      // молча и навсегда.
      const failed = [];
      for (const a of result.awards) {
        const winner = allUsers[a.userId];
        if (!winner || !storage.saveUser) continue;
        try {
          await storage.saveUser(a.userId, winner);
        } catch (saveErr) {
          failed.push(a.userId);
          console.error('⚠️  Кровавый Призыв: приз не сохранён', a.userId, saveErr && saveErr.message);
        }
      }
      // Пустой список победителей при живой базе — законный исход (никто не
      // приглашал друзей). А вот если призы никому не ушли, ПОТОМУ ЧТО игроков
      // не увидели, цикл помечать нельзя: это и есть потеря наград.
      if (result.awards.length === 0 && Object.keys(allUsers || {}).length === 0) {
        console.error('⚠️  Кровавый Призыв: в базе ноль игроков — цикл не помечаем, повторим позже');
      } else if (failed.length === 0) {
        blob.contestLastMonth = state.lastDistributedMonth;
        await storage.saveMaintenanceBlob(blob).catch(() => {});
        console.log(`🏆  Кровавый Призыв: раздано ${result.awards.length} призов за цикл ${result.month}`);
      } else {
        // Цикл НЕ помечаем — следующий холодный старт повторит раздачу. Тем, у
        // кого приз уже сохранён, повтор ничего не выдаст: их профиль помечен
        // contestPrizeCycle.
        console.error(`⚠️  Кровавый Призыв: ${failed.length} из ${result.awards.length} призов не сохранены — раздача будет повторена`);
      }
    }
  } catch (e) {
    if (!e || !e.__skip) console.error('⚠️  contest distribute:', e && e.message);
  }
}

let loadPromise = null;
function ensureDataLoaded() {
  if (!loadPromise) loadPromise = loadDataFromDisk();
  return loadPromise;
}

function saveDataToDisk(...explicitUserIds) {
  return runSaveDataToDisk(explicitUserIds, { enqueue: true });
}

/**
 * @param {string[]} explicitUserIds
 * @param {{enqueue?: boolean}} [opts] — enqueue:false нужен вызывающему, который
 *   сам обрабатывает конфликт и кладёт в очередь запроса ИТОГ повтора, а не
 *   промежуточный отказ (иначе persistMiddleware ответит 503 несмотря на
 *   удачный повтор). См. saveRequestUserWithRetry.
 */
function runSaveDataToDisk(explicitUserIds, { enqueue = true } = {}) {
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
    // _worldBoss здесь — РЕЗЕРВНАЯ копия (истина в своём ключе, см.
    // seedWorldBossKey): снятие её в том же релизе, где ключ только вводился,
    // обнулило дневной прогресс события — новым инстансам стало неоткуда сеяться.
    ? { ...(guildsRef || {}), _allianceWorld: alliance.exportAllianceWorld(), _worldBoss: worldBossHolder.get() }
    : undefined;

  // ZSET-лидерборды: best-effort пуш свежих скоров после каждого сохранения.
  // Единая точка — бои (wins/towerFloor/pveTier), здания (prosperity) и герои
  // (power) меняют метрики через saveDataToDisk, обвязывать каждый роут не
  // нужно. Fire-and-forget: ошибки логируем, игровой ответ не блокируем.
  for (const u of Object.values(usersPayload)) {
    updateUserLeaderboards(u, heroPower, storage)
      .catch((e) => console.warn('⚠️  leaderboard hook:', e.message));
    // Карточка игрока (компактный индекс для списков/поиска) — та же единая
    // точка. Запись идёт ТОЛЬКО когда карточка изменилась (сверка по _cardHash
    // в профиле), иначе частые сейвы вроде сбора ресурсов тратили бы по лишней
    // KV-записи каждый.
    //
    // Промис кладём в очередь запроса (enqueueSave), а не оставляем
    // fire-and-forget: на serverless лямбда замерзает сразу после ответа, и
    // незавершённая запись просто теряется — карточка отстала бы от профиля.
    enqueueSave(
      updatePlayerCard(u, heroPower, storage)
        .catch((e) => console.warn('⚠️  player card hook:', e.message)),
    );
  }

  const current = storage.saveGameData({
    users: usersPayload,
    guilds: guildsPayload,
    gameSecurity,
  }, { liveGuilds: guildsRef }) // синхронизируем in-memory guildsRef со свежим KV после записи (анти-клобер доната/славы)
    .then((r) => {
      // Мир осад записан в blob — отметка «синхронно»: refresh после этого
      // может вливать свежий мир из KV (иначе dirty-гейт его остановит).
      alliance.markAllianceWorldSynced();
      return r;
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
  if (enqueue) enqueueSave(current);
  return current;
}

/**
 * Сохранить профиль ТОГО, КТО СДЕЛАЛ ЗАПРОС, с ОДНИМ повтором при CAS-конфликте.
 *
 * Зачем: даже после свежего чтения профиля остаётся окно — пока хендлер считает,
 * тот же игрок успевает записаться другим запросом (второй таб, недоигранный
 * запрос предыдущей сессии). Тогда CAS отклонял запись, и человек получал 503
 * «Не удалось сохранить прогресс» на открытии игры. Замер на проде: свежее
 * чтение убрало 5 конфликтов в час до 1, этот повтор добирает остаток.
 *
 * saveDataToDisk при конфликте уже перечитывает свежую копию в users[id] —
 * остаётся наложить на неё мутации запроса заново (reapply ОБЯЗАН быть
 * идемпотентным) и записать ещё раз. В очередь запроса кладём только итог:
 * промежуточный отказ не должен превращаться в 503 после удачного повтора.
 *
 * @param {string} userId
 * @param {(fresh: object) => void|Promise<void>} reapply
 * @returns {Promise<{ok: boolean, retried?: boolean}>}
 */
/**
 * Состояние игрока на вход в игру: ник/пол из интро, привязка гостя, офлайн-доход,
 * дневной вход, сезон, стартовые герои, миграции. ИДЕМПОТЕНТНА — каждый шаг либо
 * гейтится (ник ставится только поверх заглушки, устройство привязывается только
 * если ещё не привязано, стартовые герои выдаются только при пустой коллекции),
 * либо считается от отметок времени самого профиля (доход и активность берут
 * lastUpdate свежей копии, поэтому повторное применение не начисляет второй раз).
 *
 * Именно это и позволяет наложить её заново на свежую копию профиля при
 * CAS-конфликте, вместо того чтобы отвечать игроку 503 на открытии игры.
 */
function applyInitRefresh(target, req, { isNewUser = false } = {}) {
  // Ник из интро / localStorage — иначе рейтинг показывает «Герой».
  const clientNick = req.body.nick || req.body.firstName;
  if (clientNick) {
    applyLordName(target, clientNick, { force: isPlaceholderLordName(target.firstName) });
  }

  // Пол выбирается в интро и раньше жил только в localStorage — сохраняем на сервере.
  if (req.body.gender === 'male' || req.body.gender === 'female') {
    target.gender = req.body.gender;
  }

  if (isGuestUserId(target.id)) {
    ensureGuestSecret(target);
    // Bind the device on first use only — never silently rebind an already-bound
    // guest. Combined with verifyGuestInitAccess (which requires the guest secret,
    // or device proof for unmigrated legacy ids), this prevents an arbitrary client
    // from squatting/hijacking an existing guest id.
    if (req.body.deviceId && !target.guestDeviceId) {
      target.guestDeviceId = String(req.body.deviceId).trim();
    }
  }

  // ── Офлайн-доход: сколько ресурсов накопилось, пока игрока не было ──
  const beforeGold = target.resources.gold, beforeWood = target.resources.wood;
  const beforeStone = target.resources.stone, beforeCrystals = target.resources.crystals;
  const beforeIron = target.resources.iron || 0;
  const initNow = Date.now();
  const elapsedMs = initNow - target.lastUpdate;
  startReturningCampaign(target, { now: initNow, awayMs: elapsedMs });
  touchPlayerActivity(target, initNow);
  applyPassiveIncome(target);
  const offlineGain = {
    gold:     Math.floor(target.resources.gold     - beforeGold),
    wood:     Math.floor(target.resources.wood     - beforeWood),
    stone:    Math.floor(target.resources.stone    - beforeStone),
    crystals: Math.floor(target.resources.crystals - beforeCrystals),
    iron:     Math.floor((target.resources.iron || 0) - beforeIron),
  };
  const showOfflinePopup = !isNewUser && elapsedMs > 2 * 60 * 1000 &&
    (offlineGain.gold > 0 || offlineGain.wood > 0 || offlineGain.stone > 0
      || offlineGain.crystals > 0 || offlineGain.iron > 0);

  // ── Дневной вход ──
  touchDailyLogin(target);
  ensurePvpSeasonUser(target);

  const starterPulls = ensureStarterHeroes(target, starterHeroDeps());
  migratePlayerProfile(target);
  ensureCatalogSync(target);

  auditPowerDrop(target);
  noteTelegramEntry(target, req);

  return { offlineGain, showOfflinePopup, starterPulls, elapsedMs };
}

/**
 * МЕТКА ВХОДА ЧЕРЕЗ TELEGRAM (2.0.8).
 *
 * Признака «игрок пришёл из Telegram» в профиле не было вообще: аккаунт из
 * мини-приложения отличался от гостевого только формой userId (числовой id
 * против guest_*), а этого мало — по нему не видно ни когда человек зашёл
 * впервые, ни под каким он ником в Telegram. Админ-панели нужно и то и другое,
 * поэтому пишем метку при каждом входе с валидной initData.
 *
 * Счётчика входов здесь нет НАМЕРЕННО: при конфликте CAS applyInitRefresh
 * накладывается на свежую копию профиля повторно, и счётчик прибавился бы
 * дважды за один вход. Даты идемпотентны, поэтому переживают любой повтор.
 */
function noteTelegramEntry(user, req) {
  const tg = req?._tgProfile;
  if (!user || !tg?.id) return;
  const now = Date.now();
  const prev = (user.tgAuth && typeof user.tgAuth === 'object') ? user.tgAuth : null;
  user.tgAuth = {
    id: String(tg.id),
    username: tg.username || prev?.username || null,
    lang: tg.language_code || prev?.lang || null,
    firstAt: Number(prev?.firstAt) || now,
    lastAt: now,
  };
}

/**
 * СЛЕД ПАДЕНИЯ МОЩИ (жалоба игрока nobrakes, 2.0.7).
 *
 * «Прокачал героев и снаряжение — было 103.7k; зашёл снова — 100.2k, и урон
 * упал вместе с числом». Воспроизвести на копии данных не удалось: профиля
 * жалующегося в ней нет, а слагаемых у мощи полтора десятка (здания,
 * исследования, VIP, альянс, экипировка, витрина, крафт-бусты, синергия,
 * строй), и любое из них могло просесть.
 *
 * Поэтому пишем след: при входе сравниваем мощь с той, что была на прошлом
 * входе, и при падении больше чем на 1% логируем ПОЛНЫЙ разбор. Одна запись в
 * логе назовёт виновное слагаемое точно — гадать больше не придётся.
 *
 * Стоит ровно один расчёт мощи на вход и хранит одно число в профиле.
 */
function auditPowerDrop(user) {
  try {
    const now = heroPower(user);
    const prev = user._powerAudit;
    if (prev && prev.value > 0 && now < prev.value * 0.99) {
      console.warn('⚠️  [power-drop]', JSON.stringify({
        userId: user.id,
        was: prev.value,
        now,
        lostPct: +(((prev.value - now) / prev.value) * 100).toFixed(1),
        sinceMs: Date.now() - (prev.at || 0),
        breakdown: userPowerBreakdown(user),
        craftBuffs: (user.craftBuffs || []).map((b) => `${b.id}:${b.battlesLeft}`),
        guildId: user.guildId || null,
        vip: getVipTier(user).level,
        team: resolveBattleTeamUids(user),
      }));
    }
    user._powerAudit = { value: now, at: Date.now() };
  } catch (e) {
    console.warn('⚠️  power audit:', e.message);
  }
}

function saveRequestUserWithRetry(userId, reapply) {
  const promise = (async () => {
    try {
      await runSaveDataToDisk([userId], { enqueue: false });
      return { ok: true };
    } catch (e) {
      if (e?.code !== 'STORAGE_CONFLICT' || !storage.useKv) throw e;
      const fresh = users[userId]; // saveDataToDisk уже подставил свежую копию
      if (!fresh) throw e;
      if (typeof reapply === 'function') await reapply(fresh);
      await runSaveDataToDisk([userId], { enqueue: false });
      console.log('[save][init-retry-ok]', JSON.stringify({ userId, conflict: e.message }));
      return { ok: true, retried: true };
    }
  })();
  enqueueSave(promise);
  return promise;
}

async function flushPendingSave() {
  if (pendingSave) await pendingSave;
}

/**
 * Сохранить ВТОРИЧНЫЙ профиль (не того, кто сделал запрос) так, чтобы его
 * конфликт не ронял ответ.
 *
 * Зачем: saveGameData пишет пачку профилей одним Promise.all, и конфликт CAS
 * ЛЮБОГО из них отклонял всё сохранение → 503 доставался человеку, который
 * просто открыл игру. Классический случай — реферер: в init он не меняется, но
 * писался при каждом входе каждого приглашённого, а его копия в памяти почти
 * всегда устаревшая.
 *
 * @param {string} id — кого сохраняем.
 * @param {(fresh: object) => void} [reapply] — ИДЕМПОТЕНТНО применить нужную
 *   мутацию к свежей копии профиля. Вызывается при конфликте: копия
 *   перечитывается из KV, мутация накладывается заново, запись повторяется.
 */
function saveSecondaryUser(id, reapply = null) {
  if (!id || !users[id]) return null;
  const promise = (async () => {
    try {
      await storage.saveUser(id, users[id]);
      return { ok: true };
    } catch (e) {
      if (e?.code !== 'STORAGE_CONFLICT' || !storage.useKv) {
        console.warn('[save][secondary-failed]', JSON.stringify({ userId: id, error: e?.message || String(e) }));
        return { ok: false };
      }
      // Конфликт: перечитать свежее, наложить мутацию заново, записать ещё раз.
      try {
        const fresh = await storage.loadUser(id);
        if (!fresh) return { ok: false };
        users[id] = fresh;
        migratePlayerProfile(users[id]);
        if (typeof reapply === 'function') reapply(users[id]);
        await storage.saveUser(id, users[id]);
        console.log('[save][secondary-retry-ok]', JSON.stringify({ userId: id }));
        return { ok: true, retried: true };
      } catch (e2) {
        // Повтор тоже не удался — логируем и НЕ роняем ответ игроку.
        console.warn('[save][secondary-conflict]', JSON.stringify({
          userId: id, error: e2?.message || String(e2),
        }));
        return { ok: false };
      }
    }
  })();
  // Промис не реджектится никогда, поэтому в очереди запроса он безопасен:
  // persistMiddleware его дождётся (иначе на serverless запись не доживёт до
  // конца), но 503 из него не получится.
  enqueueSave(promise);
  return promise;
}

/** Повторная загрузка из KV/файла, если игрок не в памяти. */
async function findUser(userId, { fresh = false } = {}) {
  if (!userId) return null;
  if (users[userId] && !(fresh && storage.useKv)) return users[userId];

  if (storage.useKv) {
    try {
      const loaded = await storage.loadUser(userId);
      if (loaded) {
        // Не подменяем in-memory копию, если её версия РАВНА KV-версии: в ней
        // могут быть несохранённые мутации идущего прямо сейчас запроса
        // (призыв, бой, покупка). Безусловная подмена посреди чужого запроса
        // молча откатывала его прогресс — runSaveDataToDisk сериализует
        // users[id] на момент вызова, а не объект, который мутировал обработчик
        // (прод, 1.9.69: откат goldSummonPity 32→22 после параллельного
        // /api/init). _storageVersion бампится saveUserCas на самом объекте
        // после каждой успешной записи, а запись профиля всегда идёт одним
        // Lua (data + :ver атомарно), поэтому равенство версий означает: в KV
        // нет ничего, чего бы мы уже не видели.
        //
        // Границы гейта:
        //  - KV НОВЕЕ → подмена (устаревшая копия; ради этого fresh:true и
        //    добавляли в /api/init).
        //  - KV СТАРШЕ in-memory → версия пошла НАЗАД: такое бывает только
        //    после wipe/delete с пересозданием профиля. Это не «свежая копия»,
        //    а чужое будущее — подменяем и логируем, иначе тёплый инстанс
        //    вечно отдавал бы призрачный профиль до вайпа.
        //  - версии нет у in-memory объекта (новый, ещё не сохранённый) →
        //    гейт не срабатывает, поведение прежнее (подмена).
        const current = users[userId];
        if (current && current._storageVersion != null &&
            loaded._storageVersion != null) {
          if (loaded._storageVersion === current._storageVersion) {
            return current;
          }
          if (loaded._storageVersion < current._storageVersion) {
            console.warn('⚠️  [findUser][version-regression]', JSON.stringify({
              userId, kvVersion: loaded._storageVersion, memVersion: current._storageVersion,
            }));
          }
        }
        users[userId] = loaded;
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

  // Сквозное чтение guild blob на игровых роутах игрока (фикс «мигания»
  // альянс-бонуса дохода между serverless-инстансами): calcIncome и
  // getAllianceIncomeMult читают guild из in-memory guildsRef, а устаревший
  // инстанс не видит чужие прокачки tech/уровня альянса — множитель дохода
  // прыгал 1.15 ↔ 1.0 от запроса к запросу. Троттл 12с и «ver-GET сначала,
  // payload только при смене версии» — в storage.refreshGuildsBlob, поэтому
  // в окне троттла это 0 KV-чтений. Гильдии нет и в KV → множитель 1.0 (§18);
  // refresh best-effort, ошибка чтения не роняет запрос.
  await refreshGuilds();

  try {
    const mutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    // Battle previews write their short-lived session directly to KV. They do
    // not change player progress, so a profile lock here only makes repeated
    // preview requests collide with each other.
    const isBattlePreview = path === '/api/battle/pve-preview'
      || path === '/api/battle/waves-preview'
      || path === '/api/territory/attack-preview'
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
    /**
     * 2.0.20 (жалоба @nobrakes: «заточил вещи, обновил страницу — уровни ковки
     * сбросились в ноль, ресурсы не вернулись; мощь падала на каждом обновлении»).
     *
     * Профиль для GET брался из ПАМЯТИ инстанса (fresh: mutating → false).
     * Заточка — мутация: она уходит в KV с одного инстанса, а следующий GET
     * попадает на другой, где в памяти лежит снимок ДО заточки. Игрок видит
     * старые уровни ковки и меньшую мощь, хотя в хранилище всё на месте; при
     * следующей мутации этот устаревший снимок мог и перезаписать прогресс.
     *
     * Тем же лечили combat-report и combat-summary (см. routes/battle.js).
     * Здесь лекарство то же: роуты, отдающие СОСТОЯНИЕ ИГРОКА, читают свежее.
     *
     * 2.0.21 (аудит). Правило было БЕЛЫМ СПИСКОМ из четырёх префиксов, и в него
     * не попали территории, гильдия, альянс, рейтинг и боевые GET — то есть
     * ровно те разделы, где игрок смотрит на собственный прогресс. Каждый из
     * трёх случаев, которые уже дошли до игроков (уровни ковки @nobrakes, урон
     * Estelar по мировому боссу, врущая боевая панель), чинился добавлением ещё
     * одного префикса в этот список — и следующий раздел ждал своей жалобы.
     *
     * Поэтому список инвертирован: свежее чтение — поведение по умолчанию, а
     * перечислены наоборот те пути, где профиль игрока не нужен вовсе
     * (справочники и здоровье сервиса). Лишний KV-read стоит копейки; показать
     * игроку прогресс, отставший от его собственных действий, стоит доверия.
     */
    const SHARED_DATA_PATHS = ['/api/health', '/api/config', '/api/catalog', '/api/craft-config'];
    const skipFresh = SHARED_DATA_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
    let gameUser = await findUser(uid, { fresh: mutating || !skipFresh });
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
      // 1.4.9: на GET/HEAD ролловер применяем только в памяти, без сохранения —
      // read-only запрос не должен падать 503 на границе сезона. Сохранение
      // произойдёт на ближайшем mutating запросе; ролловер идемпотентен
      // (рейтинг сбрасывается один раз по seasonId, архив не дублируется).
      if (seasonResult.reset && mutating) saveDataToDisk(gameUser.id);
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

/**
 * Пассивный доход зданий урезан вдвое (2.0.22, решение владельца) — в паре с
 * подъёмом ресурсных наград за бои на 50% (RESOURCE_REWARD_BOOST в
 * routes/battle.js). Город должен кормиться игрой, а не временем в офлайне.
 *
 * Множитель стоит здесь, в единственной точке расчёта дохода: и пассивное
 * начисление, и превью «доход в час» в интерфейсе читают calcIncome, поэтому
 * цифра на экране не разойдётся с тем, что реально капает.
 */
const BUILDING_INCOME_MULT = 0.5;

function calcIncome(buildings, user = null) {
  const researchBonus = user ? getResearchEffect(user, 'production') : 0;
  const metallurgyBonus = user ? getResearchEffect(user, 'metallurgy') : 0;
  const vipBonus = user ? getVipTier(user).bonusIncome : 0;
  const resourceBoost = user ? globalResourceBoostMultiplier(user) : 1;
  const talentGain = user ? accountResourceGainMultiplier(user.expertise) : 1;
  const investBonus = user ? castleInvestmentBonus(user) : 0;
  const bonus = (1 + researchBonus + vipBonus + investBonus) * resourceBoost * talentGain * BUILDING_INCOME_MULT;
  // Альянс-бонус (тех harvest_rite + уровень альянса) — внутри единственной
  // точки расчёта дохода, чтобы превью на экране и начисление в тике
  // совпадали. Гильдии нет в памяти инстанса → множитель 1.0 (allianceIncomeMultFor).
  const allianceMult = user ? alliance.allianceIncomeMultFor(user, guildsRef) : 1;
  const production = resourceProductionIncome(buildings);
  const treasuryGoldBonus = 1 + Math.max(0, (buildings.sokrovischnitsa?.level || 1) - 1) * 0.03;
  return {
    gold:     production.gold * bonus * treasuryGoldBonus * allianceMult,
    wood:     production.wood * bonus * allianceMult,
    stone:    production.stone * bonus * allianceMult,
    iron:     production.iron * bonus * (1 + metallurgyBonus) * allianceMult,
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
// 1.9.38 (аудит экономики): было 2.2 — потолок рос быстрее и дохода, и цен, и к
// пятому уровню замка склад вмещал две недели добычи, к восьмому — два месяца.
// Тормоз «склад полон — иди трать» не работал вовсе. При 1.6 запас держится в
// 3–9 суток на ранних и средних уровнях, где это и важно.
// Ниже не опускаем: при 1.35 потолок железа перестаёт вмещать легендарный крафт
// (3.2 млн) до 12-го уровня замка — это сломало бы кузницу.
const CAP_GROWTH = 1.6;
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
  // Альянс-бонус к добыче шахт — тот же множитель, что и у зданий (calcIncome).
  getAllianceIncomeMult: (user) => alliance.allianceIncomeMultFor(user, guildsRef),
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
  if (user.guildId && guildsRef?.[user.guildId]) {
    // Альянс-множитель (тех harvest_rite + уровень альянса) уже применён
    // ВНУТРИ calcIncome — домножать income здесь повторно нельзя (это было
    // бы двойное применение, а превью на экране бонус по-прежнему не видел).
    // ensureAllianceGuild остаётся: тик — законное место сезонного rollover
    // и ленивых полей гильдии.
    alliance.ensureAllianceGuild(guildsRef[user.guildId]);
    // «Был онлайн» для списка активности альянса.
    alliance.touchAllianceActivity(user, now);
  }
  // 1.9.44 (решение владельца): потолков хранилища БОЛЬШЕ НЕТ.
  //
  // Жалоба игрока: «железо не растёт выше 2.7М с самого утра, хоть сундуки
  // открывай». Так и работало: пассивный доход останавливался на потолке
  // хранилища, а награды и сбор с территорий потолок превышать МОГЛИ. Игрок
  // оказывался выше потолка — и добыча переставала приходить совсем, при том
  // что шапка исправно рисовала «+53.3K/ч». Понять причину было неоткуда.
  //
  // Теперь доход начисляется целиком и всегда. Очки сокровищницы за
  // переполнение больше не капают (переполнения не существует) — их по-прежнему
  // дают ручные пожертвования, routes/buildings.js.
  const credit = (key, delta) => {
    user.resources[key] = (user.resources[key] || 0) + Math.max(0, delta);
  };
  credit('gold', income.gold * sec);
  credit('iron', (income.iron || 0) * sec);
  credit('wood', (income.wood || 0) * sec);
  credit('stone', (income.stone || 0) * sec);
  // Ленивый досчёт шахт: автосбор капает в ресурсы, ручная доля копится в
  // slot.accruedManual (кап 4ч), сверх капа — slot.lostAmount (сгоревшее).
  settleTerritory(user, now, territoryHelpers());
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
  // 0.10/тир (было 0.06): легендарка (tier 5) ≈ ×1.30 к статам коммона (tier 2) —
  // высокая редкость заметно превосходит уже на старте (не в 2×), навыки добавляют
  // сверху. Коммоны (tier 2) не меняются → стартовый коридор F1–9 не затронут.
  return 1 + Math.max(0, tier - 2) * 0.10;
}

// 1.8.1 (решение владельца): общий подъём боевых характеристик — обычным
// +50%, легендарным +60%, мифическим +70%. ЗДОРОВЬЕ НЕ ТРОГАЕМ: за HP отвечает
// sta (heroMaxHp = sta*40 + 600), поэтому множитель идёт только на str/int/agi/acc.
// 1.9.1 (решение владельца): общий подъём боевых чисел героев — характеристики и
// здоровье ×3. Множитель применяется в САМОМ РАСЧЁТЕ (а не в каталоге), потому
// что hero.base заморожен в профиле при призыве: иначе подъём получили бы только
// новые герои. Монстры и боссы подняты тем же множителем (pve-monsters,
// pve-bosses), поэтому сложность PvE не меняется — растут только цифры.
// Общая шкала боевых чисел живёт в combat-scale.js — там же объяснено, почему
// у монстров множитель выше (герои получили +20%, PvE компенсировано).
const { HERO_STAT_SCALE, HP_PER_STA, BATTLE_HP_MULT } = require('./combat-scale');

/** Общий подъём боевых чисел героя. Применяется последним, поверх всего. */
function scaleHeroStats(stats) {
  return {
    str: Math.round((stats.str || 0) * HERO_STAT_SCALE),
    int: Math.round((stats.int || 0) * HERO_STAT_SCALE),
    sta: Math.round((stats.sta || 0) * HERO_STAT_SCALE),
    agi: Math.round((stats.agi || 0) * HERO_STAT_SCALE),
    acc: Math.round((stats.acc || 0) * HERO_STAT_SCALE),
  };
}

// 1.9.39 (жалоба игроков: «некоторые легендарные слабее эпических»).
//
// Проверка показала: сами данные героев в порядке — по живой формуле
// (base × tier × boost) легендарки идут 189–256, эпики 131–154, инверсия была
// ровно одна и на 1 очко. Но ПРИРОСТ за редкость был мизерный: эпик и
// легендарка делят tier 5, и вся разница сводилась к boost 1.5 против 1.6 —
// плюс 6.7%. На карточке это не читалось совсем: танк-легендарка с упором в
// выносливость показывала ATK ниже, чем маг-эпик, потому что ATK считается от
// STR/INT, а не от редкости.
//
// Поднимаем разрыв до ~30% у легендарки и ~25% у мифика — тогда даже самый
// «неудачный» по роли герой высокой редкости читается сильнее любого эпика.
// Через boost, а не через tier: tier завязан на другие системы (гейты, магазин).
const RARITY_STAT_BOOST = { legendary: 1.95, mythic: 2.26 };
const RARITY_STAT_BOOST_DEFAULT = 1.5;
function rarityStatBoost(hero) {
  const rarity = String(hero?.rarity || '').toLowerCase();
  return RARITY_STAT_BOOST[rarity] || RARITY_STAT_BOOST_DEFAULT;
}

/**
 * ЗВЁЗДЫ — МУЛЬТИПЛИКАТИВНЫЙ РОСТ (2.0.10).
 *
 * Было `1 + (звёзды − 1) × 0.12`, то есть прибавка считалась от БАЗЫ и потому
 * затухала: 12% за вторую звезду, 8.8% за пятую, 6.1% за десятую. Владелец:
 * «улучшил легендарного героя и добавили очень мало статов». Так и было — на
 * легендарке 40 уровня звезда давала +94 STR при 782 имеющихся, то есть
 * вложение в дубли карт почти не читалось ни в бою, ни в мощи.
 *
 * Теперь каждая звезда даёт +20% от ТЕКУЩЕГО значения, поэтому ощущается
 * одинаково и первая, и десятая: та же легендарка получает +195 STR за вторую
 * звезду и +382 за пятую. Потолки: common/rare (5★) ×2.07 вместо ×1.48,
 * epic+ (10★) ×5.16 вместо ×2.08 — разрыв верхних редкостей владелец оставил
 * осознанно, звёзды должны быть одним из сильных бустов.
 *
 * Единственный источник правды: сюда же смотрят разбор мощи (heroPowerParts) и
 * симуляции баланса. Копий формулы быть не должно — они разъедутся.
 */
const STAR_STAT_STEP = 0.20;
function starStatMultiplier(stars) {
  return Math.pow(1 + STAR_STAT_STEP, Math.max(1, Number(stars) || 1) - 1);
}

function baseStatsAtLevel(hero) {
  const mult = (1 + (hero.level-1)*0.06) * starStatMultiplier(hero.stars) * tierCombatMult(hero);
  const b = hero.base;
  const exp = hero.expertise || { str:0, int:0, sta:0, agi:0, acc:0 };
  // Экспертиза — ФИКСИРОВАННАЯ прибавка (+EXPERTISE_FLAT_PER_POINT за очко), не проценты.
  const F = EXPERTISE_FLAT_PER_POINT;
  const boost = rarityStatBoost(hero);
  const base = {
    str:Math.round(b.str*mult*boost) + (exp.str||0)*F, int:Math.round(b.int*mult*boost) + (exp.int||0)*F,
    sta:Math.round(b.sta*mult) + (exp.sta||0)*F, agi:Math.round(b.agi*mult*boost) + (exp.agi||0)*F,
    acc:Math.round(b.acc*mult*boost) + (exp.acc||0)*F,
  };
  ensureHeroStatLevels(hero);
  return scaleHeroStats(applyStatLevelsToStats(base, hero.statLevels));
}

/**
 * База для ПРОЦЕНТНЫХ прибавок (2.0.11, решение владельца: «проценты должны
 * исходить от начальных параметров; звёзды при этом считаются началом»).
 *
 * Здесь только то, чем герой является сам по себе: базовые статы, уровень,
 * звёзды, редкость и тир. Экспертиза, прокачка характеристик и таланты
 * аккаунта НЕ входят — иначе процент считался бы от процента и снежным комом
 * рос вместе с вложениями. Замер до правки: предмет «+10% силы» давал +83 на
 * герое 2★ без вложений и +194 на том же герое с прокачкой.
 *
 * Звёзды входят намеренно: поднял звезду — вырос и «начальный» уровень, от
 * которого дальше считаются проценты.
 */
function statsForPercentBase(hero) {
  const mult = (1 + (hero.level - 1) * 0.06) * starStatMultiplier(hero.stars) * tierCombatMult(hero);
  const b = hero.base;
  const boost = rarityStatBoost(hero);
  return scaleHeroStats({
    str: Math.round(b.str * mult * boost),
    int: Math.round(b.int * mult * boost),
    // Стойкость без множителя редкости — ровно как в baseStatsAtLevel: она
    // уходит в здоровье, и удвоение там ломало бы кривую HP.
    sta: Math.round(b.sta * mult),
    agi: Math.round(b.agi * mult * boost),
    acc: Math.round(b.acc * mult * boost),
  });
}

function statsAtLevel(hero, user = null) {
  let stats = baseStatsAtLevel(hero);
  if (user) {
    ensureAccountExpertise(user);
    stats = applyAccountTalentsToStats(stats, user.expertise);
  }
  return stats;
}

// Честный разбор стат-мощи героя по составляющим — для UI (жалоба «уровень не
// влияет на CP»: влияет, но игрок этого не видел). Порядок разложения повторяет
// порядок множителей в baseStatsAtLevel: уровень → звёзды → редкость, дальше
// аддитивные прибавки (экспертиза, прокачка статов, таланты аккаунта). Сумма
// частей === heroCombatPower (±1 на округления), т.е. разбор не врёт игроку.
function heroPowerParts(hero, user = null) {
  ensureHeroStatLevels(hero);
  const b = hero.base;
  const lvlM = 1 + (hero.level - 1) * 0.06;
  const starM = starStatMultiplier(hero.stars);
  const tierM = tierCombatMult(hero);
  const F = EXPERTISE_FLAT_PER_POINT;
  const exp = hero.expertise || { str: 0, int: 0, sta: 0, agi: 0, acc: 0 };
  // Тот же подъём редкости, что в baseStatsAtLevel (sta не трогаем — это HP),
  // иначе разбор мощи разойдётся с реальными статами и начнёт врать игроку.
  const rb = rarityStatBoost(hero);
  const mk = (m) => scaleHeroStats({
    str: Math.round(b.str * m * rb), int: Math.round(b.int * m * rb), sta: Math.round(b.sta * m),
    agi: Math.round(b.agi * m * rb), acc: Math.round(b.acc * m * rb),
  });
  // 1.9.66: веса мощи зависят от роли (основной стат роли весит больше), поэтому
  // роль передаём во ВСЕ слагаемые разбора — иначе сумма частей разойдётся с
  // heroCombatPower и разбор начнёт врать игроку.
  const powerRole = heroRoleForPower(hero);
  const pBase = weightedStatsPower(mk(1), powerRole);
  const pLvl = weightedStatsPower(mk(lvlM), powerRole);
  const pStar = weightedStatsPower(mk(lvlM * starM), powerRole);
  const pTier = weightedStatsPower(mk(lvlM * starM * tierM), powerRole);
  const withExp = scaleHeroStats(applyStatLevelsToStats({
    str: Math.round(b.str * lvlM * starM * tierM * rb) + (exp.str || 0) * F,
    int: Math.round(b.int * lvlM * starM * tierM * rb) + (exp.int || 0) * F,
    sta: Math.round(b.sta * lvlM * starM * tierM) + (exp.sta || 0) * F,
    agi: Math.round(b.agi * lvlM * starM * tierM * rb) + (exp.agi || 0) * F,
    acc: Math.round(b.acc * lvlM * starM * tierM * rb) + (exp.acc || 0) * F,
  }, hero.statLevels));
  const pExp = weightedStatsPower(withExp, powerRole);
  let finalStats = withExp;
  if (user) {
    ensureAccountExpertise(user);
    finalStats = applyAccountTalentsToStats(withExp, user.expertise);
  }
  const pFinal = weightedStatsPower(finalStats, powerRole);
  const pStatLevels = statLevelsPower(hero.statLevels);
  return {
    base: Math.round(pBase),
    level: Math.round(pLvl - pBase),
    stars: Math.round(pStar - pLvl),
    rarity: Math.round(pTier - pStar),
    expertise: Math.round(pExp - pTier),
    accountTalents: Math.round(pFinal - pExp),
    statLevels: Math.round(pStatLevels),
    total: Math.round(pFinal + pStatLevels),
  };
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
  /**
   * БОЕВОЙ запас здоровья (2.0.20, решение владельца: «в показателях
   * характеристик ничего не меняем, живучесть повышаем в формуле боя»).
   *
   * heroMaxHp — то, что видит игрок в карточке; здесь он умножается на
   * BATTLE_HP_MULT, и в бой уходит уже боевое число. Множитель применяется
   * ЗДЕСЬ, а не внутри движка: движок должен честно считать по тому maxHp,
   * который ему дали. История и текущее значение (2.1.x: ×8 → ×0.3, конец
   * таймаут-меты — бои шли все 44 раунда и решались по %HP) — в combat-scale.js.
   */
  // Прибавка строки «Здоровье» уходит в бой полностью, а не через общий
  // множитель живучести: строка обещает «+50 HP» за уровень, и обещание должно
  // сбываться ровно так же, как сбывается «+50 урона» у строки «Атака».
  // Подробности перекоса — в hero-stats.js (STAT_RAW_GAIN, HEALTH_LADDER_BATTLE_WEIGHT).
  const maxHp = Math.round(
    heroMaxHp(h, kazarmaLvl, user) * traitBonus.maxHpMult * balanceMods.hpMult * BATTLE_HP_MULT,
  ) + healthBonusBattleExtra(h.statLevels, BATTLE_HP_MULT);
  // Эталон живучести для мощи: боевое HP, которое дал бы этот же sta без казарм,
  // строки «Здоровье», черт мификов и прочих множителей. estimateBattlerPower
  // доплачивает мощь за всё, что сверх эталона (замок, стихия, строй тоже),
  // переводя лишнее HP в «эквивалент sta». Врагам PvE эталон не ставится — их
  // мощь и калибровка башни прежние.
  const powerHpPerSta = HP_PER_STA * 1.05 * BATTLE_HP_MULT;
  const powerRefHp = Math.round((stats.sta * HP_PER_STA + 600 * HERO_STAT_SCALE) * 1.05 * BATTLE_HP_MULT);
  const hp = resolveHeroCurrentHp(h, maxHp);
  return {
    ...h,
    // Герой игрока (2026-09-13): его вложения считаются без жёстких стен —
    // сила статусов, защита, пробитие, крит, потолок удара (combat/crit-defense.js,
    // «ВЛОЖЕНИЯ БЕЗ СТЕН»). Монстры и враги башни/подземелья флага не имеют и
    // остаются на прежних потолках: это сложность PvE, а не вложения игрока.
    playerHero: true,
    // Authoritative combat role from the hero's design class (falls back to the
    // engine's stat inference for attacker/universal). Ensures STR-heavy tanks
    // are recognised as the front line.
    role: HERO_ROLE_BY_ID[h.templateId] || h.role || undefined,
    skills: syncHeroSkillCombatStats(h),
    stats,
    maxHp,
    hp,
    powerRefHp,
    powerHpPerSta,
    mythicTraitKey,
    mythicTrait: h.mythicTrait || HERO_MYTHIC_TRAIT_BY_ID[h.templateId] || null,
    statBonuses: {
      ...(extras.statBonuses || {}),
      defensePct: (extras.statBonuses?.defensePct || 0) + enduranceDef + cosmeticDefensePct,
    },
    // Начальные характеристики (база, уровень, звёзды, редкость) — от них
    // считаются процентные бонусы альянса: см. applyBuildingCombatBonus.
    percentBaseStats: statsForPercentBase(h),
    critChanceBonus: extras.critChanceBonus,
    // СКЛАДЫВАЕМ, а не перезаписываем (2.0.11). Здесь был spread, и ключи, что
    // есть в обоих источниках (critDamage, attackSpeed), брались только из
    // прокачки: предмет с «+30% крит-урона» молча превращался в те 10%, что
    // куплены за уровни. Ровно от такой же перезаписи когда-то терялся lifesteal.
    equipSpecials: sumEquipSpecials(h.equipSpecials || {}, extras.equipSpecials || {}),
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
    // 1.9.71: «урон по боссу» с дополнительного слота перековки. Складывать
    // его надо ЗДЕСЬ же, иначе он потеряется ровно так, как терялся lifesteal.
    bossDamage: (base.bossDamage || 0) + (add.bossDamage || 0),
  };
}

// Очки экспертизы покупаются за ресурсы (до EXPERTISE_MAX_PER_STAT=10 на стат) —
// выдача за уровни героя убрана, см. expertise-config.js.
function expertisePointsSpent(expertise) {
  if (!expertise) return 0;
  return Object.values(expertise).reduce((s,v) => s+v, 0);
}

function heroMaxHp(hero, kazarmaLvl, user = null) {
  const s = statsAtLevel(hero, user);
  // 1.9.1: плоское слагаемое поднято вместе со статами (×3), иначе подъём даёт
  // перекос на низких уровнях, где 600 весит больше самой выносливости.
  const base = Math.round((s.sta * HP_PER_STA + 600 * HERO_STAT_SCALE) * (1 + kazarmaLvl * 0.05));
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
    // ── Лимиты боёв: PvP 10 (дневной пул), подземелье 12, башня 12 ──
    arenaEnergy: 10,
    dungeonEnergy: 12,
    dungeonEnergyUpdatedAt: Date.now(),
    towerEnergy: 12,
    towerEnergyUpdatedAt: Date.now(),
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
    // Трофеи охоты — валюта мирового босса, тратится в обменнике события (1.9.57).
    bossTrophies: 0,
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
    // Авторитетная связь живёт на профиле НОВИЧКА и сохраняется вместе с ним —
    // счётчик у реферера ниже лишь зеркало (список приглашённых строится
    // фильтром по referredBy).
    users[userId].referredBy = refBy;
    users[userId].referralPending = true;
    linkReferralJoin(users[refBy], userId);
  }
  return users[userId];
}

/**
 * Зеркальный счётчик «присоединились по ссылке» у реферера. Идемпотентна:
 * повторный вызов с тем же id ничего не меняет — поэтому её можно безопасно
 * применить заново к СВЕЖЕЙ копии профиля при конфликте CAS.
 *
 * Без этого счётчика реферер видел «0 приглашённых», даже когда друзья зашли
 * (referralCount растёт только после квалификации друга).
 */
function linkReferralJoin(inviter, newUserId) {
  if (!inviter || !newUserId) return false;
  if (!Array.isArray(inviter.referralJoinedIds)) inviter.referralJoinedIds = [];
  if (inviter.referralJoinedIds.includes(newUserId)) return false;
  inviter.referralJoinedIds.push(newUserId);
  if (inviter.referralJoinedIds.length > 500) inviter.referralJoinedIds.shift();
  inviter.referralJoinedCount = inviter.referralJoinedIds.length;
  return true;
}

/**
 * Начисляет рефереру награду, когда приглашённый игрок реально проходит барьер
 * квалификации (уровень Лорда 6 + 5 побед). Защита: дедуп по устройству
 * (нельзя фармить со своего девайса / повторно), дневной кап засчитанных
 * рефералов, и алмазы через отдельный реферальный потолок 150💎/день
 * (плюс общий дневной кап 200). Реализация — backend/referral-qualify.js:
 * на KV-инстансе реферер догружается из хранилища, pending не теряется.
 */
const { qualifyReferral } = createReferralQualifier({
  users,
  findUser,
  useKv: () => storage.useKv,
  saveDataToDisk,
  saveSecondaryUser: (...args) => saveSecondaryUser(...args),
  deliverRewardMail,
  bumpContestReferral: (referrer) => limitedOffer.bumpContestReferral(referrer),
  REFERRAL_DAILY_QUALIFIED_CAP,
  REFERRAL_REWARD_CRYSTALS,
  REFERRAL_REWARD_GOLD,
  ECON_SCALE,
  todayStr,
});

// ── Дневной вход: строка сегодняшней даты по UTC ──
function todayStr() {
  return new Date().toISOString().slice(0, 10); // 'YYYY-MM-DD'
}

// Обновляет стрик входа при каждом /api/init. Не даёт награду сама — только считает дни.
// 1.9.40: серия больше НЕ ходит по кругу 1…7. Раньше на восьмой день игрок
// получал ровно то же, что на первый, и длинная серия не значила ничего —
// см. daily-streak.js.
function touchDailyLogin(user) {
  const today = todayStr();
  const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  return touchStreak(user, today, y);
}

// ============================================================
//  Anti-cheat middleware + Solana routes (до всех защищённых handlers)
// ============================================================
ac = registerAntiCheat(app, { gameSecurity, users, saveDataToDisk, publicState, storage });
registerMaintenanceRoutes(app, { adminAuth });
// Одноразовый аудит реф-комиссий (dry-run + бэкфилл по подтверждению) — 1.9.4.
require('./admin-referral-commission').registerAdminReferralCommissionRoutes(app, {
  adminAuth,
  users,
  saveSecondaryUser: (...args) => saveSecondaryUser(...args),
});
// Журнал действий админов: пишется из мутирующих админ-роутов, читается панелью.
const adminAudit = createAdminAudit({ storage });
// Самопроверка атомарной записи урона мирового босса на живом Redis
// (ключи-времянки). Нужна потому, что окна атаки открыты три часа в сутки, а
// убедиться в работоспособности скрипта надо сразу после деплоя.
app.get('/api/admin/world-boss/selfcheck', adminAuth, guardAsync(async (_req, res) => {
  res.json(await storage.selfCheckWorldBossAtomic());
}));
app.get('/api/admin/audit', adminAuth, guardAsync(async (req, res) => {
  const data = await adminAudit.list({
    limit: req.query.limit,
    action: req.query.action,
    target: req.query.target,
  });
  res.json({ ...data, role: req.adminRole || null });
}));
// Правка баланса без деплоя: оверрайды поверх констант (KV, кэш 30с).
remoteConfig.init(storage);
app.get('/api/admin/config', adminAuth, guardAsync(async (_req, res) => {
  res.json(await remoteConfig.readAll());
}));
app.post('/api/admin/config', adminAuth, requireRole(ROLES.OWNER), guardAsync(async (req, res) => {
  const result = await remoteConfig.writeAll(req.body?.values || {});
  adminAudit.record(req, { action: 'config.update', target: null, meta: { applied: result.applied, rejected: result.rejected } });
  res.json(result);
}));

// Live-ops: онлайн сейчас, здоровье инстанса, задержка KV и алерты.
app.get('/api/admin/liveops', adminAuth, guardAsync(async (req, res) => {
  // Дашборд обновляется часто: всё нужное (активность, незавершённые оплаты,
  // баны) посчитано в карточках, полные профили читать незачем.
  const src = await loadAdminCards(storage, users, 'liveops');
  res.json({ ...(await buildLiveops(src.map, { storage })), dataQuality: dataQuality(src) });
}));
registerAdminAllianceRoutes(app, {
  // guilds объявлен ниже по файлу — передаём геттер (роуты читают его уже в
  // рантайме запроса, когда карта гильдий инициализирована).
  adminAuth, getGuilds: () => guildsRef || {}, users, storage, saveDataToDisk,
  gate: (role) => requireRole(role === 'owner' ? ROLES.OWNER : ROLES.SUPPORT),
  audit: (req, action, target, meta) => adminAudit.record(req, { action, target, meta }),
});
// Аналитика денег: выручка по дням, ARPU/ARPPU, конверсия, повторные покупки.
app.get('/api/admin/revenue', adminAuth, guardAsync(async (req, res) => {
  const src = await loadAdminUsers(storage, users, 'revenue');
  const days = Math.min(180, Math.max(7, Number(req.query.days) || 30));
  // 1.9.39: помимо выданных покупок панель обязана видеть ОПЛАЧЕННЫЕ, но не
  // выданные заказы. Запись в purchaseHistory появляется только вместе с
  // выдачей, поэтому сорвавшаяся выдача не оставляла в деньгах никакого следа —
  // владелец узнавал о потерянном платеже только от самого игрока.
  let orders = [];
  try {
    if (storage?.useKv && typeof storage.scanShopOrderIds === 'function') {
      const ids = await storage.scanShopOrderIds({ max: 2000 });
      for (let i = 0; i < ids.length; i += 50) {
        const chunk = await Promise.all(ids.slice(i, i + 50).map((id) => storage.loadShopOrder(id)));
        orders.push(...chunk.filter(Boolean));
      }
    }
  } catch (e) {
    // Скан заказов — дополнение к панели, а не её основа: он не должен ронять
    // отчёт по деньгам. Пустой список честно даст undelivered.count = 0.
    console.error('[admin][revenue-orders-scan]', e.message);
    orders = [];
  }
  res.json({ ...buildRevenue(src.map, { days, orders }), dataQuality: dataQuality(src) });
}));

/**
 * Состояние интеграции с Telegram: бот, Stars, вебхук (2.0.20).
 *
 * Заказ владельца: «в панели добавь информацию про телеграм-бот и Stars — а то
 * неправильно отображаются». Касса по звёздам в панели была, но по ней нельзя
 * было понять главного: работает ли приём платежей вообще. Если токен бота не
 * задан, счёт на оплату не создаётся — покупка падает у КАЖДОГО игрока, а в
 * отчёте это выглядит просто как ноль продаж, неотличимый от «никто не купил».
 *
 * Токен наружу не отдаём никогда — только факт его наличия и хвост из четырёх
 * знаков, чтобы владелец мог отличить боевой токен от тестового.
 */
app.get('/api/admin/telegram', adminAuth, guardAsync(async (_req, res) => {
  const token = String(process.env.TELEGRAM_BOT_TOKEN || '');
  const devToken = String(process.env.TELEGRAM_BOT_TOKEN_DEV || '');
  const configured = !!token;
  const tail = token ? token.slice(-4) : null;
  const botId = token.includes(':') ? token.split(':')[0] : null;

  let bot = null;
  let error = null;
  if (configured) {
    // getMe — единственный способ отличить «токен задан» от «токен рабочий».
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const r = await fetch(`https://api.telegram.org/bot${token}/getMe`, { signal: ctrl.signal });
      clearTimeout(timer);
      const data = await r.json().catch(() => null);
      if (data?.ok && data.result) {
        bot = {
          id: data.result.id,
          username: data.result.username || null,
          name: data.result.first_name || null,
          canJoinGroups: !!data.result.can_join_groups,
        };
      } else {
        error = data?.description || `Telegram ответил ${r.status}`;
      }
    } catch (e) {
      // Сеть недоступна — это не то же самое, что «токен неверный».
      error = e.name === 'AbortError' ? 'Telegram не ответил за 5 секунд' : e.message;
    }
  }

  res.json({
    bot: {
      configured,
      tokenTail: tail,
      botId,
      devTokenConfigured: !!devToken,
      info: bot,
      error,
      // Живой ответ getMe — единственное доказательство, что бот рабочий.
      alive: !!bot,
    },
    stars: {
      // Приём Stars возможен ровно тогда, когда есть рабочий токен: счёт
      // создаётся через createInvoiceLink того же бота.
      enabled: !!bot,
      currency: 'XTR',
      note: configured
        ? null
        : 'TELEGRAM_BOT_TOKEN не задан — счета на оплату Stars не создаются, покупка падает у всех игроков',
    },
    miniApp: {
      url: process.env.TELEGRAM_MINIAPP_URL || null,
      allowGuest: process.env.AUTH_ALLOW_GUEST === '1',
    },
  });
}));

// Статистика призывов: сколько призвано за алмазы и золото, сколько выпало
// легендарок и мификов. Реальный процент рядом с заявленным — по нему видно,
// расходится ли таблица шансов с тем, что игроки получают на самом деле.
app.get('/api/admin/summon-stats', adminAuth, guardAsync(async (_req, res) => {
  const src = await loadAdminUsers(storage, users, 'summon-stats');
  res.json({ ...buildSummonStats(src.map), declared: summonOddsConfig({ mythicChance: remoteConfig.cfg('summon.mythicChance', undefined), legendaryChance: remoteConfig.cfg('summon.legendaryChance', undefined) }).odds, dataQuality: dataQuality(src) });
}));

// Одноразовая правка перелива (owner). Баг пустого uncommon-пула отдавал ~27%
// призывов легендаркой вместо uncommon — игроки набили лишние карты/звёзды.
// Ставит epic/legendary ровно 1 звезду (stars=2) и оставляет по 1 карте-дублю,
// лишние убирает — у ВСЕХ игроков. Снимок базы обязан быть ПОЛНЫМ (иначе часть
// игроков не попала бы под правку → 503). Резюмируемо: обработанных (флаг
// starCapVersion) пропускаем, чтобы честно набитое ПОСЛЕ правки не трогать.
// dryRun:true — только посчитать, без записи.
app.post('/api/admin/star-cap-legendaries', adminAuth, requireRole(ROLES.OWNER), guardAsync(async (req, res) => {
  const dryRun = !!(req.body && req.body.dryRun);
  const src = await loadAdminUsers(storage, users, 'star-cap', { fresh: true });
  if (!src.complete) {
    return res.status(503).json({
      error: 'База игроков прочиталась не полностью — правка отменена, иначе часть игроков не попала бы под неё',
      code: 'USERS_SOURCE_INCOMPLETE',
      dataQuality: dataQuality(src),
    });
  }
  const map = src.map || {};
  const kv = !!(storage.useKv && storage.saveUser);
  let totalPlayers = 0, alreadyDone = 0, playersAffected = 0, heroesCapped = 0, cardsRemoved = 0, saveFailed = 0;
  const changedIds = [];
  for (const [id, u] of Object.entries(map)) {
    if (!u || !u.id) continue;
    totalPlayers += 1;
    if ((u.starCapVersion || 0) >= STAR_CAP_VERSION) { alreadyDone += 1; continue; }
    if (dryRun) {
      const c = countStarRemediation(u);
      if (c.heroes || c.cards) { playersAffected += 1; heroesCapped += c.heroes; cardsRemoved += c.cards; }
      continue;
    }
    const r = applyStarRemediationOnce(u);   // ставит stars=2, чистит карты, ставит флаг
    if (!r.heroes && !r.cards) continue;      // нечего менять — не пишем
    playersAffected += 1;
    heroesCapped += r.heroes;
    cardsRemoved += r.cards;
    if (kv) {
      try {
        await storage.saveUser(id, u);
        if (users[id] && users[id] !== u) applyStarRemediationOnce(users[id]); // прогретую копию тоже
      } catch (e) { saveFailed += 1; console.error('[star-cap] saveUser', id, e.message); }
    } else {
      changedIds.push(id);                    // файловый режим: map===users, пишем пачкой
    }
  }
  if (!dryRun && !kv && changedIds.length) {
    try { await saveDataToDisk(...changedIds); }
    catch (e) { saveFailed += changedIds.length; console.error('[star-cap] saveDataToDisk', e.message); }
  }
  res.json({ ok: saveFailed === 0, dryRun, totalPlayers, alreadyDone, playersAffected, heroesCapped, cardsRemoved, saveFailed, dataQuality: dataQuality(src) });
}));

// 2026-09-13: откат звёзд, поднятых на баге «звезда только за пыль, без карт»
// (star-up-bug-rollback.js). У вошедших в игру игроков откат делает
// migratePlayerProfile сам; эта кнопка — немедленный проход по всей базе, чтобы
// баговые звёзды не стояли в защите арены у тех, кто не заходит.
// dryRun:true — только посчитать. Всегда отдаёт список игроков, у которых журнал
// мог обрезаться (200 записей) — их проверить вручную.
app.post('/api/admin/star-up-bug-rollback', adminAuth, requireRole(ROLES.OWNER), guardAsync(async (req, res) => {
  const dryRun = !!(req.body && req.body.dryRun);
  const src = await loadAdminUsers(storage, users, 'star-up-bug-rollback', { fresh: true });
  if (!src.complete) {
    return res.status(503).json({
      error: 'База игроков прочиталась не полностью — откат отменён, иначе часть игроков не попала бы под него',
      code: 'USERS_SOURCE_INCOMPLETE',
      dataQuality: dataQuality(src),
    });
  }
  const map = src.map || {};
  const kv = !!(storage.useKv && storage.saveUser);
  let totalPlayers = 0, alreadyDone = 0, playersAffected = 0, starsRemoved = 0, dustRefunded = 0, saveFailed = 0;
  const changedIds = [];
  const affected = [];
  const checkManually = [];
  for (const [id, u] of Object.entries(map)) {
    if (!u || !u.id) continue;
    totalPlayers += 1;
    if (isStarUpRollbackDone(u)) { alreadyDone += 1; continue; }
    const plan = planStarUpBugRollback(u);
    if (plan.logMayBeTruncated) checkManually.push(id);
    if (!plan.stars) {
      if (!dryRun) {
        applyStarUpBugRollbackOnce(u); // только флаг
        if (kv) { try { await storage.saveUser(id, u); } catch (e) { saveFailed += 1; console.error('[star-up-bug-rollback] saveUser', id, e.message); } }
        else changedIds.push(id);
      }
      continue;
    }
    playersAffected += 1;
    starsRemoved += plan.stars;
    dustRefunded += plan.dust;
    affected.push({ id, name: u.lordName || u.firstName || null, heroes: plan.heroes.map((p) => ({ templateId: p.templateId, from: p.from, to: p.to, dust: p.dust, cards: p.cards })) });
    if (dryRun) continue;
    applyStarUpBugRollbackOnce(u);
    if (kv) {
      try {
        await storage.saveUser(id, u);
        if (users[id] && users[id] !== u) applyStarUpBugRollbackOnce(users[id]); // прогретую копию тоже
      } catch (e) { saveFailed += 1; console.error('[star-up-bug-rollback] saveUser', id, e.message); }
    } else {
      changedIds.push(id);
    }
  }
  if (!dryRun && !kv && changedIds.length) {
    try { await saveDataToDisk(...changedIds); }
    catch (e) { saveFailed += changedIds.length; console.error('[star-up-bug-rollback] saveDataToDisk', e.message); }
  }
  console.log('[star-up-bug-rollback][admin]', JSON.stringify({ dryRun, totalPlayers, playersAffected, starsRemoved, dustRefunded, saveFailed }));
  res.json({ ok: saveFailed === 0, dryRun, totalPlayers, alreadyDone, playersAffected, starsRemoved, dustRefunded, saveFailed, affected: affected.slice(0, 200), checkManually: checkManually.slice(0, 200), dataQuality: dataQuality(src) });
}));

// Обращения игроков: список для панели и пометка «отвечено».
app.get('/api/admin/tickets', adminAuth, guardAsync(async (req, res) => {
  const src = await loadAdminUsers(storage, users, 'tickets');
  res.json({ ...listTickets(src.map, { status: req.query.status || '' }), dataQuality: dataQuality(src) });
}));
// Точечное удаление обращения. Массового удаления по игроку НЕТ намеренно:
// снести всю переписку одним запросом слишком легко, а восстановить нечем.
// Удаление чужого обращения обязано оставлять след — пишем в журнал админа.
app.delete('/api/admin/tickets/:userId/:ticketId', adminAuth, requireRole(ROLES.SUPPORT), guardAsync(async (req, res) => {
  const user = await findUser(req.params.userId);
  if (!user) return res.status(404).json({ error: 'Игрок не найден' });
  const ticketId = String(req.params.ticketId || '');
  const list = Array.isArray(user.supportTickets) ? user.supportTickets : [];
  const idx = list.findIndex((t) => t && t.id === ticketId);
  if (idx < 0) return res.status(404).json({ error: 'Обращение не найдено', code: 'TICKET_NOT_FOUND' });
  const [removed] = list.splice(idx, 1);
  await saveDataToDisk(user.id);
  adminAudit.record(req, {
    action: 'ticket.delete',
    target: user.id,
    meta: { ticketId, subject: removed?.subject || null, status: removed?.status || null },
  });
  return res.json({ ok: true, deleted: ticketId, left: list.length });
}));
app.post('/api/admin/tickets/:userId/answer', adminAuth, requireRole(ROLES.SUPPORT), guardAsync(async (req, res) => {
  const user = await findUser(req.params.userId);
  if (!user) return res.status(404).json({ error: 'Игрок не найден' });
  const result = closeTicket(user, String(req.body?.ticketId || ''));
  if (!result.ok) return res.status(400).json({ error: result.error });
  const reply = String(req.body?.reply || '').trim();
  if (reply) {
    deliverRewardMail(user, { title: 'Ответ поддержки', body: reply, rewards: {}, source: 'system' });
  }
  await saveDataToDisk(user.id);
  adminAudit.record(req, { action: 'ticket.answer', target: user.id, meta: { ticketId: result.ticket.id, replied: !!reply } });
  return res.json({ ok: true, ticket: result.ticket });
}));

// Игрок отправляет обращение (из игры).


/**
 * Топ-N ЖИВЫХ профилей доски, отсортированных по месту (первый в массиве —
 * первое место). Именно профили, а не строки борта: письмо с наградой кладётся
 * в user.mailbox, а строки борта — это карточки без почтового ящика.
 *
 * KV-only игроки регистрируются в `users`, иначе saveDataToDisk их не увидит и
 * письмо потеряется вместе с инстансом.
 */
async function topPlayersForBoard(board, limit) {
  const zsetOpts = {
    users,
    loadAllUsers: async () => {
      try { return (await storage.loadAllUsers()) || null; } catch { return null; }
    },
    heroPowerFn: heroPower,
    storage,
    limit,
  };
  let rows = await getZsetLeaderboard(board, zsetOpts);
  let pool = users;
  if (!rows) {
    try {
      const all = await storage.loadAllUsers();
      if (all) pool = { ...all, ...users };
    } catch (e) {
      console.error('⚠️  loadAllUsers rating rewards:', e.message);
      // KV-режим: in-memory users — лишь прогретая часть базы. Считать топ по
      // ней как по полной таблице нельзя — призы уехали бы не тем. Закрываемся
      // в пустую доску: раздача ничего не начислит (владелец увидит paid: 0 и
      // повторит после восстановления KV), а не раздаст случайным людям.
      // В файловом режиме users и есть полная база — там фолбэк честный.
      if (storage.useKv) return [];
    }
    // Снапшот мог прочитаться частично (отвалившийся чанк mget) — тот же риск.
    if (storage.useKv) {
      const meta = storage.getAllUsersMeta?.();
      if (meta && meta.complete === false) {
        console.error('⚠️  rating rewards: снапшот loadAllUsers неполный:', JSON.stringify(meta));
        return [];
      }
    }
    if (board === 'prosperity') rows = buildProsperityLeaderboard(pool, limit);
    else if (board === 'pvp') rows = buildPvpLeaderboard(pool, heroPower, limit);
    else rows = [];
  }
  const winners = [];
  for (const entry of rows) {
    let user = users[entry.id];
    if (!user) {
      user = pool[entry.id] || await findUser(entry.id).catch(() => null);
      if (user) users[entry.id] = user;
    }
    // Профиль не нашёлся — кладём дыру, а не пропускаем: место считается по
    // индексу, и сжатие массива подняло бы всех, кто ниже, на чужой приз.
    winners.push(user || null);
  }
  return winners;
}

registerAdminEconomyRoutes(app, {
  users, adminAuth, storage,
  // 1.9.79: раздача призов рейтингов кнопкой из админки.
  topPlayersForBoard,
  deliverRewardMail,
  saveDataToDisk,
  currentSeasonId: () => currentSeasonInfo().seasonId,
  // Герой нужной редкости — тем же путём, что у сезонного пропуска.
  grantHero: (user, rarity) => {
    const tpl = pickFromRarityPool(rarity);
    if (!tpl) return null;
    addHeroToUser(user, tpl);
    return { templateId: tpl.id, name: tpl.name };
  },
  adminAudit,
  requireRole,
  ROLES,
});
registerAdminStatsRoutes(app, { users, adminAuth, storage });
registerAdminPlayerRoutes(app, {
  users, adminAuth, requireRole, ROLES, adminAudit, ac, saveDataToDisk, storage,
  getVipProgress, addHeroToUser, heroTemplates: HERO_TEMPLATES, deliverRewardMail,
  // 2.0.22: разбор мощи по слагаемым — без него «почему у него 200к» отвечать
  // нечем: непонятно, пришла мощь с уровней, звёзд, характеристик, экспертизы
  // или снаряжения.
  heroPowerParts, heroPower,
  // Просмотр глазами игрока: тот же снимок состояния, что уходит в игру.
  publicState,
  // 2.0.20: состояние мирового босса нужно диагностике «куда делась атака» —
  // отличить «не дошла» от «дошла, но экран показал старый снимок».
  getWorld: () => worldBossHolder.get(),
  persistWorld: () => persistWorldBoss(),
});
// Аудит экипировки после конвертации v2→v3 (1.9.1, 219dd27): масштаб и сравнение
// когорт. Только чтение, мутаций в модуле нет.
registerAdminEquipmentRoutes(app, { adminAuth, storage, users, loadAdminUsers, heroPowerParts, guardAsync });

// ── Отчёты о крахах вкладок на клиенте ──
// Пишем ПОСЛЕ ответа игроку? Нет: ответ и так пустой и быстрый, а отчёт нужен
// целиком. Ошибка записи не должна ронять запрос — push сам глушит сбой.
const clientErrorLog = createClientErrorLog({ storage });
// Путь публичный намеренно (крахи до авторизации), поэтому свой лимит по IP:
// общий rateLimitMiddleware стоит НИЖЕ рубежа и сюда не достаёт, а буфер всего
// на 50 записей — полсотни запросов снаружи вытеснили бы настоящие отчёты.
const CLIENT_ERROR_LIMIT = { '/api/client-error': { windowMs: 60_000, max: 10 } };
function reportIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket?.remoteAddress || 'unknown';
}
app.post('/api/client-error', guardAsync(async (req, res) => {
  const ip = reportIp(req);
  const limit = await checkRateLimit(`ip:${ip}`, '/api/client-error', ip, CLIENT_ERROR_LIMIT);
  if (!limit.ok) return res.status(429).json({ ok: false, code: 'RATE_LIMITED' });
  const entry = normalizeReport(req.body, { userId: req.authenticatedUserId || null });
  if (!entry.message && !entry.tab) return res.status(400).json({ ok: false, code: 'EMPTY_REPORT' });
  await clientErrorLog.push(entry);
  console.warn('[client-error]', JSON.stringify({
    tab: entry.tab, message: entry.message, appVersion: entry.appVersion, swState: entry.swState,
  }));
  return res.json({ ok: true });
}));
app.get('/api/admin/client-errors', adminAuth, guardAsync(async (req, res) => {
  const { entries, source, error } = await clientErrorLog.list(req.query.limit);
  return res.json({ ok: true, count: entries.length, source, error: error || null, entries });
}));
registerAdminMailRoutes(app, {
  users,
  adminAuth,
  adminAudit,
  adminSecret: ADMIN_KEY,
  saveDataToDisk,
  // Рассылка сама разбирает CAS-конфликт получателя и повторяет запись, поэтому
  // ей нужен сейв БЕЗ автоочереди: иначе persistMiddleware ответит 503 по уже
  // обработанному отказу, несмотря на удачный повтор.
  saveUsersDirect: (ids) => runSaveDataToDisk(ids, { enqueue: false }),
  currentSeason: currentGameSeason,
  storage,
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

  // Топ-100 берём из ZSET (гидрация — батчем только по этим 100 профилям).
  // Полный снапшот всей базы нужен лишь как фолбэк при пустом/недоступном борте.
  const zsetOpts = {
    users,
    loadAllUsers: async () => {
      try { return (await storage.loadAllUsers()) || null; } catch { return null; }
    },
    heroPowerFn: heroPower,
    storage,
    limit: 100,
  };
  let board = await getZsetLeaderboard(leaderboard, zsetOpts);
  let pool = users;
  if (!board) {
    try {
      const all = await storage.loadAllUsers();
      if (all) pool = { ...all, ...users };
    } catch (e) {
      console.error('⚠️  loadAllUsers reward distribute:', e.message);
      // KV-режим: in-memory users — лишь прогретая часть базы. Раздавать награды
      // по неполной таблице как по полной нельзя — призы уехали бы не тем.
      // Честный 503 вместо тихой раздачи (в файловом режиме users — полная база).
      if (storage.useKv) {
        return res.status(503).json({
          error: 'База игроков прочиталась не полностью — раздача по неполной таблице отменена',
          code: 'RATING_SOURCE_INCOMPLETE',
        });
      }
    }
    // Снапшот мог прочитаться частично (отвалившийся чанк mget) — тот же риск.
    if (storage.useKv) {
      const meta = storage.getAllUsersMeta?.();
      if (meta && meta.complete === false) {
        console.error('⚠️  reward distribute: снапшот loadAllUsers неполный:', JSON.stringify(meta));
        return res.status(503).json({
          error: 'База игроков прочиталась не полностью — раздача по неполной таблице отменена',
          code: 'RATING_SOURCE_INCOMPLETE',
        });
      }
    }
    switch (leaderboard) {
      case 'power': board = buildPowerLeaderboard(pool, heroPower, 100); break;
      case 'floors': board = buildFloorLeaderboard(pool, 100); break;
      case 'wins': board = buildWinsLeaderboard(pool, 100); break;
      case 'pvp': board = buildPvpLeaderboard(pool, heroPower, 100); break;
      case 'prosperity': board = buildProsperityLeaderboard(pool, 100); break;
      default: board = [];
    }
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
      // ZSET-путь профили в users не кладёт — догружаем адресно.
      user = pool[entry.id] || await findUser(entry.id).catch(() => null);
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
// ── РУБЕЖ АВТОРИЗАЦИИ ──────────────────────────────────────────────────────
// Всё, что зарегистрировано ВЫШЕ этой строки, публично — независимо от
// PUBLIC_API_PATHS: Express идёт по порядку регистрации, и до middleware такие
// роуты просто не доходят. Список разрешённых исключений закреплён тестом
// tests/public-routes-boundary.test.js — новый роут выше рубежа его уронит.
app.use(authMiddleware);
// Rate limiting runs AFTER auth so it keys strictly on req.authenticatedUserId.
app.use(rateLimitMiddleware());
app.use(preloadUserMiddleware);
registerPlayerMailRoutes(app, { users, ac, publicState, saveDataToDisk });
// Тикет в поддержку — ЗАПИСЬ в профиль, поэтому регистрация строго ниже
// authMiddleware, а игрок берётся ТОЛЬКО из сессии. Раньше роут стоял выше
// (строка 2275), где middleware ещё не отработал, и `users[req.body.userId]`
// позволял создать тикет от имени любого игрока: гостевые id предсказуемы.
// Два слоя нарочно: позиция даёт работающую авторизацию, а явный
// authenticatedUserId делает так, что перенос роута обратно наверх сломает его
// громко (401), а не откроет тихо.
app.post('/api/support/ticket', guardAsync(async (req, res) => {
  const userId = req.authenticatedUserId;
  if (!userId) return res.status(401).json({ error: 'Требуется авторизация', code: 'AUTH_REQUIRED' });
  const user = req.gameUser || users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const result = addTicket(user, { subject: req.body?.subject, body: req.body?.body });
  if (!result.ok) return res.status(400).json({ error: result.error });
  await saveDataToDisk(user.id);
  return res.json({ ok: true, ticketId: result.ticket.id });
}));

registerSolanaRoutesSafe(app, { users, saveDataToDisk, publicState, antiCheat: ac });
const realShopDeps = {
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
  // CAS-безопасное сохранение вторичного профиля (реферер комиссии).
  saveSecondaryUser: (...args) => saveSecondaryUser(...args),
  rewardDeps: {
    addHeroToUser,
    normalizeEquipment,
  },
};
registerRealShopRoutes(app, realShopDeps);
// Telegram Stars webhook: тот же контур выдачи (grantPersistVerify), findUser
// для загрузки профиля вне запроса игрока (fresh — фикс race 1.9.69).
registerTelegramWebhook(app, {
  ...realShopDeps,
  findUser: (id, opts) => findUser(id, opts),
});
// Возвраты Stars (только админ): алмазы списываются ДО вызова Bot API.
registerAdminShopRefundRoute(app, {
  users,
  saveDataToDisk,
  adminAuth,
  respondPersistError,
  findUser: (id, opts) => findUser(id, opts),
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
  awardAllianceActivity: (user, source) => alliance.awardAllianceActivity(user, source, guildsRef, user?.guildId),
  addMaterial,
  // Порог активности с материалами выбирает их детерминированно (сид — день +
  // порог + игрок), как пороги мирового босса: повтор запроса даст те же id.
  pickMaterialsByRarity: (spec, seed) => {
    const out = [];
    let h = 0;
    for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    for (const [rarity, count] of Object.entries(spec || {})) {
      const pool = MATERIALS_BY_RARITY[rarity] || [];
      if (!pool.length) continue;
      for (let i = 0; i < count; i += 1) {
        h = (h * 1103515245 + 12345) >>> 0;
        out.push(pool[h % pool.length]);
      }
    }
    return out;
  },
});

// registerBuildingRoutes — после объявления guilds (см. ниже)

// ── Общая мощь игрока — герои + прокачка статов + снаряжение героев ──
// Полная мощь игрока (единое число на главной, арене, в рейтинге, профиле):
// боевой отряд со ВСЕМИ бонусами (здания/исследования, экипировка героев, витрина,
// крафт-бусты, синергия) + базовая мощь остальных героев ростера. Снапшот
// считается и когда отряд копает шахту (мощь ≠ доступность, 1.6.0); фолбэк на
// базовую формулу — только если отряд не собран или профиль неполный.
function heroPower(user) {
  const heroes = user?.heroes || [];
  if (!heroes.length) return 0;
  try {
    const snap = buildBattleTeamSnapshot(user, { isPvp: false });
    if (snap.ok) {
      // «Мощь» = мощь ПЕРВОГО (боевого) отряда из 3 героев СО ВСЕМИ бонусами
      // (здания/исследования, экипировка героев, витрина, крафт-бусты, синергия).
      // Резерв НЕ входит — это одно число везде: главная/профиль/рейтинг И бой
      // (совпадает с powerA боевого отряда), чтобы «мощь» = реальная боевая сила.
      return Math.round(snap.power.final);
    }
  } catch { /* неполный профиль — базовый расчёт ниже */ }
  return Math.round(calcHeroPower(user, (h) => statsAtLevel(h, user), getEquippedItems));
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

// Мощь конкретного отряда (панель отрядов на главной, вкладка «Герои», пикер
// отрядов гильд-босса, скейлинг HP гильд-босса). 1.6.0: ЕДИНАЯ шкала — тот же
// боевой пайплайн, что heroPower и бой (buildPlayerBattleTeam со ВСЕМИ бонусами:
// здания/исследования, экипировка героев, витрина, крафт-бусты, синергия), а не
// отдельная формула calcHeroPower. Итог: squadPowerFor(боевой отряд) ===
// heroPower === powerA боя (±округление). Фолбэк на базовую формулу — только
// если отряд не собран или профиль неполный.
function squadPowerFor(user, uids) {
  const ids = (uids || []).filter(Boolean);
  if (!ids.length) return 0;
  try {
    const built = buildPlayerBattleTeam(user, { isPvp: false, heroUids: ids });
    if (built.ok) return Math.round(teamPowerSum(built.team));
  } catch { /* неполный профиль — базовый расчёт ниже */ }
  const teamUser = {
    ...user,
    heroes: (user.heroes || []).filter((h) => ids.includes(h.uid)),
  };
  return calcHeroPower(teamUser, (h) => statsAtLevel(h, user), getEquippedItems);
}

// ── Сила отряда на арене (2.1.x) ──
// Арена показывает силу ТЕХ героев, что реально выйдут в бой: у себя — боевой
// отряд (им нападаешь), у соперника — ЗАЩИТНЫЙ (он обороняет город, см.
// routes/battle.js). Считается боевым путём с isPvp:true — как сам бой: бонус
// арены входит, VIP (в PvP выключен) — нет. Раньше и у себя, и у соперника шла
// heroPower (боевой отряд, isPvp:false): у обороны мог стоять совсем другой
// состав, а VIP раздувал число, которого на арене нет.
function pvpSquadUids(user, side = 'attack') {
  const battle = resolveBattleTeamUids(user);
  return side === 'defense' ? resolveDefenders(user, battle) : battle;
}

function pvpSquadPower(user, side = 'attack') {
  const ids = pvpSquadUids(user, side);
  if (!ids.length) return heroPower(user);
  try {
    const built = buildPlayerBattleTeam(user, { isPvp: true, heroUids: ids });
    if (built.ok) return Math.round(teamPowerSum(built.team));
  } catch { /* неполный профиль — базовый расчёт ниже */ }
  return squadPowerFor(user, ids);
}

/** Герои отряда для карточки соперника — те же, что выйдут в бой. */
function pvpSquadHeroes(user, side = 'defense') {
  const byUid = new Map((user?.heroes || []).map((h) => [h.uid, h]));
  const list = pvpSquadUids(user, side).map((id) => byUid.get(id)).filter(Boolean);
  return list.length ? list : (user?.heroes || []).slice(0, 3);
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

/**
 * Крит героя для карточки — теми же формулами, что считает бой (2.0.11).
 *
 * Живут здесь, а не в отдельной копии на клиенте: расхождение витрины и боя уже
 * дважды приводило к жалобам «купленные проценты ничего не дают».
 */
/**
 * Боевой боец героя для карточки (13.09, аудит интерфейса): точность со
 * снаряжения, купленный крит и таланты — ровно то, что складывает бой
 * (heroToBattler → applyEquipmentToTeam → resolveHit). Тем же путём карточка
 * уже считает точность и уклонение (heroExtraCombatStats). Без user — null,
 * и расчёт идёт по голым статам (витрины без игрока).
 */
function heroCritFighter(hero, user) {
  if (!user) return null;
  try {
    const kaz = user.buildings?.kazarma?.level || 1;
    return applyEquipmentToTeam([heroToBattler(hero, kaz, user)], user)[0];
  } catch {
    return null;
  }
}

/** Сырой шанс крита бойца — как resolveHit до кривой playerCritChance. */
function fighterCritRaw(f) {
  return Math.min(ACC_CRIT_SOFT_CAP, (f.stats?.acc || 0) * ACC_CRIT_COEF) + (f.critChanceBonus || 0);
}

function heroCritChancePct(hero, stats, fighter = null) {
  if (fighter) return Math.round(playerCritChance(fighterCritRaw(fighter)).chance * 100);
  const extras = battleExtrasFromStatLevels(hero.statLevels || {});
  const fromAcc = Math.min(ACC_CRIT_SOFT_CAP, (stats.acc || 0) * ACC_CRIT_COEF);
  const bought = extras?.critChanceBonus || 0;
  // 2026-09-13: как в бою у героя игрока — потолка 0.65 нет, шанс ≤ 100%, а
  // избыток показывает сила крита (heroCritMultiplier).
  return Math.round(playerCritChance(fromAcc + bought).chance * 100);
}

/**
 * Множитель крит-урона: 1.8 базовых + прокачка + снаряжение + излишек точности.
 *
 * Слагаемые ровно те же, что складывает бой (heroToBattler → resolveHit):
 * пропустить здесь снаряжение значило бы снова показать игроку меньше, чем он
 * купил, — с этим и пришла жалоба «при улучшении не добавляет».
 */
function heroCritMultiplier(hero, stats, fighter = null) {
  if (fighter) {
    const acc = fighter.stats?.acc || 0;
    const mult = baseCritMultiplier(fighter.rarity || hero.rarity) + (fighter.equipSpecials?.critDamage || 0)
      + accCritDamageBonus(acc, true) + playerCritChance(fighterCritRaw(fighter)).overflow;
    return Math.round(mult * 100) / 100;
  }
  const extras = battleExtrasFromStatLevels(hero.statLevels || {});
  const bought = extras?.equipSpecials?.critDamage || 0;
  const fromGear = hero.equipSpecials?.critDamage || 0;
  // 2026-09-13: как в бою у героя игрока — без потолка ×4.0, точность сверх
  // насыщения без потолка +0.5, избыток шанса сверх 100% — в силу крита.
  const fromAcc = Math.min(ACC_CRIT_SOFT_CAP, (stats.acc || 0) * ACC_CRIT_COEF);
  const overflow = playerCritChance(fromAcc + (extras?.critChanceBonus || 0)).overflow;
  const mult = baseCritMultiplier(hero.rarity) + bought + fromGear + accCritDamageBonus(stats.acc || 0, true) + overflow;
  return Math.round(mult * 100) / 100;
}

/**
 * Реальное снижение урона героя, % — то, что бой действительно вычитает из
 * удара (2.0.11).
 *
 * Показатель DEF из статов (точность×0.6 + стойкость×0.4) в бою не участвует
 * НИ В ОДНОЙ формуле: урон режут только процентные источники, и складываются
 * они в общий бюджет с капом 80%. Здесь повторяем ровно этот бюджет —
 * прокачка защиты, амулет выносливости, косметика, поглощение со снаряжения и
 * постоянная защита от пассивного навыка героя.
 */
function heroMitigationPct(hero, user, fighter = null) {
  if (fighter) {
    // Боец уже сложил прокачку, таланты, амулет, косметику и снаряжение —
    // раньше поглощение со снаряжения карточка брала с записи героя, где его нет.
    const sum = (fighter.statBonuses?.defensePct || 0) + (fighter.equipSpecials?.damageAbsorb || 0) + heroPassiveDefPct(hero);
    return Math.round(softBudget(sum) * 100);
  }
  const extras = battleExtrasFromStatLevels(hero.statLevels || {});
  const talents = user ? accountTalentBattleExtras(user.expertise) : null;
  const cosmetics = new Set(user?.ownedCosmetics || []);
  const defPct = (extras?.statBonuses?.defensePct || 0)
    + (talents?.statBonuses?.defensePct || 0)
    + (user ? getAmuletEffect(user, 'seal_endurance') : 0)
    + (cosmetics.has('founder_frame') ? 0.05 : 0);
  // 2026-09-13: как в бою у героя игрока (combat-engine, «вложения без стен») —
  // до 80% сумма как раньше, выше вместо обрезки плавный выход к 100%
  // (softBudget), поэтому каждое вложение в защиту видно на карточке. Стат
  // «Защита» D/(D+A) зависит от атаки соперника и показан отдельно — числом
  // защиты рядом.
  const sum = defPct + (hero.equipSpecials?.damageAbsorb || 0) + heroPassiveDefPct(hero);
  return Math.round(softBudget(sum) * 100);
}

/** Постоянная защита от пассивного навыка героя (зеркало applyPassives). */
function heroPassiveDefPct(hero) {
  return (hero.skills || []).reduce((sum, skill) => {
    if (!skill?.passive) return sum;
    if ((Number(hero.level) || 1) < (Number(skill.unlockLevel) || 1)) return sum;
    return sum + (Number(skill.behavior?.passiveDef) || 0);
  }, 0);
}

/**
 * База процентов снаряжения — НАЧАЛЬНЫЕ характеристики один в один
 * (2.0.11, решение владельца: «+40% INT и +20% ATK должны давать ровно 40% от
 * интеллекта и 20% от атаки, без формул»).
 *
 * Раньше здесь стояла витринная ATK (сила×1.8 + интеллект×1.1), и процент от
 * неё уезжал в силу целиком: предмет «+20% ATK» на герое с силой 828 и
 * интеллектом 396 давал +385 силы — это 46%, а не 20%. Интеллект при этом
 * считался от сырого стата и получал честные 40%, отсюда и перекос между
 * строками одной и той же вещи.
 *
 * Теперь каждое свойство смотрит на свой стат: атака → сила, защита →
 * стойкость, скорость → ловкость, интеллект → интеллект.
 */
function gearPercentBase(hero) {
  const s = statsForPercentBase(hero);
  return {
    atk: Math.round(s.str || 0),
    def: Math.round(s.sta || 0),
    spd: Math.round(s.agi || 0),
    int: Math.round(s.int || 0),
  };
}

// Средняя БАЗОВАЯ точность по редкости — эталонный соперник для показа уклонения.
let avgBaseAccByRarity = null;
function averageBaseAcc(rarity) {
  if (!avgBaseAccByRarity) {
    const acc = {};
    for (const t of HERO_TEMPLATES) {
      const r = t.rarity || 'common';
      (acc[r] ||= []).push(Number(t.base?.acc) || 0);
    }
    avgBaseAccByRarity = Object.fromEntries(Object.entries(acc)
      .map(([r, list]) => [r, list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)]));
  }
  return avgBaseAccByRarity[rarity] || 0;
}

/**
 * Скорость атаки, точность и уклонение героя для карточки (2.1.x, просьба
 * игроков). Считаются ТЕМ ЖЕ путём, что бой — боец из heroToBattler плюс
 * снаряжение (applyEquipmentToTeam), — поэтому клиент печатает готовые числа.
 *
 * Уклонение зависит от точности ПРОТИВНИКА, поэтому показываем шанс против
 * эталона: средний герой той же редкости, уровня и звёзд без вложений
 * (baseDodgeChance — та же функция, что в бою, без баффов и замедлений).
 */
function heroExtraCombatStats(h, user) {
  try {
    const kaz = user.buildings?.kazarma?.level || 1;
    const f = applyEquipmentToTeam([heroToBattler(h, kaz, user)], user)[0];
    const pb = statsForPercentBase(h);
    const ownBaseAcc = Math.max(1, Number(h.base?.acc) || 1);
    const rarity = h.rarity || RARITY_BY_TEMPLATE[h.templateId] || 'common';
    const refAcc = (pb.acc || 0) * ((averageBaseAcc(rarity) || ownBaseAcc) / ownBaseAcc);
    return {
      attackSpeedPct: Math.round((f.equipSpecials?.attackSpeed || 0) * 1000) / 10,
      acc: Math.round(f.stats?.acc || 0),
      dodgePct: Math.round(baseDodgeChance(f.stats?.agi, refAcc) * 1000) / 10,
    };
  } catch {
    return null;
  }
}

function mapHeroForPublic(h, user, { lite = false } = {}) {
  ensureHeroStatLevels(h);
  const computedStats = statsAtLevel(h, user);
  const maxHp = heroMaxHp(h, user.buildings.kazarma?.level || 1, user);
  const hp = resolveHeroCurrentHp(h, maxHp);
  const role = String(h.role || inferRole(computedStats) || '').toLowerCase();
  // Крит и защита карточки — с настоящего бойца (как heroExtraCombatStats).
  const fighter = lite ? null : heroCritFighter(h, user);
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
    // Защита = стойкость, один к одному (2.0.21). Раньше здесь стояла смесь
    // точность×0.6 + стойкость×0.4, из-за которой вещь с «+1065 защиты»
    // поднимала клетку всего на 426: свою защиту вещь кладёт в стойкость, а
    // клетка показывала лишь её долю. Число на предмете и число в карточке
    // должны быть одной величиной — иначе игрок справедливо читает это как баг.
    def: Math.round(computedStats.sta || 0),
    // Реальное снижение урона в бою от вложений героя в защиту (стат «Защита»),
    // с тем же капом 0.80, что и в combat-engine — чтобы число не вводило в заблуждение.
    mitigationPct: heroMitigationPct(h, user, fighter),
    spd: computedStats.agi || 0,
    // Крит — ровно боевая формула (2.0.11). До этого карточка врала дважды:
    // резала шанс по 50% при боевом потолке 65% и не учитывала купленный
    // крит-шанс — игрок покупал проценты, а число не двигалось.
    crit: heroCritChancePct(h, computedStats, fighter),
    // Сила крита: базовые ×1.8 плюс купленный крит-урон и прибавка за точность
    // сверх порога насыщения шанса — то, во что теперь превращается «лишняя»
    // точность вместо того, чтобы пропадать.
    critDmg: heroCritMultiplier(h, computedStats, fighter),
    // База для процентов снаряжения — чтобы предпросмотр в интерфейсе считал
    // прибавку от того же числа, что и сервер, а не от полных статов.
    gearBase: gearPercentBase(h),
    int: Math.round(computedStats.int || 0),
    // Скорость атаки / точность / уклонение — со снаряжением, готовыми числами.
    ...((lite ? null : heroExtraCombatStats(h, user)) || {}),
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
    // Сколько вернёт каждый сброс — СЧИТАЕТ СЕРВЕР. Клиент когда-то дублировал
    // такие формулы, и обещанная цена расходилась со списанием; здесь экран
    // просто печатает присланные числа.
    reset: heroReset.resetSummary(h, user),
    // Цены прокачки характеристик нужны и в lite-ответах (/api/init, /api/user) —
    // вкладка «Мастерство» рендерится сразу из них, без полного снапшота.
    statUpgrades: publicStatLevels(h),
  };
  if (!lite) {
    row.mythicTrait = HERO_MYTHIC_TRAIT_BY_ID[h.templateId] || null;
  }
  return row;
}

/** Стоимость прокачки уровня и навыков — с теми же скидками, что и в эндпоинтах. */
// Прокачка героя теперь стоит золото + дерево (задействуем дерево, которое иначе копится).
const HERO_LEVELUP_WOOD_SHARE = 0.5;
function heroLevelUpWood(goldCost) {
  return goldCost ? Math.round(goldCost * HERO_LEVELUP_WOOD_SHARE) : 0;
}

const { heroProgressionCosts, heroLevelCap } = require('./hero-progression');


/**
 * Цена и время СЛЕДУЮЩЕГО улучшения каждого здания — единый источник правды
 * для интерфейса (1.9.39).
 *
 * Жалобы игроков: «при постройке здания время не совпадает с фактическим:
 * написано 20 минут, на деле 2 часа» и «в академии указанное число ресурсов не
 * соответствует нужному». Причина у обеих одна: клиент держал СВОИ КОПИИ
 * серверных формул (buildingUpgradeSeconds = 60×1.35^(lvl-1) и
 * buildingUpgradeCostDisplay со своими константами). Переработка экономики
 * 1.9.38 сдвинула серверные кривые — время пошло по полосам 1.55/1.70/1.55,
 * цены по 1.55/1.42/1.30 — а копии остались прежними и начали врать.
 *
 * Дублировать формулу на клиенте больше нельзя: любое изменение баланса снова
 * разведёт числа. Считаем ровно тем же кодом, что и /api/building/upgrade —
 * включая скидки исследований и техов альянса, — и отдаём готовые числа.
 */
function publicBuildingUpgrades(user) {
  const out = {};
  const discount = getResearchEffect(user, 'construction');
  let allianceDiscount = 0;
  if (user.guildId && guildsRef?.[user.guildId]) {
    allianceDiscount = alliance.allianceTechBonuses(
      alliance.ensureAllianceGuild(guildsRef[user.guildId]),
    ).buildDiscountPct || 0;
  }
  const totalDiscount = 1 - (1 - discount) * (1 - allianceDiscount / 100);

  for (const building of Object.keys(BUILDINGS_META)) {
    const lvl = user.buildings?.[building]?.level || 1;
    const mapId = buildingsProgression.BUILDING_IDS.find((id) => buildingsProgression.STORAGE_KEY[id] === building);
    let cost;
    if (mapId) {
      const raw = buildingsProgression.upgradeCostFor(mapId, lvl + 1) || {};
      cost = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Math.round(v * (1 - totalDiscount))]));
    } else {
      const resKey = BUILDINGS_META[building].resource;
      cost = { [resKey]: Math.round(upgradeCost(building, lvl) * (1 - totalDiscount)) };
    }
    out[building] = {
      level: lvl,
      cost,
      // Ровно та же строка, что в роуте улучшения.
      durationSec: Math.round(buildingUpgradeDuration(lvl) * (1 - discount)),
      requiredCastleLevel: requiredCastleLevelForBuilding(lvl),
    };
  }
  return out;
}

/**
 * Длительность следующего улучшения ЗАМКА для окна подтверждения (1.9.82).
 *
 * Замка не было в publicBuildingUpgrades, поэтому клиент не получал его
 * durationSec и падал на запасную формулу `300 × 1.35^(ур−1)`. На 11 уровне
 * она даёт 1ч 40м, а стройка идёт 11ч 36м — окно врало игроку в семь раз.
 * Ровно та же болезнь, что уже ловили на лесопилке; там её вылечили, а замок
 * остался, потому что живёт отдельной веткой.
 *
 * Скидка стройки здесь НЕ применяется — так же, как в роуте
 * (routes/buildings.js, castleUpgradeDuration(lvl) без множителя). Окно обязано
 * повторять роут, а не «как правильнее»: иначе вместо одного расхождения
 * получим другое.
 */
function publicCastleUpgrade(user) {
  const lvl = user.castleLevel || 1;
  return { level: lvl, durationSec: castleUpgradeDuration(lvl) };
}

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
    // Остаток дневного лимита наградных алмазов (для подсказки «лимит исчерпан»).
    crystalDayLeft: crystalDayRemaining(user),
    crystalDayCap: ECON_DAY_CRYSTAL_CAP_TOTAL,
    // Акция бесплатного сброса навыков и экспертизы (кнопка на карточке героя).
    promos: { freeSkillReset: freeSkillReset.promoPublicState(user) },
    income: mergeIncomeWithTerritory(
      calcIncome(user.buildings, user),
      calcTerritoryPassivePerSec(user, territoryHelpers()),
    ),
    buildings: user.buildings,
    heroes: user.heroes.map((h) => mapHeroForPublic(h, user, { lite })),
    activeHeroId: user.activeHeroId || user.heroes[0]?.uid || null,
    // ensureSquads зовётся ниже (squads/squadPowers) и как раз чинит battleTeam,
    // но свойства объекта считаются СВЕРХУ ВНИЗ: до 1.9.88 первый ответ после
    // загрузки профиля отдавал пустой боевой отряд, потому что чинилось оно
    // строкой позже. Чиним заранее, до чтения.
    battleTeam: resolveBattleTeamUids(user),
    // Пустой отряд — это ВЫБОР игрока, а не «данных нет». Без явного признака
    // клиент восстанавливал прошлый состав, и снятые герои возвращались сами.
    battleTeamCleared: !!user.battleTeamCleared,
    // 2.x профиль: «дней в игре» считает фронт по этой метке.
    createdAt: user.createdAt || user.lastUpdate || Date.now(),
    displaySlots: user.displaySlots || {},
    // 1.9.73: витрину считает сервер (редкость, комплект, лимит) — экран рисует.
    displayInfo: publicDisplayInfo(user),
    // Готовые цена и время следующего улучшения — чтобы интерфейс НЕ считал их
    // своей копией формулы (она разъехалась с сервером после 1.9.38).
    buildingUpgrades: publicBuildingUpgrades(user),
    // 1.9.82: без этого поля окно подтверждения считало время замка своей
    // устаревшей формулой и врало в семь раз (см. publicCastleUpgrade).
    castleUpgrade: publicCastleUpgrade(user),
    squads: ensureSquads(user).map((sq) => [...sq]),
    squadPowers: ensureSquads(user).map((sq) => squadPowerFor(user, sq)),
    activeSquad: user.activeSquad || [null, null, null],
    firstLogin: user.firstLogin,
    // Висячий guildId (гильдия пропала) отдаём как null, иначе фронт показывал
    // «already in guild» и блокировал создание/вступление, хотя гильдии уже нет.
    guildId: (user.guildId && guildsRef && guildsRef[user.guildId]) ? user.guildId : null,
    gender: user.gender || 'male',
    // ── новое ──
    wins: user.wins || 0,
    losses: user.losses || 0,
    power: heroPower(user),
    prosperity: buildingsProgression.calcProsperity(user),
    prosperityTotal: buildingsProgression.PROSPERITY_TOTAL,
    townBuildings: buildingsProgression.BUILDING_IDS.map(
      (id) => buildingsProgression.publicBuildingInfo(user, id),
    ),
    rosterPower: heroPower(user),
    battleTeamPower: battleTeamPower(user),
    powerBreakdown: userPowerBreakdown(user),
    referralCount: user.referralCount || 0,
    // Присоединились по ссылке (включая ещё не квалифицированных) — чтобы игрок
    // видел, что приглашения работают, а не «0» до Лорда 6 у друга.
    referralJoinedCount: user.referralJoinedCount || (user.referralJoinedIds || []).length || 0,
    loginStreak: user.loginStreak || 0,
    dailyStreak: publicStreak(user),
    defenseSquad: publicDefenseSquad(user),
    weeklyGoals: publicWeeklyGoals(user),
    dailyClaimedToday: !!user.dailyClaimedToday,
    // Остаток дневного лимита золотого алтаря и флаг обрезки оффлайн-дохода капом 12ч.
    goldSummonLeft: goldSummonLeft(user),
    // Прогресс золотого пити 1/40 — фронт рисует шкалу до гарант-эпика;
    // pityMax отдаём явно, чтобы клиент не зеркалил константу.
    goldSummonPity: user.goldSummonPity || 0,
    goldSummonPityMax: GOLD_SUMMON_PITY_MAX,
    // Цена золотого призыва — с сервера (как pityMax), чтобы клиент не
    // зеркалил константу. Фолбэк на клиенте — gameUiShared.GOLD_SUMMON_COST.
    goldSummonCost: { single: GOLD_SUMMON_COST.single, multi: GOLD_SUMMON_COST.multi },
    // Когда снова доступна покупка карты призыва за золото (кулдаун 2 дня).
    goldCardNextAt: (user.goldCardLastAt || 0) + GOLD_CARD_COOLDOWN_MS,
    passiveIncomeCapped: !!user.passiveIncomeCapped,
    claimedRankTiers: user.claimedRankTiers || [],
    lastSpinAt: user.lastSpinAt || 0,
    // ── замок / институт / территория / осколки ──
    castleLevel: user.castleLevel || 1,
    research: user.research || {},
    // Подпись текущих акций (1.9.37): по ней хаб понимает, появилось ли что-то
    // новое в разделе «Оффер». Дешёвая — без лидерборда конкурса.
    offerState: {
      weekId: limitedOffer.weekIndex(),
      mythicDayId: limitedOffer.mythicOfferEnabled(remoteConfig.cfg) ? limitedOffer.dayIndex() : null,
    },
    territory: user.territory || {},
    territorySlots: user.territorySlots || { gold: 2, wood: 2, stone: 2, iron: 2 },
    // 1.9.36: отдаём и дневной счётчик сборов. Без него игрок упирался в лимит
    // 24 сбора в сутки и видел ТОЛЬКО то, что кнопка «Собрать» ничего не делает
    // (жалоба игрока Nobrakes: «can't recall my squad or collect either»).
    territoryStats: {
      ...publicTerritoryState(user, territoryHelpers()),
      collectsToday: getDailyCounter(user, 'territoryCollects'),
      collectDailyMax: TERRITORY_COLLECT_DAILY_MAX,
    },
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
    // Шкала дневной активности (1.9.18) — три сундука за суммарную активность.
    dailyActivity: publicActivity(ensureDailyQuests(user)),
    returningCampaign: publicReturningCampaign(user),
    tutorialStep: user.tutorialStep ?? -1,
    arenaEnergy: getArenaEnergy(user),
    arenaEnergyMax: ARENA_ENERGY_MAX,
    msUntilNextArenaEnergy: msUntilNextArenaEnergy(user),
    // Отдельные пулы попыток: подземелье (реген 6/час) и башня (12/час) по 12; волны 1/сутки.
    dungeonEnergy: dungeonEnergy.publicState(user),
    towerEnergy: towerEnergy.publicState(user),
    constructionQueue: user.constructionQueue || null,
    constructionQueue2: user.constructionQueue2 || null,
    constructionQueue3: user.constructionQueue3 || null,
    thirdBuildSlot: !!user.thirdBuildSlot,
    constructionSlotsMax: maxConstructionSlots(user),
    // Комната «Строители» печатает цену и условие открытия ПРИСЛАННЫЕ, а не
    // свои: копия этих чисел на клиенте разъехалась бы с балансом (2.0.9).
    thirdSlotCost: THIRD_SLOT_CRYSTALS,
    secondSlotCastleLevel: SECOND_SLOT_CASTLE_LEVEL,
    researchQueue: user.researchQueue || null,
    summonPity: user.summonPity || 0,
    summonLog: Array.isArray(user.summonLog) ? user.summonLog.slice(0, 20) : [],
    // История боёв арены: кого атаковал / кто атаковал меня (последние 30).
    pvpLog: Array.isArray(user.pvpLog) ? user.pvpLog.slice(0, 30) : [],
    equipped: user.equipped || {},
    equipmentInventory: user.equipmentInventory || [],
    equipmentRolls: user.equipmentRolls || {},
    // 1.9.38: уровни ковки предметов (+1…+10). Между сезонами не сбрасываются.
    forgeLevels: user.forgeLevels || {},
    equipmentBonus: calcEquipStatBonus(getEquippedItems(user)),
    equipmentSpecials: aggregateEquipSpecials(getEquippedItems(user)),
    // 1.7.0: персональная экипировка героев — список слотов и предметов,
    // надетых на героев (рюкзак помечает их «занято»; сами ссылки — hero.gear).
    gearSlots: GEAR_SLOTS,
    gearEquippedItems: equippedGearItemIds(user),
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
    locale: user.locale || 'en',
    castleTreasury: publicCastleTreasury(user),
    castleInvestment: publicCastleInvestment(user),
    // 1.9.43: бонусы зданий считает сервер. Клиент раньше держал свою копию
    // формул, она отстала от баланса, и панель обещала −36% крафта при
    // настоящих −11,8% и добычу вдвое с лишним выше реальной.
    castleBonuses: publicCastleBonuses(user),
    lord: publicLordState(user),
    mapProgress: ensureMapProgress(user),
    // 1.9.39: карты открываются уровнем героя, а не прохождением предыдущей.
    // Без этого блока фронт показывал все три открытыми и подсказку «пройди
    // предыдущий мир», а сервер отбивал вход ошибкой MAP_WORLD_LOCKED.
    mapWorldUnlock: publicMapWorldUnlock(user),
    // 1.9.71: вместе с записями отдаём и СКОЛЬКО попыток положено. Экран
    // считал пройденные этапы через Set, поэтому у владельца Elite-пропуска
    // (две попытки на этап) вторая пропадала: этап помечался пройденным после
    // первой. Клиент теперь сравнивает число записей с allowed.
    mapDailyAttempts: {
      ...ensureMapDailyAttempts(user),
      allowed: mapStageAttemptsAllowed(user),
    },
    solana: publicSolanaState(user),
    arenaRating: user.arenaRating ?? 1000,
    season: publicSeasonState(user),
    gameSeason: currentGameSeason(),
    seasonPass: seasonPassSummary(user),
    seasonFinale: publicSeasonFinale(user, battleTeamPower(user)),
    bloodRubies: user.bloodRubies || 0,
    // «Мастерская легенд»: доступна ли гарантированная (100%) легендарная
    // ковка на этой неделе — алтарь показывает бейдж и шанс 100%.
    weeklyLegendaryFree: legendaryWeeklyGuaranteeAvailable(user),
    // Шансы ковки по редкостям (с бонусом кузницы с 16 уровня) — готовыми
    // числами: витрина алтаря больше не держит копию серверной таблицы.
    craftChances: craftChanceTable(user.buildings?.kuznitsa?.level || 1),
    bossTrophies: user.bossTrophies || 0,
    // Слава (1.9.32) — рейтинг игрока: копится за победы в PvP, тратить её
    // нельзя. Старой «славы прокачки» (allianceGlory) больше нет: улучшения
    // альянса оплачиваются казной — ресурсами и алмазами (1.9.32).
    glory: user.glory || 0,
    accountTalents: publicAccountTalentsState(user),
    realShopPurchases: user.realShopPurchases || [],
    ownedCosmetics: user.ownedCosmetics || [],
    equippedFrame: user.equippedFrame || 'frame_none',
    equippedCrown: user.equippedCrown || 'crown_none',
    unlockedCosmetics: unlockedCosmetics(user),
    achievements: publicAchievements(user),
    achievementsCompleted: completedAchievementsCount(user),
    // Стена достижений: только выбор игрока. Пустой список — витрина
    // заполняется автоподбором на клиенте.
    showcaseAchievements: showcaseAchievements(user),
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

// Арена/PvP показывает ПОЛНУЮ мощь игрока (весь ростер + экипировка + синергия +
// бонусы витрины) — heroPower, как главная и рейтинг. Единое число везде.
function pickPvpOpponent(userId) {
  return pickPvpOpponentSeason(userId, users, pvpSquadPower, { squadHeroesFn: pvpSquadHeroes });
}

// 1.6.0: /api/battle/pvp-opponents считал heroPower для ВСЕХ игроков на каждый
// запрос — самый дорогой расчёт роута поверх полного KV-скана. Кэшируем
// power-снапшот на 45с; инвалидация по updatedAt/_savedAt профиля, чтобы свежие
// изменения отряда/шмота не висели дольше TTL.
const PVP_POWER_CACHE_TTL_MS = 45_000;
// Потолок записей: без него Map росла бесконечно (по записи на каждого игрока,
// попавшего в выдачу соперников). При переполнении выметаем протухшее, а если
// и после этого тесно — самые старые записи.
const PVP_POWER_CACHE_MAX = 500;
const pvpPowerCache = new Map();
function sweepPvpPowerCache(now) {
  // Запись старше TTL всё равно уже никогда не попадёт в кэш — чистый вынос мусора.
  for (const [id, entry] of pvpPowerCache) {
    if (now - entry.at >= PVP_POWER_CACHE_TTL_MS) pvpPowerCache.delete(id);
  }
  // Map итерируется в порядке вставки — первые ключи и есть самые старые.
  for (const id of pvpPowerCache.keys()) {
    if (pvpPowerCache.size <= PVP_POWER_CACHE_MAX) break;
    pvpPowerCache.delete(id);
  }
}
// side: 'attack' — боевой отряд игрока, 'defense' — защитный отряд соперника
// (см. pvpSquadPower). Кэш раздельный: у одного игрока это два разных числа.
function heroPowerCached(user, side = 'attack') {
  if (!user?.id) return pvpSquadPower(user, side);
  const key = `${user.id}|${side}`;
  const stamp = user.updatedAt || user._savedAt || 0;
  const now = Date.now();
  const hit = pvpPowerCache.get(key);
  if (hit && hit.stamp === stamp && now - hit.at < PVP_POWER_CACHE_TTL_MS) return hit.power;
  const power = pvpSquadPower(user, side);
  if (pvpPowerCache.size >= PVP_POWER_CACHE_MAX) sweepPvpPowerCache(now);
  pvpPowerCache.set(key, { power, at: now, stamp });
  return power;
}

async function listPvpOpponents(userId, opts) {
  // Serverless: in-memory `users` содержит лишь пару активных игроков, поэтому
  // список соперников выходил из 2–3 человек.
  //
  // 1.8.3: сначала берём соседей по ZSET-борту pvp (10 выше / 10 ниже по
  // arenaRating) и грузим только их профили. Полный снапшот всех игроков был
  // самым дорогим чтением роута и с ~117 игроков перестал влезать в лимит
  // Upstash (mget > 10 МБ) — тогда список молча схлопывался до in-memory карты.
  const perSide = opts?.limit ? Math.max(1, Math.floor(opts.limit / 2)) : 10;
  // Запас: часть соседей отфильтруется (нет героев, тестовый аккаунт).
  const margin = perSide * 2 + 5;
  const me = users[userId] || (await findUser(userId).catch(() => null));
  if (me) {
    const neighbours = await getPvpNeighbours({
      userId, users, storage, before: margin, after: margin,
    });
    if (neighbours) {
      const pool = { [userId]: me };
      for (const u of neighbours) pool[u.id] = users[u.id] || u;
      return listPvpOpponentsSeason(userId, pool, heroPowerCached, { ...opts, squadHeroesFn: pvpSquadHeroes });
    }
  }
  // Фолбэк (ZSET пуст/недоступен): прежний путь по снапшоту KV.
  let allUsers = users;
  if (storage.loadAllUsers) {
    try {
      const kv = await storage.loadAllUsers();
      if (kv) allUsers = { ...kv, ...users }; // in-memory (свежее) поверх KV-снапшота
    } catch { /* fallback — in-memory */ }
  }
  return listPvpOpponentsSeason(userId, allUsers, heroPowerCached, { ...opts, squadHeroesFn: pvpSquadHeroes });
}

function previewPvpOpponent(userId, opponentId) {
  return previewPvpOpponentSeason(userId, opponentId, users, pvpSquadPower, { squadHeroesFn: pvpSquadHeroes });
}

function addHeroToUser(user, template) {
  const existing = user.heroes.find(h => h.templateId === template.id);
  if (existing) {
    // Дубликат идёт в рюкзак — игрок сам решает, сливать ли его в звезду или разрушить на пыль (common/rare)
    const add = backpackAddItem(user, 'card', template.id, 1);
    if (!add.ok) {
      // Рюкзак полон — дубликат сразу в пыль. duplicateOverflowDust, а не dustPerCard:
      // для эпик+/лег (maxStars>5) dustPerCard = 0, но потерянный дубликат
      // компенсируем по tier-таблице (25/30/40), иначе герой исчезал бы бесплатно.
      const fallbackDust = duplicateOverflowDust(template);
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

app.post('/api/init', guardAsync(async (req, res) => {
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
    // Профиль из initData кладём на запрос: метку «зашёл через Telegram» ставит
    // applyInitRefresh, а её при CAS-конфликте накладывают повторно на свежую
    // копию — значит источник данных обязан жить на запросе, а не в замыкании.
    req._tgProfile = profile;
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
    // fresh: true — обязательно. preloadUserMiddleware для /api/init выходит
    // раньше своего `findUser(uid, { fresh: mutating })`, поэтому без этого флага
    // init работал с копией из памяти инстанса, отставшей на десятки версий
    // (в логах `expected v949, got v1004`), и CAS-запись падала 503 «Не удалось
    // сохранить прогресс» при обычном открытии игры.
    user = await findUser(userId, { fresh: true });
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
    // Реферер мог быть не загружен в память этого инстанса (KV/serverless держит
    // в users только игроков текущих запросов). Без догрузки ensureUser молча
    // не создавал связь (users[refBy] === undefined) — реф-ссылка «не работала».
    // fresh: true — реферера мы СОБИРАЕМСЯ записать (зеркальный счётчик), а его
    // копия в памяти инстанса почти всегда отстала: без свежего чтения запись
    // ушла бы в CAS-конфликт и лечилась повтором. Один лишний KV-read, и только
    // при создании гостя по ссылке.
    if (ref && ref !== userId) {
      try {
        await findUser(ref, { fresh: true });
      } catch (e) {
        console.warn('⚠️  init: не удалось загрузить реферера', ref, e.message);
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

  // Всё состояние входа — одной идемпотентной функцией: её же накладывает повтор
  // при CAS-конфликте на СВЕЖУЮ копию профиля (см. applyInitRefresh ниже).
  // Держать две копии этой логики нельзя — разъедутся при первой же правке.
  let initState = applyInitRefresh(user, req, { isNewUser });
  let { offlineGain, showOfflinePopup, starterPulls, elapsedMs } = initState;

  if (isGuestUserId(userId)) {
    sessionToken = signSession(userId, sessionVersionOf(user));
  } else if (!sessionToken) {
    sessionToken = signSession(userId, sessionVersionOf(user));
  }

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

  // Сохраняем ТОЛЬКО того, кто зашёл. Реферера раньше писали при каждом входе
  // приглашённого, хотя в init он не меняется, — и его устаревшая копия роняла
  // весь сейв в 503. Зеркальный счётчик реферера пишем один раз, когда связь
  // реально создана (новый гость по ссылке), отдельно и без права ронять ответ.
  // Шаг 4: один повтор при конфликте. Свежее чтение в начале хендлера убрало
  // большую часть (замер на проде: 5 конфликтов в час → 1), но окно «пока считаем
  // — тот же игрок записался другим запросом» осталось. Повтор накладывает
  // состояние входа заново на свежую копию и отвечает игроку успехом.
  const initSave = await saveRequestUserWithRetry(user.id, (fresh) => {
    initState = applyInitRefresh(fresh, req, { isNewUser: false });
  });
  if (initSave?.retried) {
    // После повтора авторитетна СВЕЖАЯ копия — ответ строим по ней.
    user = users[user.id] || user;
    ({ offlineGain, showOfflinePopup, starterPulls, elapsedMs } = initState);
    sessionToken = signSession(user.id, sessionVersionOf(user));
  }
  if (isNewUser && user.referredBy && users[user.referredBy]) {
    saveSecondaryUser(user.referredBy, (inviter) => linkReferralJoin(inviter, user.id));
  }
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
}));

// Лимит-оффер (3 легендарки недели) + конкурс «Кровавый Призыв» (месячный).
// Список приглашённых друзей игрока: имена + прогресс до квалификации.
// Источник — полный снапшот игроков (KV, кэш 25с), а не in-memory: иначе на
// serverless список был бы пуст. Фильтр по referredBy — авторитетная связь,
// имена и прогресс всегда актуальные (без дублирования данных у реферера).
app.get('/api/referral/friends/:userId', guardAsync(async (req, res) => {
  // Всегда отдаём список ТОГО, КТО СПРАШИВАЕТ. Глобальный authMiddleware
  // выполняется раньше, чем Express заполняет req.params, поэтому id из пути
  // может не совпасть с каноническим (переименование гостя при первом входе) —
  // прежний строгий 403 в этом случае показывал игроку пустой список.
  const userId = req.authenticatedUserId || req.params.userId;
  // Списку нужны referredBy/уровень/победы/дата — всё это есть в карточке
  // (~350 Б против ~85 КБ профиля). Нет индекса — читаем профили, как раньше.
  const allUsers = (await loadPlayerCards(storage))
    || (storage.loadAllUsers ? await storage.loadAllUsers().catch(() => null) : null)
    || users;
  const friends = Object.values(allUsers)
    .filter((u) => u && u.referredBy === userId && u.id !== userId)
    .map((u) => ({
      id: u.id,
      name: displayLordName(u),
      lordLevel: u.lordLevel || 1,
      wins: u.wins || 0,
      qualified: referralMeetsQualification(u),
      joinedAt: u.createdAt || 0,
    }))
    .sort((a, b) => (b.qualified - a.qualified) || (b.joinedAt - a.joinedAt));
  res.json({
    friends,
    joined: friends.length,
    qualified: friends.filter((f) => f.qualified).length,
    // Условия награды — фронт показывает их игроку, чтобы «награда не пришла»
    // не выглядело поломкой.
    requirement: { lordLevel: REFERRAL_QUALIFY_LEVEL, wins: REFERRAL_QUALIFY_WINS },
    reward: { crystals: REFERRAL_REWARD_CRYSTALS, gold: REFERRAL_REWARD_GOLD * ECON_SCALE },
  });
}));

app.get('/api/limited-offer', guardAsync(async (req, res) => {
  const now = Date.now();
  const offer = limitedOffer.currentWeeklyOffer(now);
  // Лидерборд — по ВСЕМ игрокам (как обычные лидерборды), не только in-memory.
  // Конкурсу нужны ник и contestMonth/contestRefs — они есть в карточке.
  const allUsers = (await loadPlayerCards(storage))
    || (storage.loadAllUsers ? await storage.loadAllUsers().catch(() => null) : null)
    || users;
  const leaderboard = limitedOffer.contestLeaderboard(allUsers, now, 30);
  // Профиль игрока берём из полного снапшота (KV), а не только из памяти
  // инстанса: на serverless users[userId] часто пуст, и «мои рефералы» в
  // конкурсе всегда показывались как 0.
  const user = req.query.userId ? (users[req.query.userId] || allUsers[req.query.userId] || null) : null;
  const myRefs = user ? limitedOffer.contestRefsFor(user, limitedOffer.monthIndex(now)) : 0;
  const myPurchases = (user && user.offerPurchases) || {};
  // Мифики дня (1.9.37): отдельный блок акции. Пока тумблер в админке выключен,
  // фронт получает null и ничего не рисует.
  const mythicCfg = remoteConfig.cfg;
  const mythicOn = limitedOffer.mythicOfferEnabled(mythicCfg);
  const daily = mythicOn ? limitedOffer.currentDailyMythicOffer(now, mythicCfg) : null;
  const shopCfg = require('./shop-config').publicRealShopConfig();
  let offerSolUsdPrice = null;
  if ((shopCfg.currencies || []).includes('SOL')) {
    try {
      offerSolUsdPrice = (await require('./sol-price-service').getSolUsdPrice()).price;
    } catch { /* только для показа — молчим, как и каталог */ }
  }
  res.json({
    mythicOffer: daily && {
      dayId: daily.dayId,
      endAt: daily.endAt,
      priceUsd: daily.priceUsd,
      anchorUsd: daily.anchorUsd,
      discountPercent: daily.discountPercent,
      purchaseLimit: daily.purchaseLimit,
      heroes: daily.heroes.map((heroId) => {
        const productId = limitedOffer.mythicOfferProductId(daily.dayId, heroId);
        return { heroId, productId, bought: Number(myPurchases[productId]) || 0 };
      }),
    },
    offer: {
      weekId: offer.weekId,
      endAt: offer.endAt,
      priceUsd: offer.priceUsd,
      anchorUsd: offer.anchorUsd,
      discountPercent: offer.discountPercent,
      purchaseLimit: offer.purchaseLimit,
      heroes: offer.heroes.map((heroId) => ({
        heroId,
        productId: limitedOffer.offerProductId(offer.weekId, heroId),
        bought: !!myPurchases[limitedOffer.offerProductId(offer.weekId, heroId)],
      })),
    },
    contest: {
      name: 'blood_rally',
      monthId: leaderboard.monthId,
      endAt: leaderboard.endAt,
      myRefs,
      prizes: limitedOffer.CONTEST_PRIZES,
      leaderboard: leaderboard.rows,
      // В конкурс идут только КВАЛИФИЦИРОВАННЫЕ рефералы — отдаём условие, чтобы
      // фронт показал его игроку (единый источник истины, без хардкода в UI).
      requirement: { lordLevel: REFERRAL_QUALIFY_LEVEL, wins: REFERRAL_QUALIFY_WINS },
    },
    commissionPct: Math.round(limitedOffer.REFERRAL_COMMISSION_PCT * 100),
    dryRun: !!shopCfg.dryRun,
    // Валюты, mint и курс SOL отдаём ЗДЕСЬ, а не заставляем вкладку дополнительно
    // дёргать /api/real-shop/catalog: лимит-офферу нужен выбор USDC/SOL (раньше
    // валюта была захардкожена, и игрок с балансом в SOL не мог купить недельные
    // легендарки). Источник истины прежний — флаги окружения
    // REAL_SHOP_USDC_ENABLED / REAL_SHOP_SOL_ENABLED в shop-config.
    currencies: shopCfg.currencies,
    usdcMint: shopCfg.usdcMint,
    // Курс — ТОЛЬКО для показа «≈ X SOL», как в каталоге: авторитетный курс
    // фиксируется на заказе при его создании. Сбой курса не должен ронять вкладку.
    solUsdPrice: offerSolUsdPrice,
  });
}));

/**
 * Что даёт элитный боевой пропуск — ЧИСЛАМИ С СЕРВЕРА.
 *
 * В магазине по нажатию на пропуск стояла одна строка «premium + elite
 * награды», и сами плюшки игрок нигде не видел — покупал вслепую. Отдаём их
 * отсюда, а не пишем в клиенте: копия чисел на клиенте — главная причина того,
 * что интерфейс начинает врать, когда правится баланс.
 */
function publicElitePassPerks() {
  const { ELITE_REGEN_MULT, ELITE_PVP_MAX, pvpEnergy } = require('./battle-energy');
  const { MAP_ATTEMPTS_DEFAULT, MAP_ATTEMPTS_ELITE } = require('./battle-context');
  return {
    regenFasterPct: Math.round((1 - ELITE_REGEN_MULT) * 100),
    pvpBattlesPerDay: ELITE_PVP_MAX,
    pvpBattlesBase: pvpEnergy.max,
    mapAttempts: MAP_ATTEMPTS_ELITE,
    mapAttemptsBase: MAP_ATTEMPTS_DEFAULT,
  };
}

app.get('/api/game-config', (req, res) => {
  const clientVer = req.query.v;
  if (clientVer === GAME_CONFIG_VERSION) {
    return res.json({ version: GAME_CONFIG_VERSION, notModified: true });
  }
  res.json({
    version: GAME_CONFIG_VERSION,
    equipmentCatalog: CRAFT_RECIPES.map(enrichRecipe),
    craftConfig: enrichedCraftConfig(),
    elitePassPerks: publicElitePassPerks(),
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

app.get('/api/economy/telemetry/:userId', guardAsync(async (req, res) => {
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
}));

app.get('/api/season/finale', (req, res) => {
  const user = users[req.query.userId || req.authenticatedUserId];
  if (!user) return res.status(404).json({ error: 'not found' });
  return res.json({ finale: publicSeasonFinale(user, battleTeamPower(user)) });
});

app.post('/api/season/finale/attack', guardAsync(async (req, res) => {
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
}));

app.get('/api/user/:userId', guardAsync(async (req, res) => {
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
}));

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

// 1.9.40: переключение боевого отряда на пресет. Три отряда были хранилищем —
// боевым всегда оставался первый, и под каждый режим состав перекладывался
// вручную. Теперь отряды меняются местами: активным становится выбранный.
app.post('/api/battle/defense-squad', (req, res) => {
  const { userId, heroIds } = req.body || {};
  const user = req.gameUser || users[userId];
  if (!user) return res.status(404).json({ error: 'not found', code: 'USER_NOT_FOUND' });
  const result = updateDefenseSquad(user, heroIds);
  if (!result.ok) return res.status(400).json({ error: result.error, code: result.code });
  saveDataToDisk();
  res.json({ ok: true, defenseSquad: publicDefenseSquad(user), user: publicState(user) });
});

app.post('/api/hero/squads/activate', (req, res) => {
  const { userId, index } = req.body;
  const user = req.gameUser || users[userId];
  if (!user) return res.status(404).json({ error: 'not found', code: 'USER_NOT_FOUND' });
  const result = activateSquad(user, index);
  if (!result.ok) return res.status(result.status || 400).json({ error: result.error, code: result.code });
  saveDataToDisk();
  res.json({ ok: true, squads: result.squads, battleTeam: result.battleTeam, user: publicState(user) });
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

// Витрина замка: поставить/снять героя в слот (1.5.8 — раньше жило только в стейте
// фронта и слетало при обновлении данных; теперь персистится в user.displaySlots).
app.post('/api/castle/display', (req, res) => {
  const { userId, slotId, heroUid } = req.body;
  const user = req.gameUser || users[userId];
  if (!user) return res.status(404).json({ error: 'not found', code: 'USER_NOT_FOUND' });
  // Применяем завершённый апгрейд замка (таймер вышел, но castleLevel ещё не
  // инкрементнулся) — иначе слот витрины считался закрытым, хотя замок уже вырос
  // (игрок с замком 7 не мог поставить героя в слот, требующий замок 7).
  autoClaimConstruction(user);
  // Снимаем протухшие записи ДО проверок: иначе лимит считает слоты, которых
  // на экране нет, и игрок упирается в «сначала снимите одного».
  ensureDisplaySlots(user);
  const slotIdx = DISPLAY_SLOT_DEFS.findIndex((s) => s.id === slotId);
  if (slotIdx < 0) return res.status(400).json({ error: 'Неизвестный слот', code: 'DISPLAY_SLOT_INVALID' });
  if (slotIdx >= displaySlotsUnlocked(user)) return res.status(400).json({ error: 'Слот ещё закрыт', code: 'DISPLAY_SLOT_LOCKED' });
  user.displaySlots = user.displaySlots || {};
  if (heroUid == null) {
    delete user.displaySlots[slotId];
  } else {
    if (!(user.heroes || []).some((h) => h.uid === heroUid)) {
      return res.status(400).json({ error: 'Героя нет в коллекции', code: 'DISPLAY_HERO_INVALID' });
    }
    // Один герой — только в одном слоте: снимаем его с остальных.
    for (const k of Object.keys(user.displaySlots)) {
      if (user.displaySlots[k] === heroUid) delete user.displaySlots[k];
    }
    // Лимит: выставленных героев не больше, чем открытых слотов (1.9.73).
    const filledOther = Object.keys(user.displaySlots).filter((k) => k !== slotId && user.displaySlots[k]).length;
    const limit = displayHeroLimit(user);
    if (filledOther >= limit) {
      return res.status(400).json({ error: `Можно выставить только ${limit} героев — сначала снимите одного`, code: 'DISPLAY_LIMIT' });
    }
    user.displaySlots[slotId] = heroUid;
  }
  saveDataToDisk(user.id);
  res.json({ ok: true, displaySlots: user.displaySlots, user: publicState(user) });
});

// Lord XP is granted server-side after battles — client cannot add XP directly.
app.post('/api/lord/add-xp', (_req, res) => {
  res.status(403).json({
    error: 'Опыт лорда начисляется автоматически после боёв',
    code: 'LORD_XP_SERVER_ONLY',
  });
});

// ── Поход героев (Маяк в Замке) ──
app.get('/api/expedition/status/:userId', guardAsync(async (req, res) => {
  const user = await findUser(req.params.userId);
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json({ expedition: publicExpedition(user) });
}));

app.post('/api/expedition/start', guardAsync(async (req, res) => {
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
}));

app.post('/api/expedition/claim', guardAsync(async (req, res) => {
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
}));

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
app.post('/api/profile/rename', guardAsync(async (req, res) => {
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
}));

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

// Стена достижений (1.9.67): игрок сам выбирает до пяти значков для профиля.
app.post('/api/profile/showcase', (req, res) => {
  const { userId, ids } = req.body || {};
  const user = req.gameUser || users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const result = setShowcaseAchievements(user, ids);
  if (!result.ok) return res.status(400).json({ error: result.error, code: result.code });
  saveDataToDisk();
  res.json({ showcase: result.showcase, max: SHOWCASE_MAX, user: publicState(user) });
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

// 2.0.27 (решение владельца): цена алмазного призыва 100 → 300 за попытку.
// ×10 масштабируется тем же шагом с прежней скидкой 10% (9×single = 2700).
const SUMMON_COST = { single: { cards: 1, crystals: 300 }, multi: { cards: 10, crystals: 2700 } };

// Золотой алтарь: шансы, пити 1/40 и карта за золото живут в gold-altar.js
// (там же GOLD_SUMMON_COST и goldOddsDisplay — импортированы выше).
const GOLD_ALTAR_PICKERS = { pickFromRarityPool, pickFromTierPool };

// Single source of truth for summon odds — the client renders exactly this.
app.get('/api/summon/odds', (_req, res) => {
  res.json({ ...summonOddsConfig({ mythicChance: remoteConfig.cfg('summon.mythicChance', undefined), legendaryChance: remoteConfig.cfg('summon.legendaryChance', undefined) }), goldOdds: goldOddsDisplay(), goldPityMax: GOLD_SUMMON_PITY_MAX });
});

app.post('/api/summon', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { count } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      applyPassiveIncome(user);

      const n = count === 10 ? 10 : 1;
      const costs = n === 10 ? SUMMON_COST.multi : SUMMON_COST.single;
      const cards = user.resources.summonCards || 0;
      let paidWith = null;
      let charge = null;
      const requestId = req.securityContext?.requestId;

      if (cards >= costs.cards) {
        charge = ac.chargeResources(user, { summonCards: costs.cards }, {
          actionType: 'summon_pay_cards',
          requestId,
          meta: { count: n },
        });
        if (!charge.ok) return { status: 400, body: { error: charge.error } };
        paidWith = 'card';
      } else if (user.resources.crystals >= costs.crystals) {
        charge = ac.chargeResources(user, { crystals: costs.crystals }, {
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

      // Повтор requestId при вытесненном replay-кэше: списание задедуплено
      // (idempotentReplay — ресурсы НЕ сняты повторно), поэтому выдачу героев
      // не повторяем. Иначе призыв становился бесплатным, а дневного лимита
      // у кристального призыва нет — дуп безлимитный.
      if (charge && charge.idempotentReplay) {
        return {
          status: 200,
          body: {
            user: publicState(user),
            pulls: [],
            paidWith,
            summonPity: user.summonPity || 0,
            idempotentReplay: true,
          },
        };
      }

      const pulls = [];
      // Счётчик для ключа гильд-сундука, когда у запроса нет requestId (см. ниже).
      if (!requestId) user.summonChestSeq = (user.summonChestSeq || 0) + 1;
      for (let i = 0; i < n; i += 1) {
        user.summonPity = (user.summonPity || 0) + 1;
        const forceLegendary = user.summonPity >= remoteConfig.cfg('summon.pityMax', SUMMON_PITY_MAX);
        // Pity guarantees legendary rarity (not any tier-5 epic).
        const template = rollHero(false, null, forceLegendary ? 'legendary' : null);
        // Reset rule: only a LEGENDARY clears the counter. A mythic (rarer than
        // legendary) does NOT reset it — so a mythic at pull 29 still leaves the
        // guaranteed legendary at 30 intact. This is deliberately in the player's
        // favour; changing it would change the economy.
        if (template.rarity === 'legendary') user.summonPity = 0;
        recordSummon(user, template);
        // 1.9.39: монотонный счётчик для админ-панели. summonLog обрезан
        // последними 50 призывами и для статистики не годится.
        recordSummonStat(user, 'crystal', template.rarity);
        pulls.push(addHeroToUser(user, template));
        if (template.tier === 5 && user.guildId && guilds[user.guildId]) {
          const ag = alliance.ensureAllianceGuild(guilds[user.guildId]);
          // Guild blob пишется вне CAS игрока: при STORAGE_CONFLICT op
          // выполняется повторно, и без дедупа сундук задвоится. Ключ —
          // requestId запроса + номер пулла: ретрай того же HTTP-запроса
          // повторно сундук не создаст. Дедуп двухуровневый: ключи в памяти
          // и guild blob (могут быть затёрты last-write-wins при гонке
          // инстансов) + атомарный SET NX в KV, переживающий cold start.
          // 1.6.0: без requestId все запросы делили ключ 'noreq' — дедуп резал
          // ЛЕГИТИМНЫЕ сундуки разных призывов. Подставляем user.id + счётчик
          // призывов игрока (инкремент — один раз на запрос перед циклом):
          // ключ уникален на запрос и стабилен внутри него.
          const chestKey = `legendary_summon:${requestId || `${user.id}:${user.summonChestSeq || 0}`}:${i}`;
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
      // 1.9.39: легендарки и мифики объявляем в общем чате — редкий дроп должен
      // быть событием для сервера, а не только для того, кто его выбил.
      await announceHeroDrops(storage, { userId: user.id, userName: displayLordName(user), pulls });
      const result = { status: 200, body: { user: publicState(user), pulls, paidWith, summonPity: user.summonPity || 0 } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
}));

app.post('/api/summon/gold', guardAsync(async (req, res) => {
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
      // Повтор requestId при вытесненном replay-кэше: золото не списано —
      // героев повторно не выдаём.
      if (charge.idempotentReplay) {
        return {
          status: 200,
          body: {
            user: publicState(user),
            pulls: [],
            paidWith: 'gold',
            goldSummon: publicGoldSummonStatus(user),
            idempotentReplay: true,
          },
        };
      }

      const pulls = [];
      try {
        for (let i = 0; i < n; i += 1) {
          // Пити 1/40 внутри rollGoldHeroWithPity: 40-й призыв — гарант-эпик,
          // эпик/легенда сбрасывают счётчик (user.goldSummonPity).
          const goldHero = rollGoldHeroWithPity(user, GOLD_ALTAR_PICKERS);
          recordSummonStat(user, 'gold', goldHero.rarity);
          pulls.push(addHeroToUser(user, goldHero));
        }
      } catch (rollErr) {
        // 2.0.21 (аудит): ролл упал ПОСЛЕ списания — до фикса золото уходило
        // без выдачи героев. Возвращаем стоимость НЕВЫДАННЫХ призывов через
        // леджер (выданные до падения остаются игроку) и снимаем метку
        // идемпотентности списания: ретрай тем же requestId должен пройти
        // как новый призыв, а не как idempotentReplay с пустыми pulls.
        const remaining = n - pulls.length;
        if (remaining > 0) {
          const refund = Math.round((cost * remaining) / n);
          ac.applyResourceChange(user, { gold: refund }, {
            actionType: 'summon_gold_refund',
            requestId: charge.requestId,
            meta: { count: n, granted: pulls.length, reason: String(rollErr?.message || rollErr) },
          });
        }
        const sec = ac.ensureSecurityProfile(user);
        delete sec.claims?.[`resource_charge:summon_gold_pay:${charge.requestId}`];
        throw rollErr;
      }
      summonDay.pulls += n;

      questProgress(user, 'summons', n);
      await announceHeroDrops(storage, { userId: user.id, userName: displayLordName(user), pulls });
      const result = { status: 200, body: { user: publicState(user), pulls, paidWith: 'gold', goldSummon: publicGoldSummonStatus(user) } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
}));

// Карта призыва за золото (1.4.8): 200k🪙, не чаще 1 раза в 2 дня —
// возвращает сток удалённого золотого магазина без удвоения призывного ритма.
// @deprecated 1.8.2: при цене золотого призыва 200К🪙 (GOLD_SUMMON_COST.single)
// карта избыточна — кнопка покупки скрыта в UI. Роут оставлен работающим для
// совместимости старых клиентов: кулдаун и списание действуют как раньше.
// Трата ресурсов → withIdempotentResult + chargeResources с requestId,
// как в остальных роутах трат (replay не даёт двойного списания/выдачи).
app.post('/api/summon/buy-card-gold', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      if (!user) return { status: 404, body: { error: 'not found' } };
      applyPassiveIncome(user);

      const now = Date.now();
      const cardGate = goldCardStatus(user, now);
      if (!cardGate.available) {
        return {
          status: 429,
          body: {
            error: 'Карту призыва за золото можно купить раз в 2 дня',
            code: 'GOLD_CARD_COOLDOWN',
            nextAvailableAt: cardGate.nextAvailableAt,
          },
        };
      }
      const charge = ac.chargeResources(user, { gold: GOLD_CARD_COST }, {
        actionType: 'summon_buy_card_gold',
        requestId: req.securityContext?.requestId,
        meta: { cards: 1 },
      });
      if (!charge.ok) return { status: 400, body: { error: charge.error } };
      // Повтор requestId при вытесненном replay-кэше: золото не списано —
      // карту повторно не выдаём (до сюда replay обычно не доходит: первым
      // срабатывает кулдаун-гейт выше, проверка — страховка).
      if (charge.idempotentReplay) {
        return {
          status: 200,
          body: {
            user: publicState(user),
            summonCards: Math.floor(user.resources.summonCards || 0),
            idempotentReplay: true,
          },
        };
      }

      user.resources.summonCards = (user.resources.summonCards || 0) + 1;
      user.goldCardLastAt = now;
      const result = {
        status: 200,
        body: {
          user: publicState(user),
          summonCards: Math.floor(user.resources.summonCards),
          nextAvailableAt: now + GOLD_CARD_COOLDOWN_MS,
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
}));

app.get('/api/equipment/catalog', (_req, res) => {
  res.json({ recipes: CRAFT_RECIPES.map(enrichRecipe) });
});

app.post('/api/equipment/craft', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { recipeId } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      applyPassiveIncome(user);
      normalizeEquipment(user);

      const recipe = RECIPE_BY_ID[recipeId];
      if (!recipe) return { status: 400, body: { error: 'unknown recipe' } };

      // 1.5.8: редкость крафта завязана на уровень ЗДАНИЯ КУЗНИЦЫ (не замка).
      // common — с 1, uncommon — с 3, rare — с 5, epic — с 7, legendary — с 10.
      const forgeLvl = user.buildings?.kuznitsa?.level || 1;
      const needForge = CRAFT_RARITY_FORGE_LVL[recipe.rarity] || 1;
      if (forgeLvl < needForge) {
        return { status: 400, body: { error: `Нужна Кузница ${needForge} уровня, чтобы ковать предметы этой редкости`, code: 'FORGE_RARITY_LOCKED', needForgeLevel: needForge } };
      }

      const discount = kuznitsaDiscount(user);
      const cost = applyCraftCost(recipe.cost, discount);
      if (!canPayCost(user, cost)) return { status: 400, body: { error: insufficientCostError(user, cost) } };
      // 2.0.23: кровавые рубины нужны КАЖДОМУ рецепту. Проверяем до списания
      // ресурсов и материалов — иначе те сгорели бы, а ковка всё равно не
      // прошла бы. Рубины живут в user.bloodRubies, вне ресурсного реестра.
      const rubyCost = Math.max(0, Math.round((recipe.bloodRubies || 0) * (1 - discount)));
      if (!canPayRubies(user, rubyCost)) {
        return {
          status: 400,
          body: {
            error: `Недостаточно Кровавых рубинов (нужно ${rubyCost}, есть ${Math.floor(user.bloodRubies || 0)})`,
            code: 'CRAFT_NEED_RUBIES',
          },
        };
      }
      // 1.5.8: крафт требует материалы из боссовых сундуков (по редкости) — чтобы
      // редкую экипировку нельзя было ковать пачками, а копить материалы.
      const craftMaterials = recipe.materials || {};
      if (Object.keys(craftMaterials).length) {
        ensureUserMaterials(user);
        if (!canPayMaterials(user, craftMaterials)) {
          return { status: 400, body: { error: insufficientMaterialsError(user, craftMaterials), code: 'CRAFT_NEED_MATERIALS' } };
        }
      }

      // 1.9.71 (решение владельца): ограничение «такой предмет уже создан»
      // снято — мечей можно ковать сколько угодно. Единственный предел —
      // место в рюкзаке, и проверить его надо ДО списания.
      if (!backpackHasGearSpace(user)) {
        return { status: 400, body: { error: 'Рюкзак полон — освободите место' } };
      }

      // Камень верной руки (2.0.22): не обязателен, но если положен — должен
      // быть в наличии и сгорает при ЛЮБОМ исходе, как камни заточки.
      // Проверка наличия — ДО любых списаний: раньше она стояла после charge/
      // материалов/рубинов, и 400 LUCK_STONE_MISSING возвращался уже СО
      // сгоревшими ресурсами (мутация фиксировалась ближайшим сейвом).
      const wantStone = !!req.body.useLuckStone;
      const hasStone = (user.materials?.[LUCK_STONE_ID] || 0) >= 1;
      if (wantStone && !hasStone) {
        return { status: 400, body: { error: 'Камня верной руки нет в запасе', code: 'LUCK_STONE_MISSING' } };
      }

      // chargeResources (а не payCost): requestId-дедуп списания + audit-лог,
      // как в соседних тратах. canPayCost выше уже дал человеческую ошибку.
      const charge = ac.chargeResources(user, cost, {
        actionType: 'equipment_craft',
        requestId: req.securityContext?.requestId,
        meta: { recipeId },
      });
      if (!charge.ok) return { status: 400, body: { error: charge.error } };
      // Повтор requestId при вытесненном replay-кэше: ресурсы не списаны —
      // материалы/рубины не трогаем и предмет повторно не выдаём.
      if (charge.idempotentReplay) {
        return { status: 200, body: { user: publicState(user), item: null, idempotentReplay: true } };
      }
      if (Object.keys(craftMaterials).length) payMaterials(user, craftMaterials);
      payRubies(user, rubyCost);
      if (wantStone) payMaterials(user, { [LUCK_STONE_ID]: 1 });

      /**
       * Ковка может не удаться (решение владельца): 95% у обычных, 82% редкие,
       * 72% эпические, 65% легендарные; камень добавляет 10%. Ресурсы и
       * материалы сгорают при провале — предмета ещё нет, терять нечего, а без
       * платы за попытку шанс не был бы риском.
       */
      // «Мастерская легенд»: первая легендарная ковка недели — гарантия 100%.
      // Отметка — при попытке (списание уже прошло): неделя засчитана.
      const weeklyGuaranteed = recipe.rarity === 'legendary' && legendaryWeeklyGuaranteeAvailable(user);
      if (weeklyGuaranteed) markLegendaryWeeklyCraft(user);
      const craftChance = weeklyGuaranteed ? 1 : gearCraftChance(recipe, { luckStones: wantStone ? 1 : 0, forgeLevel: user.buildings?.kuznitsa?.level || 1 });
      if (Math.random() >= craftChance) {
        questProgress(user, 'crafts');
        const failResult = {
          status: 200,
          body: {
            user: publicState(user),
            item: null,
            failed: true,
            chance: craftChance,
            usedLuckStone: wantStone,
            costPaid: cost,
            // Что именно сгорело — фронт показывает это в карточке неудачи,
            // иначе игрок видел пустой экран и не понимал, куда делись рубины.
            rubiesPaid: rubyCost,
            materialsPaid: craftMaterials,
          },
        };
        markResult(failResult);
        await saveDataToDisk();
        return failResult;
      }
      const granted = grantEquipmentItem(user, recipe);
      if (!granted.ok) return { status: 400, body: { error: granted.error } };
      const roll = granted.roll;
      questProgress(user, 'crafts');
      const item = {
        ...enrichRecipe(recipe),
        itemUid: granted.itemUid,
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
          failed: false,
          weeklyGuaranteed,
          chance: craftChance,
          usedLuckStone: wantStone,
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
}));

// 1.9.0: экран кузницы по концепт-макету — «СЛУЧАЙНЫЙ ПРЕДМЕТ — 1 ИЗ 3».
// Игрок выбирает слот + редкость, платит среднюю цену по пулу и получает
// случайный предмет из оставшихся кандидатов (см. backend/craft-pool.js).
app.post('/api/equipment/craft-random', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const slot = String(req.body?.slot || '');
      const rarity = String(req.body?.rarity || '');
      if (!user) return { status: 404, body: { error: 'not found' } };
      if (!RANDOM_CRAFT_SLOTS.includes(slot)) return { status: 400, body: { error: 'unknown slot', code: 'BAD_SLOT' } };
      if (!RANDOM_CRAFT_RARITIES.includes(rarity)) return { status: 400, body: { error: 'unknown rarity', code: 'BAD_RARITY' } };

      applyPassiveIncome(user);
      normalizeEquipment(user);

      const forgeLvl = user.buildings?.kuznitsa?.level || 1;
      const needForge = CRAFT_RARITY_FORGE_LVL[rarity] || 1;
      if (forgeLvl < needForge) {
        return { status: 400, body: { error: `Нужна Кузница ${needForge} уровня, чтобы ковать предметы этой редкости`, code: 'FORGE_RARITY_LOCKED', needForgeLevel: needForge } };
      }

      const pool = craftPool(CRAFT_RECIPES, slot, rarity, user.equipmentInventory);
      if (!pool.length) {
        return { status: 409, body: { error: 'Все предметы этой группы уже скованы — продайте лишнее или смените редкость', code: 'CRAFT_POOL_EMPTY' } };
      }

      const discount = kuznitsaDiscount(user);
      const cost = applyCraftCost(poolCost(pool), discount);
      if (!canPayCost(user, cost)) return { status: 400, body: { error: insufficientCostError(user, cost) } };
      // 2.0.23: рубины за ковку — как в /api/equipment/craft, проверка до любых
      // списаний. По пулу берём максимум (poolRubies), чтобы случайный исход не
      // оказался дороже уплаченного. Скидка кузницы действует и на рубины:
      // раньше она применялась только к GEAR_FLAT_COST, который с 2.0.23 пуст,
      // и баннер «−12%» врал — рубины списывались полностью.
      const rubyCost = Math.max(0, Math.round(poolRubies(pool) * (1 - discount)));
      if (!canPayRubies(user, rubyCost)) {
        return {
          status: 400,
          body: {
            error: `Недостаточно Кровавых рубинов (нужно ${rubyCost}, есть ${Math.floor(user.bloodRubies || 0)})`,
            code: 'CRAFT_NEED_RUBIES',
          },
        };
      }

      const craftMaterials = poolMaterials(pool);
      if (Object.keys(craftMaterials).length) {
        ensureUserMaterials(user);
        if (!canPayMaterials(user, craftMaterials)) {
          return { status: 400, body: { error: insufficientMaterialsError(user, craftMaterials), code: 'CRAFT_NEED_MATERIALS' } };
        }
      }

      const recipe = pool[Math.floor(Math.random() * pool.length)];
      if (!backpackHasGearSpace(user)) {
        return { status: 400, body: { error: 'Рюкзак полон — освободите место' } };
      }

      // Камень верной руки: проверка наличия ДО любых списаний — раньше она
      // стояла после charge/материалов/рубинов, и 400 LUCK_STONE_MISSING
      // приходил уже СО сгоревшими ресурсами.
      const wantStone = !!req.body.useLuckStone;
      if (wantStone && (user.materials?.[LUCK_STONE_ID] || 0) < 1) {
        return { status: 400, body: { error: 'Камня верной руки нет в запасе', code: 'LUCK_STONE_MISSING' } };
      }

      const charge = ac.chargeResources(user, cost, {
        actionType: 'equipment_craft_random',
        requestId: req.securityContext?.requestId,
        meta: { slot, rarity, recipeId: recipe.id },
      });
      if (!charge.ok) return { status: 400, body: { error: charge.error } };
      // Повтор requestId при вытесненном replay-кэше: ресурсы не списаны —
      // материалы/рубины не трогаем и предмет повторно не выдаём.
      if (charge.idempotentReplay) {
        return { status: 200, body: { user: publicState(user), item: null, idempotentReplay: true } };
      }
      if (Object.keys(craftMaterials).length) payMaterials(user, craftMaterials);
      payRubies(user, rubyCost);

      // Шанс крафта — тот же, что на экране рецептов: алтарь «1 из 3» это тот
      // же крафт экипировки, только предмет выбирается случайно.
      if (wantStone) payMaterials(user, { [LUCK_STONE_ID]: 1 });
      // «Мастерская легенд»: первая легендарная ковка недели — гарантия 100%.
      const weeklyGuaranteed = rarity === 'legendary' && legendaryWeeklyGuaranteeAvailable(user);
      if (weeklyGuaranteed) markLegendaryWeeklyCraft(user);
      const craftChance = weeklyGuaranteed ? 1 : gearCraftChance(recipe, { luckStones: wantStone ? 1 : 0, forgeLevel: user.buildings?.kuznitsa?.level || 1 });
      if (Math.random() >= craftChance) {
        questProgress(user, 'crafts');
        const failResult = {
          status: 200,
          body: {
            user: publicState(user),
            item: null,
            failed: true,
            chance: craftChance,
            usedLuckStone: wantStone,
            costPaid: cost,
            // Что сгорело — для карточки неудачи на фронте (см. точный крафт).
            rubiesPaid: rubyCost,
            materialsPaid: craftMaterials,
            candidates: pool.map((r) => r.id),
            pickedId: recipe.id,
          },
        };
        markResult(failResult);
        await saveDataToDisk();
        return failResult;
      }
      const granted = grantEquipmentItem(user, recipe);
      if (!granted.ok) return { status: 400, body: { error: granted.error } };
      const roll = granted.roll;
      questProgress(user, 'crafts');
      const item = {
        ...enrichRecipe(recipe),
        itemUid: granted.itemUid,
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
          failed: false,
          weeklyGuaranteed,
          chance: craftChance,
          usedLuckStone: wantStone,
          costPaid: cost,
          candidates: pool.map((r) => r.id),
          pickedId: recipe.id,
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
}));

// 1.7.0: комплект лорда удалён — экипировка стала персональной (hero.gear).
// Лорд-роуты оставлены как no-op, чтобы старый фронт не падал; фронту
// переключиться на /api/hero/gear/equip|unequip (BackpackTab onEquip/onUnequip).
app.post('/api/equipment/equip', (req, res) => {
  const user = users[req.body?.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  normalizeEquipment(user);
  res.json({
    user: publicState(user),
    code: 'LORD_GEAR_REMOVED',
    message: 'Комплект лорда упразднён: экипировка надевается на героев — используйте /api/hero/gear/equip',
  });
});

app.post('/api/equipment/unequip', (req, res) => {
  const user = users[req.body?.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  normalizeEquipment(user);
  res.json({
    user: publicState(user),
    code: 'LORD_GEAR_REMOVED',
    message: 'Комплект лорда упразднён: экипировка снимается с героев — используйте /api/hero/gear/unequip',
  });
});

// ── Персональная экипировка героя (1.7.0) ──
app.post('/api/hero/gear/equip', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { heroUid, itemUid } = req.body || {};
      if (!user) return { status: 404, body: { error: 'not found' } };
      normalizeEquipment(user);
      const r = equipHeroGear(user, heroUid, itemUid);
      if (!r.ok) {
        return {
          status: r.status,
          body: { error: r.error, code: r.code, ...(r.holderUid ? { holderUid: r.holderUid } : {}) },
        };
      }
      const result = {
        status: 200,
        body: { user: publicState(user), heroUid, itemUid, slot: r.slot, replaced: r.replaced },
      };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
}));

app.post('/api/hero/gear/unequip', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { heroUid, slot } = req.body || {};
      if (!user) return { status: 404, body: { error: 'not found' } };
      normalizeEquipment(user);
      const r = unequipHeroGear(user, heroUid, slot);
      if (!r.ok) return { status: r.status, body: { error: r.error, code: r.code } };
      const result = {
        status: 200,
        body: { user: publicState(user), heroUid, slot: r.slot, removed: r.removed },
      };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
}));

/**
 * «Апгрейд»: кому из героев предмет из рюкзака улучшит его слот (1.9.80).
 *
 * Отдельной ручкой, а не полем publicState: расчёт — это герои × предметы
 * (до 30 × 100), и вешать его на каждое чтение состояния незачем — экран
 * рюкзака спрашивает сам, когда открывается.
 *
 * Формула мощи остаётся здесь. Клиент рисует стрелку и число, но не считает
 * их: своя копия формулы разошлась бы с игрой и снова начала врать.
 */
app.get('/api/backpack/upgrades/:userId', guardAsync(async (req, res) => {
  const user = await findUser(req.params.userId);
  if (!user) return res.status(404).json({ error: 'not found' });
  normalizeEquipment(user);

  // Мощь предмета ИМЕННО на этом герое: проценты снаряжения считаются от его
  // статов, поэтому один и тот же меч на разных героях стоит по-разному.
  const powerCache = new Map();
  const itemPowerFor = (itemUid, hero) => {
    const key = `${itemUid}|${hero.uid}`;
    if (powerCache.has(key)) return powerCache.get(key);
    const recipe = recipeOf(user, itemUid);
    if (!recipe) { powerCache.set(key, null); return null; }
    const roll = getRollData(user, itemUid);
    const bonus = roll
      ? gearBonusForWearer(roll, heroCombatBase(user, hero) || {})
      : enrichRecipe(recipe).bonus;
    const one = { [recipe.slot]: { ...enrichRecipe(recipe), bonus, roll, meta: roll?.meta || {} } };
    const value = equipmentStatPower(calcEquipStatBonus(one))
      + equipmentSpecialPower(aggregateEquipSpecials(one));
    powerCache.set(key, value);
    return value;
  };

  const result = backpackUpgrades({
    heroes: user.heroes || [],
    items: user.equipmentInventory || [],
    slotOf: (uid) => recipeOf(user, uid)?.slot || null,
    itemPowerFor,
  });
  return res.json(result);
}));

app.post('/api/equipment/sell', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      if (!user) return { status: 404, body: { error: 'not found' } };
      normalizeEquipment(user);
      // itemId — ключ экземпляра. Старое имя поля recipeId оставлено рабочим:
      // клиенты обновляются не мгновенно, а до миграции ключи совпадали.
      const itemId = String(req.body.itemId || req.body.recipeId || '');

      const recipe = recipeOf(user, itemId);
      if (!recipe) return { status: 400, body: { error: 'unknown recipe' } };
      if (!user.equipmentInventory.includes(itemId)) {
        return { status: 400, body: { error: 'Предмет не найден' } };
      }
      // 1.9.80: надетое не продаём. Раньше вещь молча снималась с героя прямо
      // в продаже — игрок терял экипировку, не заметив этого, а отряд слабел
      // без единого сообщения. Снять предмет — отдельное осознанное действие.
      ensureHeroGear(user);
      const wearer = wearerOfItem(user, itemId);
      if (wearer) {
        return {
          status: 400,
          body: {
            error: `Предмет надет на героя ${wearer.name || wearer.templateId || ''} — сначала снимите его`.trim(),
            code: 'EQUIP_SELL_WORN',
            heroUid: wearer.uid,
          },
        };
      }
      user.equipmentInventory = user.equipmentInventory.filter((id) => id !== itemId);
      delete user.equipmentRolls[itemId];
      delete user.forgeLevels?.[itemId];
      backpackRemoveItem(user, 'equip', itemId, 1);
      const gold = sellGoldForRecipe(recipe);
      // 2.0.21 (аудит): начисление — через resource-ledger, как все денежные
      // операции. Прямая мутация user.resources.gold обходила журнал экономики
      // и анти-чит-агрегаты: продажа экипировки была невидима для аудита.
      ac.applyResourceChange(user, { gold }, {
        actionType: 'equipment_sell',
        requestId: req.securityContext?.requestId,
        meta: { itemId, recipeId: recipe.id },
      });
      // 1.9.71: разбор отдаёт ещё и руны перековки — по редкости, начиная с
      // редких. Ненужная вещь перестаёт быть просто золотом: она становится
      // шансом исправить характеристики той, которую игрок носит.
      const runes = salvageRunes(recipe.rarity);
      if (runes > 0) {
        ensureUserMaterials(user);
        user.materials[REFORGE_MATERIAL] = (user.materials[REFORGE_MATERIAL] || 0) + runes;
      }
      const result = {
        status: 200,
        body: {
          user: publicState(user), gold, runes, itemId, recipeId: recipe.id,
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
}));

app.post('/api/hero/levelup', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { heroUid } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      applyPassiveIncome(user);

      const hero = user.heroes.find(h => h.uid === heroUid);
      if (!hero) return { status: 404, body: { error: 'hero not found' } };
      // 1.9.66: привязка потолка к уровню лорда снята, остался абсолютный предел.
      const heroCap = heroLevelCap();
      if (hero.level >= heroCap) {
        return { status: 400, body: { error: `Максимальный уровень героя — ${heroCap}`, code: 'HERO_LEVEL_CAP' } };
      }

      const trainingDiscount = getResearchEffect(user, 'training');
      const cost = Math.round(heroLevelUpCost(hero.level) * (1 - trainingDiscount));
      const woodCost = heroLevelUpWood(cost);
      const charge = ac.chargeResources(user, { gold: cost, wood: woodCost }, {
        actionType: 'hero_levelup',
        requestId: req.securityContext?.requestId,
        meta: { heroUid },
      });
      if (!charge.ok) return { status: 400, body: { error: charge.error } };
      // Повтор requestId при вытесненном replay-кэше: списание задедуплено —
      // бесплатный +1 уровень не выдаём.
      if (charge.idempotentReplay) {
        return { status: 200, body: { user: publicState(user), idempotentReplay: true } };
      }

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
}));

app.post('/api/hero/skill/upgrade', guardAsync(async (req, res) => {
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
      // Тот же потолок 25%, что у кузницы: 60% скидки обесценивали алмазную
      // цену прокачки навыка ровно так же, как скидка кузницы — цену крафта.
      const labDiscount = buildingDiscount(labLevel);
      // 1.9.87: навыки качаются ТОЛЬКО за алмазы (решение владельца). Золотая
      // альтернатива для уровней 0–2 оставалась в бэкенде, хотя интерфейс её
      // никогда не слал. С появлением сброса прокачки (hero-reset, возврат
      // 75%) она превратилась бы в обменник: навык 0 стоит 60 000🪙 или 500💎 —
      // купил за золото, сбросил и получил алмазы. Таблица цен не тронута
      // (на неё опираются тесты economy-balance), закрыт именно путь оплаты.
      if (currency === 'gold') {
        return {
          status: 400,
          body: { error: 'Навыки улучшаются только за алмазы', code: 'SKILL_CRYSTALS_ONLY' },
        };
      }
      const payCurrency = 'crystals';
      const baseCost = skillUpgradeCost(skill.level, payCurrency);
      const cost = Math.round(baseCost * (1 - labDiscount));
      const charge = ac.chargeResources(user, { [payCurrency]: cost }, {
        actionType: 'hero_skill_upgrade',
        requestId: req.securityContext?.requestId,
        meta: { heroUid, slot, currency: payCurrency },
      });
      if (!charge.ok) return { status: 400, body: { error: charge.error, costOptions: skillUpgradeCostOptions(skill.level) } };
      // Повтор requestId при вытесненном replay-кэше: списание задедуплено —
      // бесплатный +1 уровень навыка не выдаём.
      if (charge.idempotentReplay) {
        return { status: 200, body: { user: publicState(user), idempotentReplay: true } };
      }

      skill.level = (Number(skill.level) || 0) + 1;
      // Фактически уплаченное — для честного возврата при сбросе (hero-reset):
      // возврат по ТЕКУЩЕЙ скидке лаборатории искажал цену в обе стороны
      // (бесплатный сброс после сезонного ролловера / недовозврат 56% вместо 75%).
      hero.skillCrystalsSpent = (Number(hero.skillCrystalsSpent) || 0) + cost;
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
}));

// ── Снаряжение героев ──
function normalizeEquipment(user) {
  if (!user.equipped) user.equipped = {};
  if (!Array.isArray(user.equipmentInventory)) user.equipmentInventory = [];
  if (!user.equipmentRolls || typeof user.equipmentRolls !== 'object') user.equipmentRolls = {};
  // 1.9.71: снаряжение переехало с ключа-рецепта на ключ-экземпляр (itemUid),
  // иначе второй такой же меч физически некуда положить. Миграция одноразовая
  // и идемпотентная — см. equipment-items.js.
  migrateEquipmentToUids(user);
  // Дубли uid чистим (один экземпляр — одна запись), а вот два предмета по
  // одному рецепту теперь законны и схлопываться НЕ должны.
  user.equipmentInventory = [...new Set(user.equipmentInventory)]
    .filter((itemUid) => recipeIdOf(user, itemUid));
  // Роллы без предмета в инвентаре — мусор от продаж и старых миграций.
  const ownedUids = new Set(user.equipmentInventory);
  for (const key of Object.keys(user.equipmentRolls)) {
    if (!ownedUids.has(key)) delete user.equipmentRolls[key];
  }
  if (user.backpackItems) {
    for (const key of Object.keys(user.backpackItems)) {
      if (!key.startsWith('equip:')) continue;
      const itemUid = key.slice('equip:'.length);
      if (!ownedUids.has(itemUid)) delete user.backpackItems[key];
      else user.backpackItems[key] = 1;
    }
    for (const itemUid of ownedUids) user.backpackItems[`equip:${itemUid}`] = 1;
  }
  // Миграция: старые фиксированные шмотки → mid-roll, чтобы UI/бой видели combat-статы.
  for (const itemUid of user.equipmentInventory) {
    const existingRoll = user.equipmentRolls[itemUid];
    // Роллы актуальной версии (и старые sharpen-роллы) не трогаем — свежий крафт
    // не должен попадать в legacy-миграцию с фантомной Защитой.
    if (existingRoll?.itemUid && (existingRoll.v === ROLL_VERSION || existingRoll.sharpen)) continue;
    const recipeId = recipeIdOf(user, itemUid);
    const recipe = RECIPE_BY_ID[recipeId];
    if (!recipe) continue;
    if (existingRoll?.bonus) {
      user.equipmentRolls[itemUid] = normalizeRoll(existingRoll, recipe);
    } else {
      user.equipmentRolls[itemUid] = normalizeRoll({ bonus: midpointBonus(enrichRecipe(recipe)) }, recipe);
    }
    // Ключ инвентаря — источник правды: ролл обязан знать и свой uid, и рецепт.
    user.equipmentRolls[itemUid].itemUid = itemUid;
    user.equipmentRolls[itemUid].recipeId = recipeId;
  }
  // 1.7.0: комплект лорда расформирован (предметы остаются в рюкзаке), дальше
  // экипировка персональная — hero.gear. ensure вычищает битые ссылки и дубли.
  migrateLordGearV1(user);
  ensureHeroGear(user);
}

/**
 * Выдать игроку НОВЫЙ экземпляр предмета (1.9.71).
 *
 * Один вход для всех источников — крафт, случайный крафт, награды магазина:
 * каждый предмет получает свой itemUid, поэтому два одинаковых меча спокойно
 * лежат рядом и перековываются по отдельности. Место в рюкзаке проверяется
 * ЗДЕСЬ же: раньше проверка стояла до списания, и её легко было забыть.
 */
function grantEquipmentItem(user, recipe) {
  normalizeEquipment(user);
  const roll = rollEquipmentItem(enrichRecipe(recipe));
  const itemUid = roll.itemUid || newItemUid();
  roll.itemUid = itemUid;
  roll.recipeId = recipe.id;
  const add = backpackAddItem(user, 'equip', itemUid, 1);
  if (!add.ok) return { ok: false, error: 'Рюкзак полон — освободите место' };
  user.equipmentRolls[itemUid] = roll;
  user.equipmentInventory.push(itemUid);
  return { ok: true, itemUid, roll };
}

// itemId — ключ экземпляра (itemUid). Старый recipeId тоже принимается: до
// миграции профиля и в чужих снапшотах ключ может быть прежним.
function getRolledEquipBonus(user, itemId) {
  normalizeEquipment(user);
  const recipe = RECIPE_BY_ID[recipeIdOf(user, itemId)];
  const roll = normalizeRoll(user.equipmentRolls?.[itemId], recipe);
  if (roll) {
    user.equipmentRolls[itemId] = roll;
    return roll.bonus || compactCombatBonus({});
  }
  return recipe ? midpointBonus(enrichRecipe(recipe)) : null;
}

function getRollData(user, itemId) {
  normalizeEquipment(user);
  const recipe = RECIPE_BY_ID[recipeIdOf(user, itemId)];
  const roll = normalizeRoll(user.equipmentRolls?.[itemId], recipe);
  if (roll) user.equipmentRolls[itemId] = roll;
  return roll;
}

/**
 * Боевые значения героя БЕЗ снаряжения — база для процентов экипировки (1.9.1).
 * Считаются ровно так же, как combatProfile в mapHeroForPublic, иначе игрок
 * увидит в карточке «+20% атаки» от одного числа, а в бою получит от другого.
 */
function heroCombatBase(user, hero) {
  // Проценты снаряжения считаются от НАЧАЛЬНЫХ характеристик героя (база,
  // уровень, звёзды, редкость) и ложатся каждый на свой стат — см.
  // statsForPercentBase и gearPercentBase.
  const s = statsForPercentBase(hero);
  const percentBase = gearPercentBase(hero);
  return {
    hp: heroMaxHp(hero, user?.buildings?.kazarma?.level || 1, user),
    atk: percentBase.atk,
    def: percentBase.def,
    spd: percentBase.spd,
    int: percentBase.int,
    // Крит носителя, а не ноль (2.0.11). Проценты снаряжения считаются ОТ
    // собственного стата (gearBonusForWearer), и при нулевой базе свойство
    // «крит-шанс» молча пропускалось: предмет с ним выпадал (вес 10 в роллах),
    // надевался — и не давал ровно ничего ни в карточке, ни в бою.
    crit: heroCritChancePct(hero, s),
  };
}

/** Обогащённые предметы, надетые на конкретного героя: { slot: item }. */
function getHeroGearItems(user, hero) {
  const out = {};
  // Проценты снаряжения считаются от статов носителя — база одна на весь набор.
  const wearer = hero ? heroCombatBase(user, hero) : null;
  Object.entries(hero?.gear || {}).forEach(([slot, id]) => {
    if (!id) return;
    // 1.9.71: в слоте героя лежит itemUid экземпляра — рецепт через ролл.
    const recipe = recipeOf(user, id);
    if (!recipe) return;
    const base = enrichRecipe(recipe);
    const roll = getRollData(user, id);
    const rawBonus = roll ? gearBonusForWearer(roll, wearer || {}) : base.bonus;
    // Ковка +N: множитель применяется ЗДЕСЬ, в единственном месте, где
    // собирается боевой бонус надетой вещи. Так его видит и бой, и разбор
    // мощи, и подпись в карточке — трёх расхождений быть не может.
    const forgeLevel = Math.floor(user.forgeLevels?.[id] || 0);
    // Заточка (2.0.16) поднимает ДВА показателя по типу вещи и считает их от
    // НАЧАЛЬНЫХ характеристик носителя — как и все прочие проценты в игре.
    // Прежний множитель растягивал весь бонус предмета разом, то есть множил
    // и снаряжение, и прокачку вместе с ним.
    // Значения заточки зависят от РЕДКОСТИ вещи и слота (2.0.17), а не от
    // статов носителя: сильную вещь и точить выгоднее.
    const forgeAdd = forgeBonusFromBase(
      {}, slot, forgeLevel, base.rarity || recipe.rarity, roll?.affinity || base.affinity,
    );
    const bonus = {
      ...rawBonus,
      atk: (rawBonus.atk || 0) + forgeAdd.str,
      int: (rawBonus.int || 0) + forgeAdd.int,
      def: (rawBonus.def || 0) + forgeAdd.sta,
      spd: (rawBonus.spd || 0) + forgeAdd.agi,
      hp: (rawBonus.hp || 0) + forgeAdd.hp,
    };
    out[slot] = {
      ...base,
      forgeLevel,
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

/**
 * Все надетые предметы игрока (по героям), ключи «heroUid:slot» — агрегат для
 * отображения (equipmentBonus в publicState) и рейтингового фолбэка.
 * 1.7.0: раньше возвращал комплект лорда (user.equipped), теперь экипировка
 * персональная — сумма по всем носителям.
 */
function getEquippedItems(user) {
  normalizeEquipment(user);
  const out = {};
  for (const hero of user.heroes || []) {
    Object.entries(getHeroGearItems(user, hero)).forEach(([slot, item]) => {
      out[`${hero.uid}:${slot}`] = item;
    });
  }
  return out;
}

/** Надетые предметы ТОЛЬКО указанных героев (снапшот мощи отряда). */
function getTeamGearItems(user, heroUids) {
  normalizeEquipment(user);
  const out = {};
  for (const hero of (user.heroes || []).filter((h) => heroUids.includes(h.uid))) {
    Object.entries(getHeroGearItems(user, hero)).forEach(([slot, item]) => {
      out[`${hero.uid}:${slot}`] = item;
    });
  }
  return out;
}

function applyEquipmentToTeam(team, user) {
  ensureHeroGear(user);
  // 1.7.0: экипировка персональная — предметы героя усиливают ТОЛЬКО его,
  // чужой шмот на бойца не действует (раньше комплект лорда давали всем).
  return team.map((f) => {
    const hero = (user.heroes || []).find((h) => h.uid === f.uid);
    const equipped = hero ? getHeroGearItems(user, hero) : {};
    const combatBonus = calcEquipStatBonus(equipped);
    const mods = combatBonusToFighterMods(combatBonus);
    const equipSpecials = aggregateEquipSpecials(equipped);
    const rollMeta = aggregateRollMeta(equipped);
    // 1.9.71: «урон по боссу» живёт в props ролла, а не в meta — своя выборка.
    const bossDamage = aggregateBossDamage(equipped);
    return {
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
      equipSpecials: sumEquipSpecials(
        sumEquipSpecials(sumEquipSpecials(f.equipSpecials || {}, equipSpecials), rollMeta),
        { bossDamage },
      ),
    };
  });
}

// 1.9.13 (решение владельца: «скидка кузницы слишком высокая — максимум 25%»).
// Было 4% за уровень с потолком 60%: на 16 уровне легендарка стоила меньше
// половины, и цена крафта переставала что-либо значить. Теперь ровная линейка
// от 0% на 1 уровне до BUILDING_MAX_DISCOUNT на максимальном — промежуточные
// уровни подстроены пропорционально (10 уровень ≈ 11.8%).
//
// 1.9.43: сама формула переехала в building-bonuses.js. Пока она жила здесь,
// hero-progression.js завёл собственную скидку лаборатории и разошёлся с той,
// по которой списывают алмазы.
function kuznitsaDiscount(user) {
  return buildingDiscount(user.buildings?.kuznitsa?.level || 1);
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
  // Буст альянса вынесен из общего множителя (2.0.15, решение владельца): он
  // считается от НАЧАЛЬНЫХ характеристик героя, а не от накопленных. Иначе он
  // умножал и снаряжение, и прокачку, и сам себя вместе с остальными
  // процентами — у развитого игрока прибавка выходила кратно больше заявленной.
  const mult = kazarmaBonus * arenaBonus * (1 + researchBonus + effectiveVip);
  // 1.5.8: каждый уровень замка даёт +1% защиты (эффективного HP отряда) —
  // улучшение замка стало значимым для боя. Замок 1 = +0%, замок 10 = +9%.
  const castleDefense = (Math.max(1, extra.castleLevel || 1) - 1) * 0.01;
  const defMult = 1 + (extra.defense || 0) + castleDefense;
  const accMult = 1 + (extra.precision || 0);
  const agiMult = 1 + (extra.evasion || 0);
  return team.map((f) => {
    // База для процентов альянса: начальные статы бойца, а при их отсутствии
    // (враги, старые снапшоты) — текущие, чтобы поведение не ломалось.
    const pb = f.percentBaseStats || f.stats;
    const allyStr = Math.round((pb.str || 0) * allianceBonus);
    const allyInt = Math.round((pb.int || 0) * allianceBonus);
    return {
      ...f,
      stats: {
        ...f.stats,
        str: Math.round(f.stats.str * mult) + allyStr,
        int: Math.round(f.stats.int * mult) + allyInt,
        acc: Math.round(f.stats.acc * accMult),
        agi: Math.round(f.stats.agi * agiMult),
      },
      maxHp: f.maxHp ? Math.round(f.maxHp * defMult) : f.maxHp,
    };
  });
}

// ── Синергия отряда: 2+ героя одной стихии ИЛИ одной роли в команде дают бонус +8% (за каждый тип, суммируется) ──
// Парные классовые синергии (обещаны в тултипах CLASS_SYNERGY): дополняющие
// роли в одном отряде — танк прикрывает дамагеров, маг и атакер добивают.
// +4% к str/int, складывается с однородной синергией.
// 2.1.x: пары — по СЕМЕЙСТВАМ ролей (roleFamily), как видит игрок: танк, атакер,
// маг. Раньше пары шли по внутренним стилям атакеров (лучник/конница/ассасин),
// и «танк + атакер» давал бонус с ассасином, но не с «конницей».
const SYNERGY_ROLE_PAIRS = [
  ['tank', 'mage'], ['tank', 'attacker'], ['mage', 'attacker'],
];
/**
 * Ролевая синергия отряда.
 *
 * 1.9.51: отсюда убрана СТИХИЙНАЯ ветка. С 1.9.44 стихия даёт собственный
 * бонус (applySquadElementBonus: три героя одной стихии → +12% к урону и
 * здоровью), и старое правило «двое одной стихии → +8% к силе и интеллекту»
 * стало вторым, невидимым слоем поверх него: отряд из трёх огненных получал
 * ОБА бонуса, а подпись показывала только +8%. Игрок это и заметил.
 *
 * Стихия теперь ровно одна механика. Ролевые синергии остались как были.
 */
function applySquadSynergy(team) {
  if (!team || team.length < 2) return team;
  const roleCounts = {};
  team.forEach(h => {
    const role = roleFamily(h.role || inferRole(h.stats));
    roleCounts[role] = (roleCounts[role] || 0) + 1;
  });
  const hasRoleSynergy = Object.values(roleCounts).some(c => c >= 2);
  const hasPairSynergy = SYNERGY_ROLE_PAIRS.some(([r1, r2]) => roleCounts[r1] && roleCounts[r2]);
  if (!hasRoleSynergy && !hasPairSynergy) return team;

  const mult = 1 + (hasRoleSynergy ? 0.08 : 0) + (hasPairSynergy ? 0.04 : 0);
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
// ── Витрина замка (display slots) ────────────────────────────────────────────
// 1.5.8: раньше витрина жила только во фронтовом стейте — не сохранялась и бонус в
// бою не применялся. Теперь user.displaySlots персистится, а бонус (+floor(стат/3)
// от выставленного героя по стату слота) прибавляется всему боевому отряду.
// Порядок = приоритет открытия: первые (ранние) слоты — утилитарные (acc/int),
// поздние (замок 10/13) — самые ценные (sta/str). «Что выгоднее — доступно позже».
// Защита витрины: делитель подобран так, чтобы развитый герой давал единицы
// процентов, а не десятки — иначе слот перекрывал бы весь остальной баланс.
const DISPLAY_DEF_DIVISOR = 900;
const DISPLAY_DEF_CAP_PCT = 8;
const DISPLAY_SLOT_DEFS = [
  { id: 'slot_prod', boost: 'acc' }, // замок 1
  { id: 'slot_int', boost: 'int' },  // замок 1
  { id: 'slot_agi', boost: 'agi' },  // замок 4
  { id: 'slot_sta', boost: 'sta' },  // замок 7
  // 2.0.6 (просьба игрока): слот давал ВТОРУЮ выносливость — витрина
  // дублировала стат, и набор характеристик замка был неполным. Теперь это
  // защита: процент снижения входящего урона всему боевому отряду.
  { id: 'slot_def', boost: 'def' },  // замок 10
  { id: 'slot_str', boost: 'str' },  // замок 13 (лучший — последним)
];
// Расписание открытия по уровню замка: 2 слота с 1, 3-й с 4, 4-й с 7, 5-й с 10,
// 6-й с 13.
//
// 1.9.73 (решение владельца): выставить можно СТОЛЬКО ЖЕ героев, сколько
// открыто слотов. Раньше стоял глухой предел в двоих: слоты открывались на 10 и
// 13 уровнях замка, но ставить туда было некого — открытие вехи не давало
// ничего. Теперь витрина растёт вместе с замком: 2 → 3 → 4 → 5 → 6.
/**
 * ЧИСТКА ВИТРИНЫ ЗАМКА (2.0.27).
 *
 * Жалоба игрока AuroKai: «снял героев с витрины и не могу поставить обратно —
 * список героев не открывается». На экране при этом «Placed 4/3», а виден
 * один герой.
 *
 * Причина: в user.displaySlots записи живут дольше, чем условия, при которых
 * их поставили. Полный вайп сбрасывает castleLevel до 1 (открыто 2 слота
 * вместо шести) и удаляет мификов — а витрину не трогает. Остаются записи для
 * ЗАКРЫТЫХ слотов и для героев, которых у игрока больше нет. Лимит считал их
 * все, упирался в потолок и отвечал «сначала снимите одного» — а снимать
 * нечего: в интерфейсе этих слотов не видно.
 *
 * Чистим по двум признакам: слот должен быть открыт по текущему замку, а
 * герой — реально быть в коллекции. Функция идемпотентна и дёшева; зовём её на
 * чтении профиля и перед подсчётом лимита, чтобы уже застрявшие профили
 * чинились сами, без миграции.
 *
 * @returns {boolean} что-то убрали
 */
function ensureDisplaySlots(user) {
  const slots = user?.displaySlots;
  if (!slots || typeof slots !== 'object') return false;
  const unlocked = displaySlotsUnlocked(user);
  const openIds = new Set(DISPLAY_SLOT_DEFS.slice(0, unlocked).map((s) => s.id));
  const owned = new Set((user.heroes || []).map((h) => h && h.uid).filter(Boolean));
  let changed = false;
  for (const [slotId, heroUid] of Object.entries(slots)) {
    if (!heroUid) { delete slots[slotId]; changed = true; continue; }
    if (!openIds.has(slotId) || !owned.has(heroUid)) {
      delete slots[slotId];
      changed = true;
    }
  }
  return changed;
}

function displayHeroLimit(user) {
  return displaySlotsUnlocked(user);
}

/**
 * Множитель бонуса витрины по РЕДКОСТИ выставленного героя (1.9.73, решение
 * владельца: «чем выше редкость, тем бонус выше»).
 *
 * Редкость и так поднимает статы (rarityStatBoost), но это давало лишь плавный
 * рост. Отдельный множитель делает выбор осмысленным: легендарка на витрине
 * стоит заметно больше редкого героя с похожим статом.
 */
const DISPLAY_RARITY_MULT = {
  common: 1,
  uncommon: 1.1,
  rare: 1.25,
  epic: 1.45,
  legendary: 1.7,
  mythic: 2,
};
const DISPLAY_RARITY_MULT_DEFAULT = 1;

function displayRarityMult(hero) {
  const rarity = String(hero?.rarity || '').toLowerCase();
  return DISPLAY_RARITY_MULT[rarity] || DISPLAY_RARITY_MULT_DEFAULT;
}

/**
 * Комплект витрины: все выставленные герои одной стихии — +15% ко всему бонусу.
 *
 * Это не дубль одностихийного ОТРЯДА (SAME_ELEMENT_BONUS в бою): там речь про
 * трёх бойцов, здесь — про витрину, и наборы почти никогда не совпадают.
 * Смысл в выборе: собрать сильные статы вразнобой или пожертвовать ими ради
 * комплекта.
 */
const DISPLAY_SAME_ELEMENT_BONUS = 0.15;

function displaySetMultiplier(placedHeroes) {
  const els = placedHeroes.map((h) => h?.element).filter(Boolean);
  if (els.length < 2 || els.length !== placedHeroes.length) return 1;
  return els.every((e) => e === els[0]) ? 1 + DISPLAY_SAME_ELEMENT_BONUS : 1;
}
function displaySlotsUnlocked(user) {
  const lvl = user.castleLevel || 1;
  if (lvl >= 13) return 6;
  if (lvl >= 10) return 5;
  if (lvl >= 7) return 4;
  if (lvl >= 4) return 3;
  return 2;
}
// 1.9.1 (решение владельца): «в замке при выставлении героя даётся слишком
// большой бонус». Было /3 — выставленная легендарка добавляла ВСЕМУ отряду треть
// своего стата, то есть один герой на витрине стоил больше, чем прокачка бойца.
// Стало /10: витрина остаётся заметной (2 слота × ~10%), но перестаёт решать бой.
const DISPLAY_BONUS_DIVISOR = 10;

function computeDisplayBonus(user) {
  const slots = user.displaySlots || {};
  const unlocked = displaySlotsUnlocked(user);
  const bonus = { str: 0, int: 0, sta: 0, agi: 0, acc: 0, def: 0 };
  const placed = [];
  DISPLAY_SLOT_DEFS.forEach((slot, idx) => {
    if (idx >= unlocked) return;
    const uid = slots[slot.id];
    if (!uid) return;
    const hero = (user.heroes || []).find((h) => h.uid === uid);
    if (!hero) return;
    placed.push(hero);
    const stats = statsAtLevel(hero, user);
    // Редкость множит вклад героя (1.9.73).
    if (slot.boost === 'def') {
      // Защита — процент, а не число: считаем от выносливости героя и держим
      // в разумных пределах, иначе витрина одна перекрывала бы весь урон.
      bonus.def += Math.min(
        DISPLAY_DEF_CAP_PCT,
        ((stats.sta || 0) / DISPLAY_DEF_DIVISOR) * displayRarityMult(hero),
      );
      return;
    }
    bonus[slot.boost] += Math.floor(
      ((stats[slot.boost] || 0) / DISPLAY_BONUS_DIVISOR) * displayRarityMult(hero),
    );
  });
  // Комплект считается ПОСЛЕ суммирования: он усиливает всю витрину, а не
  // отдельный слот.
  const setMult = displaySetMultiplier(placed);
  if (setMult > 1) {
    for (const k of Object.keys(bonus)) bonus[k] = Math.floor(bonus[k] * setMult);
  }
  return bonus;
}

/** Сводка витрины для экрана: считает сервер, клиент только рисует. */
function publicDisplayInfo(user) {
  const slots = user.displaySlots || {};
  const unlocked = displaySlotsUnlocked(user);
  const placed = DISPLAY_SLOT_DEFS.slice(0, unlocked)
    .map((slot) => (user.heroes || []).find((h) => h.uid === slots[slot.id]))
    .filter(Boolean);
  return {
    unlockedSlots: unlocked,
    heroLimit: displayHeroLimit(user),
    placedCount: placed.length,
    divisor: DISPLAY_BONUS_DIVISOR,
    rarityMult: DISPLAY_RARITY_MULT,
    sameElementBonus: DISPLAY_SAME_ELEMENT_BONUS,
    sameElementActive: displaySetMultiplier(placed) > 1,
    bonus: computeDisplayBonus(user),
  };
}
function applyDisplayBonus(team, user) {
  const b = computeDisplayBonus(user);
  if (!['str', 'int', 'sta', 'agi', 'acc', 'def'].some((k) => b[k] > 0)) return team;
  return team.map((f) => {
    const stats = { ...f.stats };
    for (const k of ['str', 'int', 'sta', 'agi', 'acc']) stats[k] = (stats[k] || 0) + (b[k] || 0);
    // Защита витрины складывается с прочими источниками смягчения урона;
    // общий потолок держит бой (mitigation зажат там же, где и всегда).
    const statBonuses = b.def > 0
      ? { ...(f.statBonuses || {}), defensePct: ((f.statBonuses?.defensePct) || 0) + b.def / 100 }
      : f.statBonuses;
    return { ...f, stats, statBonuses, maxHp: f.maxHp + (b.sta || 0) * 40 };
  });
}

function buildPlayerBattleTeam(user, { isPvp = false, heroUids: forcedUids = null } = {}) {
  let heroUids = forcedUids;
  if (!heroUids) {
    const teamCheck = requireServerBattleTeam(user);
    if (!teamCheck.ok) {
      return { ok: false, error: teamCheck.error, code: teamCheck.code, status: teamCheck.status };
    }
    heroUids = teamCheck.heroUids;
  }
  // 1.9.40: порядок берём У СЛОТОВ игрока (heroUids), а не у коллекции. Раньше
  // здесь стоял filter по user.heroes — расстановка терялась по дороге в бой, и
  // строй был декорацией.
  let team = orderByFormation(user.heroes, heroUids)
    .map((h) => heroToBattler(h, user.buildings.kazarma.level, user));
  if (!team.length) return { ok: false, error: 'no heroes selected', status: 400 };
  team = applyBuildingCombatBonus(team, user.buildings, isPvp, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat, {
    defense: getResearchEffect(user, 'defense'),
    precision: getResearchEffect(user, 'precision') + getAmuletEffect(user, 'seal_piercing'),
    evasion: getResearchEffect(user, 'evasion'),
    allianceBonus: allianceCombatBonusForUser(user),
    castleLevel: user.castleLevel || 1,
  });
  team = applyEquipmentToTeam(team, user);
  team = applyDisplayBonus(team, user);
  team = applyCraftedBuffsToTeam(team, user);
  team = applySquadSynergy(team);
  // Отряд из трёх одной стихии — прибавка к урону и здоровью (1.9.44).
  team = applySquadElementBonus(team);
  // Два и больше мифика мешают друг другу — черты гаснут, живучесть падает (1.9.56).
  team = applyMythicRivalry(team);
  // Строй применяем ПОСЛЕДНИМ: он перераспределяет уже посчитанные статы —
  // переднему прибавка к живучести и штраф к урону, тылу наоборот.
  team = applyFormation(team);
  return { ok: true, team, heroUids };
}

function buildBattleTeamSnapshot(user, { isPvp = false } = {}) {
  // 1.6.0: мощь ≠ доступность. Снапшот считаем напрямую по отряду, БЕЗ
  // requireServerBattleTeam: его проверка requireSquadNotMining отвечает за
  // ДОПУСК отряда в бой, а здесь нужна только сила. Иначе heroPower «флапал»,
  // пока отряд копал шахту (фолбэк на старую формулу давал другое число).
  const heroUids = resolveBattleTeamUids(user);
  if (!heroUids.length) {
    return {
      ok: false,
      status: 400,
      error: 'Сначала собери боевой отряд во вкладке «Герои»',
      code: 'BATTLE_TEAM_EMPTY',
    };
  }
  const base = orderByFormation(user.heroes, heroUids)
    .map((h) => heroToBattler(h, user.buildings.kazarma.level, user));
  if (!base.length) return { ok: false, error: 'no heroes selected', status: 400 };

  const buildingOpts = {
    defense: getResearchEffect(user, 'defense'),
    precision: getResearchEffect(user, 'precision') + getAmuletEffect(user, 'seal_piercing'),
    evasion: getResearchEffect(user, 'evasion'),
    castleLevel: user.castleLevel || 1,
  };
  const afterBuildings = applyBuildingCombatBonus(base, user.buildings, isPvp, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat, {
    ...buildingOpts,
    allianceBonus: allianceCombatBonusForUser(user),
  });
  const afterEquipment = applyEquipmentToTeam(afterBuildings, user);
  const afterDisplay = applyDisplayBonus(afterEquipment, user);
  const afterCrafted = applyCraftedBuffsToTeam(afterDisplay, user);
  // Строй входит и в мощь: иначе панель силы показывала бы одно, а в бой шло
  // другое (расхождение ловит tests/power-consistency). Заодно игрок видит,
  // что перестановка отряда меняет число — это и учит его, что строй важен.
  // Бонус одностихийного отряда входит и в мощь — иначе панель силы снова
  // разошлась бы с боем (это ловит tests/power-consistency).
  const final = applyFormation(applyMythicRivalry(applySquadElementBonus(applySquadSynergy(afterCrafted))));
  // Бонус экипировки в разборе — только предметы бойцов ЭТОГО отряда (1.7.0,
  // персональная экипировка), чтобы панель совпадала с дельтой мощи.
  const equipped = getTeamGearItems(user, heroUids);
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
      // 1.9.51: стихийная синергия — отдельная механика с 1.9.44, и её надо
      // называть отдельно. Раньше подпись показывала только ролевые +8%, хотя
      // отряд из трёх одностихийных получал ещё +12% к урону и здоровью.
      sameElement: final[0]?.sameElementSquad ? Math.round(SAME_ELEMENT_BONUS * 100) : 0,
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
      // Место в строю (formation.js) — 0 = передний. Тем же полем, что и в
      // combatReport (combat-engine.js:serializeSide), чтобы клиент рисовал
      // расстановку по одному источнику правды, а не своей эвристикой.
      formationSlot: Number.isFinite(h.formationSlot) ? h.formationSlot : null,
      power: estimateBattlerPower(h),
      // Разбор стат-мощи героя (уровень/звёзды/редкость/экспертиза) — UI-панель
      // «из чего складывается CP»; сумма частей = стат-часть power выше.
      powerParts: heroPowerParts(h, user),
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
  // nameKey — ключ i18n (chest.name.*); name — русский фолбэк.
  wood: { id: 'wood', name: 'Деревянный сундук', nameKey: 'chest.name.wood' },
  iron: { id: 'iron', name: 'Железный сундук', nameKey: 'chest.name.iron' },
  gold: { id: 'gold', name: 'Золотой сундук', nameKey: 'chest.name.gold' },
  ...Object.fromEntries(
    Object.entries(BOSS_CHEST_TYPES).map(([id, c]) => [id, { id, name: c.name, nameKey: c.nameKey || `chest.name.${id}`, icon: c.icon, isBossChest: true }]),
  ),
};

const CLASSIC_CHEST_IDS = new Set(['wood', 'iron', 'gold']);

/**
 * Что лежит в сундуке — КЛЮЧИ наград, без чисел (1.9.72).
 *
 * Экран сундуков показывает состав на карточке, и сочинять его на клиенте
 * нельзя: карт призыва в сундуках нет с 1.5.8, а алмазы у деревянного падают
 * лишь в 18% случаев. Источник один — rollChestRewards ниже; при правке таблиц
 * правится и этот список.
 */
const CHEST_LOOT_KEYS = {
  wood: ['resources', 'heroDust', 'crystalsChance'],
  iron: ['resources', 'crystals', 'heroDust'],
  gold: ['resources', 'crystals', 'heroDust'],
};

/** Боссовые сундуки дают материалы кузницы — редкость зависит от сундука. */
const BOSS_CHEST_LOOT_RARITY = {
  boss_common_chest: 'common',
  boss_rare_chest: 'rare',
  boss_epic_chest: 'epic',
};

app.get('/api/chest/config', (_req, res) => {
  res.json({
    loot: CHEST_LOOT_KEYS,
    bossLoot: BOSS_CHEST_LOOT_RARITY,
    // Откуда падает сундук — та же лестница, что в chestTypeForFloor.
    sources: { wood: 'floors', iron: 'floor5', gold: 'boss' },
  });
});

// Какой ТИП сундука может выпасть на этаже (без учёта шанса).
function chestTypeForFloor(floor, isBoss) {
  if (isBoss) return 'gold';
  if (floor % 5 === 0) return 'iron';
  return 'wood';
}

// Шанс выпадения сундука в бою подземелья. Боссы (вехи) — гарантия; обычные
// этажи — вероятностный дроп, чтобы сундук не сыпался каждый раунд.
/**
 * Сундуки подземелья (2.0.27, возврат по решению владельца: «верни сундуки
 * обычные и железные как были»).
 *
 * В 2.0.22 дроп сузили до рубежных этажей — каждого десятого. Побочный эффект
 * оказался тяжелее задумки: тип сундука зависит от этажа (chestTypeForFloor —
 * боссовый даёт золотой, каждый пятый железный, остальные деревянный), и
 * правило «только каждый десятый» совпадало ровно с боссовыми этажами.
 * Деревянные и железные сундуки перестали выпадать ВООБЩЕ — их этажи под
 * условие не попадали никогда. Игроки видели ровно это: «деревянный и
 * железный не падают».
 *
 * Возвращаем прежнюю схему: боссовый этаж при первом прохождении — гарантия,
 * любой другой первый проход 50%, повторный 22%. Ограничение фарма держит не
 * отсечка по этажам, а разница между первым проходом и повтором.
 */
function chestDropChance(isBoss, isNewFloor, floor = 0) {
  if (isBoss && isNewFloor) return 1;
  return isNewFloor ? 0.5 : 0.22;
}

// Фактический дроп за победу на этаже (с учётом шанса). null = не выпал.
function chestDropForFloor(floor, isBoss, isNewFloor) {
  if (Math.random() >= chestDropChance(isBoss, isNewFloor, floor)) return null;
  return chestTypeForFloor(floor, isBoss);
}

/**
 * СОДЕРЖИМОЕ СУНДУКА (2.0.28, постановка владельца).
 *
 * «До 100 уровня награды поднимаются, потом каждые 100 уровней фиксированные и
 * увеличиваются, но не так сильно — чтобы один золотой ящик давал максимум
 * 500к одного ресурса. А алмазы всегда одинаковые: обычный 5, железный 10,
 * золотой 30.»
 *
 * Старую формулу заменили целиком, а не подкрутили. В ней стояли ЧЕТЫРЕ
 * наложенных множителя — ECON_SCALE ×10, полоса тира ×1…1.4, деление вдвое и
 * случайный разброс, — и число в коде не имело ничего общего с числом в игре:
 * чтобы узнать выдачу, приходилось её симулировать. Теперь значение в таблице
 * это ровно то, что получит игрок.
 *
 * Форма кривой:
 *   тиры 1–99   — плавный рост от десятой доли до значения сотого тира;
 *   тир 100+    — СТУПЕНИ по сто тиров, каждая выше предыдущей на фиксированный
 *                 шаг, пока не упрётся в потолок.
 *
 * Потолок золотого сундука — 500 000 за ресурс, как и задано. Железный и
 * деревянный держат прежнюю иерархию: 30% и 10% от золотого.
 */
const CHEST_RESOURCE_AT_100 = 200000;   // золото в ЗОЛОТОМ сундуке на сотом тире
const CHEST_RESOURCE_STEP   = 60000;    // прибавка за каждую следующую сотню тиров
const CHEST_RESOURCE_CAP    = 500000;   // потолок владельца: «максимум 500к одного ресурса»

/**
 * Доли ресурсов внутри сундука. Золото всегда шло гуще прочих — оно кормит
 * прокачку героев, а железо только стройку. Уравнять их значило бы тихо
 * переписать дефицит: железа стало бы вчетверо больше, чем задумано.
 * Числа сняты с прежней формулы, чтобы соотношения не поехали.
 */
const CHEST_RES_SHARE = { gold: 1, wood: 0.35, stone: 0.32, iron: 0.26 };
/** Доли самих сундуков — тоже из прежней формулы. */
const CHEST_TIER_SHARE = { wood: 0.17, iron: 0.44, gold: 1 };

/** Алмазы за сундук — ФИКСИРОВАННЫЕ, без тира, разброса и талантов. */
const CHEST_CRYSTALS = { wood: 5, iron: 10, gold: 30 };
/** Пыль героя — тоже плоская: она не разгоняет экономику, но обесценивать её незачем. */
const CHEST_DUST = { wood: 10, iron: 30, gold: 70 };

/**
 * Опорная величина сундука на этом тире (это же и количество ЗОЛОТА в золотом
 * сундуке — самая крупная строка, по ней и считается потолок).
 */
function chestResourceAmount(chestId, tier) {
  const chestShare = CHEST_TIER_SHARE[chestId];
  if (!chestShare) return 0;
  const t = Math.max(1, Math.floor(Number(tier) || 1));
  let base;
  if (t < 100) {
    // Ранние тиры не должны быть пустыми: старт — десятая доля сотого тира,
    // дальше ровный подъём до полного значения ровно на сотом.
    const start = CHEST_RESOURCE_AT_100 * 0.1;
    base = start + (CHEST_RESOURCE_AT_100 - start) * ((t - 1) / 99);
  } else {
    // 100–199 → ступень 0, 200–299 → ступень 1, и так далее.
    const band = Math.floor(t / 100) - 1;
    base = Math.min(CHEST_RESOURCE_CAP, CHEST_RESOURCE_AT_100 + band * CHEST_RESOURCE_STEP);
  }
  return Math.round(base * chestShare);
}

function rollChestRewards(user, chestId) {
  const amount = chestResourceAmount(chestId, user.pveTier || 1);
  const rewards = { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0, heroDust: 0, summonCards: 0 };
  if (!amount) return rewards;

  // 1.4.9: из четырёх ресурсов сундук отдаёт ДВА случайных — остальные
  // остаются нулём. Так железо попадает в оборот, а сундук не сыплет всем
  // сразу. Потолок владельца («максимум 500к одного ресурса») считается
  // именно на ресурс, поэтому обе выпавшие строки получают полную величину.
  const RES_KEYS = ['gold', 'wood', 'stone', 'iron'];
  // 1.5.2: sort(() => Math.random() - 0.5) — смещённый shuffle (пары ресурсов
  // выпадали неравномерно). Выбираем два distinct индекса напрямую — каждая
  // из 6 пар равновероятна.
  const first = Math.floor(Math.random() * RES_KEYS.length);
  let second = Math.floor(Math.random() * (RES_KEYS.length - 1));
  if (second >= first) second += 1;
  for (const key of [RES_KEYS[first], RES_KEYS[second]]) {
    rewards[key] = Math.round(amount * CHEST_RES_SHARE[key]);
  }

  rewards.crystals = CHEST_CRYSTALS[chestId] || 0;
  rewards.heroDust = CHEST_DUST[chestId] || 0;
  // 1.5.8/1.6.0: сундуки НЕ выпадают картами призыва (summonCards всегда 0).
  return rewards;
}

const CHEST_OPEN_MAX = 500;

app.post('/api/chest/open', guardAsync(async (req, res) => {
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

        /**
         * Боссовые сундуки открываются ПАЧКОЙ (2.0.28, жалоба игрока «boss chest
         * u cant open all»). Клиент шлёт количество с 1.9.70, а эта ветка его
         * игнорировала и вскрывала ровно один: с двумя десятками сундуков
         * приходилось жать кнопку двадцать раз. Границы те же, что у обычных
         * сундуков, — запрос надо чем-то ограничивать, иначе клиент попросит
         * миллион и подвесит обработчик.
         */
        const bossCount = count == null ? 1 : parseBoundedInt(count, { min: 1, max: CHEST_OPEN_MAX });
        if (bossCount == null) {
          return { status: 400, body: { error: 'Некорректное количество', code: 'INVALID_AMOUNT' } };
        }
        const result = openBossChests(user, chestId, bossCount);
        if (!result.ok) return { status: 400, body: { error: result.error } };

        ensureAccountExpertise(user);
        // Рубины бросаем на КАЖДЫЙ сундук: иначе пачка из двадцати давала бы
        // один шанс на все двадцать.
        let bloodRubiesDrop = 0;
        for (let i = 0; i < result.opened; i += 1) {
          bloodRubiesDrop += rollBloodRubyDrop('boss_chest', user.expertise);
        }
        if (bloodRubiesDrop > 0) addBloodRubies(user, bloodRubiesDrop, 'boss_chest');

        ac.recordClaim(user, 'boss_chest_open', openClaimId, { requestId, chestId, count: result.opened });
        questProgress(user, 'chestsOpened', result.opened);
        ac.runAntiAbuseChecks(user, 'reward', req, { chestId, type: 'boss_chest' });
        await saveDataToDisk(user.id);

        const chestDef = CHEST_TYPES[chestId];
        return {
          status: 200,
          body: {
            chestId,
            chestName: chestDef?.name || chestId,
            // Ключ i18n (chest.name.*); chestName — русский фолбэк.
            chestNameKey: chestDef?.nameKey || `chest.name.${chestId}`,
            isBossChest: true,
            opened: result.opened,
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
      // 1.9.70 (решение владельца: «открываться должны все»). Потолок пачки был
      // 10 — при 23 сундуках игрок жал кнопку трижды. Верхняя граница оставлена,
      // но поднята до CHEST_OPEN_MAX: запрос всё равно надо чем-то ограничивать,
      // иначе клиент может попросить миллион и подвесить обработчик. Реальное
      // число всё равно режется тем, сколько сундуков есть на руках (toOpen).
      const parsedCount = count == null ? 1 : parseBoundedInt(count, { min: 1, max: CHEST_OPEN_MAX });
      if (parsedCount == null) {
        return { status: 400, body: { error: 'Некорректное количество', code: 'INVALID_AMOUNT' } };
      }
      const toOpen = Math.min(parsedCount, have);
      if (have < 1) return { status: 400, body: { error: 'Нет такого сундука в рюкзаке' } };

      const openClaimId = `chest_open_${requestId}`;
      const dup = ac.assertNotClaimed(user, 'chest_open', openClaimId);
      if (!dup.ok) return { status: 400, body: dup };

      const total = { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0, heroDust: 0, summonCards: 0 };
      const opened = [];
      for (let i = 0; i < toOpen; i++) {
        const r = rollChestRewards(user, chestId);
        opened.push(r);
        for (const k of Object.keys(total)) total[k] += r[k];
      }
      backpackRemoveItem(user, 'chest', chestId, toOpen);
      ensureAccountExpertise(user);
      /**
       * АЛМАЗЫ ИЗ СУНДУКА НЕ МАСШТАБИРУЮТСЯ (2.0.28, постановка владельца:
       * «алмазы всегда одинаковые — обычный 5, железный 10, золотой 30»).
       *
       * Раньше они шли через таланты аккаунта, а потом резались потолком 15 за
       * сундук. С фиксированными числами это дало бы бессмыслицу: золотой
       * сундук с его тридцатью алмазами упирался бы в потолок и отдавал
       * половину. Слово «всегда» означает ровно столько, сколько написано, —
       * поэтому алмазы обходят и таланты, и потолок.
       *
       * Таланты продолжают множить мягкие ресурсы и пыль: они не фиксированы.
       */
      const scaledTotal = scaleRewardsByAccountTalents({
        gold: total.gold,
        wood: total.wood,
        stone: total.stone,
        iron: total.iron,
        summonCards: total.summonCards,
        heroDust: total.heroDust,
      }, user.expertise);
      scaledTotal.crystals = total.crystals;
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
      /**
       * Материалы из обычного сундука (2.0.27, решение владельца: «в обычные
       * сундуки добавь материалы с вероятностью 20 процентов»). Бросок на
       * КАЖДЫЙ сундук пачки, иначе открытие десятком давало бы один шанс на
       * все десять. Кладём после ресурсов и до записи отметки — материалы
       * такая же часть награды, и терять их при откате нельзя.
       */
      const materialDrops = [];
      for (let i = 0; i < toOpen; i++) {
        // user пробрасываем для pity-таймера: внутри он срабатывает только на
        // gold-сундуках (wood/iron эпик не роллят и счётчик не трогают).
        const drop = rollPlainChestMaterial(chestId, Math.random, user);
        if (drop) materialDrops.push(drop);
      }
      const materialsGained = materialDrops.length
        ? applyMaterialDrops(user, mergeMaterialDrops(materialDrops))
        : [];

      ac.recordClaim(user, 'chest_open', openClaimId, { requestId, chestId, count: toOpen });
      questProgress(user, 'chestsOpened', toOpen);
      ac.runAntiAbuseChecks(user, 'reward', req, { chestId, count: toOpen });
      await saveDataToDisk(user.id);

      return { status: 200, body: { chestId, chestName: CHEST_TYPES[chestId].name, chestNameKey: CHEST_TYPES[chestId].nameKey || `chest.name.${chestId}`, opened: toOpen, rewards: scaledTotal, bloodRubiesDrop, materials: materialsGained, perChest: opened, user: publicState(user) } };
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
}));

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
  return { id: chestId, name: chestDef?.name || chestId, nameKey: chestDef?.nameKey || `chest.name.${chestId}`, bossTier };
}

registerBattleRoutes(app, {
  users,
  ac,
  publicState,
  saveDataToDisk,
  // Лениво: withIdempotentResult создаётся ниже по файлу (const), но вызывается
  // только в момент запроса — к этому времени инициализация завершена.
  withIdempotentResult: (...args) => withIdempotentResult(...args),
  // function declaration — хойстится, доступна до места определения.
  respondPersistError,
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
  heroPower,
  buildCombatReport,
  awardAllianceActivity: (user, source) => alliance.awardAllianceActivity(user, source, guilds, user?.guildId),
  spawnAllianceChest: (guild, reason, rewards) => alliance.spawnAllianceChest(guild, reason, rewards),
  allianceCombatBonusForUser: (u) => allianceCombatBonusForUser(u),
  consumeCraftBuffBattle,
  addMaterial,
  rollBeastLeatherFromBoss,
});


app.post('/api/castle/invest', guardAsync(async (req, res) => {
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
}));

// 1.4.7: GET /api/shop/status/:userId удалён вместе с золотым магазином
// (каталог пакетов и кулдауны shopPackLastAt больше не существуют).

// Dev-инструменты (в т.ч. debug-фаусеты ресурсов) доступны ТОЛЬКО на локальной
// машине. На любом Vercel-деплое (VERCEL=1 — прод/превью/бета) они закрыты,
// даже если NODE_ENV не выставлен строго в 'production'. Это защита от
// открытого принтера ресурсов /api/debug/give-resources на бете.
const IS_DEV_SERVER = process.env.NODE_ENV !== 'production'
  && process.env.DEV_TOOLS !== '0'
  && !process.env.VERCEL;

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

// Обёртка inline async-хендлеров: Express 4 не ловит throw/reject из
// async-функций — без обёртки необработанная ошибка (KV/хранилище) вешала
// запрос (или роняла процесс на unhandled rejection) вместо честного 503.
// function declaration — хойстится, доступна роутам выше по файлу.
// (Тот же приём, что guardAsync в routes/battle.js.)
function guardAsync(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (e) {
      console.error('⚠️  route error:', e?.message || e);
      if (!res.headersSent) {
        res.status(503).json({ error: 'Хранилище временно недоступно. Повторите попытку.', code: 'STORAGE_UNAVAILABLE' });
      }
    }
  };
}

// Ошибка сохранения после исчерпания retry — честный 503 клиенту.
// (function declaration — хойстится, доступна роутам, зарегистрированным выше.)
function respondPersistError(res, e) {
  if (e?.code === 'STORAGE_CONFLICT') {
    return res.status(503).json({ error: 'Конфликт сохранения. Повторите действие.', code: 'STORAGE_CONFLICT' });
  }
  console.error('⚠️  route persist:', e.message);
  return res.status(503).json({ error: 'Прогресс не удалось сохранить. Повторите действие.', code: 'PERSISTENCE_FAILED' });
}

registerCraftRoutes(app, {
  ac,
  publicState,
  saveDataToDisk,
  respondPersistError,
  withConflictRetry,
  withIdempotentResult,
  applyPassiveIncome,
  normalizeEquipment,
  enrichedCraftConfig,
});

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

// Сквозное чтение guild blob (прод, 28.08 — «действия откатываются после
// reload»): GET-роуты читают свежее с троттлом, мутации — форс-свежее до
// операции, чтобы мутировать актуальную копию и не плодить CAS-конфликты.
// Механика, dirty-гейт и стоимость (1 ver-GET + payload при смене версии) —
// в storage.refreshGuildsBlob.
async function refreshGuilds(opts) {
  if (!guildsRef) return { ok: false, mode: 'skip' };
  return storage.refreshGuildsBlob(guildsRef, {
    // Мир осад — тоже сквозное чтение: вливаем в module-state альянса,
    // если он не «грязный» (alliance.syncAllianceWorldFromRemote сам решит).
    onAllianceWorld: (w) => alliance.syncAllianceWorldFromRemote(w),
    ...opts,
  }).catch((e) => {
    console.warn('⚠️  refreshGuilds:', e.message);
    return { ok: false, mode: 'error' };
  });
}

registerGuildRoutes(app, {
  users,
  guilds,
  ac,
  heroPower,
  publicState,
  saveDataToDisk,
  respondPersistError,
  withConflictRetry,
  withIdempotentResult,
  findUser,
  saveSecondaryUser: (...args) => saveSecondaryUser(...args),
  squadPowerFor,
  applyPassiveIncome,
  requireServerBattleTeam,
  buildPlayerBattleTeam,
  simulateBattle,
  applyBattleDmg,
  grantBossChestDrop,
  refreshGuilds,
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
  findUser,
  saveSecondaryUser: (...args) => saveSecondaryUser(...args),
  BUILDINGS: ALLIANCE_BUILDINGS,
  TECH_TREE: ALLIANCE_TECH_TREE,
  refreshGuilds,
});

// 1.8.0: войны альянсов v2 — declare/attack/assist/state/leaderboard.
registerAllianceWarRoutes(app, {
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
  findUser,
  refreshGuilds,
});

// 1.8.1: ежедневный босс — state/attack (логика в daily-boss.js).
registerWorldBossRoutes(app, {
  users,
  ac,
  publicState,
  saveDataToDisk,
  respondPersistError,
  withIdempotentResult,
  requireServerBattleTeam,
  buildPlayerBattleTeam,
  simulateBattle,
  applyBattleDmg,
  consumeCraftBuffBattle,
  applyPassiveIncome,
  addMaterial,
  teamPowerSum,
  // Разбор боя и снимок мощи отряда — те же, что у арены и подземелья: экран
  // итога по боссу показывает вклад каждого героя, а не одну цифру урона.
  buildCombatReport,
  buildBattleTeamSnapshot,
  getWorldBoss: () => worldBossHolder.get(),
  refreshWorldBoss,
  persistWorldBoss,
  applyWorldBossAttack: (params) => storage.applyWorldBossAttack(params),
  adoptWorldBoss: (state) => worldBossHolder.set(state),
  findUser,
  storage,
});

registerDailyBossRoutes(app, {
  users,
  ac,
  publicState,
  saveDataToDisk,
  respondPersistError,
  withIdempotentResult,
  requireServerBattleTeam,
  buildPlayerBattleTeam,
  simulateBattle,
  applyBattleDmg,
  applyPassiveIncome,
  capRewardCrystals,
  backpackAddItem,
  CHEST_TYPES,
  findUser,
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

app.get('/api/pvp/leaderboard', guardAsync(async (req, res) => {
  const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));
  // Быстрый путь: топ из ZSET-борта pvp — без чтения профилей всех игроков.
  const fromZset = await getPvpLeaderboardZset({
    users,
    loadAllUsers: async () => {
      try { return (await storage.loadAllUsers()) || null; } catch { return null; }
    },
    heroPowerFn: heroPower,
    storage,
    limit,
  });
  if (fromZset) {
    return res.json({ leaderboard: fromZset, season: currentSeasonInfo() });
  }
  // Фолбэк: снапшот KV + свежие in-memory копии поверх.
  let pool = users;
  try {
    const all = await storage.loadAllUsers();
    if (all) pool = { ...all, ...users };
  } catch (e) {
    console.error('⚠️  loadAllUsers pvp leaderboard:', e.message);
  }
  const leaderboard = buildPvpLeaderboard(pool, heroPower, limit);
  return res.json({ leaderboard, season: currentSeasonInfo() });
}));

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
  // 1.9.71: дубль больше не проблема — пул не режется по уже имеющемуся.
  // Пылью компенсируем только пустую редкость и полный рюкзак.
  const pool = SEASON_GEAR_BY_RARITY[rarity] || [];
  if (!pool.length) {
    const fallbackDust = rarity === 'legendary' ? 250 : rarity === 'epic' ? 120 : 50;
    user.heroDust = (user.heroDust || 0) + fallbackDust;
    return { fallbackDust };
  }
  const recipe = pool[Math.floor(Math.random() * pool.length)];
  const granted = grantEquipmentItem(user, recipe);
  if (!granted.ok) {
    user.heroDust = (user.heroDust || 0) + 30; // рюкзак полон — компенсация пылью
    return { fallbackDust: 30 };
  }
  return {
    id: recipe.id, itemUid: granted.itemUid, name: recipe.name, rarity,
  };
}

/**
 * Выдаёт одну награду пропуска (ресурсы + герой + шмот + косметика).
 *
 * 1.9.30: сюда доехали типы наград из новой таблицы, которые раньше молча
 * терялись, — железо (день 20), героя и снаряжение «на выбор» (дни 1, 15, 30) и
 * сезонная рамка. Механики выбора в игре нет, поэтому heroChoice/gearChoice
 * выдаются как обычные герой и снаряжение нужной редкости; экран так их и
 * подписывает — одной редкостью, без слова «на выбор».
 */
function grantSeasonPassReward(user, reward, requestId, meta) {
  const out = { resources: {}, hero: null, gear: null, cosmetic: null };
  const resDelta = {};
  for (const k of ['gold', 'wood', 'stone', 'iron', 'crystals', 'heroDust', 'summonCards']) {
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
  const heroRarity = reward.hero || reward.heroChoice;
  if (heroRarity) {
    const tpl = pickFromRarityPool(heroRarity);
    if (tpl) {
      const added = addHeroToUser(user, tpl);
      out.hero = { templateId: tpl.id, name: tpl.name, rarity: heroRarity, isDuplicate: !!added.isDuplicate };
    }
  }
  const gearRarity = reward.gear || reward.gearChoice;
  if (gearRarity) out.gear = grantSeasonGear(user, gearRarity);
  if (reward.cosmetic) {
    if (!Array.isArray(user.ownedCosmetics)) user.ownedCosmetics = [];
    if (!user.ownedCosmetics.includes(reward.cosmetic)) user.ownedCosmetics.push(reward.cosmetic);
    out.cosmetic = reward.cosmetic;
  }
  return out;
}

app.get('/api/season-pass/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  ensureSeasonPassUser(user);
  res.json({ seasonPass: publicSeasonPass(user), user: publicState(user) });
});

app.post('/api/season-pass/buy', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
      const { tier } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      ensureSeasonPassUser(user);
      if (!['gold', 'diamond'].includes(tier)) return { status: 400, body: { error: 'Неизвестный пропуск' } };

      // 1.5.8: дневной пропуск покупается за РЕАЛЬНЫЕ деньги через магазин
      // (товары season_pass_gold $10 / season_pass_diamond $30). Покупку за алмазы
      // отключили — направляем в магазин.
      return { status: 400, body: {
        error: 'Сезонный пропуск теперь покупается в магазине за реальные деньги ($).',
        code: 'SEASON_PASS_USE_SHOP',
      } };
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
}));

// 1.5.2: одиночный claim обёрнут в withConflictRetry по образцу claim-all
// (1.4.9) — сохранение await-ится внутри op, конфликт KV не затирает выдачу.
app.post('/api/season-pass/claim', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
      // 1.9.28: строки пропуска — уровни. `day` принимаем как синоним, чтобы
      // клиент, не успевший обновиться, продолжал работать.
      const { level, day, track = 'free' } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };

      const lock = ac.assertActionAllowed(user, 'rewards');
      if (!lock.ok) return { status: 403, body: lock };
      ensureSeasonPassUser(user);

      const check = canClaimSeasonPass(user, level ?? day, track);
      if (!check.ok) return { status: check.status || 400, body: { error: check.error } };

      const info = seasonPassInfo();
      const claimId = `seasonpass_${info.seasonPassId}_${track}_${check.day}`;
      const dup = ac.assertNotClaimed(user, 'season_pass', claimId);
      if (!dup.ok) return { status: 400, body: dup };

      const requestId = req.securityContext?.requestId;
      const granted = grantSeasonPassReward(user, check.reward, requestId, { claimId, day: check.day, track });
      markSeasonPassClaimed(user, check.day, track);
      ac.recordClaim(user, 'season_pass', claimId, { requestId, day: check.day, track });
      await saveDataToDisk(user.id);

      return { status: 200, body: { level: check.level, day: check.day, track, reward: check.reward, granted, seasonPass: publicSeasonPass(user), user: publicState(user) } };
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
}));

// 1.4.9: обёрнут в withConflictRetry (сохранение await-ится внутри op) и
// дедупит каждый день через assertNotClaimed/recordClaim, как одиночный
// claim — параллельные claim+claim-all больше не выдают награду дважды.
app.post('/api/season-pass/claim-all', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
      if (!user) return { status: 404, body: { error: 'not found' } };

      const lock = ac.assertActionAllowed(user, 'rewards');
      if (!lock.ok) return { status: 403, body: lock };
      ensureSeasonPassUser(user);

      const pending = pendingSeasonPassClaims(user);
      if (!pending.length) return { status: 400, body: { error: 'Нет доступных наград' } };

      const info = seasonPassInfo();
      const requestId = req.securityContext?.requestId;
      const grantedList = [];
      for (const p of pending) {
        // Per-day дедуп, как в одиночном claim: уже зафиксированный клейм
        // (параллельный запрос или replay) пропускаем, а не падаем пакетом.
        const claimId = `seasonpass_${info.seasonPassId}_${p.track}_${p.day}`;
        const dup = ac.assertNotClaimed(user, 'season_pass', claimId);
        if (!dup.ok) continue;
        const granted = grantSeasonPassReward(user, p.reward, requestId, { claimId, day: p.day, track: p.track, bulk: true });
        markSeasonPassClaimed(user, p.day, p.track);
        ac.recordClaim(user, 'season_pass', claimId, { requestId, day: p.day, track: p.track, bulk: true });
        grantedList.push({ day: p.day, track: p.track, granted });
      }
      if (!grantedList.length) return { status: 400, body: { error: 'Награды уже получены' } };
      await saveDataToDisk(user.id);
      return { status: 200, body: { claimedCount: grantedList.length, granted: grantedList, seasonPass: publicSeasonPass(user), user: publicState(user) } };
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
}));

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

// Жалобы и личный чёрный список чата (раздел «Вестник»).
// Жалоба мутирует профиль нарушителя → §18: findUser для чтения,
// saveSecondaryUser с идемпотентным reapply для записи.
registerChatModerationRoutes(app, {
  users,
  saveDataToDisk,
  saveSecondaryUser: (...args) => saveSecondaryUser(...args),
  findUser,
  storage,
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
  if (!IS_DEV_SERVER) {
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

app.get('/api/debug/user/:userId', guardAsync(async (req, res) => {
  if (!IS_DEV_SERVER) {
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
}));

app.get('/api/debug/storage', guardAsync(async (_req, res) => {
  if (!IS_DEV_SERVER) {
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
}));

function restoreCatalogHeroes(user) {
  const { purgeInvalidHeroes, syncHeroFromTemplate } = require('./hero-migration');
  const validIds = new Set(HERO_TEMPLATES.map((t) => t.id));
  const byId = Object.fromEntries(HERO_TEMPLATES.map((t) => [t.id, t]));

  const removed = purgeInvalidHeroes(user, validIds);
  for (const hero of user.heroes || []) {
    syncHeroFromTemplate(hero, byId[hero.templateId]);
  }
  // Состав мог сжаться (purge): снимок обязан сдвинуться, иначе recovery
  // воскресит удалённых при следующей загрузке — как после fusion/дедупа.
  if (removed > 0) refreshHeroRosterSnapshot(user);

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
  if (!IS_DEV_SERVER) {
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
/**
 * 1.9.71 (решение владельца): институт закрыт до доработки.
 *
 * Закрыт только ВХОД: новые исследования не начинаются. Уже изученное
 * продолжает давать бонусы, а начатое до закрытия — доводится и забирается
 * через /api/research/claim. Открыть обратно — снять этот флаг; список тиров
 * и цены лежат нетронутыми.
 */
const RESEARCH_CLOSED = true;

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
  res.json({
    nodes,
    unlocked,
    // Экран уже показывает «Скоро» по своему флагу; поле нужно, чтобы клиент
    // любой версии понимал, почему покупка отвечает отказом.
    closed: RESEARCH_CLOSED,
    unlockCastleLevel: RESEARCH_UNLOCK_CASTLE_LVL,
    categories: RESEARCH_CATEGORIES,
  });
});

app.post('/api/research/upgrade', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
      // 1.9.71 (решение владельца): институт закрыт до доработки — экран
      // пишет «Скоро». Роут закрываем вместе с ним: иначе старый клиент или
      // прямой запрос продолжит списывать ресурсы в раздел, которого для
      // игрока нет. Уже начатое исследование не теряется — claim работает.
      //
      // Отказ стоит ВНУТРИ op, а не перед try: контракт персистентности
      // (research-territory-persistence.test.js) требует, чтобы сразу за try
      // шла обёртка retry. До списания дело всё равно не доходит.
      if (RESEARCH_CLOSED) {
        return {
          status: 410,
          body: {
            error: 'Институт дорабатываем — исследования временно недоступны',
            code: 'RESEARCH_CLOSED',
          },
        };
      }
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

      // 1.4.9: списание через resource-ledger (аудит-лог + дедуп по requestId)
      // вместо прямого декремента. Ретрай того же запроса по-прежнему
      // блокируется выше проверкой researchQueue — до леджера он не доходит.
      const charge = ac.chargeResources(user, { [resKey]: cost }, {
        actionType: 'research_upgrade',
        requestId: req.securityContext?.requestId,
        meta: { nodeId, targetTier: tier + 1 },
      });
      if (!charge.ok) {
        return { status: 400, body: { error: charge.error || notEnoughRes(resKey, cost, have), missingResource: resKey } };
      }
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
}));

app.post('/api/research/claim', guardAsync(async (req, res) => {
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
}));

// ============================================================
//  ТЕРРИТОРИЯ (шахты без алмазов + расширение + автосбор)
// ============================================================

registerTerritoryRoutes(app, {
  users,
  ac,
  publicState,
  saveDataToDisk,
  respondPersistError,
  withIdempotentResult,
  applyPassiveIncome,
  woodCapFor,
  stoneCapFor,
  territoryHelpers,
  buildPlayerBattleTeam,
  simulateBattle,
  applyBattleDmg,
  addLordXpServer,
});

// ============================================================
//  ОСКОЛКИ ГЕРОЕВ — бесплатный путь получения героя (без доната)
// ============================================================
const SHARD_HEROES = {
  0: { templateId: 'ba_dawnacolyte', need: 100 },
  1: { templateId: 'ba_briarback', need: 100 },
  2: { templateId: 'ba_duskthorn', need: 150 },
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
//  ПОКУПКА АЛМАЗОВ (только Real Shop копит VIP-прогресс)
// ============================================================
// 1.4.7: внутриигровой «золотой магазин» удалён целиком — SHOP_CATALOG
// (wood_pack … xp_boost), POST /api/shop/buy-pack и GET /api/shop/status/:userId
// убраны вместе с кулдаун-логикой shopPackLastAt. Во вкладке «Магазин»
// остаётся только Real Shop (реальные покупки за USDC/SOL).

app.post('/api/shop/buy-crystals', (req, res) => {
  res.status(403).json({
    error: 'Покупка алмазов за золото отключена. Используйте Real Shop (USDC/SOL Mainnet) в магазине.',
    code: 'CRYSTALS_GOLD_DISABLED',
  });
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
/**
 * Древо мастерства ЗАКРЫТО (2.0.21, решение владельца).
 *
 * Роут оставлен отвечающим 410, а не удалён: у игроков открыты старые экраны и
 * закэшированный фронт, и молчаливая 404 выглядела бы для них поломкой игры.
 * Явный код и текст объясняют, что произошло.
 *
 * Накопленные бонусы Древа пока продолжают действовать — их вырезание из
 * боевых формул идёт отдельным шагом, с замерами: иначе сила всех отрядов
 * просядет посреди дня без предупреждения.
 */
app.post('/api/expertise/upgrade', guardAsync(async (_req, res) => {
  res.status(410).json({
    error: 'Древо мастерства закрыто — рубины больше не тратятся здесь.',
    code: 'EXPERTISE_TREE_CLOSED',
  });
}));

// ============================================================
//  ЭКСПЕРТИЗА ГЕРОЯ — усиление статов за ресурсы
// ============================================================
app.get('/api/hero/expertise/config', (_req, res) => {
  res.json(publicExpertiseConfig());
});

// 1.9.18: экспертиза героя слита с общим списком характеристик (hero-stats.js).
// Роуты allocate/reset удалены — очки перенесены миграцией mergeHeroExpertise,
// новых очков не выдаётся, и второй лестницы прокачки больше нет.
// Клиент качает всё через /api/hero/stats/upgrade.

app.post('/api/hero/stats/upgrade', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { heroUid, stat } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };
      if (!STAT_KEYS.includes(stat)) return { status: 400, body: { error: 'unknown stat' } };

      const hero = user.heroes.find(h => h.uid === heroUid);
      if (!hero) return { status: 404, body: { error: 'hero not found' } };

      const levels = ensureHeroStatLevels(hero);
      const current = levels[stat];
      if (current >= MAX_STAT_LEVEL) {
        return { status: 400, body: { error: `Максимальный уровень характеристики — ${MAX_STAT_LEVEL}`, code: 'STAT_MAXED' } };
      }

      applyPassiveIncome(user);
      const cost = upgradeCostFor(stat, current);
      const miss = findMissingResource(user, cost);
      if (miss) {
        if (miss.invalid) {
          return { status: 400, body: { error: `unknown resource: ${miss.key}` } };
        }
        const missing = {};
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

      // chargeResources (а не payCost): requestId-дедуп списания + audit-лог,
      // как в соседних тратах героя (экспертиза, навыки).
      const charge = ac.chargeResources(user, cost, {
        actionType: 'hero_stat_upgrade',
        requestId: req.securityContext?.requestId,
        meta: { heroUid, stat },
      });
      if (!charge.ok) return { status: 400, body: { error: charge.error } };
      // Повтор requestId при вытесненном replay-кэше: списание задедуплено —
      // бесплатный +1 уровень характеристики не выдаём.
      if (charge.idempotentReplay) {
        return { status: 200, body: { user: publicState(user), idempotentReplay: true } };
      }
      hero.statLevels[stat] = current + 1;
      questProgress(user, 'heroLevelUps');
      const result = {
        status: 200,
        body: {
          user: publicState(user),
          stat,
          newLevel: current + 1,
          costPaid: cost,
          next: publicStatLevels(hero)[stat],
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
}));

// ============================================================
//  ЗВЁЗДЫ ГЕРОЯ ЗА ПЫЛЬ — вручную, вместо автослияния дублей
// ============================================================
app.post('/api/hero/star-up', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { heroUid } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };

      const hero = user.heroes.find(h => h.uid === heroUid);
      if (!hero) return { status: 404, body: { error: 'hero not found' } };
      if (hero.stars >= hero.maxStars) return { status: 400, body: { error: 'max stars' } };
      // 2026-09-13: звезда любой редкости — карты этого героя + пыль
      // (economy.js starUpCards / starUpCost). Прежде эпик+ поднимались только
      // слиянием карт и героев.
      const needCards = starUpCards(hero);
      const haveCards = backpackCount(user, 'card', hero.templateId);
      if (haveCards < needCards) {
        return { status: 400, body: { error: `Нужно ${needCards} карт «${hero.name}» (есть ${haveCards})`, code: 'NEED_CARDS', need: needCards, have: haveCards } };
      }
      // + столько же карт ДРУГИХ героев той же редкости — какие, выбирает игрок
      // (как у прежнего слияния). Всё проверяем до списания.
      const other = checkStarUpOtherCards(user, hero, req.body.otherCards, {
        need: starUpOtherCards(hero),
        rarity: hero.rarity || RARITY_BY_TEMPLATE[hero.templateId] || null,
        rarityOf: (tpl) => RARITY_BY_TEMPLATE[tpl],
      });
      if (!other.ok) {
        return { status: 400, body: { error: other.error, code: other.code, need: other.need, have: other.have } };
      }
      const cost = starUpCost(hero);
      const ownedDust = Number(user.heroDust || 0);
      if (ownedDust < cost) {
        return { status: 400, body: { error: `Нужно ${cost} пыли героев (есть ${ownedDust})`, code: 'NEED_DUST', need: cost, have: ownedDust } };
      }
      const charge = ac.chargeResources(user, { heroDust: cost }, {
        actionType: 'hero_star_up',
        requestId: req.securityContext?.requestId,
        meta: { heroUid, stars: hero.stars + 1, dust: cost, cards: needCards, otherCards: other.cards },
      });
      if (!charge.ok) return { status: 400, body: { error: 'Недостаточно пыли героев', code: 'NEED_DUST' } };
      // Повтор requestId при вытесненном replay-кэше: пыль не списана —
      // бесплатную звезду не выдаём.
      if (charge.idempotentReplay) {
        return { status: 200, body: { user: publicState(user), idempotentReplay: true } };
      }

      backpackRemoveItem(user, 'card', hero.templateId, needCards);
      for (const [tpl, n] of Object.entries(other.cards)) backpackRemoveItem(user, 'card', tpl, n);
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
}));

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

/**
 * Рынок игроков — правила и торговые места (1.9.84).
 *
 * Здесь ТОЛЬКО золотая часть: порог доступа, что продаётся, комиссия и покупка
 * места. Расчёты в долларах и Solana идут линией shop-* (напарник) — правила
 * специально отделены, чтобы их можно было проверять без платёжного провайдера.
 */
/**
 * Состояние рынка: общее на всех, живёт своим блобом в KV.
 *
 * Читаем сквозняком на каждом обращении — витрину видят все, и инстанс со
 * своей копией показывал бы разные лоты с телефона и с ПК (та же болезнь уже
 * ловилась на мировом боссе). В файловом режиме держим в памяти процесса.
 */
let marketState = marketListings.emptyMarket();
let marketVersion = 0;

async function refreshMarket() {
  const loaded = await storage.loadMarketBlob();
  if (loaded) {
    marketState = marketListings.ensureMarketState(loaded.state || marketListings.emptyMarket());
    marketVersion = loaded.version;
  }
  return marketState;
}

/**
 * Записать рынок. При конфликте версий НЕ теряем изменение молча: перечитываем
 * и отдаём конфликт наверх — за выставление лота списаны 500K золота, и потеря
 * записи означала бы деньги в никуда.
 */
async function persistMarket() {
  const saved = await storage.saveMarketBlob(marketState, marketVersion);
  if (saved.ok) { marketVersion = saved.version; return { ok: true }; }
  if (saved.conflict) { await refreshMarket(); return { ok: false, conflict: true }; }
  return { ok: saved.reason === 'no-kv' }; // файловый режим — состояние в памяти
}

/** Истёкшие лоты снимают замок с товара — профиль продавца берём здесь. */
async function releaseExpired(now = Date.now()) {
  const expired = marketListings.expireListings(marketState, now);
  const touched = [];
  for (const lot of expired) {
    const seller = users[lot.sellerId] || await findUser(lot.sellerId).catch(() => null);
    if (!seller) continue;
    users[seller.id] = seller;
    market.unlockListing(seller, lot.itemId);
    touched.push(seller.id);
  }
  if (touched.length) await saveDataToDisk(...touched);
  return expired.length;
}

app.get('/api/market/listings', guardAsync(async (req, res) => {
  await refreshMarket();
  if (await releaseExpired()) await persistMarket();
  const category = ['heroes', 'equipment'].includes(req.query.category) ? req.query.category : null;
  return res.json({
    listings: marketListings.browse(marketState, { category }),
    updatedAt: marketState.updatedAt,
  });
}));

app.get('/api/market/my/:userId', guardAsync(async (req, res) => {
  const user = await findUser(req.params.userId);
  if (!user) return res.status(404).json({ error: 'not found' });
  await refreshMarket();
  return res.json({
    listings: marketListings.myListings(marketState, user.id),
    market: market.publicMarketConfig(user),
  });
}));

app.post('/api/market/listing/create', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(
      req.body?.userId,
      req.securityContext?.requestId,
      async (user, markResult) => {
        if (!user) return { status: 404, body: { error: 'not found' } };
        await refreshMarket();
        const category = String(req.body?.category || '');
        const itemId = String(req.body?.itemId || '');
        // Товар берём ИЗ ПРОФИЛЯ, а не из тела запроса: иначе покупателю можно
        // подсунуть мифика, которого у продавца нет.
        let subject = null;
        if (category === 'heroes') {
          const owned = (user.heroes || []).find((h) => h && h.uid === itemId) || null;
          // Витрине нужны боевые характеристики и навыки — берём их у ТОЙ ЖЕ
          // функции, что рисует карточку героя. Считать их в market-listings
          // значило бы завести вторую формулу силы, которая разъедется.
          subject = owned ? mapHeroForPublic(owned, user, { lite: true }) : null;
        } else if (category === 'equipment') {
          const recipe = recipeOf(user, itemId);
          if (recipe && (user.equipmentInventory || []).includes(itemId)) {
            subject = { ...enrichRecipe(recipe), forgeLevel: Math.floor(user.forgeLevels?.[itemId] || 0) };
          }
        }
        if (!subject) return { status: 400, body: { error: 'Товар не найден в профиле', code: 'MARKET_NOT_OWNED' } };

        const created = marketListings.createListing(marketState, user, {
          category,
          itemId,
          price: req.body?.price,
          subject,
          chargeGold: (amount) => ac.chargeResources(user, { gold: amount }, {
            actionType: 'market_listing_fee',
            requestId: req.securityContext?.requestId,
            meta: { category, itemId },
          }),
        });
        if (!created.ok) return { status: 400, body: { error: created.error, code: created.code } };

        const written = await persistMarket();
        if (!written.ok) {
          return { status: 503, body: { error: 'Рынок занят, повторите', code: 'MARKET_BUSY' } };
        }
        const result = {
          status: 200,
          body: { lot: created.lot, market: market.publicMarketConfig(user), user: publicState(user) },
        };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      },
    );
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
}));

/**
 * Купить лот.
 *
 * Деньги покупателя продавцу переводит линия shop-* — здесь только проверки и
 * закрытие лота. Пока торговля закрыта до сезона, роут честно отказывает: без
 * него кнопка «Купить» была бы кнопкой в никуда.
 */
app.post('/api/market/listing/buy', guardAsync(async (req, res) => {
  try {
    const buyer = await findUser(req.body?.userId);
    if (!buyer) return res.status(404).json({ error: 'not found' });
    const access = market.canUseMarket(buyer);
    if (!access.ok) return res.status(403).json({ error: access.error, code: access.code });

    await refreshMarket();
    const lotId = String(req.body?.lotId || '');
    const lot = marketListings.browse(marketState, { limit: 200 }).find((l) => l.id === lotId);
    if (!lot) return res.status(404).json({ error: 'Лот не найден', code: 'MARKET_LOT_NOT_FOUND' });
    if (lot.sellerId === buyer.id) {
      return res.status(400).json({ error: 'Свой лот купить нельзя', code: 'MARKET_OWN_LOT' });
    }
    // Сюда встраивается расчёт shop-*: списание с покупателя и зачисление
    // продавцу. До него закрывать лот нельзя — иначе товар уйдёт бесплатно.
    return res.status(501).json({
      error: 'Расчёты подключаются отдельно',
      code: 'MARKET_SETTLEMENT_NOT_WIRED',
      payout: lot.payout,
    });
  } catch (e) {
    return respondPersistError(res, e);
  }
}));

app.post('/api/market/listing/cancel', guardAsync(async (req, res) => {
  try {
    const user = await findUser(req.body?.userId);
    if (!user) return res.status(404).json({ error: 'not found' });
    await refreshMarket();
    const cancelled = marketListings.cancelListing(marketState, user, String(req.body?.lotId || ''));
    if (!cancelled.ok) return res.status(400).json({ error: cancelled.error, code: cancelled.code });
    const written = await persistMarket();
    if (!written.ok) return res.status(503).json({ error: 'Рынок занят, повторите', code: 'MARKET_BUSY' });
    await saveDataToDisk(user.id);
    return res.json({ lot: cancelled.lot, feeRefunded: false, user: publicState(user) });
  } catch (e) {
    return respondPersistError(res, e);
  }
}));

app.get('/api/market/config/:userId', guardAsync(async (req, res) => {
  const user = await findUser(req.params.userId);
  if (!user) return res.status(404).json({ error: 'not found' });
  return res.json(market.publicMarketConfig(user));
}));

app.post('/api/market/slot/buy', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(
      req.body?.userId,
      req.securityContext?.requestId,
      async (user, markResult) => {
        if (!user) return { status: 404, body: { error: 'not found' } };
        // Проверки доступа и лимита — ДО списания (порядок market.buySlot:
        // любой отказ бесплатен). Списание вынесено из колбэка chargeGold
        // наружу, чтобы поймать charge.idempotentReplay: повтор requestId
        // при вытесненном replay-кэше не должен выдавать второе место
        // бесплатно.
        const access = market.canUseMarket(user);
        if (!access.ok) return { status: 400, body: { error: access.error, code: access.code } };
        if (market.activeSlots(user) + market.FREE_SLOTS >= market.MAX_SLOTS) {
          return { status: 400, body: { error: `Больше ${market.MAX_SLOTS} мест держать нельзя`, code: 'MARKET_SLOTS_MAX' } };
        }
        // Золото списывается тем же путём, что и остальные траты, — через
        // анти-чит: у модуля правил своей кассы нет и быть не должно.
        const charge = ac.chargeResources(user, { gold: market.SLOT_PRICE_GOLD }, {
          actionType: 'market_slot_buy',
          requestId: req.securityContext?.requestId,
        });
        if (!charge.ok) return { status: 400, body: { error: charge.error, code: 'MARKET_NO_GOLD' } };
        if (charge.idempotentReplay) {
          return {
            status: 200,
            body: {
              granted: 0,
              market: market.publicMarketConfig(user),
              user: publicState(user),
              idempotentReplay: true,
            },
          };
        }
        const bought = market.buySlot(user, {});
        if (!bought.ok) {
          return { status: 400, body: { error: bought.error, code: bought.code } };
        }
        const result = {
          status: 200,
          body: {
            expiresAt: bought.expiresAt,
            market: market.publicMarketConfig(user),
            user: publicState(user),
          },
        };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      },
    );
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
}));

/**
 * Сброс прокачки героя (1.9.87): уровни, навыки, улучшения характеристик.
 *
 * Нужен рынку: продать можно только чистого героя, а без отката прокачанный
 * становился бы непродаваемым навсегда. Возврат — 75%, четверть остаётся
 * платой за передумал.
 *
 * Заблокированного лотом героя сбрасывать нельзя: покупатель смотрит на снимок,
 * снятый при выставлении, и получил бы не то, за что платил.
 */
app.post('/api/hero/reset/:what', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(
      req.body?.userId,
      req.securityContext?.requestId,
      async (user, markResult) => {
        if (!user) return { status: 404, body: { error: 'not found' } };
        const what = String(req.params.what || '');
        const hero = (user.heroes || []).find((h) => h && h.uid === req.body?.heroUid);
        if (!hero) return { status: 404, body: { error: 'Герой не найден', code: 'HERO_NOT_FOUND' } };
        if (market.isLockedByMarket(user, hero.uid)) {
          return {
            status: 400,
            body: { error: 'Герой выставлен на рынке — снимите лот', code: 'MARKET_ALREADY_LISTED' },
          };
        }
        const apply = {
          level: heroReset.resetLevel,
          skills: heroReset.resetSkills,
          stats: heroReset.resetStatLevels,
        }[what];
        if (!apply) return { status: 400, body: { error: 'Неизвестный сброс', code: 'RESET_UNKNOWN' } };

        // user нужен возврату: уровни и навыки списывались со скидками
        // (обучение, лаборатория), и вернуть надо ровно уплаченное.
        const refund = apply(hero, user);
        const delta = {};
        for (const [res, amount] of Object.entries(refund)) {
          if (amount > 0) delta[res] = amount;
        }
        if (Object.keys(delta).length) {
          ac.applyResourceChange(user, delta, {
            actionType: `hero_reset_${what}`,
            requestId: req.securityContext?.requestId,
            meta: { heroUid: hero.uid },
          });
        }
        const result = {
          status: 200,
          body: { refund, reset: heroReset.resetSummary(hero, user), user: publicState(user) },
        };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      },
    );
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
}));

/**
 * Акция: БЕСПЛАТНЫЙ сброс навыков и экспертизы героя (free-skill-reset.js).
 *
 * От платного /api/hero/reset/:what отличается: возврат ПОЛНЫЙ (rate 1.0),
 * сбрасывает обе лестницы разом, лимит — 3 попытки НА ИГРОКА, окно 7 дней
 * (remote-config promo.freeSkillReset*). Возврат идёт тем же applyResourceChange,
 * что у hero_reset_* — в дневной кап наградных алмазов НЕ засчитывается
 * (кап режет только capRewardCrystals на арене — проверено при постановке).
 */
app.post('/api/hero/free-reset', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(
      req.body?.userId,
      req.securityContext?.requestId,
      async (user, markResult) => {
        if (!user) return { status: 404, body: { error: 'not found' } };
        const hero = (user.heroes || []).find((h) => h && h.uid === req.body?.heroUid);
        if (!hero) return { status: 404, body: { error: 'Герой не найден', code: 'HERO_NOT_FOUND' } };
        if (market.isLockedByMarket(user, hero.uid)) {
          return {
            status: 400,
            body: { error: 'Герой выставлен на рынке — снимите лот', code: 'MARKET_ALREADY_LISTED' },
          };
        }

        const applied = freeSkillReset.apply(user, hero);
        if (!applied.ok) return { status: applied.status, body: applied.body };
        if (applied.refund.crystals > 0) {
          ac.applyResourceChange(user, { crystals: applied.refund.crystals }, {
            actionType: 'promo_free_skill_reset',
            requestId: req.securityContext?.requestId,
            meta: { heroUid: hero.uid },
          });
        }
        const result = {
          status: 200,
          body: {
            refund: applied.refund,
            promo: freeSkillReset.promoPublicState(user),
            reset: heroReset.resetSummary(hero, user),
            user: publicState(user),
          },
        };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      },
    );
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
}));

/**
 * Обменник (1.9.89): курс, дневные лимиты и рецепты карт призыва.
 *
 * Всё считает сервер и отдаёт готовым — экран печатает присланное.
 */
app.get('/api/exchange/config', guardAsync(async (req, res) => {
  const user = req.gameUser || users[req.params.userId] || users[req.query.userId];
  if (!user) return res.status(404).json({ error: 'not found', code: 'USER_NOT_FOUND' });
  applyPassiveIncome(user);
  res.json(exchange.publicExchangeConfig(user));
}));

/** Обмен ресурса на ресурс по курсу 2:1 в пределах суточного лимита. */
app.post('/api/exchange/swap', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(
      req.body?.userId,
      req.securityContext?.requestId,
      async (user, markResult) => {
        if (!user) return { status: 404, body: { error: 'not found' } };
        applyPassiveIncome(user);
        const plan = exchange.planResourceSwap(user, {
          from: String(req.body?.from || ''),
          to: String(req.body?.to || ''),
          amount: req.body?.amount,
        });
        if (!plan.ok) return { status: 400, body: { error: plan.error, code: plan.code } };

        // Списание и начисление одним движением: между ними не должно быть
        // ни одной ветки, иначе отказ на полпути съест ресурс без возврата.
        const charge = ac.chargeResources(user, { [plan.from]: plan.give }, {
          actionType: 'exchange_swap',
          requestId: req.securityContext?.requestId,
          meta: { from: plan.from, to: plan.to },
        });
        if (!charge.ok) return { status: 400, body: { error: charge.error, code: 'EXCHANGE_NOT_ENOUGH' } };
        // Повтор requestId при вытесненном replay-кэше: отданное задедуплено —
        // полученное второй раз не начисляем и лимит не двигаем.
        if (charge.idempotentReplay) {
          return {
            status: 200,
            body: {
              ok: true,
              gave: {},
              got: {},
              exchange: exchange.publicExchangeConfig(user),
              user: publicState(user),
              idempotentReplay: true,
            },
          };
        }
        ac.applyResourceChange(user, { [plan.to]: plan.get }, {
          actionType: 'exchange_swap',
          requestId: req.securityContext?.requestId,
          meta: { from: plan.from, to: plan.to },
        });
        exchange.commitResourceSwap(user, plan.give);

        const result = {
          status: 200,
          body: {
            ok: true,
            gave: { [plan.from]: plan.give },
            got: { [plan.to]: plan.get },
            exchange: exchange.publicExchangeConfig(user),
            user: publicState(user),
          },
        };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      },
    );
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
}));

/** Собрать карту призыва из ресурсов. Суточный потолок — DAILY_CARD_LIMIT. */
app.post('/api/exchange/card', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(
      req.body?.userId,
      req.securityContext?.requestId,
      async (user, markResult) => {
        if (!user) return { status: 404, body: { error: 'not found' } };
        applyPassiveIncome(user);
        const plan = exchange.planCardCraft(user, { recipeId: req.body?.recipeId });
        if (!plan.ok) return { status: 400, body: { error: plan.error, code: plan.code } };

        const charge = ac.chargeResources(user, plan.cost, {
          actionType: 'exchange_card',
          requestId: req.securityContext?.requestId,
          meta: { recipeId: plan.recipe.id },
        });
        if (!charge.ok) return { status: 400, body: { error: charge.error, code: 'EXCHANGE_NOT_ENOUGH' } };
        // Повтор requestId при вытесненном replay-кэше: списание задедуплено —
        // карту/рубины второй раз не выдаём и лимит не двигаем.
        if (charge.idempotentReplay) {
          return {
            status: 200,
            body: {
              ok: true,
              gain: {},
              spent: {},
              exchange: exchange.publicExchangeConfig(user),
              user: publicState(user),
              idempotentReplay: true,
            },
          };
        }

        // Рубины живут отдельным полем со своим дневным потолком, остальное —
        // обычные ресурсы профиля. Потолок проверен до списания (planCardCraft).
        const { bloodRubies: rubies, ...plainGain } = plan.gain;
        if (Object.keys(plainGain).length) {
          ac.applyResourceChange(user, plainGain, {
            actionType: 'exchange_card',
            requestId: req.securityContext?.requestId,
            meta: { recipeId: plan.recipe.id },
          });
        }
        if (rubies > 0) addBloodRubies(user, rubies, 'exchange');
        exchange.commitCardCraft(user, plan.recipe.id);

        const result = {
          status: 200,
          body: {
            ok: true,
            gain: plan.gain,
            spent: plan.cost,
            exchange: exchange.publicExchangeConfig(user),
            user: publicState(user),
          },
        };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      },
    );
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
}));

app.post('/api/backpack/expand', guardAsync(async (req, res) => {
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
      // Повтор requestId при вытесненном replay-кэше: алмазы не списаны —
      // +10 слотов повторно не выдаём.
      if (charge.idempotentReplay) {
        return { status: 200, body: { cost, user: publicState(user), idempotentReplay: true } };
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
}));

// Слияние: тратим (currentStars+1) карт этого героя из рюкзака, звезда +1.
// До 5 звёзд (золото) можно всем, дальше (синие, до 10) — только maxStars>5 (эпик/легендарный).
/**
 * Слияние на новых правилах — вынесено из роута (2.0.21).
 *
 * В теле роута этот блок разросся настолько, что сохранение уехало за пределы
 * окна, которое проверяет контракт персистентности, — верный знак, что логике
 * пора жить отдельно. Возвращает готовый ответ или null, если игрок пришёл
 * старым путём (без списка жертв).
 */
async function fuseHeroWithSacrifices(user, hero, rawSacrifice, req, markResult) {
/**
 * Новая система звёзд (2.0.21, ТЗ владельца): звезда стоит ДВУХ разных
 * вещей — карт-дубликатов И живых героев из коллекции.
 *
 *   1-я звезда — 1 карта того же героя + 1 ЛЕГЕНДАРНЫЙ герой
 *   2-я звезда — 2 карты + 2 любых героя
 *
 * Дубликаты берём картами не по прихоти, а потому что вторым экземпляром
 * герой в коллекцию не попадает вовсе: выдача кладёт его картой в рюкзак
 * (см. addHeroToUser). Проверено на живых профилях — записей-близнецов в
 * базе нет ни у кого.
 *
 * Включается наличием списка героев-жертв. Без него работает старый путь
 * по одним картам: пока экран выбора не готов, игроки не должны остаться
 * без слияния.
 *
 * ПОРЯДОК КРИТИЧЕН: всё проверяем ДО единого списания. Слияние сжигает
 * героев безвозвратно, и отказ на середине оставил бы игрока без жертв и
 * без звезды.
 */
if (!Array.isArray(rawSacrifice)) return null;
  const heroRarity = hero.rarity || RARITY_BY_TEMPLATE[hero.templateId] || null;
  const req2 = fusionRequirements(hero.stars, heroRarity);
  const cards = backpackCount(user, 'card', hero.templateId);
  if (cards < req2.sameHeroes) {
    return {
      status: 400,
      body: {
        error: `Нужно ${req2.sameHeroes} карт «${hero.name}», есть ${cards}`,
        code: 'FUSION_NEED_CARDS',
        need: req2,
        have: cards,
      },
    };
  }

  const uids = [...new Set(rawSacrifice.map(String).filter(Boolean))];
  const victims = [];
  for (const uid of uids) {
    const victim = user.heroes.find((h) => h.uid === uid);
    const check = canSacrifice(victim, user, { targetUid: hero.uid });
    if (!check.ok) {
      return {
        status: 400,
        body: {
          error: `${victim?.name || uid}: ${SACRIFICE_REASONS[check.reason] || 'нельзя отдать этого героя'}`,
          code: check.reason,
          heroUid: uid,
        },
      };
    }
    victims.push(victim);
  }
  /**
   * Карты как жертвы (2.0.21, замечание владельца: «надо указывать всех
   * легендарок, даже дубликаты, игрок может выбрать в жертвы два одинаковых»).
   *
   * Двух одинаковых героев в коллекции не бывает — второй экземпляр приходит
   * картой. Значит без карт выбор неполон: у игрока лежат три легендарные
   * карты, а окно говорит «некого отдать». Карты считаются наравне с живыми
   * героями: две карты и ноль героев так же законны, как наоборот.
   */
  const rawCards = (req.body?.sacrificeCards && typeof req.body.sacrificeCards === 'object')
    ? req.body.sacrificeCards : {};
  const cardVictims = {};
  for (const [tpl, rawCount] of Object.entries(rawCards)) {
    const count = Math.max(0, Math.floor(Number(rawCount) || 0));
    if (!count) continue;
    if (tpl === hero.templateId) {
      return { status: 400, body: { error: 'Карты этого героя уже идут в цену звезды', code: 'FUSION_SAME_CARD' } };
    }
    const rarity = RARITY_BY_TEMPLATE[tpl] || 'common';
    if (req2.otherRarity && rarity !== req2.otherRarity) {
      return { status: 400, body: { error: 'Отдать можно только карты той же редкости', code: 'FUSION_RARITY_MISMATCH' } };
    }
    const haveCards = backpackCount(user, 'card', tpl);
    if (haveCards < count) {
      return { status: 400, body: { error: `Карт всего ${haveCards}, а выбрано ${count}`, code: 'FUSION_NOT_ENOUGH_CARDS' } };
    }
    cardVictims[tpl] = count;
  }
  const cardsGiven = Object.values(cardVictims).reduce((sum, n) => sum + n, 0);

  if (victims.length + cardsGiven !== req2.otherHeroes) {
    return {
      status: 400,
      body: {
        error: `Нужно отдать ${req2.otherHeroes} — героев или карт, выбрано ${victims.length + cardsGiven}`,
        code: 'FUSION_WRONG_COUNT',
        need: req2,
      },
    };
  }
  if (req2.otherRarity) {
    const wrong = victims.find((h) => (h.rarity || RARITY_BY_TEMPLATE[h.templateId]) !== req2.otherRarity);
    if (wrong) {
      return {
        status: 400,
        body: { error: `Для первой звезды нужен легендарный герой, а «${wrong.name}» — нет`, code: 'FUSION_NEED_LEGENDARY' },
      };
    }
  }

  // Проверки пройдены — списываем одним махом.
  backpackRemoveItem(user, 'card', hero.templateId, req2.sameHeroes);
  for (const [tpl, count] of Object.entries(cardVictims)) backpackRemoveItem(user, 'card', tpl, count);
  const burned = victims.map((h) => ({ uid: h.uid, templateId: h.templateId, name: h.name }));
  const burnedUids = new Set(victims.map((h) => h.uid));
  user.heroes = user.heroes.filter((h) => !burnedUids.has(h.uid));
  // 2.0.27 чистит витрину на каждом СВЕЖЕМ чтении профиля (findUser fresh:true),
  // но тёплый serverless-инстанс может отдавать этого же игрока из памяти без
  // fresh ещё несколько запросов — до следующей свежей загрузки сожжённый uid
  // повис бы в displaySlots. Чистим сразу же, тем же ensureDisplaySlots.
  ensureDisplaySlots(user);
  hero.stars += 1;
  // Fusion — легальное сжатие ростера: без обновления снимка recovery
  // вернул бы сожжённых героев при следующей загрузке.
  refreshHeroRosterSnapshot(user);

  const fused = {
    status: 200,
    body: {
      hero: mapHeroForPublic(hero, user),
      stars: hero.stars,
      cardsUsed: req2.sameHeroes,
      cardsBurned: cardVictims,
      // Кого сожгли — и в ответе, и в логе: без этого разбирать жалобу
      // «пропал герой» будет нечем.
      burned,
      user: publicState(user),
    },
  };
  console.log('[hero-fuse]', JSON.stringify({ userId: user.id, hero: hero.uid, stars: hero.stars, cards: req2.sameHeroes, burned }));
  markResult(fused);
  await saveDataToDisk(user.id);
  return fused;
}

/**
 * Что нужно и кого можно отдать за звезду (2.0.21). Экран строится по этому
 * ответу, а не фильтрует коллекцию сам: правило «кого нельзя жечь» должно жить
 * в одном месте, иначе клиент рано или поздно предложит сжечь прокачанного.
 */
app.get('/api/hero/fusion-candidates/:userId/:heroUid', guardAsync(async (req, res) => {
  const user = req.gameUser || users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const hero = (user.heroes || []).find((h) => h.uid === req.params.heroUid);
  if (!hero) return res.status(404).json({ error: 'hero not found' });
  const need = fusionRequirements(hero.stars, hero.rarity || RARITY_BY_TEMPLATE[hero.templateId] || null);
  const { others } = fusionCandidates(user, hero, { rarityOf: (tpl) => RARITY_BY_TEMPLATE[tpl] });
  return res.json({
    heroUid: hero.uid,
    templateId: hero.templateId,
    stars: hero.stars,
    maxStars: hero.maxStars,
    need,
    // Дубликаты — карты в рюкзаке, а не записи коллекции.
    cards: { have: backpackCount(user, 'card', hero.templateId), need: need.sameHeroes },
    // Кандидаты в жертву: только те, кого игрок заведомо не растил.
    heroes: need.otherRarity
      ? others.filter((h) => h.rarity === need.otherRarity)
      : others,
    /**
     * КАРТЫ подходящей редкости — тоже жертвы (2.0.21, замечание владельца:
     * «надо указывать всех легендарок, которые есть, даже дубликаты, так как
     * игрок может выбрать в жертвы два одинаковых»).
     *
     * Двух одинаковых героев в коллекции не бывает — второй экземпляр приходит
     * картой. Значит без карт список неполон: у игрока лежат три легендарные
     * карты, а окно говорит «некого отдать». Карты самого улучшаемого героя
     * сюда не попадают — они уже учтены как дубликаты выше по цене.
     */
    cardHeroes: Object.entries(user.backpackItems || {})
      .filter(([key, count]) => key.startsWith('card:') && count > 0)
      .map(([key, count]) => {
        const tpl = key.slice('card:'.length);
        return {
          templateId: tpl,
          count,
          name: HERO_TEMPLATES.find((h) => h.id === tpl)?.name || tpl,
          rarity: RARITY_BY_TEMPLATE[tpl] || 'common',
        };
      })
      .filter((c) => c.templateId !== hero.templateId
        && (!need.otherRarity || c.rarity === need.otherRarity)),
  });
}));

app.post('/api/hero/fuse', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { heroUid } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };

      const hero = user.heroes.find(h => h.uid === heroUid);
      if (!hero) return { status: 404, body: { error: 'hero not found' } };
      if (hero.stars >= hero.maxStars) return { status: 400, body: { error: 'max stars' } };

      const fusedNew = await fuseHeroWithSacrifices(user, hero, req.body.sacrificeUids, req, markResult);
      if (fusedNew) return fusedNew;

      const need = fusionCardsNeeded(hero.stars);
      const have = backpackCount(user, 'card', hero.templateId);
      if (have < need) return { status: 400, body: { error: `Нужно ${need} карт в рюкзаке, есть ${have}` } };

      // Эпик+ слияние дополнительно стоит пыль; при нехватке — докупка за 💎.
      const dustCost = fusionDustCost(hero);
      let dustUsed = 0;
      let crystalsUsed = 0;
      if (dustCost > 0) {
        const ownedDust = Number(user.heroDust || 0);
        if (ownedDust >= dustCost) {
          dustUsed = dustCost;
        } else if (req.body.payDiamonds) {
          // Списываем всю пыль и докупаем нехватку кристаллами.
          const short = dustCost - ownedDust;
          const crystalsNeed = fusionDustTopUpCrystals(short);
          if (Number(user.resources.crystals || 0) < crystalsNeed) {
            return { status: 400, body: { error: `Нужно ${crystalsNeed}💎, чтобы докупить пыль` } };
          }
          dustUsed = ownedDust;
          crystalsUsed = crystalsNeed;
        } else {
          return { status: 400, body: { error: `Нужно ${dustCost} пыли (есть ${ownedDust})`, code: 'NEED_DUST' } };
        }
      }

      // 1.5.2: пыль/кристаллы списываем через леджер (аудит + requestId-дедуп),
      // а не прямой мутацией мимо resource-ledger.
      const cost = {};
      if (dustUsed > 0) cost.heroDust = dustUsed;
      if (crystalsUsed > 0) cost.crystals = crystalsUsed;
      if (Object.keys(cost).length > 0) {
        const charge = ac.chargeResources(user, cost, {
          actionType: 'hero_fuse',
          requestId: req.securityContext?.requestId,
          meta: { heroUid, stars: hero.stars + 1, dustUsed, crystalsUsed },
        });
        if (!charge.ok) return { status: 400, body: { error: charge.error } };
        // Повтор requestId при вытесненном replay-кэше: пыль/кристаллы не
        // списаны — звезду и сжигание карт повторно не проводим.
        if (charge.idempotentReplay) {
          return { status: 200, body: { user: publicState(user), idempotentReplay: true } };
        }
      }
      backpackRemoveItem(user, 'card', hero.templateId, need);
      hero.stars += 1;
      const result = { status: 200, body: { user: publicState(user), cardsUsed: need, dustUsed, crystalsUsed } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    });
    res.status(status).json(body);
  } catch (e) {
    respondPersistError(res, e);
  }
}));

// Разрушение дублей на пыль. 2026-09-13: для любой редкости — звёзды теперь
// стоят только пыль, и карта эпика/легенды без разбора стала бы мёртвым грузом.
// Пыль за карту — heroes-config dustPerCard (эпик 50, легенда 150, мифик 400).
app.post('/api/backpack/destroy', guardAsync(async (req, res) => {
  try {
    const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
      const { templateId, amount } = req.body;
      if (!user) return { status: 404, body: { error: 'not found' } };

      const template = HERO_TEMPLATES.find(t => t.id === templateId);
      if (!template) return { status: 400, body: { error: 'unknown hero' } };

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
}));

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
      // Числовое значение эффекта (%) для локализованного шаблона на клиенте.
      descValue: +(level * a.effectPerLevel * 100).toFixed(1),
      level,
      maxed: level >= a.maxLevel,
      nextCost: level < a.maxLevel ? amuletUpgradeCost(a, level) : null,
    };
  });
  res.json({ amulets, slotsUsed: usedAmuletSlots(user), maxSlots: AMULET_MAX_SLOTS });
});

app.post('/api/amulets/upgrade', guardAsync(async (req, res) => {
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
      // Повтор requestId при вытесненном replay-кэше: списание задедуплено —
      // бесплатный +1 уровень амулета не выдаём.
      if (charge.idempotentReplay) {
        return { status: 200, body: { user: publicState(user), idempotentReplay: true } };
      }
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
}));

// ============================================================
//  ФИНАЛЬНЫЕ MIDDLEWARE — мониторинг ошибок, 404 для неизвестных /api/*,
//  глобальный обработчик ошибок. Регистрируются последними, после всех роутов.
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
  console.error(`❌  Необработанная ошибка запроса [req ${req.id || 'n/a'}] ${req.method} ${req.originalUrl || req.url}:`, err?.stack || err?.message || err);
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
    // Рейтинг после правки баланса (2.0.14). Очки в ZSET пишутся только когда
    // игрока СОХРАНЯЮТ, то есть когда он зашёл. После смены формул мощи это
    // давало расколотую таблицу: у зашедших мощь новая, у остальных старая.
    // Здесь сверяем версию баланса (хеш файла героев и формул) и, если она
    // изменилась, пересчитываем рейтинг всем сразу — в фоне, чтобы не держать
    // старт, и best-effort: не вышло — попробуем при следующем запуске.
    syncBalanceVersion({
      storage,
      loadAllUsers: async () => (storage?.loadAllUsers ? { ...(await storage.loadAllUsers()), ...users } : users),
      heroPowerFn: heroPower,
      backfillLeaderboards,
      onDone: () => leaderboardResponseCache.clear(),
    }).then((r) => {
      if (r.changed) console.log(`🏆  Рейтинг пересчитан под новый баланс (${r.version}): игроков ${r.users}`);
      else if (r.reason) console.log(`🏆  Пересчёт рейтинга пропущен (${r.version}): ${r.reason}`);
    }).catch((e) => console.error('⚠️  syncBalanceVersion:', e.message));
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
