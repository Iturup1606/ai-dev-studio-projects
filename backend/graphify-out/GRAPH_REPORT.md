# Graph Report - backend  (2026-08-25)

## Corpus Check
- 446 files · ~513,406 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 5137 nodes · 10540 edges · 272 communities
- Extraction: 87% EXTRACTED · 13% INFERRED · 0% AMBIGUOUS · INFERRED: 1410 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Community 0
- Community 1
- Community 2
- Community 3
- Community 4
- Community 5
- Community 6
- Community 7
- Community 8
- Community 9
- Community 10
- Community 11
- Community 12
- Community 13
- Community 14
- Community 15
- Community 16
- Community 17
- Community 18
- Community 19
- Community 20
- Community 21
- Community 22
- Community 23
- Community 24
- Community 25
- Community 26
- Community 27
- Community 28
- Community 29
- Community 30
- Community 31
- Community 32
- Community 33
- Community 34
- Community 35
- Community 36
- Community 37
- Community 38
- Community 39
- Community 40
- Community 41
- Community 42
- Community 43
- Community 44
- Community 45
- Community 46
- Community 47
- Community 48
- Community 49
- Community 50
- Community 51
- Community 52
- Community 53
- Community 54
- Community 55
- Community 56
- Community 57
- Community 58
- Community 59
- Community 60
- Community 61
- Community 62
- Community 63
- Community 64
- Community 65
- Community 66
- Community 67
- Community 68
- Community 69
- Community 70
- Community 71
- Community 72
- Community 73
- Community 74
- Community 75
- Community 76
- Community 77
- Community 78
- Community 79
- Community 80
- Community 81
- Community 82
- Community 83
- Community 84
- Community 85
- Community 86
- Community 87
- Community 88
- Community 89
- Community 90
- Community 91
- Community 92
- Community 93
- Community 94
- Community 95
- Community 96
- Community 97
- Community 98
- Community 99
- Community 100
- Community 101
- Community 102
- Community 103
- Community 104
- Community 105
- Community 106
- Community 107
- Community 108
- Community 109
- Community 110
- Community 111
- Community 112
- Community 113
- Community 114
- Community 115
- Community 116
- Community 117
- Community 118
- Community 119
- Community 120
- Community 121
- Community 122
- Community 123
- Community 124
- Community 125
- Community 126
- Community 127
- Community 128
- Community 129
- Community 130
- Community 131
- Community 132
- Community 133
- Community 134
- Community 135
- Community 136
- Community 137
- Community 138
- Community 139
- Community 140
- Community 141
- Community 142
- Community 143
- Community 144
- Community 145
- Community 146
- Community 147
- Community 148
- Community 149
- Community 150
- Community 151
- Community 152
- Community 153
- Community 154
- Community 155
- Community 156
- Community 157
- Community 158
- Community 159
- Community 160
- Community 161
- Community 162
- Community 163
- Community 164
- Community 165
- Community 166
- Community 167
- Community 168
- Community 169
- Community 170
- Community 171
- Community 172
- Community 173
- Community 174
- Community 175
- Community 176
- Community 177
- Community 178
- Community 179
- Community 180
- Community 181
- Community 182
- Community 183
- Community 184
- Community 185
- Community 186
- Community 187
- Community 188
- Community 189
- Community 190
- Community 191
- Community 192
- Community 193
- Community 194
- Community 195
- Community 196
- Community 197
- Community 198
- Community 199
- Community 200
- Community 201
- Community 202
- Community 203
- Community 204
- Community 205
- Community 206
- Community 207
- Community 208
- Community 209
- Community 210
- Community 211
- Community 212
- Community 213
- Community 214
- Community 215
- Community 216
- Community 217
- Community 218
- Community 219
- Community 220
- Community 221
- Community 222
- Community 223
- Community 224
- Community 225
- Community 226
- Community 227
- Community 228
- Community 229
- Community 230
- Community 231
- Community 232
- Community 233
- Community 234
- Community 235
- Community 236
- Community 237
- Community 238
- Community 239
- Community 240
- Community 241
- Community 242
- Community 243
- Community 244
- Community 245
- Community 246
- Community 247
- Community 248
- Community 249
- Community 250
- Community 251
- Community 252
- Community 253
- Community 254
- Community 255
- Community 256
- Community 257
- Community 258
- Community 259
- Community 260
- Community 261
- Community 262
- Community 263
- Community 264
- Community 265
- Community 266
- Community 267
- Community 268
- Community 269
- Community 270
- Community 271

## God Nodes (most connected - your core abstractions)
1. `publicState()` - 76 edges
2. `getRedis()` - 64 edges
3. `registerRealShopRoutes()` - 57 edges
4. `simulateBattle()` - 54 edges
5. `currentGameSeason()` - 42 edges
6. `displayLordName()` - 42 edges
7. `registerAdminPlayerRoutes()` - 36 edges
8. `ensureSecurityProfile()` - 36 edges
9. `registerBattleRoutes()` - 36 edges
10. `registerAllianceRoutes()` - 31 edges

## Surprising Connections (you probably didn't know these)
- `makeLedgerAc()` --indirect_call--> `applyResourceChange()`  [INFERRED]
  tests/shop-stars-payment.test.js → anti-cheat/resource-ledger.js
- `fixtureUser()` --calls--> `currentGameSeason()`  [EXTRACTED]
  tests/admin-economy.test.js → game-season.js
- `verifyMainnetPayment()` --indirect_call--> `parseMemoOrderId()`  [INFERRED]
  shop-payment-service.js → shop-orders.js
- `makeApp()` --indirect_call--> `currentGameSeason()`  [INFERRED]
  tests/cards-consumers.test.js → game-season.js
- `start()` --indirect_call--> `currentGameSeason()`  [INFERRED]
  tests/mail-campaign-kv.test.js → game-season.js

## Import Cycles
- 2-file cycle: `leaderboards.js -> player-cards.js -> leaderboards.js`

## Communities (272 total, 0 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.01
Nodes (190): preregister, registerPreregisterRoutes(), adminAudit, alliance, AMULETS, { announceHeroDrops }, app, { applyForgeToBonus, forgeBonusFromBase } (+182 more)

### Community 1 - "Community 1"
Cohesion: 0.05
Nodes (89): registerAdminShopRefundRoute(), applyBattlePassCarry(), BATTLE_PASS_CARRY_MODES, COMPENSATION_DIAMONDS, getBetaConfig(), ensureRealShopUserFields(), isOrderGranted(), publicPurchaseHistory() (+81 more)

### Community 2 - "Community 2"
Cohesion: 0.05
Nodes (62): activityChestTiers(), activityDayKey(), activityWeekEndAt(), activityWeekKey(), addAllianceXp(), addChatMessage(), {
  ALLIANCE_ROLES,
  ROLE_LABELS,
  CREATE_COST_CRYSTALS,
  CREATE_FREE_LORD_LEVEL,
  MAX_OFFICERS,
  VETERAN_DAYS,
  MAX_ALLIANCE_LEVEL,
  JOIN_MODES,
  GUILD_LANGUAGES,
  BUILDINGS,
  TECH_TREE,
  FORTRESS_TEMPLATES,
  FORT_SHIELD_MS,
  THRONE_CAPITALS_REQUIRED,
  SIEGE_ATTEMPTS_MAX,
  SIEGE_ATTEMPT_REGEN_MS,
  DEFENDER_KO_MS,
  CASTLE_HP_PER_POWER,
  DEFENDER_HP_PER_POWER,
  DEFENDER_HP_FLOOR,
  DEFENSE_BONUS_PER_DEFENDER,
  DEFENSE_BONUS_CAP,
  MAX_CASTLES_PER_ALLIANCE,
  DEFENSE_CHANGE_CD_MS,
  HELP_CLICK_SEC,
  HELP_DAILY_MAX,
  ALLIANCE_CHEST_TTL_MS,
  HELP_REQUEST_TTL_MS,
  GUILD_BOSS_DAILY_MAX,
  ACTIVITY_STARS_DAILY_MAX,
  ACTIVITY_WEEK_TARGET,
  ACTIVITY_CHEST_REWARDS,
  ACTIVITY_CHEST_TIERS,
  ALLIANCE_LEVEL_BENEFITS,
  levelBenefitsFor,
  XP_PER_SOFT_RESOURCE,
  XP_PER_CRYSTAL,
  XP_FROM_UPGRADE_PCT,
  allianceXpForContribution,
  allianceXpForLevel,
  maxMembersForAlliance,
  buildingUpgradeCost,
  techUpgradeCost,
  techResourceCost,
  SHIELD_SHAPES,
  EMBLEM_SYMBOLS,
  EMBLEM_COLORS,
}, allianceCombatBonus() (+54 more)

### Community 3 - "Community 3"
Cohesion: 0.06
Nodes (67): acquireUserLock(), ALL_USERS_CHUNK_SIZE, claimPaymentRef(), countIndexedUsers(), deleteEmailIndex(), fs, getRedis(), getStartPhotoFileId() (+59 more)

### Community 4 - "Community 4"
Cohesion: 0.07
Nodes (62): crypto, distributedClaimKey(), getRedis(), releaseDistributedClaim(), reserveDistributedClaim(), safeKeyPart(), storage, getSolanaConfig() (+54 more)

### Community 5 - "Community 5"
Cohesion: 0.06
Nodes (57): CRITICAL_API_ROUTES, assertProductionEnv(), getAuthMode(), getSessionSecret(), isWeakSessionSecret(), storage, WEAK_SECRETS, checkIpRateLimit() (+49 more)

### Community 6 - "Community 6"
Cohesion: 0.06
Nodes (49): CATEGORY_ORDER, { computeFinalPriceUsd }, getPaymentType(), getRealShopProduct(), isCryptoProduct(), listPublicCatalog(), listRealShopProducts(), listStarsCatalog() (+41 more)

### Community 7 - "Community 7"
Cohesion: 0.04
Nodes (42): { getOrder, markOrderRefunded, markOrderRefundPending }, { getRealShopProduct }, { refundStarPayment }, storage, bindPaymentRef(), findOrderIdByPaymentRef(), sendMessage(), sendPhoto() (+34 more)

### Community 8 - "Community 8"
Cohesion: 0.07
Nodes (43): ensureMapDailyAttempts(), mapAttemptDayKey(), mapStageAttemptKey(), mapStageAttemptsAllowed(), mapStageAttemptsUsed(), markMapStageCompletedToday(), resolveBattleContextFromSession(), strictInteger() (+35 more)

### Community 9 - "Community 9"
Cohesion: 0.08
Nodes (44): { addMaterial }, AUDIENCE_TYPES, buildMailPreview(), claimAllMailRewards(), claimMailReward(), cleanText(), crypto, deliverMailCampaign() (+36 more)

### Community 10 - "Community 10"
Cohesion: 0.07
Nodes (50): applyMythicRivalry(), applySquadElementBonus(), squadElement(), castleInvestmentBonus(), upgradeCost(), aggregateEquipSpecials(), aggregateRollMeta(), applyFormation() (+42 more)

### Community 11 - "Community 11"
Cohesion: 0.07
Nodes (43): effectiveLordAvatarId(), applyPvpSeasonOutcome(), applySeasonTierClaim(), buildPvpLeaderboard(), claimSeasonTier(), computeRatingDelta(), computeSeasonPointsDelta(), { currentGameSeason } (+35 more)

### Community 12 - "Community 12"
Cohesion: 0.07
Nodes (41): buildEconomyAdminReport(), { buildPreviousSeasonBoards, boardRows, repin }, { buildRetentionReport }, clone(), { currentGameSeason, resetUserForGameSeason, restoreSeasonArchive }, emptyResources(), {
  grantRatingRewards, REWARDED_BOARDS, rewardForPlace, alreadyGranted, prizeDepth,
}, { loadAdminUsers, dataQuality } (+33 more)

### Community 13 - "Community 13"
Cohesion: 0.05
Nodes (38): CHEST_NAME, chestName(), describeGranted(), purchaseDestination(), RES_LABEL, {
  backpackAddItem, backpackUsedSlots, ensureBackpackItems, itemKey, BACKPACK_DEFAULT_SLOTS,
}, BUNDLE_CATEGORIES, { currentSeasonInfo, hasSeasonPremium, hasSeasonElite } (+30 more)

### Community 14 - "Community 14"
Cohesion: 0.07
Nodes (45): createGameSecurityState(), touchStreak(), setGameSeasonEpoch(), LEGACY_HERO_IDS, migrateUserHeroData(), migrateV2(), migrateV3(), migrateV4() (+37 more)

### Community 15 - "Community 15"
Cohesion: 0.08
Nodes (38): { appendResourceLogEntry }, applyResourceChange(), crypto, LEDGER_KEYS, { makeRequestId, wasClaimed, recordClaim }, { normalizeUserResources, spendResource, grantPurchasedCrystals }, { recordEconomyDelta }, reportUnknownLedgerKey() (+30 more)

### Community 16 - "Community 16"
Cohesion: 0.06
Nodes (36): BETA_START_RESOURCES, BUILDING_IDS, buildSeasonResetPreview(), clone(), collectSeasonPassLeftovers(), createSeasonArchive(), currentGameSeason(), { defaultAccountExpertise } (+28 more)

### Community 17 - "Community 17"
Cohesion: 0.07
Nodes (32): addTicket(), buildRevenue(), closeTicket(), dayKey(), { displayLordName }, emptyMethod(), listTickets(), methodOut() (+24 more)

### Community 18 - "Community 18"
Cohesion: 0.08
Nodes (33): warnRealShopConfig(), getRealShopConfig(), publicRealShopConfig(), realShopHalted(), { validateTreasuryAddress, shortenSolanaAddress }, { assertTreasuryMatchesOrder }, collectParsedInstructions(), { Connection, PublicKey } (+25 more)

### Community 19 - "Community 19"
Cohesion: 0.10
Nodes (40): baseCritMultiplier(), inferRole(), applyStatLevelsToStats(), battleExtrasFromStatLevels(), ensureHeroStatLevels(), EXPERTISE_TO_STAT, getStatBonusLabel(), getStatBonusValue() (+32 more)

### Community 20 - "Community 20"
Cohesion: 0.08
Nodes (29): WAR_WIN_CHEST, allianceMod(), battleBudget(), buildWarLeaderboard(), consumeBattle(), declareWar(), { ECON_SCALE }, ensureCycle() (+21 more)

### Community 21 - "Community 21"
Cohesion: 0.07
Nodes (32): castleInvestmentCost(), convertResourceToMaterial(), DUST_EXCHANGE_REWARD, dustExchange(), ensureEconomyExtras(), freeConstructionSlot(), MATERIAL_SELL_GOLD, {
  MATERIALS,
  MATERIAL_KEYS,
  MATERIALS_BY_RARITY,
  MATERIAL_CRAFT_RECIPES,
} (+24 more)

### Community 22 - "Community 22"
Cohesion: 0.08
Nodes (36): accuracyPierce(), applyStatusToTarget(), CC_BLOCK_SKILLS, CC_DR_STEPS, CC_DR_TYPES, CC_SKIP_TURN, ccDiminishFactor(), chooseAction() (+28 more)

### Community 23 - "Community 23"
Cohesion: 0.09
Nodes (36): buildEnemyHeroTeam(), { cfg }, { counterRoleFor }, DEFAULT_MONSTER_SKILLS, enemyCountForDifficulty(), getMonsterTypeMods(), { inferRole }, isDungeonFloor() (+28 more)

### Community 24 - "Community 24"
Cohesion: 0.11
Nodes (32): consumePveBattleSession(), consumePvpSession(), createPveBattleSession(), createPvpSession(), crypto, { ensureSecurityProfile, pruneExpiredSessions }, getPveBattleSession(), getRedis() (+24 more)

### Community 25 - "Community 25"
Cohesion: 0.14
Nodes (31): assertActionAllowed(), checkProgressVelocity(), {
  ensureSecurityProfile,
  markSuspicious,
  bumpDailyCounter,
  getDailyCounter,
}, LIMITS, { logSuspiciousEvent, extractRequestMeta }, { snapshotResources }, assertNotClaimed(), claimKey() (+23 more)

### Community 26 - "Community 26"
Cohesion: 0.13
Nodes (32): territoryIncomeComparison(), unknownResourceTypeError(), { bumpDailyCounter, getDailyCounter }, { normalizeResourceKey, unknownResourceTypeError }, { parseTerritorySlotKey }, { questProgress }, registerTerritoryRoutes(), {
  TERRITORY_TYPES,
  TERRITORY_MAX_SLOTS,
  TERRITORY_GUARD_NAMES,
  TERRITORY_GUARD_MONSTERS,
  computeManualCollectAmount,
  slotIndexFromKey,
  territoryGuardTier,
  territoryRate,
  recallPenaltyPct,
  publicTerritoryState,
} (+24 more)

### Community 27 - "Community 27"
Cohesion: 0.10
Nodes (27): displayLordName(), audienceDirectory(), withAllPlayers(), backfillPlayerCards(), buildPlayerCard(), cardHash(), { DEFAULT_LORD_AVATAR }, { displayLordName } (+19 more)

### Community 28 - "Community 28"
Cohesion: 0.07
Nodes (21): registerAdminMailRoutes(), assert, { buildPlayerCard }, { currentGameSeason }, { describe, it }, express, LB, makeApp() (+13 more)

### Community 29 - "Community 29"
Cohesion: 0.09
Nodes (30): grantMailPayload(), addMaterial(), getMaterialAmount(), { addMaterial, getMaterialAmount }, assert, { createConflictRetry }, { createRequestReplay }, { describe, it } (+22 more)

### Community 30 - "Community 30"
Cohesion: 0.10
Nodes (26): CRAFT_RECIPES, RECIPE_BY_ID, migrateEquipmentToUids(), newItemUid(), { RECIPE_BY_ID }, recipeOf(), { CRAFT_RECIPES, RECIPE_BY_ID }, emptyGear() (+18 more)

### Community 31 - "Community 31"
Cohesion: 0.13
Nodes (32): AFFINITY_LABELS, basePowerForRecipe(), COMBAT_STAT_KEYS, COMBAT_STAT_LABELS, enrichRecipeCombat(), ensureRarityPropCount(), formatPropValue(), inferAffinity() (+24 more)

### Community 32 - "Community 32"
Cohesion: 0.10
Nodes (29): accountLuckBonus(), accountResourceGainMultiplier(), accountTalentBattleExtras(), applyAccountTalentsToStats(), calculateFinalHeroStats(), defaultAccountExpertise(), ensureAccountExpertise(), formatTalentBonus() (+21 more)

### Community 33 - "Community 33"
Cohesion: 0.10
Nodes (29): addBloodRubies(), isUncappedRubySource(), { addBloodRubies }, alliance, { BOSS_BATTLE_ROUNDS }, bossAttemptsRemaining(), { buildGuildLeaderboard }, { capRewardCrystals } (+21 more)

### Community 34 - "Community 34"
Cohesion: 0.11
Nodes (30): { addBloodRubies }, { buildPreviousSeasonBoards, toPublicRow, freezeBoards, repin }, { calcProsperity }, { completedAchievementsCount }, { currentTitle }, { displayLordName }, { ensureUserMaterials }, gearForging (+22 more)

### Community 35 - "Community 35"
Cohesion: 0.13
Nodes (29): BACKPACK_GEAR_TYPES, backpackAddItem(), backpackCount(), backpackHasGearSpace(), backpackRemoveItem(), backpackUsedSlots(), ensureBackpackItems(), getBackpackGrid() (+21 more)

### Community 36 - "Community 36"
Cohesion: 0.08
Nodes (25): crypto, hashBattleLog(), SUPER_MONSTER_TEMPLATES, dungeonGoldForFloor(), { BOSS_BATTLE_ROUNDS }, dailyBoss, { dungeonGoldForFloor }, { hashBattleLog } (+17 more)

### Community 37 - "Community 37"
Cohesion: 0.14
Nodes (26): preloadUserMiddleware(), activateSquad(), assertOwnedHero(), battleTeamToSquad(), ensureActiveHero(), ensureActiveSquad(), ensureBattleTeam(), ensureSquads() (+18 more)

### Community 38 - "Community 38"
Cohesion: 0.09
Nodes (22): alliance, allianceRow(), computeSegments(), { displayLordName }, isCardShape(), { loadAdminUsers, loadAdminCards }, moneyOf(), nameOf() (+14 more)

### Community 39 - "Community 39"
Cohesion: 0.08
Nodes (20): mapStageCrystals(), battleSimOpts(), buildCombatReport(), emptySideCombatStats(), bumpModeWin(), critChanceOf(), pickTwoMapResources(), registerBattleRoutes() (+12 more)

### Community 40 - "Community 40"
Cohesion: 0.15
Nodes (28): isTestAccount(), backfillLeaderboards(), buildAphroditesLeaderboard(), buildFloorLeaderboard(), buildPowerLeaderboard(), buildWinsLeaderboard(), { DEFAULT_LORD_AVATAR }, defaultMapProgress() (+20 more)

### Community 41 - "Community 41"
Cohesion: 0.11
Nodes (27): buildGuildLeaderboard(), buildProsperityLeaderboard(), getAphroditesLeaderboard(), getFloorLeaderboard(), getPowerLeaderboard(), getProsperityLeaderboard(), getPvpLeaderboardZset(), getWinsLeaderboard() (+19 more)

### Community 42 - "Community 42"
Cohesion: 0.10
Nodes (25): { AsyncLocalStorage }, enqueueSave(), enqueueSaveFinalizer(), getRequestUserId(), persistMiddleware(), READ_ONLY_METHODS, requestStore, setRequestUserId() (+17 more)

### Community 43 - "Community 43"
Cohesion: 0.10
Nodes (20): buildOverviewStats(), { loadAdminCards, dataQuality }, registerAdminStatsRoutes(), dataQuality(), loadAdminCards(), loadAdminUsers(), { adminAuth }, assert (+12 more)

### Community 44 - "Community 44"
Cohesion: 0.07
Nodes (28): bs58, cors, express, dependencies, bs58, cors, express, @solana/spl-token (+20 more)

### Community 45 - "Community 45"
Cohesion: 0.11
Nodes (26): BOSS_CHEST_TYPES, BOSS_DROP_RATES, defaultMaterialsMap(), MATERIAL_CRAFT_RECIPES, MATERIAL_KEYS, MATERIALS_BY_RARITY, RARITY_COLORS, SEASON_PERSISTENT_MATERIALS (+18 more)

### Community 46 - "Community 46"
Cohesion: 0.08
Nodes (20): allianceXpForLevel(), snapshot(), alliance, { allianceXpForLevel, MAX_ALLIANCE_LEVEL }, { applyResourceChange }, assert, { createRequestReplay }, { ECON_SCALE } (+12 more)

### Community 47 - "Community 47"
Cohesion: 0.13
Nodes (25): registerAdminAuthRoutes(), ADMIN_SECRET, checkAdminRequest(), clearCookies(), crypto, isProd(), issueAdminSession(), KNOWN_ROLES (+17 more)

### Community 48 - "Community 48"
Cohesion: 0.13
Nodes (26): antiHealFactor(), checkDodge(), expireStatuses(), frontlineOf(), hasActiveStatus(), hasTaunt(), pickTarget(), resolveHit() (+18 more)

### Community 49 - "Community 49"
Cohesion: 0.11
Nodes (25): GAME_SEASON_EPOCH, activeReturningCampaign(), claimReturningQuest(), publicReturningCampaign(), RETURNING_QUESTS, returningQuestProgress(), startReturningCampaign(), attackSeasonFinale() (+17 more)

### Community 50 - "Community 50"
Cohesion: 0.11
Nodes (21): crypto, ensureGuestSecret(), isGuestUserId(), isValidGuestUserId(), makeGuestSecret(), verifyGuestInitAccess(), verifyGuestSecret(), applyEnvLines() (+13 more)

### Community 51 - "Community 51"
Cohesion: 0.08
Nodes (21): DEFAULT_MODS, getHeroBalanceMods(), HERO_BALANCE_MODS, assert, buildFighter(), { describe, it }, { getHeroBalanceMods }, heroesConfig (+13 more)

### Community 52 - "Community 52"
Cohesion: 0.17
Nodes (25): acceptFriendRequest(), appendDm(), areFriends(), censor(), cleanChatText(), declineFriendRequest(), dmUnreadTotal(), ensureSocial() (+17 more)

### Community 53 - "Community 53"
Cohesion: 0.09
Nodes (19): createGuildBlobStore(), load(), reconcileLiveGuilds(), save(), snapshotOf(), snapshotsEqual(), getGuildBlobStore(), loadGuildsBlob() (+11 more)

### Community 54 - "Community 54"
Cohesion: 0.09
Nodes (20): MATERIALS, canCraftStone(), missingForStone(), STONE_RECIPE_BY_ID, STONE_RECIPES, stoneRecipe(), assert, fs (+12 more)

### Community 55 - "Community 55"
Cohesion: 0.11
Nodes (26): amuletUpgradeCost(), attachGearCosts(), backpackExpandCost(), BUILDINGS_META, CASTLE_TREASURY_MILESTONES, donateTreasuryPoints(), ensureCastleTreasury(), EPIC_SIGNATURE_POOL (+18 more)

### Community 56 - "Community 56"
Cohesion: 0.12
Nodes (25): { displayLordName }, { hashBattleLog }, registerAllianceWarRoutes(), assistableWars(), buildWarState(), canDeclareNow(), guildOf(), loadUser() (+17 more)

### Community 57 - "Community 57"
Cohesion: 0.11
Nodes (20): applyReport(), buildReport(), CHANNELS, ensureModeration(), filterMuted(), lastReportAt, mutedIds(), normalizeChannel() (+12 more)

### Community 58 - "Community 58"
Cohesion: 0.10
Nodes (22): applyUtilityBuffEffects(), ccDurationTurns(), seasonHealMult(), applyGuardBuffsIfNeeded(), applySupportHeal(), logBuffAction(), SKILL_DAMAGE_LEVELS, skillDamageSteps() (+14 more)

### Community 59 - "Community 59"
Cohesion: 0.16
Nodes (23): canClaimSeasonPass(), { currentGameSeason, buildSeasonResetPreview }, emptyClaimed(), ensureSeasonPassUser(), levels, markSeasonPassClaimed(), ownsDiamond(), ownsGold() (+15 more)

### Community 60 - "Community 60"
Cohesion: 0.10
Nodes (23): dungeonEnergy, ENERGY_POOLS, pvpEnergy, towerEnergy, { battleSimOpts }, { cfg }, { consumeFarmBattle, applyFarmFactor }, crypto (+15 more)

### Community 61 - "Community 61"
Cohesion: 0.10
Nodes (19): CROWN_BY_ID, CROWNS, equipCosmetic(), FRAME_BY_ID, FRAMES, isCosmeticUnlocked(), lordLevelOf(), normalizeEquippedCosmetics() (+11 more)

### Community 62 - "Community 62"
Cohesion: 0.14
Nodes (22): capOfflineSeconds(), capReferralCrystals(), capRewardCrystals(), { cfg }, crystalDayRemaining(), economyDayKey(), ensureCrystalEconomyDay(), ensureGoldSummonDay() (+14 more)

### Community 63 - "Community 63"
Cohesion: 0.10
Nodes (20): GOLD_SUMMON_COST, GOLD_SUMMON_RATES, GOLD_TIER_RARITY, goldCardStatus(), goldOddsDisplay(), rollGoldHeroWithPity(), assert, { BLOOD_RUBY_DAILY_CAP } (+12 more)

### Community 64 - "Community 64"
Cohesion: 0.11
Nodes (19): { ACHIEVEMENTS }, assert, { describe, it }, fs, LOCALES, path, { pathToFileURL }, SERVER (+11 more)

### Community 65 - "Community 65"
Cohesion: 0.13
Nodes (23): BUILDING_IDS, speedupCost(), bestCrystalRate(), { BUILDING_IDS, MAX_BUILDING_LEVEL, upgradeCostFor }, { buildingUpgradeDuration }, COHORTS, { DAILY_QUEST_DEFS }, DUNGEON_RESOURCE_PER_WIN (+15 more)

### Community 66 - "Community 66"
Cohesion: 0.12
Nodes (22): counterRoleFor(), BOSS_DIFF, BOSS_STAT_DIFF, bossDifficultyMult(), { bossStanceImage, MONSTER_STAT_SCALE, monsterWeakness }, bossStatDifficultyMult(), buildSuperMonsterTeam(), superMonsterTemplateForFloor() (+14 more)

### Community 67 - "Community 67"
Cohesion: 0.14
Nodes (20): { attachGearCosts }, CRAFT_RECIPES_RAW, {
  enrichRecipeCombat,
  calcCombatEquipBonus,
  normalizeItemBonus,
  compactCombatBonus,
  formatCombatBonus,
  formatBonusRange,
}, equippedGearSets(), { gearColor, activeGearSets, gearSetMultipliers }, groupEquippedByOwner(), SPECIAL_LABELS, formatBonusRange() (+12 more)

### Community 68 - "Community 68"
Cohesion: 0.14
Nodes (17): attackCap(), attacksLeft(), BOSS_SKILLS, bossDossier(), grantPurchasedAttack(), publicWorldBoss(), purchasedAttacks(), rankingPreview() (+9 more)

### Community 69 - "Community 69"
Cohesion: 0.12
Nodes (22): ACTIVITY_CHEST_REWARDS, ACTIVITY_CHEST_TIERS, ALLIANCE_LEVEL_BENEFITS, ALLIANCE_ROLES, buildingCrystalCost(), buildingUpgradeCost(), { ECON_SCALE }, EMBLEM_COLORS (+14 more)

### Community 70 - "Community 70"
Cohesion: 0.12
Nodes (21): BUILDINGS, buildProsperityTable(), calcProsperity(), COST_GROWTH_BANDS, costMultiplier(), levelOf(), levelWeights(), PROSPERITY (+13 more)

### Community 71 - "Community 71"
Cohesion: 0.11
Nodes (20): buildDungeonEnemies(), { buildEnemyHeroTeam, dungeonScaling }, { buildReferencePlayerTeam }, { buildSuperMonsterTeam }, centerFeatured(), dungeonBossScale(), RANK, runDungeonWinRateSim() (+12 more)

### Community 72 - "Community 72"
Cohesion: 0.12
Nodes (21): makeRequestId(), adminAuth(), { applyResourceChange, chargeResources, snapshotResources }, attachRequestContext(), { authRateLimitMiddleware }, { canStartPvp, recordPvpBattle, sameOpponentCooldownLeft }, {
  createPveBattleSession,
  consumePveBattleSession,
  createPvpSession,
  consumePvpSession,
}, crypto (+13 more)

### Community 73 - "Community 73"
Cohesion: 0.16
Nodes (20): crypto, DISPOSABLE_EMAIL_DOMAINS, findUserIdByEmail(), generateCode(), hashCode(), hashPassword(), isDevCodeExposable(), isDisposableEmail() (+12 more)

### Community 74 - "Community 74"
Cohesion: 0.12
Nodes (18): fallbackByKind(), FRIENDLY_STATUSES, inferFromName(), isSupportLike(), OFFENSIVE_STATUSES, resolveSkillFx(), sanitizeFxForSkill(), SKILL_OVERRIDES (+10 more)

### Community 75 - "Community 75"
Cohesion: 0.15
Nodes (21): publicCraftConfig(), publicCraftedItemEffects(), canPayMaterials(), ensureUserMaterials(), getRecipeById(), insufficientMaterialsError(), payMaterials(), { backpackAddItem } (+13 more)

### Community 76 - "Community 76"
Cohesion: 0.14
Nodes (19): DAILY_REWARDS, cycleDay(), markMilestone(), pendingMilestone(), publicStreak(), STREAK_MILESTONES, streakMultiplier(), activity (+11 more)

### Community 77 - "Community 77"
Cohesion: 0.14
Nodes (19): avatarOf(), heroCountOf(), powerEntry(), powerOf(), pvpEntry(), PLACEHOLDER_NAMES, COOLDOWN, { displayLordName } (+11 more)

### Community 78 - "Community 78"
Cohesion: 0.12
Nodes (15): isQaUser(), QA_IDS, { BOSS_BATTLE_ROUNDS }, { displayLordName }, { hashBattleLog }, { isQaUser }, { loadPlayerCards }, { MATERIALS_BY_RARITY } (+7 more)

### Community 79 - "Community 79"
Cohesion: 0.13
Nodes (19): createRequestReplay(), pruneProcessedRequests(), readProcessedResult(), recordProcessedResult(), ALLIANCE_IDEMPOTENT_ROUTES, ALLIANCE_WAR_IDEMPOTENT_ROUTES, allianceSrc, allianceWarSrc (+11 more)

### Community 80 - "Community 80"
Cohesion: 0.12
Nodes (15): BETA_MATERIALS_BUNDLE, BETA_RESOURCES_BUNDLE, CHEST_TIER_TO_ID, grantTierRewards(), publicBetaRewards(), pushUnique(), RANK_REWARD_TIERS, RANK_TIERS_BY_MODE (+7 more)

### Community 81 - "Community 81"
Cohesion: 0.11
Nodes (17): createSeededRng(), assert, CLASS_COMBAT_ROLE, { describe, it }, FLEXIBLE_UNIVERSAL, fs, heroesConfig, path (+9 more)

### Community 82 - "Community 82"
Cohesion: 0.18
Nodes (18): activeSlots(), allow(), buySlot(), canSellEquipment(), canSellHero(), canUseMarket(), deny(), EQUIPMENT_RARITIES (+10 more)

### Community 83 - "Community 83"
Cohesion: 0.11
Nodes (13): { capReferralCrystals }, { checkReferralMilestones }, createReferralQualifier(), qualifyReferral(), settleReferral(), assert, { createReferralQualifier }, { describe, it } (+5 more)

### Community 84 - "Community 84"
Cohesion: 0.14
Nodes (18): pickFromRarityPool(), pickFromStarPool(), pickFromTierPool(), rollHero(), RARITY_ORDER, resolveSummonOdds(), rollRarity(), SUMMON_ODDS (+10 more)

### Community 85 - "Community 85"
Cohesion: 0.10
Nodes (15): buildOrderMemo(), assert, BUYER, { describe, it, before, after }, ENV_KEYS, express, fs, http (+7 more)

### Community 86 - "Community 86"
Cohesion: 0.14
Nodes (17): applyWorldBossAttack(), createWorldBossStore(), applyAttack(), readRemote(), refresh(), save(), getWorldBossStore(), mergeWorldBoss() (+9 more)

### Community 87 - "Community 87"
Cohesion: 0.21
Nodes (19): bloodRubyDailyLeft(), balanceOf(), { bloodRubyDailyLeft, BLOOD_RUBY_DAILY_CAP }, CARD_RECIPES, cardRecipe(), commitCardCraft(), commitResourceSwap(), dailyExchangeCap() (+11 more)

### Community 88 - "Community 88"
Cohesion: 0.21
Nodes (16): bannedAtOf(), banReasonOf(), bucketKey(), buildAlerts(), buildLiveops(), bump(), counters, countOnline() (+8 more)

### Community 89 - "Community 89"
Cohesion: 0.16
Nodes (17): crypto, hmac(), safeEqual(), SESSION_TTL_MS, sessionRejection(), sessionVersionOf(), signSession(), verifySession() (+9 more)

### Community 90 - "Community 90"
Cohesion: 0.13
Nodes (16): BUILD_TIME_BANDS, buildingUpgradeDuration(), buildTimeMultiplier(), CASTLE_TIME_BANDS, castleUpgradeDuration(), multiplierFor(), publicCastleUpgrade(), assert (+8 more)

### Community 91 - "Community 91"
Cohesion: 0.14
Nodes (19): COLOR_STAT_PROFILE, FLAT_STAT_POOL, BONUS_SLOT_KEYS, BOSS_DAMAGE_PCT_RANGE, canReforgeRarity(), labelForKey(), makeProp(), mapReforgeRunes() (+11 more)

### Community 92 - "Community 92"
Cohesion: 0.12
Nodes (16): combatBonusToFighterMods(), FIFTH_PROP_RARITIES, RARITY_FLAT_RANGE, RARITY_PROP_COUNT, rollEquipmentBonus(), rollEquipmentItem(), assert, { describe, it } (+8 more)

### Community 93 - "Community 93"
Cohesion: 0.18
Nodes (19): { buildingDiscount }, { getResearchEffect }, {
  HERO_STAT_DEFS, upgradeCostFor, defaultStatLevels, ensureHeroStatLevels,
}, { heroLevelUpCost, skillUpgradeCost }, { heroLevelUpWood }, isUntouched(), levelDiscount(), levelRefund() (+11 more)

### Community 94 - "Community 94"
Cohesion: 0.11
Nodes (15): buildSeasonPassLevels(), distribute(), FINALE_CRYSTALS, MILESTONES, PER_DAY, ROTATION, SEASON_PASS_LEVELS, SUMMON_CARDS_PER_DAY (+7 more)

### Community 95 - "Community 95"
Cohesion: 0.14
Nodes (19): activeDefenderCount(), applyFortDamage(), captureFortFor(), contributionRows(), controlledCapitalCount(), defenderMaxHpFromPower(), defenseBonusFor(), enforceHoldingsCap() (+11 more)

### Community 96 - "Community 96"
Cohesion: 0.17
Nodes (15): runAntiAbuseChecks(), registerAntiCheat(), ensureGameSecurity(), extractRequestMeta(), logGlobalResource(), logSuspiciousEvent(), takePendingResourceLog(), { applyResourceChange } (+7 more)

### Community 97 - "Community 97"
Cohesion: 0.18
Nodes (16): AUTH_LIMITS, authRateLimitMiddleware(), bucketKey(), buckets, checkRateLimitMemory(), checkRateLimitRedis(), clientIp(), DEFAULT_LIMITS (+8 more)

### Community 98 - "Community 98"
Cohesion: 0.19
Nodes (17): BASE_WEIGHTS, { calcEquipStatBonus, aggregateEquipSpecials }, computeUserPower(), { ensureHeroStatLevels }, equipmentSpecialPower(), equipmentStatPower(), heroCombatPower(), heroCombatRating() (+9 more)

### Community 99 - "Community 99"
Cohesion: 0.20
Nodes (17): ALWAYS_ALLOWED, ALWAYS_ALLOWED_EXACT, getMaintenance(), isAllowedDuringMaintenance(), isUserAllowedDuringMaintenance(), maintenanceMiddleware(), normalize(), normalizeAllowList() (+9 more)

### Community 100 - "Community 100"
Cohesion: 0.14
Nodes (14): createConflictRetry(), StorageConflictError, assert, { createConflictRetry }, { createRequestReplay }, freshUser(), makeStarUpHarness(), { StorageConflictError } (+6 more)

### Community 101 - "Community 101"
Cohesion: 0.16
Nodes (15): behaviorTagsForUi(), classifySkillAction(), isAoeSkill(), isPureUtilitySkill(), LEGACY_BEHAVIOR, resolveSkillBehavior(), skillHasExplicitCombatFields(), assert (+7 more)

### Community 102 - "Community 102"
Cohesion: 0.16
Nodes (18): alliance, assert, config, { createRequestReplay }, { describe, it }, { ECON_SCALE }, express, fs (+10 more)

### Community 103 - "Community 103"
Cohesion: 0.18
Nodes (16): { bossStanceImage }, buildDailyBossTeam(), DAILY_BOSS_FLOORS, dailyBossInfo(), dailyBossPublicState(), dailyBossTemplateId(), dayOfYear(), ensureDailyBossState() (+8 more)

### Community 104 - "Community 104"
Cohesion: 0.11
Nodes (12): REAL_SHOP_CATALOG, assert, { createRequestReplay }, { describe, it, before, after }, express, { REAL_SHOP_CATALOG }, { registerRealShopRoutes }, assert (+4 more)

### Community 105 - "Community 105"
Cohesion: 0.15
Nodes (15): checkRecheckCooldown(), getRedis(), memoryCooldown, publicMyOrder(), shortTxSignature(), storage, toUiOrderStatus(), assert (+7 more)

### Community 106 - "Community 106"
Cohesion: 0.17
Nodes (11): alliance, assert, { describe, it }, makeKickServer(), makeRetryServer(), makeRoleServer(), makeSettingsServer(), makeTechServer() (+3 more)

### Community 107 - "Community 107"
Cohesion: 0.19
Nodes (14): ACH_BY_ID, ACHIEVEMENT_IDS, ACHIEVEMENTS, claimAchievement(), completedAchievementsCount(), { ECON_SCALE }, ensureAchievements(), highestReachedTier() (+6 more)

### Community 108 - "Community 108"
Cohesion: 0.16
Nodes (15): BUILDINGS, alliance, assert, { BUILDINGS, TECH_TREE }, express, heroPower(), mkApp(), mkBoss() (+7 more)

### Community 109 - "Community 109"
Cohesion: 0.27
Nodes (16): isElite(), makeDailyPool(), get(), grant(), maxFor(), msUntilNext(), publicState(), refill() (+8 more)

### Community 110 - "Community 110"
Cohesion: 0.18
Nodes (15): fusionDustCost(), fusionDustTopUpCrystals(), heroLevelUpCost(), starUpCost(), { buildingDiscount }, { getResearchEffect }, heroLevelCap(), {
  heroLevelUpCost,
  skillUpgradeCostOptions,
  starUpCost,
  fusionDustCost,
  fusionDustTopUpCrystals,
} (+7 more)

### Community 111 - "Community 111"
Cohesion: 0.17
Nodes (16): attemptForge(), FORGE_POINTS_BY_RARITY, FORGE_STATS_BY_SLOT, FORGE_STATS_DEFAULT, FORGE_STONES, forgeBonusFromBase(), forgeChanceWithStone(), forgeCost() (+8 more)

### Community 112 - "Community 112"
Cohesion: 0.24
Nodes (16): activeListingsOf(), browse(), cancelListing(), COMBAT_KEYS, createListing(), deny(), emptyMarket(), ensureMarketState() (+8 more)

### Community 113 - "Community 113"
Cohesion: 0.18
Nodes (14): assert, bs58, { describe, it, before, after }, express, nacl, {
  registerWalletBindRoutes, isValidSolanaAddress, bindMessage, verifyBindSignature,
}, ALLOWED_BIND_FIELDS, bindMessage() (+6 more)

### Community 114 - "Community 114"
Cohesion: 0.16
Nodes (13): TECH_TREE, alliance, assert, { BUILDINGS, TECH_TREE }, express, heroPower(), mkApp(), mkBoss() (+5 more)

### Community 115 - "Community 115"
Cohesion: 0.17
Nodes (14): authMiddleware(), bindAuthenticatedUserId(), BOT_TOKENS, createAuthFromInit(), extractGuestIdFromPath(), guestIdFromRequest(), isGuestUserId(), PUBLIC_API_PATHS (+6 more)

### Community 116 - "Community 116"
Cohesion: 0.15
Nodes (12): balanceVersion(), crypto, fs, path, SOURCES, syncBalanceVersion(), assert, { balanceVersion, syncBalanceVersion, VERSION_KEY } (+4 more)

### Community 117 - "Community 117"
Cohesion: 0.14
Nodes (11): STAT_KEYS, assert, auth(), fs, getUser(), os, path, { spawn } (+3 more)

### Community 118 - "Community 118"
Cohesion: 0.17
Nodes (9): addPlayerGlory(), allianceGlory(), applyPendingGlory(), { parseBoundedInt }, playerGlory(), assert, { describe, it }, glory (+1 more)

### Community 119 - "Community 119"
Cohesion: 0.17
Nodes (11): cfg(), coerce(), readAll(), refresh(), SCHEMA, writeAll(), eventMult(), resolveOfferProduct() (+3 more)

### Community 120 - "Community 120"
Cohesion: 0.20
Nodes (13): applyPins(), buildPreviousSeasonBoards(), { calcProsperity }, { currentGameSeason }, { displayLordName }, normalizePins(), repin(), snapshotOf() (+5 more)

### Community 121 - "Community 121"
Cohesion: 0.19
Nodes (16): deleteAllUsers(), deletePlayerCard(), deleteUser(), invalidateAllUsersCache(), invalidatePlayerCardsCache(), loadUser(), loadUsersByIds(), mgetUsersChunked() (+8 more)

### Community 122 - "Community 122"
Cohesion: 0.18
Nodes (14): alliance, assert, config, { createRequestReplay }, { describe, it }, express, ids(), listen() (+6 more)

### Community 123 - "Community 123"
Cohesion: 0.17
Nodes (11): assert, baseProfile(), { describe, it }, fakeKvStorage(), fs, initInterloper(), path, runRace() (+3 more)

### Community 124 - "Community 124"
Cohesion: 0.19
Nodes (12): buildingDiscount(), lvl(), publicCastleBonuses(), { resourceProductionPerHour }, resourceGrowthMultiplier(), resourceProductionIncome(), resourceProductionPerHour(), kuznitsaDiscount() (+4 more)

### Community 125 - "Community 125"
Cohesion: 0.14
Nodes (12): estimateBattlerPower(), skillsPowerFactor(), assert, deps, { describe, it }, { estimateBattlerPower, inferRole }, floorPower(), fs (+4 more)

### Community 126 - "Community 126"
Cohesion: 0.25
Nodes (13): { DAILY_QUEST_DEFS }, dailyQuestCrystalTotal(), earlySkillUpgradeAffordability(), f2pDailyCrystalBudget(), f2pSummonAffordability(), { skillUpgradeCost, skillUpgradeCostOptions }, skillUpgradeCost(), skillUpgradeCostOptions() (+5 more)

### Community 127 - "Community 127"
Cohesion: 0.17
Nodes (12): activeConstructionQueues(), BP, registerBuildingRoutes(), respondPersistError(), { THIRD_SLOT_CRYSTALS }, assert, { createConflictRetry }, freshUser() (+4 more)

### Community 128 - "Community 128"
Cohesion: 0.17
Nodes (11): canSacrifice(), { defaultStatLevels }, fusionCandidates(), fusionRequirements(), hasGear(), hasStatUpgrades(), SACRIFICE_REASONS, fuseHeroWithSacrifices() (+3 more)

### Community 129 - "Community 129"
Cohesion: 0.17
Nodes (11): CONTEST_PRIZES, currentDailyMythicOffer(), currentWeeklyOffer(), dayIndex(), { ECON_SCALE }, heroesCfg, LEGENDARY_IDS, MYTHIC_IDS (+3 more)

### Community 130 - "Community 130"
Cohesion: 0.22
Nodes (13): assert, board, { describe, it }, MON, NEXT_MON, r, claimWeeklyGoal(), ensureWeeklyGoals() (+5 more)

### Community 131 - "Community 131"
Cohesion: 0.14
Nodes (9): assert, { describe, it, beforeEach, afterEach }, fs, installStorageStubs(), KV, ORDERS_FILE, path, removeOrdersFile() (+1 more)

### Community 132 - "Community 132"
Cohesion: 0.16
Nodes (9): backpackUpgrades(), wearerOfItem(), assert, { backpackUpgrades, wearerOfItem }, { describe, it }, fs, path, POWER (+1 more)

### Community 133 - "Community 133"
Cohesion: 0.20
Nodes (13): accCritDamageBonus(), calcEquipStatBonus(), calcCombatEquipBonus(), calcItemPower(), compactCombatBonus(), emptyCombatBonus(), gearBonusForWearer(), migrateLegacyRoll() (+5 more)

### Community 134 - "Community 134"
Cohesion: 0.22
Nodes (12): craftGroup(), craftPool(), poolCost(), poolMaterials(), RANDOM_CRAFT_RARITIES, RANDOM_CRAFT_SLOTS, assert, { CRAFT_RECIPES } (+4 more)

### Community 135 - "Community 135"
Cohesion: 0.23
Nodes (14): enrichRecipe(), recipeImage(), ownedItems(), recipeIdOf(), formatCombatBonus(), midpointBonus(), getHeroGearItems(), getRollData() (+6 more)

### Community 136 - "Community 136"
Cohesion: 0.15
Nodes (11): canRestoreLordName(), assert, { canRestoreLordName }, { chargeResources }, { createConflictRetry }, { createRequestReplay }, freshUser(), loadUser() (+3 more)

### Community 137 - "Community 137"
Cohesion: 0.20
Nodes (11): ALTARS, buildSummonStats(), emptyAltar(), ensureSummonStats(), pct(), recordSummonStat(), summarizeUser(), TRACKED_RARITIES (+3 more)

### Community 138 - "Community 138"
Cohesion: 0.20
Nodes (12): assert, battler(), { createPveBattleSession, consumePveBattleSession, createPvpSession, consumePvpSession }, { dungeonGoldForFloor }, freshUser(), makeHarness(), { REGEN_MS, DUNGEON_REGEN_MS, pvpEnergy, dungeonEnergy, towerEnergy, BUY_BATTLES_COUNT, BUY_BATTLES_COST }, { registerBattleRoutes } (+4 more)

### Community 139 - "Community 139"
Cohesion: 0.18
Nodes (10): assert, auth(), combatReport(), fs, gearEquip(), gearUnequip(), os, path (+2 more)

### Community 140 - "Community 140"
Cohesion: 0.14
Nodes (12): allianceCfg, assert, betaRewards, buildingsProgression, craft, dailyBoss, dailyQuests, equip (+4 more)

### Community 141 - "Community 141"
Cohesion: 0.18
Nodes (11): assert, BOARDS, { buildPlayerCard }, cardsOf(), { describe, it }, fillBoards(), heroPower(), LB (+3 more)

### Community 142 - "Community 142"
Cohesion: 0.20
Nodes (11): assert, battler(), { ECON_SCALE }, freshUser(), makeHarness(), { registerBattleRoutes }, { simulateBattle }, STRONG() (+3 more)

### Community 143 - "Community 143"
Cohesion: 0.21
Nodes (11): DAILY_QUEST_DEFS, ensureDailyQuests(), publicDailyQuests(), questProgress(), activity, assert, { describe, it }, { ensureDailyQuests } (+3 more)

### Community 144 - "Community 144"
Cohesion: 0.17
Nodes (11): applyForgeToBonus(), forgeStatMultiplier(), assert, BACKEND, { calcEquipStatBonus }, { describe, it }, { ensureCraftBuffs, consumeCraftBuffBattle }, { equipmentStatPower } (+3 more)

### Community 145 - "Community 145"
Cohesion: 0.22
Nodes (9): { displayLordName }, pushPvpLog(), pvpWinStreak(), recordPvpAttack(), teamPower(), teamSnapshot(), assert, { describe, it } (+1 more)

### Community 146 - "Community 146"
Cohesion: 0.26
Nodes (13): deltaCounter(), mergeChest(), mergeGuildActivity(), mergeGuildBoss(), mergeGuildStates(), mergeHelpRequest(), mergeListById(), mergeMapThreeWay() (+5 more)

### Community 147 - "Community 147"
Cohesion: 0.18
Nodes (12): assert, BACKEND, collectRoutes(), { describe, it }, EXCLUDED_FILES, extractCall(), extractFunction(), FILES (+4 more)

### Community 148 - "Community 148"
Cohesion: 0.14
Nodes (9): assert, { describe, it }, fs, path, wb, assert, { describe, it }, { mergeWorldBoss } (+1 more)

### Community 149 - "Community 149"
Cohesion: 0.17
Nodes (12): sanitizeSecurityState(), acquireIndexVerifyLock(), loadAllUsers(), loadAllUsersForStartup(), loadGameData(), loadSecurityBlob(), migrateMonolithToPerPlayer(), parseFirstJsonDocument() (+4 more)

### Community 150 - "Community 150"
Cohesion: 0.20
Nodes (5): createClientErrorLog(), normalizeReport(), assert, {
  createClientErrorLog, normalizeReport, CLIENT_ERRORS_MAX, CLIENT_ERRORS_TTL_SEC, CLIENT_ERRORS_KEY,
}, { describe, it }

### Community 151 - "Community 151"
Cohesion: 0.26
Nodes (11): CRAFTED_ITEMS, applyCraftedBuffsToTeam(), { backpackCount, backpackRemoveItem }, consumeCraftBuffBattle(), CRAFTED_ITEM_EFFECTS, { CRAFTED_ITEMS }, craftedBattleExtras(), ensureCraftBuffs() (+3 more)

### Community 152 - "Community 152"
Cohesion: 0.30
Nodes (10): applyFarmFactor(), consumeFarmBattle(), dayKey(), ensureFarmCounters(), farmFactor(), publicFarmState(), SOFT_KEYS, assert (+2 more)

### Community 153 - "Community 153"
Cohesion: 0.20
Nodes (8): alliance, assert, { describe, it }, express, makeAdminApp(), makeGuildApp(), { registerAdminAllianceRoutes }, { registerGuildRoutes }

### Community 154 - "Community 154"
Cohesion: 0.20
Nodes (9): alliance, assert, { currentSeasonInfo }, { describe, it }, express, makeServer(), mockGuild(), { PVP_FREE_MAX, ELITE_PVP_MAX } (+1 more)

### Community 155 - "Community 155"
Cohesion: 0.17
Nodes (7): assert, fs, os, PART_KEYS, path, { spawn }, test

### Community 156 - "Community 156"
Cohesion: 0.21
Nodes (10): buildReferencePlayerTeam(), { buildSuperMonsterTeam }, HEROES_CFG, { HP_PER_STA, BATTLE_HP_MULT }, LEGENDARY_REFERENCE, REFERENCE_HEROES, runTowerWinRateSim(), { simulateBattle } (+2 more)

### Community 157 - "Community 157"
Cohesion: 0.31
Nodes (9): distribution(), percentile(), registerAdminEquipmentRoutes(), rollsOf(), assert, { describe, it }, { distribution, percentile, rollsOf }, fs (+1 more)

### Community 158 - "Community 158"
Cohesion: 0.27
Nodes (10): auditBackgroundAssets(), auditHeroAssets(), fileExists(), fs, path, PUBLIC_IMAGES, publicPath(), REQUIRED_BACKGROUNDS (+2 more)

### Community 159 - "Community 159"
Cohesion: 0.25
Nodes (8): ensureDefenseSquad(), normalizeDefenseSquad(), publicDefenseSquad(), resolveDefenders(), updateDefenseSquad(), assert, d, { describe, it }

### Community 160 - "Community 160"
Cohesion: 0.20
Nodes (9): checkReferralMilestones(), REFERRAL_MILESTONES, applyMilestoneRewards(), assert, { capReferralCrystals, REFERRAL_DAILY_CRYSTAL_CAP }, { checkReferralMilestones, REFERRAL_MILESTONES }, { describe, it }, fs (+1 more)

### Community 161 - "Community 161"
Cohesion: 0.20
Nodes (7): assert, CONFIG, { describe, it }, fs, hpAtLevel(), path, staAtLevel()

### Community 162 - "Community 162"
Cohesion: 0.18
Nodes (6): assert, fs, os, path, { spawn }, test

### Community 163 - "Community 163"
Cohesion: 0.20
Nodes (10): assert, byRarity, cfg, { describe, it }, heroPowerAtBase(), LADDER_WEIGHTS, RANK, RARITY_ORDER (+2 more)

### Community 164 - "Community 164"
Cohesion: 0.22
Nodes (8): assert, { currentGameSeason }, { describe, it }, DRAFT, express, makeHarness(), player(), { registerAdminMailRoutes, MAIL_SAVE_BATCH }

### Community 165 - "Community 165"
Cohesion: 0.18
Nodes (6): assert, fs, os, path, { spawn }, test

### Community 166 - "Community 166"
Cohesion: 0.18
Nodes (9): assert, { describe, it }, EMPTY_USER, fs, m, path, STAT_KEYS, wb (+1 more)

### Community 167 - "Community 167"
Cohesion: 0.22
Nodes (10): assert, byId(), fighter(), PASSIVE_HEROES, { resolveSkillBehavior }, { resolveSkillFx }, { simulateBattle }, squadThreshold() (+2 more)

### Community 168 - "Community 168"
Cohesion: 0.18
Nodes (7): assert, { createGameSecurityState }, { describe, it, beforeEach }, {
  logSuspiciousEvent, logGlobalResource, takePendingResourceLog, sanitizeSecurityState,
  MAX_EVENTS, RESOURCE_LOG_MAX, SECURITY_BLOB_VERSION,
}, path, STORAGE_PATH, SUSPICIOUS_PATH

### Community 169 - "Community 169"
Cohesion: 0.18
Nodes (9): assert, { describe, it }, fallbackHealth, fs, loader, path, realHealth, routes (+1 more)

### Community 170 - "Community 170"
Cohesion: 0.24
Nodes (7): a, assert, { describe, it }, ANNOUNCED_RARITIES, announceHeroDrops(), buildHeroDropMessage(), isAnnounceable()

### Community 171 - "Community 171"
Cohesion: 0.24
Nodes (8): aggregateBossDamage(), rollBossDamage(), assert, { describe, it }, fight(), mkFighter(), { rollBossDamage, aggregateBossDamage }, { simulateBattle }

### Community 172 - "Community 172"
Cohesion: 0.31
Nodes (7): hasSlot(), isFront(), pickByFormation(), slotOf(), assert, { describe, it }, f

### Community 173 - "Community 173"
Cohesion: 0.31
Nodes (7): createRpcProxyHandler(), isAllowedRpcCall(), RPC_METHOD_WHITELIST, validateRpcBody(), assert, test, {
  validateRpcBody,
  isAllowedRpcCall,
  MAX_BATCH,
  createRpcProxyHandler,
}

### Community 174 - "Community 174"
Cohesion: 0.20
Nodes (7): assert, { currentGameSeason }, { describe, it, before, after }, DRAFT, express, { registerAdminMailRoutes }, { registerAntiCheat, createGameSecurityState, adminAuth }

### Community 175 - "Community 175"
Cohesion: 0.22
Nodes (6): assert, { describe, it }, express, makeApp(), { registerAdminReferralCommissionRoutes }, storage

### Community 176 - "Community 176"
Cohesion: 0.22
Nodes (9): adminRoutes(), assert, BACKEND, { describe, it }, fs, NEEDS_ROLE_GATE, path, PUBLIC_BY_DESIGN (+1 more)

### Community 177 - "Community 177"
Cohesion: 0.29
Nodes (9): alliance, assert, { createConflictRetry }, { createRequestReplay }, makeCraftHarness(), makeDonateHarness(), makeHarness(), saveDataToDisk() (+1 more)

### Community 178 - "Community 178"
Cohesion: 0.24
Nodes (6): assert, { describe, it }, mkAttacker(), mkFighter(), mkTarget(), { simulateBattle }

### Community 179 - "Community 179"
Cohesion: 0.22
Nodes (8): assert, COST_0, { createConflictRetry }, { createRequestReplay }, freshUser(), makeHarness(), test, { upgradeAccountTalent, talentUpgradeCost }

### Community 180 - "Community 180"
Cohesion: 0.22
Nodes (6): alliance, assert, { describe, it, before }, express, makeApp(), { registerAllianceRoutes }

### Community 181 - "Community 181"
Cohesion: 0.20
Nodes (5): assert, { describe, it }, fs, path, SERVER_SRC

### Community 182 - "Community 182"
Cohesion: 0.24
Nodes (7): assert, { describe, it }, L, legendaryHero(), market, ok(), put()

### Community 183 - "Community 183"
Cohesion: 0.22
Nodes (7): assert, LB, { listPvpOpponents }, makePlayer(), seedLadder(), storage, test

### Community 184 - "Community 184"
Cohesion: 0.20
Nodes (6): assert, { grantPersistVerify, applyReferralCommission }, ORDER, PRODUCT, storage, test

### Community 185 - "Community 185"
Cohesion: 0.22
Nodes (8): assert, { createConflictRetry }, freshUser(), loadUser(), RETRY_ROUTES, src, { StorageConflictError }, test

### Community 186 - "Community 186"
Cohesion: 0.22
Nodes (8): assert, { createConflictRetry }, freshUser(), loadUser(), RETRY_ROUTES, src, { StorageConflictError }, test

### Community 187 - "Community 187"
Cohesion: 0.20
Nodes (8): assert, { describe, it, before, after }, express, fs, { getOrder }, ORDERS_FILE, path, { registerRealShopRoutes }

### Community 188 - "Community 188"
Cohesion: 0.22
Nodes (8): assert, { createConflictRetry }, freshUser(), loadUser(), RETRY_ROUTES, src, { StorageConflictError }, test

### Community 189 - "Community 189"
Cohesion: 0.29
Nodes (7): assert, { createWorldBossRef }, test, assignInPlace(), createWorldBossRef(), adopt(), refresh()

### Community 190 - "Community 190"
Cohesion: 0.42
Nodes (8): addContribution(), ALLIANCE_WEEKLY_GOAL, ensureAllianceWeek(), publicRivalry(), standingFor(), { weekKey }, weeklyContributions(), weeklyGoalState()

### Community 191 - "Community 191"
Cohesion: 0.25
Nodes (8): duplicateOverflowDust(), dustPerCard(), assert, { describe, it }, { dustPerCard, duplicateOverflowDust }, recipe, { RECIPE_BY_ID, enrichRecipe }, {
  ROLL_VERSION,
  rollEquipmentItem,
  normalizeRoll,
  migrateLegacyRoll,
}

### Community 192 - "Community 192"
Cohesion: 0.25
Nodes (7): researchCost(), RESEARCH_CATEGORIES, RESEARCH_NODES, assert, { RESEARCH_NODES }, { researchCost }, { test }

### Community 193 - "Community 193"
Cohesion: 0.28
Nodes (8): { ECON_SCALE }, EXPERTISE_STAT_META, EXPERTISE_STATS, expertiseCostFor(), expertiseGoldCost(), expertiseResetCrystalCost(), publicExpertiseConfig(), scaleExpertiseCost()

### Community 194 - "Community 194"
Cohesion: 0.36
Nodes (8): averageBaseFor(), buildTowerFloorTeam(), buildTowerHeroTeam(), DEFAULT_BASE, normalizedBase(), STAT_KEYS, towerAnchorBase(), towerHeroRarities()

### Community 195 - "Community 195"
Cohesion: 0.22
Nodes (5): claimGuildChestSpawn(), createChestSpawnClaim(), assert, { createGuildBlobStore, createChestSpawnClaim }, test

### Community 196 - "Community 196"
Cohesion: 0.22
Nodes (4): assert, { describe, it, before, after }, express, { registerAdminPlayerRoutes, playerReport }

### Community 197 - "Community 197"
Cohesion: 0.28
Nodes (8): assert, { deliverRewardMail }, { describe, it, beforeEach }, express, harness(), mkWinners(), player(), { registerAdminEconomyRoutes }

### Community 198 - "Community 198"
Cohesion: 0.28
Nodes (5): assert, { describe, it }, express, makeApp(), passthroughIdempotent()

### Community 199 - "Community 199"
Cohesion: 0.28
Nodes (7): appliedOfType(), assert, buffEntries(), { describe, it }, mkFighter(), mkTarget(), { simulateBattle }

### Community 200 - "Community 200"
Cohesion: 0.22
Nodes (7): assert, { describe, it }, { ELITE_REGEN_MULT, ELITE_PVP_MAX, pvpEnergy }, fs, { MAP_ATTEMPTS_DEFAULT, MAP_ATTEMPTS_ELITE }, path, SERVER_SRC

### Community 201 - "Community 201"
Cohesion: 0.25
Nodes (8): assert, { describe, it }, EPIC_RECIPE, freshRoll(), LEGENDARY_RECIPE, r, { rollEquipmentItem, enrichRecipeCombat }, seq()

### Community 202 - "Community 202"
Cohesion: 0.22
Nodes (5): assert, { describe, it }, fs, path, SERVER_SRC

### Community 203 - "Community 203"
Cohesion: 0.25
Nodes (8): assert, boundaryLine(), { describe, it }, fs, path, PUBLIC_BY_DESIGN, routesAboveBoundary(), SERVER

### Community 204 - "Community 204"
Cohesion: 0.31
Nodes (4): isNonEmptyString(), parseRecipeId(), parseTerritorySlotKey(), parseUserId()

### Community 205 - "Community 205"
Cohesion: 0.28
Nodes (9): bossForDate(), closeRanking(), dayOfYear(), emptyState(), ensureWorldBossState(), participantsOf(), plannedMaxHp(), upcomingBosses() (+1 more)

### Community 206 - "Community 206"
Cohesion: 0.36
Nodes (6): clientIp(), createAdminAudit(), push(), record(), memoryLog, safeMeta()

### Community 207 - "Community 207"
Cohesion: 0.29
Nodes (7): { applyReferralCommission }, PAID_STATUSES, { referralCommissionCrystals }, registerAdminReferralCommissionRoutes(), collectUnpaid(), storage, referralCommissionCrystals()

### Community 208 - "Community 208"
Cohesion: 0.39
Nodes (7): ACTIVITY_MILESTONES, addActivityPoints(), { ECON_SCALE }, ensureActivity(), markActivityClaimed(), milestoneFor(), publicActivity()

### Community 209 - "Community 209"
Cohesion: 0.25
Nodes (7): BALANCE_TARGETS, assert, { describe, it }, economy, fs, path, ROOT

### Community 210 - "Community 210"
Cohesion: 0.25
Nodes (7): GEAR_FLAT_COST, assert, { CRAFT_RECIPES, RECIPE_BY_ID }, fs, { GEAR_FLAT_COST, GEAR_CRYSTAL_CAP, gearCraftCost }, path, test

### Community 211 - "Community 211"
Cohesion: 0.46
Nodes (6): cache, fetchJson(), fromBinance(), fromCoinGecko(), getSolUsdPrice(), plausible()

### Community 212 - "Community 212"
Cohesion: 0.50
Nodes (6): freeSquadIndexes(), isSquadBusy(), requireFreeSquad(), requireSquadNotMining(), squadAssignments(), squadsOf()

### Community 213 - "Community 213"
Cohesion: 0.29
Nodes (5): assert, { describe, it }, express, makeApp(), { registerAdminPlayerRoutes }

### Community 214 - "Community 214"
Cohesion: 0.25
Nodes (5): assert, crypto, { describe, it, after }, savedEnv, TG_USER

### Community 215 - "Community 215"
Cohesion: 0.25
Nodes (6): assert, CASTLE_TAB_SRC, { describe, it }, fs, path, SERVER_SRC

### Community 216 - "Community 216"
Cohesion: 0.25
Nodes (7): assert, combat, { describe, it }, ELEMS, fs, heroesConfig, path

### Community 217 - "Community 217"
Cohesion: 0.25
Nodes (6): assert, { combatBonusToFighterMods }, { describe, it }, fs, path, { statDefenseValue }

### Community 218 - "Community 218"
Cohesion: 0.25
Nodes (7): assert, chunk, { describe, it }, end, fs, src, start

### Community 219 - "Community 219"
Cohesion: 0.25
Nodes (6): assert, { describe, it }, { heroLevelUpCost, skillUpgradeCost }, { heroLevelUpWood }, reset, { upgradeCostFor, defaultStatLevels }

### Community 220 - "Community 220"
Cohesion: 0.25
Nodes (4): assert, LB, storage, test

### Community 221 - "Community 221"
Cohesion: 0.25
Nodes (6): assert, fs, os, path, { spawn }, test

### Community 222 - "Community 222"
Cohesion: 0.25
Nodes (7): assert, { describe, it }, fs, path, PVP_ANCHOR, PVP_REWARD, SRC

### Community 223 - "Community 223"
Cohesion: 0.25
Nodes (4): assert, { describe, it }, HERO, { registerBattleRoutes }

### Community 224 - "Community 224"
Cohesion: 0.25
Nodes (4): assert, { createGuildBlobStore }, { grantPersistVerify }, test

### Community 225 - "Community 225"
Cohesion: 0.25
Nodes (6): assert, CLIENT_SRC, { describe, it }, fs, path, { speedupCost }

### Community 226 - "Community 226"
Cohesion: 0.25
Nodes (6): assert, { describe, it }, fs, LINES, path, SERVER

### Community 227 - "Community 227"
Cohesion: 0.38
Nodes (6): findForbiddenFields(), FORBIDDEN_BODY_FIELDS, getForbiddenFieldsForRoute(), rejectUntrustedClientFields(), ROUTE_FIELD_ALLOWLIST, ROUTE_FIELD_ALLOWLIST_PATTERNS

### Community 228 - "Community 228"
Cohesion: 0.38
Nodes (7): bumpContestReferral(), contestLeaderboard(), contestRefsFor(), distributeContestPrizes(), monthBounds(), monthIndex(), prizeForRank()

### Community 229 - "Community 229"
Cohesion: 0.38
Nodes (6): analyticsBuffer, captureError(), initMonitoring(), monitoringMiddleware(), recordGameEvent(), registerAnalyticsRoutes()

### Community 230 - "Community 230"
Cohesion: 0.29
Nodes (4): { ACTIVITY_WEEK_TARGET, HELP_DAILY_MAX, GUILD_BOSS_DAILY_MAX, ACTIVITY_STARS_DAILY_MAX }, alliance, assert, { describe, it }

### Community 231 - "Community 231"
Cohesion: 0.33
Nodes (5): assert, { describe, it }, lo, makeUsers(), run()

### Community 232 - "Community 232"
Cohesion: 0.29
Nodes (5): assert, { describe, it }, fs, path, SERVER_SRC

### Community 233 - "Community 233"
Cohesion: 0.29
Nodes (4): assert, { describe, it }, fs, src

### Community 234 - "Community 234"
Cohesion: 0.29
Nodes (3): assert, { describe, it }, LB

### Community 235 - "Community 235"
Cohesion: 0.29
Nodes (4): assert, { describe, it }, m, reset

### Community 236 - "Community 236"
Cohesion: 0.29
Nodes (6): assert, { describe, it }, fs, limitedOffer, path, SERVER_SRC

### Community 237 - "Community 237"
Cohesion: 0.29
Nodes (5): assert, BACKEND, { describe, it }, fs, path

### Community 238 - "Community 238"
Cohesion: 0.33
Nodes (6): assert, collect(), fs, path, ROOT, test

### Community 239 - "Community 239"
Cohesion: 0.29
Nodes (6): assert, BATTLE, { describe, it }, fs, GUARD, path

### Community 240 - "Community 240"
Cohesion: 0.29
Nodes (3): assert, path, test

### Community 241 - "Community 241"
Cohesion: 0.29
Nodes (4): assert, freshStorage(), path, test

### Community 242 - "Community 242"
Cohesion: 0.29
Nodes (5): assert, { describe, it }, fs, path, wb

### Community 243 - "Community 243"
Cohesion: 0.40
Nodes (4): pickInitUserId(), assert, { describe, it }, { pickInitUserId }

### Community 244 - "Community 244"
Cohesion: 0.53
Nodes (6): computeDisplayBonus(), displayHeroLimit(), displayRarityMult(), displaySetMultiplier(), displaySlotsUnlocked(), publicDisplayInfo()

### Community 245 - "Community 245"
Cohesion: 0.33
Nodes (5): assert, { describe, it }, fs, path, SRC

### Community 246 - "Community 246"
Cohesion: 0.33
Nodes (5): assert, { capRewardCrystals, ECON_DAY_CRYSTAL_CAP_TOTAL }, { describe, it }, fs, src

### Community 247 - "Community 247"
Cohesion: 0.33
Nodes (4): assert, { describe, it }, fs, RES_KEYS

### Community 248 - "Community 248"
Cohesion: 0.33
Nodes (3): assert, { describe, it }, { pickTarget }

### Community 249 - "Community 249"
Cohesion: 0.33
Nodes (4): assert, { describe, it }, fs, src

### Community 250 - "Community 250"
Cohesion: 0.33
Nodes (5): assert, { describe, it }, fs, path, SERVER

### Community 251 - "Community 251"
Cohesion: 0.33
Nodes (4): alliance, assert, { describe, it }, express

### Community 252 - "Community 252"
Cohesion: 0.33
Nodes (4): assert, { chargeResources }, { describe, it }, fs

### Community 253 - "Community 253"
Cohesion: 0.33
Nodes (4): assert, fs, path, test

### Community 254 - "Community 254"
Cohesion: 0.33
Nodes (4): assert, { describe, it, before, after }, path, QA_PATH

### Community 255 - "Community 255"
Cohesion: 0.33
Nodes (5): assert, { describe, it }, fs, path, src

### Community 256 - "Community 256"
Cohesion: 0.33
Nodes (5): assert, { describe, it }, fs, path, SRC

### Community 257 - "Community 257"
Cohesion: 0.33
Nodes (4): assert, { describe, it }, fs, src

### Community 258 - "Community 258"
Cohesion: 0.33
Nodes (5): assert, { describe, it }, fs, os, path

### Community 259 - "Community 259"
Cohesion: 0.33
Nodes (5): assert, { describe, it }, fs, path, SRC

### Community 260 - "Community 260"
Cohesion: 0.33
Nodes (5): assert, { describe, it }, fs, path, SERVER

### Community 261 - "Community 261"
Cohesion: 0.33
Nodes (5): assert, { describe, it }, fs, path, wb

### Community 262 - "Community 262"
Cohesion: 0.40
Nodes (3): assert, { describe, it }, { simulateBattle }

### Community 263 - "Community 263"
Cohesion: 0.40
Nodes (4): assert, { describe, it }, st, wg

### Community 264 - "Community 264"
Cohesion: 0.40
Nodes (4): assert, { describe, it }, fs, path

### Community 265 - "Community 265"
Cohesion: 0.50
Nodes (3): assert, { describe, it }, { simulateBattle }

### Community 266 - "Community 266"
Cohesion: 0.50
Nodes (3): assert, { describe, it }, { simulateBattle }

### Community 267 - "Community 267"
Cohesion: 0.50
Nodes (3): assert, { describe, it }, { simulateBattle }

### Community 268 - "Community 268"
Cohesion: 0.50
Nodes (3): assert, { describe, it }, f

### Community 269 - "Community 269"
Cohesion: 0.50
Nodes (3): assert, lo, test

### Community 270 - "Community 270"
Cohesion: 0.50
Nodes (3): assert, { describe, it }, m

### Community 271 - "Community 271"
Cohesion: 0.50
Nodes (3): assert, src, test

## Knowledge Gaps
- **2162 isolated node(s):** `adminAudit`, `alliance`, `AMULETS`, `{ announceHeroDrops }`, `app` (+2157 more)
  These have ≤1 connection - possible missing edges or undocumented components.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `simulateBattle()` connect `Community 48` to `Community 0`, `Community 133`, `Community 262`, `Community 265`, `Community 138`, `Community 266`, `Community 267`, `Community 142`, `Community 19`, `Community 22`, `Community 156`, `Community 33`, `Community 36`, `Community 39`, `Community 167`, `Community 171`, `Community 46`, `Community 50`, `Community 51`, `Community 178`, `Community 58`, `Community 66`, `Community 71`, `Community 199`, `Community 78`, `Community 81`, `Community 101`?**
  _High betweenness centrality (0.026) - this node is a cross-community bridge._
- **Why does `registerAllianceWarRoutes()` connect `Community 56` to `Community 0`, `Community 2`, `Community 102`, `Community 20`, `Community 122`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._
- **Why does `registerGuildRoutes()` connect `Community 33` to `Community 0`, `Community 198`, `Community 102`, `Community 41`, `Community 106`, `Community 108`, `Community 46`, `Community 114`, `Community 153`, `Community 154`, `Community 251`?**
  _High betweenness centrality (0.012) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `registerRealShopRoutes()` (e.g. with `shop-routes.js` and `adminAuth()`) actually correct?**
  _`registerRealShopRoutes()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **Are the 4 inferred relationships involving `simulateBattle()` (e.g. with `combat-engine.js` and `makeHarness()`) actually correct?**
  _`simulateBattle()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **Are the 4 inferred relationships involving `currentGameSeason()` (e.g. with `game-season.js` and `makeApp()`) actually correct?**
  _`currentGameSeason()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `adminAudit`, `alliance`, `AMULETS` to the rest of the system?**
  _2162 weakly-connected nodes found - possible documentation gaps or missing edges._