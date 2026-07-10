/**
 * Basic backend tests — run: node --test backend/tests/
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { validateTelegramInitData } = require('../auth/telegram');
const { signSession, verifySession } = require('../auth/session');
const {
  buildClaimIdempotencyKey,
  verifyRewardEvent,
  commitRewardEvent,
  recordTokenEvent,
  defaultMapProgress,
} = require('../token-events');
const {
  recordSuccessfulClaim,
  ensureSolanaUser,
  evaluateClaimEligibility,
  publicTokenRewards,
  totalClaimedToday,
} = require('../token-economy');

describe('telegram initData validation', () => {
  it('rejects empty initData', () => {
    const r = validateTelegramInitData('', 'bot-token');
    assert.equal(r.ok, false);
  });

  it('returns a service-unavailable result when Telegram is disabled', () => {
    const { createAuthFromInit, BOT_TOKEN } = require('../auth/middleware');
    if (BOT_TOKEN) return;

    const r = createAuthFromInit('query_id=test');
    assert.equal(r.ok, false);
    assert.equal(r.status, 503);
    assert.equal(r.code, 'TELEGRAM_INTEGRATION_DISABLED');
    assert.match(r.error, /TELEGRAM_BOT_TOKEN is missing/);
  });
});

describe('session tokens', () => {
  it('signs and verifies user session', () => {
    const token = signSession('12345');
    assert.equal(verifySession(token), '12345');
    assert.equal(verifySession('bad.token.here'), null);
  });
});

describe('auth middleware', () => {
  const { resolveAuthUserId, signSession: sign } = require('../auth/middleware');

  function mockReq({ path = '/api/user/state', headers = {}, body = {}, query = {} } = {}) {
    return { path, headers, body, query, params: {} };
  }

  it('rejects requests without session token', () => {
    assert.equal(resolveAuthUserId(mockReq({ body: { userId: 'guest_abc' } })), null);
    assert.equal(resolveAuthUserId(mockReq({ query: { userId: 'guest_abc' } })), null);
  });

  it('accepts valid bearer session token', () => {
    const token = sign('user_42');
    const auth = resolveAuthUserId(mockReq({ headers: { authorization: `Bearer ${token}` } }));
    assert.deepEqual(auth, { userId: 'user_42', source: 'session' });
  });

  it('rejects invalid token even if userId is in body', () => {
    const auth = resolveAuthUserId(mockReq({
      headers: { authorization: 'Bearer invalid.token' },
      body: { userId: 'guest_abc' },
    }));
    assert.equal(auth, null);
  });
});

describe('guest auth', () => {
  const { ensureGuestSecret, verifyGuestSecret, isGuestUserId } = require('../guest-auth');

  it('issues and verifies guest secret', () => {
    const user = { id: 'guest_abc123' };
    const secret = ensureGuestSecret(user);
    assert.ok(secret);
    assert.equal(verifyGuestSecret(user, secret).ok, true);
    assert.equal(verifyGuestSecret(user, 'wrong').ok, false);
  });

  it('allows init migration when secret not yet set', () => {
    const user = { id: 'guest_legacy' };
    assert.equal(verifyGuestSecret(user, null).ok, true);
  });

  it('detects guest ids', () => {
    assert.equal(isGuestUserId('guest_x'), true);
    assert.equal(isGuestUserId('12345'), false);
  });
});

describe('env guard', () => {
  const { assertProductionEnv, isWeakSessionSecret } = require('../env-guard');

  it('rejects weak session secrets', () => {
    assert.equal(isWeakSessionSecret(''), true);
    assert.equal(isWeakSessionSecret('short'), true);
    assert.equal(isWeakSessionSecret('dev-session-secret-change-in-production'), true);
    assert.equal(isWeakSessionSecret('a'.repeat(32)), false);
  });

  it('keeps production running without TELEGRAM_BOT_TOKEN', () => {
    const previous = {
      nodeEnv: process.env.NODE_ENV,
      sessionSecret: process.env.SESSION_SECRET,
      telegramBotToken: process.env.TELEGRAM_BOT_TOKEN,
      vercel: process.env.VERCEL,
      authAllowGuest: process.env.AUTH_ALLOW_GUEST,
    };
    const warnings = [];
    const originalWarn = console.warn;

    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = 'a'.repeat(32);
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.VERCEL;
    process.env.AUTH_ALLOW_GUEST = '1';
    console.warn = (message) => warnings.push(message);

    try {
      assert.deepEqual(assertProductionEnv(), { ok: true, mode: 'production' });
      assert.deepEqual(warnings, [
        'Telegram integration disabled: TELEGRAM_BOT_TOKEN is missing.',
      ]);
    } finally {
      console.warn = originalWarn;
      for (const [key, value] of Object.entries({
        NODE_ENV: previous.nodeEnv,
        SESSION_SECRET: previous.sessionSecret,
        TELEGRAM_BOT_TOKEN: previous.telegramBotToken,
        VERCEL: previous.vercel,
        AUTH_ALLOW_GUEST: previous.authAllowGuest,
      })) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});

describe('battle log hash', () => {
  const { hashBattleLog } = require('../battle-log');
  const { simulateBattle } = require('../combat-engine');
  const { buildReferencePlayerTeam } = require('../tower-winrate-sim');
  const { buildSuperMonsterTeam } = require('../pve-bosses');

  it('produces stable hash for seeded battles', () => {
    const team = buildReferencePlayerTeam(10);
    const enemies = buildSuperMonsterTeam(10, 10);
    const result = simulateBattle(team, enemies, null, { seed: 'hash-test-seed' });
    const h1 = hashBattleLog(result);
    const h2 = hashBattleLog(result);
    assert.equal(h1, h2);
    assert.equal(h1.length, 16);
  });
});

describe('combat mechanics', () => {
  const { simulateBattle, buildCombatReport, skillLevelScale } = require('../combat-engine');

  function baseFighter(name, side = 'A') {
    return {
      name,
      side,
      level: 35,
      stats: { str: 120, int: 40, sta: 100, agi: 50, acc: 45 },
      maxHp: 4200,
      role: 'cavalry',
      element: 'fire',
      skills: [
        { slot: 1, name: 'Кровавый Удар', unlockLevel: 10, level: 2 },
        { slot: 2, name: 'Пламенный Копьё', unlockLevel: 20, level: 2 },
        { slot: 3, name: 'Боевой Клич', unlockLevel: 30, level: 1 },
        { slot: 4, name: 'Апокалипсис', unlockLevel: 40, level: 1 },
      ],
    };
  }

  it('uses skill levels and applies DOT/regen status ticks', () => {
    const a = baseFighter('A');
    const b = { ...baseFighter('B', 'B'), element: 'ice', role: 'tank' };
    const result = simulateBattle([a], [b], null, { seed: 'status-skill-check' });
    const hasStatusTick = result.log.some((e) => e.actionType === 'status_tick');
    const hasSkillUse = result.log.some((e) => e.actionType === 'power' || e.actionType === 'aoe' || e.actionType === 'support');
    assert.equal(hasStatusTick, true);
    assert.equal(hasSkillUse, true);
  });

  it('respects unlock levels for early skill slots', () => {
    const low = baseFighter('Low');
    low.level = 1;
    low.skills = [
      { slot: 1, name: 'Кровавый Удар', unlockLevel: 10, level: 5 },
      { slot: 2, name: 'Пламенный Копьё', unlockLevel: 20, level: 5 },
    ];
    const enemy = { ...baseFighter('Enemy', 'B') };
    const result = simulateBattle([low], [enemy], null, { seed: 'unlock-check' });
    const usesLocked = result.log.some((e) => e.attacker === 'Low'
      && (e.skillName === 'Кровавый Удар' || e.skillName === 'Пламенный Копьё'));
    assert.equal(usesLocked, false);
  });

  it('scales status potency with skill level', () => {
    assert.ok(skillLevelScale({ level: 5 }, 0.03) > skillLevelScale({ level: 1 }, 0.03));
  });

  it('builds combat report with side contributions', () => {
    const a = baseFighter('A');
    const b = { ...baseFighter('B', 'B'), element: 'ice', role: 'tank' };
    const result = simulateBattle([a], [b], null, { seed: 'combat-report-check' });
    const report = buildCombatReport(result);
    assert.equal(report.winner, result.winner);
    assert.ok(report.contributions.A.directDamage >= 0);
    assert.ok(report.contributions.B.damageTaken >= 0);
    assert.ok(Object.keys(report.byActionType).length > 0);
  });

  it('uses healPct on slot-1 support skills instead of forcing damage', () => {
    const healer = baseFighter('Healer');
    healer.level = 30;
    healer.skills = [{ slot: 1, name: 'Emergency Heal', unlockLevel: 1, healPct: 40, cooldown: 0, level: 10 }];
    healer.maxHp = 4200;
    healer.hp = 800;
    const enemy = { ...baseFighter('Enemy', 'B'), skills: [] };
    const result = simulateBattle([healer], [enemy], null, { seed: 'slot1-heal' });
    const selfHeals = result.log.filter((e) => e.attacker === 'Healer' && e.kind === 'heal');
    assert.ok(selfHeals.length > 0);
  });

  it('hybrid skills heal and strike in one turn', () => {
    const hybrid = baseFighter('Hybrid');
    hybrid.level = 30;
    hybrid.skills = [{
      slot: 1,
      name: 'Lunar Judgment',
      unlockLevel: 1,
      damagePct: 160,
      healPct: 55,
      cooldown: 2,
      level: 10,
    }];
    hybrid.curHp = Math.round(hybrid.maxHp * 0.4);
    const enemy = { ...baseFighter('Enemy', 'B'), skills: [] };
    const result = simulateBattle([hybrid], [enemy], null, { seed: 'hybrid-skill' });
    const heals = result.log.filter((e) => e.attacker === 'Hybrid' && e.kind === 'heal');
    const hits = result.log.filter((e) => e.attacker === 'Hybrid' && e.skillName === 'Lunar Judgment' && e.damage > 0);
    assert.ok(heals.length > 0);
    assert.ok(hits.length > 0);
  });

  it('applies skill damagePct and cooldown from config', () => {
    const attacker = baseFighter('Attacker');
    attacker.level = 30;
    attacker.skills = [{ slot: 1, name: 'Heavy Slash', unlockLevel: 1, damagePct: 250, cooldown: 5, level: 10 }];
    const defender = { ...baseFighter('Defender', 'B'), skills: [] };
    const result = simulateBattle([attacker], [defender], null, { seed: 'damage-cooldown' });
    const uses = result.log.filter((e) => e.attacker === 'Attacker' && e.skillName === 'Heavy Slash');
    assert.ok(uses.length > 0);
    if (uses.length > 1) {
      const roundsGap = uses[1].round - uses[0].round;
      assert.ok(roundsGap >= 5);
    }
  });
});

describe('pvp battle sessions', () => {
  const { createPvpSession } = require('../anti-cheat/battle-sessions');

  it('stores seed for deterministic PvP simulation', async () => {
    const user = { id: 'u_pvp_seed', security: null };
    const session = await createPvpSession(user, {
      opponentId: null,
      opponentName: 'Бот',
      opponentRating: 1000,
      userRating: 1000,
      power: 1200,
    });
    assert.ok(session.seed);
    assert.equal(typeof session.seed, 'string');
    assert.ok(session.seed.length >= 8);
  });
});

describe('daily quests module', () => {
  const { questProgress, publicDailyQuests, ensureDailyQuests } = require('../daily-quests');

  it('tracks quest progress per day', () => {
    const user = { dailyQuests: null };
    questProgress(user, 'battles', 2);
    const dq = ensureDailyQuests(user);
    assert.equal(dq.progress.battles, 2);
    const publicQ = publicDailyQuests(user);
    assert.ok(publicQ.some((q) => q.id === 'battles3'));
  });
});

describe('token economy', () => {
  it('recordSuccessfulClaim does not throw (def bug fixed)', () => {
    const user = { id: 'u1', seasonId: 's1', solana: ensureSolanaUser({}) };
    user.solana.walletAddress = 'addr';
    user.solana.walletVerifiedAt = Date.now();
    user.solana.claimedRewards = {};
    user.solana.dailyClaimTotals = {};
    user.solana.rewardHistory = [];
    user.solana.txHistory = [];
    const entry = recordSuccessfulClaim(user, 'season_daily_login', 5, 'sig123');
    assert.ok(entry.id);
    assert.equal(user.solana.claimedRewards.season_daily_login.count, 1);
  });

  it('buildClaimIdempotencyKey is deterministic per day', () => {
    const user = { id: 'u1', seasonId: 's1' };
    const a = buildClaimIdempotencyKey('season_daily_login', user, {});
    const b = buildClaimIdempotencyKey('season_daily_login', user, {});
    assert.equal(a, b);
  });
});

describe('map progress', () => {
  it('defaultMapProgress unlocks forest only', () => {
    const mp = defaultMapProgress();
    assert.equal(mp.forest, 0);
    assert.equal(mp.desert, -1);
  });
});

describe('reward event verification', () => {
  function rewardUser(overrides = {}) {
    const user = {
      id: 'reward-user',
      seasonId: 'season-1',
      seasonPoints: 600,
      arenaRating: 1300,
      towerFloor: 20,
      pveTier: 10,
      lastLoginDay: new Date().toISOString().slice(0, 10),
      betaAccess: true,
      walletVerified: true,
      walletNetwork: 'devnet',
      ...overrides,
    };
    const sol = ensureSolanaUser(user);
    sol.walletAddress = 'wallet-address';
    sol.walletVerifiedAt = Date.now();
    return user;
  }

  it('daily login requires today login', () => {
    const user = {
      id: 'u1',
      lastLoginDay: '1999-01-01',
      solana: {},
    };
    const r = verifyRewardEvent(user, 'season_daily_login', {});
    assert.equal(r.ok, false);
  });

  it('daily login is claimable once per UTC day and exposes next claim time', () => {
    const user = rewardUser();
    let reward = publicTokenRewards(user).find((item) => item.id === 'season_daily_login');
    assert.equal(reward.claimable, true);

    recordSuccessfulClaim(user, 'season_daily_login', 5, 'daily-signature');
    reward = publicTokenRewards(user).find((item) => item.id === 'season_daily_login');
    assert.equal(reward.claimable, false);
    assert.equal(reward.status, 'claimed');
    assert.ok(reward.nextClaimAt > Date.now());
    assert.ok(user.solana.dailyClaimAt > 0);
  });

  it('counts BLOOD amounts without adding claim counters twice', () => {
    const user = rewardUser();
    const day = new Date().toISOString().slice(0, 10);
    user.solana.dailyDevnetClaims = { [day]: { count: 1, total: 20 } };
    recordSuccessfulClaim(user, 'season_daily_login', 5, 'daily-signature');
    assert.equal(totalClaimedToday(user), 25);
  });

  it('selects a server-recorded PvP win and consumes it only after commit', () => {
    const user = rewardUser();
    recordTokenEvent(user, 'pvp_win', 'pvp_battle_1');
    const verification = verifyRewardEvent(user, 'pvp_win_bonus');
    assert.equal(verification.ok, true);
    assert.equal(user.solana.tokenEvents[verification.eventKey].used, undefined);
    assert.equal(commitRewardEvent(user, 'pvp_win_bonus', verification, 'pvp-signature').ok, true);
    assert.equal(user.solana.tokenEvents[verification.eventKey].used, true);
    assert.equal(verifyRewardEvent(user, 'pvp_win_bonus').ok, false);
  });

  it('finds tower milestones individually and blocks a committed floor', () => {
    const user = rewardUser();
    recordTokenEvent(user, 'tower_milestone', 'tower_10', { floor: 10 });
    recordTokenEvent(user, 'tower_milestone', 'tower_20', { floor: 20 });
    const first = verifyRewardEvent(user, 'tower_floor_milestone');
    assert.equal(first.ok, true);
    assert.equal(first.floor, 20);
    commitRewardEvent(user, 'tower_floor_milestone', first, 'tower-signature');
    const second = verifyRewardEvent(user, 'tower_floor_milestone');
    assert.equal(second.ok, true);
    assert.equal(second.floor, 10);
  });

  it('requires and consumes a guild boss attack event', () => {
    const user = rewardUser();
    assert.equal(verifyRewardEvent(user, 'guild_boss_contribution').code, 'GUILD_BOSS_ATTACK_REQUIRED');
    recordTokenEvent(user, 'guild_boss', 'guild_attack_1', { damage: 500 });
    const verification = verifyRewardEvent(user, 'guild_boss_contribution');
    assert.equal(verification.ok, true);
    commitRewardEvent(user, 'guild_boss_contribution', verification, 'guild-signature');
    assert.equal(verifyRewardEvent(user, 'guild_boss_contribution').ok, false);
  });

  it('checks season points, arena rating and first-boss achievement server-side', () => {
    const user = rewardUser({ seasonPoints: 100, arenaRating: 1100 });
    assert.equal(evaluateClaimEligibility(user, 'season_tier_silver').code, 'SEASON_POINTS_REQUIRED');
    assert.equal(evaluateClaimEligibility(user, 'arena_rating_1200').code, 'ARENA_RATING_REQUIRED');
    assert.equal(verifyRewardEvent(user, 'rare_achievement_first_boss').code, 'FIRST_BOSS_WIN_REQUIRED');
    recordTokenEvent(user, 'pve_boss_win', 'boss_battle_10', { floor: 10 });
    assert.equal(verifyRewardEvent(user, 'rare_achievement_first_boss').ok, true);
  });
});

describe('crafting materials', () => {
  const {
    ensureUserMaterials,
    addMaterial,
    canPayMaterials,
    payMaterials,
    rollBossChestLoot,
    rollBossChestType,
    openBossChest,
    getRecipeById,
    isBossChestId,
  } = require('../materials');
  const { backpackAddItem } = require('../backpack');
  const { defaultMaterialsMap } = require('../craft-config');

  it('ensureUserMaterials initializes all keys', () => {
    const user = {};
    ensureUserMaterials(user);
    assert.equal(Object.keys(user.materials).length, 12);
    assert.equal(user.materials.iron_ore, 0);
    assert.equal(user.materials.dark_relic, 0);
  });

  it('rollBossChestLoot returns material drops', () => {
    const drops = rollBossChestLoot('boss_common_chest');
    assert.ok(Array.isArray(drops));
    assert.ok(drops.length >= 2);
    assert.ok(drops.every((d) => d.materialId && d.count > 0));
  });

  it('openBossChest adds materials and removes chest', () => {
    const user = { backpackItems: {}, materials: {} };
    ensureUserMaterials(user);
    backpackAddItem(user, 'chest', 'boss_common_chest', 1);
    const result = openBossChest(user, 'boss_common_chest');
    assert.equal(result.ok, true);
    assert.ok(result.drops.length > 0);
    const total = Object.values(user.materials).reduce((s, v) => s + v, 0);
    assert.ok(total > 0);
  });

  it('material craft recipe costs are payable', () => {
    const user = { materials: defaultMaterialsMap() };
    const recipe = getRecipeById('iron_sword');
    assert.ok(recipe);
    addMaterial(user, 'iron_ore', 10);
    addMaterial(user, 'wood_mat', 5);
    assert.equal(canPayMaterials(user, recipe.cost), true);
    payMaterials(user, recipe.cost);
    assert.equal(user.materials.iron_ore, 0);
    assert.equal(user.materials.wood_mat, 0);
  });

  it('rollBossChestType returns valid chest id', () => {
    const id = rollBossChestType('world');
    assert.ok(['boss_common_chest', 'boss_rare_chest', 'boss_epic_chest'].includes(id));
  });

  it('isBossChestId recognizes boss chest ids', () => {
    assert.equal(isBossChestId('boss_common_chest'), true);
    assert.equal(isBossChestId('wood'), false);
  });
});

describe('hero stat upgrades', () => {
  const {
    defaultStatLevels,
    ensureHeroStatLevels,
    upgradeCostFor,
    getStatBonusValue,
    applyStatLevelsToStats,
    battleExtrasFromStatLevels,
  } = require('../hero-stats');
  const { canPayCost, payCost, normalizeUserResources } = require('../resources');

  it('ensureHeroStatLevels migrates missing fields', () => {
    const hero = { level: 1, base: { str: 10, int: 10, sta: 10, agi: 10, acc: 10 } };
    ensureHeroStatLevels(hero);
    assert.equal(hero.statLevels.attack, 1);
    assert.equal(hero.statLevels.critDamage, 1);
  });

  it('upgradeCostFor grows with level', () => {
    const c1 = upgradeCostFor('attack', 1);
    const c2 = upgradeCostFor('attack', 2);
    assert.equal(c1.gold, 100);
    assert.equal(c1.iron, 20);
    assert.ok(c2.gold > c1.gold);
    assert.ok(c2.iron > c1.iron);
  });

  it('attack upgrade increases str in combat stats', () => {
    const hero = {
      level: 1, stars: 1,
      base: { str: 20, int: 10, sta: 10, agi: 10, acc: 10 },
      expertise: { str: 0, int: 0, sta: 0, agi: 0, acc: 0 },
      statLevels: { ...defaultStatLevels(), attack: 3 },
    };
    const base = { str: 20, int: 10, sta: 10, agi: 10, acc: 10 };
    const upgraded = applyStatLevelsToStats(base, hero.statLevels);
    assert.ok(upgraded.str > base.str);
    assert.equal(getStatBonusValue('attack', 3), 15);
  });

  it('battle extras include defense and crit bonuses', () => {
    const lv = { ...defaultStatLevels(), defense: 5, critChance: 4 };
    const extras = battleExtrasFromStatLevels(lv);
    assert.ok(extras.statBonuses.defensePct > 0);
    assert.ok(extras.critChanceBonus > 0);
  });

  it('payCost prevents negative resources', () => {
    const user = { resources: { gold: 50, wood: 0, stone: 0, crystals: 0, iron: 0, summonCards: 0 } };
    normalizeUserResources(user);
    const cost = { gold: 100, iron: 20 };
    assert.equal(canPayCost(user, cost), false);
    user.resources.gold = 200;
    user.resources.iron = 30;
    assert.equal(canPayCost(user, cost), true);
    payCost(user, cost);
    assert.equal(user.resources.gold, 100);
    assert.equal(user.resources.iron, 10);
  });
});
describe('hero expertise (resource costs)', () => {
  const {
    expertiseCostFor,
    scaleExpertiseCost,
    expertiseResetCrystalCost,
    EXPERTISE_MAX_PER_STAT,
  } = require('../expertise-config');

  it('expertiseCostFor grows per point', () => {
    const c0 = expertiseCostFor('str', 0);
    const c3 = expertiseCostFor('str', 3);
    assert.equal(c0.gold, 120);
    assert.equal(c0.iron, 10);
    assert.ok(c3.gold > c0.gold);
    assert.ok(c3.iron > c0.iron);
  });

  it('int uses crystals, sta uses wood', () => {
    assert.ok(expertiseCostFor('int', 0).crystals >= 2);
    assert.ok(expertiseCostFor('sta', 0).wood >= 12);
    assert.equal(expertiseCostFor('agi', 0).stone, 10);
  });

  it('training discount reduces gold cost', () => {
    const raw = expertiseCostFor('acc', 2);
    const discounted = scaleExpertiseCost(raw, 0.1);
    assert.ok(discounted.gold < raw.gold);
  });

  it('reset cost scales with spent points', () => {
    assert.equal(expertiseResetCrystalCost(0), 20);
    assert.ok(expertiseResetCrystalCost(5) > expertiseResetCrystalCost(2));
    assert.equal(EXPERTISE_MAX_PER_STAT, 10);
  });
});
describe('load-env', () => {
  const fs = require('fs');
  const path = require('path');
  const { loadEnvFile } = require('../load-env');

  it('loads SOLANA_TOKEN_MINT from env file without overriding existing env', () => {
    const tmp = path.join(__dirname, '.tmp-test.env');
    fs.writeFileSync(tmp, 'SOLANA_TOKEN_MINT=test_mint_from_file\nSOLANA_TOKEN_SYMBOL=TEST\n');
    const prevMint = process.env.SOLANA_TOKEN_MINT;
    const prevSym = process.env.SOLANA_TOKEN_SYMBOL;
    delete process.env.SOLANA_TOKEN_MINT;
    delete process.env.SOLANA_TOKEN_SYMBOL;
    try {
      const n = loadEnvFile(tmp);
      assert.ok(n >= 2);
      assert.equal(process.env.SOLANA_TOKEN_MINT, 'test_mint_from_file');
      process.env.SOLANA_TOKEN_MINT = 'preset';
      loadEnvFile(tmp);
      assert.equal(process.env.SOLANA_TOKEN_MINT, 'preset');
    } finally {
      fs.unlinkSync(tmp);
      if (prevMint === undefined) delete process.env.SOLANA_TOKEN_MINT;
      else process.env.SOLANA_TOKEN_MINT = prevMint;
      if (prevSym === undefined) delete process.env.SOLANA_TOKEN_SYMBOL;
      else process.env.SOLANA_TOKEN_SYMBOL = prevSym;
    }
  });
});

describe('solana config', () => {
  const { getSolanaConfig } = require('../solana-config');

  it('enabled when SOLANA_TOKEN_MINT is set', () => {
    const prev = process.env.SOLANA_TOKEN_MINT;
    process.env.SOLANA_TOKEN_MINT = '8s8zKRRZnSi6o7PGh9SYhQ1LB5u9FkJqCBjDM8S5i4p9';
    try {
      const cfg = getSolanaConfig();
      assert.equal(cfg.enabled, true);
      assert.equal(cfg.tokenSymbol, 'BLOOD');
      assert.equal(cfg.network, 'devnet');
    } finally {
      if (prev === undefined) delete process.env.SOLANA_TOKEN_MINT;
      else process.env.SOLANA_TOKEN_MINT = prev;
    }
  });
});

describe('solana runtime dependencies', () => {
  it('loads CommonJS Solana modules', () => {
    assert.equal(typeof require('@solana/web3.js').Connection, 'function');
    assert.equal(typeof require('@solana/spl-token').getAccount, 'function');
    assert.equal(typeof require('bs58').decode, 'function');
  });

  it('decodes existing treasury secret formats without exposing the key', () => {
    const { Keypair } = require('@solana/web3.js');
    const bs58 = require('bs58');
    const { decodeTreasurySecret } = require('../solana-service');
    const secret = Keypair.generate().secretKey;
    const json = JSON.stringify(Array.from(secret));
    const formats = [
      json,
      JSON.stringify(json),
      Array.from(secret).join(','),
      bs58.encode(secret),
      Buffer.from(secret).toString('base64'),
    ];

    for (const value of formats) {
      assert.deepEqual(Buffer.from(decodeTreasurySecret(value)), Buffer.from(secret));
    }
    assert.throws(() => decodeTreasurySecret('not-a-valid-key'));
  });
});

describe('economy features', () => {
  const {
    migrateMaterialKeys,
    reforgeCommonMaterials,
    sellMaterials,
    dustExchange,
    simulateEconomyDays,
    dustPerCard,
  } = require('../economy-features');

  it('migrates wood material key to wood_mat', () => {
    const user = { materials: { wood: 12, iron_ore: 1 } };
    migrateMaterialKeys(user);
    assert.equal(user.materials.wood_mat, 12);
    assert.equal(user.materials.wood, undefined);
  });

  it('reforge consumes 5 common materials', () => {
    const user = { materials: { iron_ore: 10 } };
    const r = reforgeCommonMaterials(user, 'iron_ore', 1);
    assert.equal(r.ok, true);
    assert.equal(user.materials.iron_ore, 5);
  });

  it('dust exchange grants meaningful weekly reward', () => {
    const user = { heroDust: 2000, resources: { gold: 0, crystals: 0, summonCards: 0 }, dustExchangeWeek: '' };
    const r = dustExchange(user);
    assert.equal(r.ok, true);
    assert.ok(r.reward.crystals >= 20);
    assert.ok(r.reward.summonCards >= 1);
    assert.equal(user.resources.crystals, r.reward.crystals);
  });

  it('simulateEconomyDays returns projection', () => {
    const r = simulateEconomyDays(7);
    assert.ok(r.passiveGold > 0);
    assert.ok(r.bottlenecks.includes('crystals'));
  });

  it('dustPerCard scales by tier', () => {
    assert.equal(dustPerCard({ maxStars: 5, tier: 2 }), 15);
    assert.equal(dustPerCard({ maxStars: 5, tier: 4 }), 25);
  });
});

describe('hero balance mods', () => {
  const { getHeroBalanceMods } = require('../hero-balance');

  it('returns neutral defaults for unknown heroes', () => {
    const mods = getHeroBalanceMods('unknown_hero');
    assert.equal(mods.damageMult, 1);
    assert.equal(mods.hpMult, 1);
    assert.equal(mods.healMult, 1);
  });

  it('applies targeted outlier tuning', () => {
    const archer = getHeroBalanceMods('ash_village_archer');
    const chrono = getHeroBalanceMods('bloodglass_chronomancer');
    const warden = getHeroBalanceMods('dragonblood_warden');
    assert.ok(archer.damageMult > 1);
    assert.ok(chrono.damageMult > 1);
    assert.ok(warden.healMult < 1);
  });
});

describe('hero power', () => {
  const { computeUserPower, heroCombatPower, heroCombatRating, weightedStatsPower, statLevelsPower } = require('../hero-power');
  const { defaultStatLevels } = require('../hero-stats');

  const statsAtLevel = (h) => h.stats || h.base;

  it('includes stat level upgrades in hero power', () => {
    const hero = {
      level: 1,
      stars: 1,
      base: { str: 20, int: 10, sta: 10, agi: 10, acc: 10 },
      statLevels: { ...defaultStatLevels(), defense: 5, critChance: 4 },
    };
    const basePow = heroCombatPower(hero, statsAtLevel(hero));
    assert.ok(statLevelsPower(hero.statLevels) > 0);
    assert.ok(basePow > 60);
  });

  it('weighted combat rating follows combat-engine core weights', () => {
    const bruiser = { str: 30, int: 10, sta: 10, agi: 10, acc: 10 };
    const tank = { str: 10, int: 10, sta: 30, agi: 10, acc: 10 };
    assert.ok(weightedStatsPower(bruiser) > weightedStatsPower(tank));
  });

  it('computeUserPower adds equipment to heroes', () => {
    const user = {
      heroes: [{
        level: 1, stars: 1,
        base: { str: 20, int: 10, sta: 10, agi: 10, acc: 10 },
        statLevels: defaultStatLevels(),
        stats: { str: 20, int: 10, sta: 10, agi: 10, acc: 10 },
      }],
    };
    const empty = computeUserPower(user, statsAtLevel, () => ({}));
    const withGear = computeUserPower(user, statsAtLevel, () => ({
      weapon: { bonus: { str: 10, int: 0, sta: 0, agi: 0, acc: 0 } },
    }));
    assert.ok(withGear.total > empty.total);
    assert.equal(withGear.equipment, 30);
    assert.ok(withGear.combatRating > empty.combatRating);
    assert.ok(heroCombatRating(user.heroes[0], statsAtLevel(user.heroes[0])) >= heroCombatPower(user.heroes[0], statsAtLevel(user.heroes[0])));
  });
});

describe('starter heroes', () => {
  const {
    ensureStarterHeroes,
    ensureActiveHero,
    ensureActiveSquad,
    ensureBattleTeam,
    updateBattleTeam,
    resolveBattleTeamUids,
  } = require('../starter-heroes');

  function mockDeps() {
    const templates = [
      { id: 'bloodline_militia_spearman', name: 'A', maxStars: 5, tier: 2, base: { str: 10, int: 10, sta: 10, agi: 10, acc: 10 } },
      { id: 'ash_village_archer', name: 'B', maxStars: 5, tier: 2, base: { str: 10, int: 10, sta: 10, agi: 10, acc: 10 } },
      { id: 'candle_acolyte', name: 'C', maxStars: 5, tier: 2, base: { str: 10, int: 10, sta: 10, agi: 10, acc: 10 } },
    ];
    const byId = Object.fromEntries(templates.map((t) => [t.id, t]));
    return {
      getTemplateById: (id) => byId[id] || null,
      starterTemplateIds: templates.map((t) => t.id),
      addHeroToUser: (user, template) => {
        const hero = {
          uid: `${template.id}_test`,
          templateId: template.id,
          name: template.name,
          maxStars: template.maxStars,
          stars: 1,
          level: 1,
          base: template.base,
          statLevels: { str: 0, int: 0, sta: 0, agi: 0, acc: 0 },
        };
        user.heroes.push(hero);
        return hero;
      },
    };
  }

  it('grants 3 starters when heroes empty', () => {
    const user = { heroes: [] };
    const pulls = ensureStarterHeroes(user, mockDeps());
    assert.equal(user.heroes.length, 3);
    assert.ok(pulls);
    assert.equal(user.starterGranted, true);
  });

  it('does not duplicate starters on second call', () => {
    const user = { heroes: [] };
    const deps = mockDeps();
    ensureStarterHeroes(user, deps);
    const second = ensureStarterHeroes(user, deps);
    assert.equal(user.heroes.length, 3);
    assert.equal(second, null);
  });

  it('sets activeHeroId and activeSquad', () => {
    const user = { heroes: [] };
    ensureStarterHeroes(user, mockDeps());
    ensureActiveHero(user);
    ensureBattleTeam(user);
    assert.ok(user.activeHeroId);
    assert.equal(user.activeSquad.filter(Boolean).length, 3);
    assert.equal(user.battleTeam.length, 3);
  });

  it('migrates activeSquad into battleTeam', () => {
    const user = {
      heroes: [
        { uid: 'a', templateId: 'a' },
        { uid: 'b', templateId: 'b' },
        { uid: 'c', templateId: 'c' },
      ],
      activeSquad: ['a', 'b', null],
    };
    ensureBattleTeam(user);
    assert.deepEqual(user.battleTeam, ['a', 'b']);
    assert.deepEqual(user.activeSquad, ['a', 'b', null]);
  });

  it('updateBattleTeam enforces max 3 and ownership', () => {
    const user = {
      heroes: [
        { uid: 'a', templateId: 'a' },
        { uid: 'b', templateId: 'b' },
        { uid: 'c', templateId: 'c' },
        { uid: 'd', templateId: 'd' },
      ],
      battleTeam: [],
    };
    const ok = updateBattleTeam(user, ['a', 'b', 'c']);
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.battleTeam, ['a', 'b', 'c']);

    const tooMany = updateBattleTeam(user, ['a', 'b', 'c', 'd']);
    assert.equal(tooMany.ok, false);
    assert.equal(tooMany.code, 'MAX_TEAM_SIZE_3');

    const locked = updateBattleTeam(user, ['ghost']);
    assert.equal(locked.ok, false);
    assert.equal(locked.code, 'HERO_NOT_UNLOCKED');
  });

  it('resolveBattleTeamUids fills from owned heroes', () => {
    const user = {
      heroes: [
        { uid: 'a', templateId: 'a' },
        { uid: 'b', templateId: 'b' },
      ],
      battleTeam: [],
    };
    const team = resolveBattleTeamUids(user);
    assert.deepEqual(team, ['a', 'b']);
  });
});

describe('tower win-rate simulator', () => {
  const { runTowerWinRateSim, buildReferencePlayerTeam } = require('../tower-winrate-sim');
  const { buildSuperMonsterTeam } = require('../pve-bosses');
  const { simulateBattle } = require('../combat-engine');

  it('reference team has positive HP and damage', () => {
    const team = buildReferencePlayerTeam(10);
    assert.equal(team.length, 3);
    assert.ok(team.every((h) => h.maxHp > 500));
  });

  it('F10 boss HP is in target band (~8k–16k)', () => {
    const boss = buildSuperMonsterTeam(10, 10)[0];
    assert.ok(boss.maxHp >= 8000, `boss HP too low: ${boss.maxHp}`);
    assert.ok(boss.maxHp <= 16000, `boss HP too high: ${boss.maxHp}`);
    assert.ok(boss.weeklyModifier?.id);
  });

  it('simulateBattle returns winner and team results', () => {
    const team = buildReferencePlayerTeam(10);
    const enemies = buildSuperMonsterTeam(10, 10);
    const result = simulateBattle(team, enemies);
    assert.ok(['A', 'B', 'draw'].includes(result.winner));
    assert.ok(result.teamAResult.length === 3);
    assert.ok(result.log.length > 0);
  });

  it('seeded battle simulation is reproducible', () => {
    const { simulateBattle } = require('../combat-engine');
    const { buildSuperMonsterTeam } = require('../pve-bosses');
    const { buildReferencePlayerTeam } = require('../tower-winrate-sim');
    const team = buildReferencePlayerTeam(10);
    const enemies = buildSuperMonsterTeam(10, 10);
    const a = simulateBattle(team, enemies, null, { seed: 'audit-seed-1' });
    const b = simulateBattle(team, enemies, null, { seed: 'audit-seed-1' });
    assert.equal(a.winner, b.winner);
    assert.equal(a.log.length, b.log.length);
  });

  it('monte-carlo F10 win rate is in playable band (45–80%)', () => {
    const report = runTowerWinRateSim({ floors: [10], runs: 400, playerLevel: 10 });
    const row = report.byFloor[10];
    assert.ok(row.winRate >= 45, `win rate too low: ${row.winRate}%`);
    assert.ok(row.winRate <= 80, `win rate too high: ${row.winRate}%`);
  });
});

describe('hero catalog migration', () => {
  const { migrateUserHeroData } = require('../hero-migration');

  it('maps legacy templateIds to 2D catalog heroes', () => {
    const heroesConfig = require('../../shared/heroes-config.json');
    const validIds = new Set(heroesConfig.heroes.map((h) => h.heroId));
    const heroNameById = Object.fromEntries(heroesConfig.heroes.map((h) => [h.heroId, h.name]));
    const portraitById = Object.fromEntries(heroesConfig.heroes.map((h) => [h.heroId, h.portrait]));
    const templatesById = Object.fromEntries(
      heroesConfig.heroes.map((h) => [h.heroId, {
        id: h.heroId,
        name: h.name,
        maxStars: h.maxStars,
        element: h.backendElement,
        base: h.base,
        portrait: h.portrait,
        skills: h.skills,
      }]),
    );
    const user = {
      heroMigrationVersion: 0,
      heroes: [{ uid: 'old_1', templateId: 'bronislav', name: 'Old', image: '/images/heroes/bronislav.webp' }],
      heroShards: { bronislav: 5, zhdan: 2 },
      backpackItems: { 'card:istoma': 1 },
      lordAvatarTemplateId: 'ledyanaya_strazha',
      battleTeam: ['old_1'],
      activeHeroId: 'old_1',
    };
    migrateUserHeroData(user, { validIds, heroNameById, portraitById, templatesById });
    assert.equal(user.heroes[0].templateId, 'bloodline_militia_spearman');
    assert.equal(user.heroShards.bloodline_militia_spearman, 5);
    assert.equal(user.heroShards.ash_village_archer, 2);
    assert.equal(user.backpackItems['card:candle_acolyte'], 1);
    assert.equal(user.lordAvatarTemplateId, 'grave_mist_adept');
    assert.equal(user.heroMigrationVersion, 4);
    assert.ok(user.heroes[0].skills?.length >= 1);
    assert.match(user.heroes[0].skills[0].name, /Village Guard|Spear|Hold/i);
  });

  it('v4 remaps legacy templateIds without deleting roster', () => {
    const heroesConfig = require('../../shared/heroes-config.json');
    const validIds = new Set(heroesConfig.heroes.map((h) => h.heroId));
    const heroNameById = Object.fromEntries(heroesConfig.heroes.map((h) => [h.heroId, h.name]));
    const portraitById = Object.fromEntries(heroesConfig.heroes.map((h) => [h.heroId, h.portrait]));
    const templatesById = Object.fromEntries(
      heroesConfig.heroes.map((h) => [h.heroId, {
        id: h.heroId,
        name: h.name,
        maxStars: h.maxStars,
        element: h.backendElement,
        base: h.base,
        portrait: h.portrait,
        skills: h.skills,
      }]),
    );
    const user = {
      heroMigrationVersion: 2,
      heroes: [
        { uid: 'x1', templateId: 'bronislav', name: 'Old', skills: [{ slot: 1, name: 'Legacy', level: 2 }] },
        { uid: 'x2', templateId: 'bloodline_militia_spearman', name: 'Old name', skills: [{ slot: 1, name: 'Legacy', level: 1 }] },
      ],
    };
    migrateUserHeroData(user, { validIds, heroNameById, portraitById, templatesById });
    assert.equal(user.heroMigrationVersion, 4);
    assert.equal(user.heroes.length, 2);
    assert.equal(user.heroes[0].templateId, 'bloodline_militia_spearman');
    assert.equal(user.heroes[1].templateId, 'bloodline_militia_spearman');
    const spear = user.heroes.find((h) => h.uid === 'x2');
    assert.ok(spear);
    assert.notEqual(spear.skills[0].name, 'Legacy');
    assert.equal(spear.skills[0].level, 1);
  });

  it('reconcileHeroRoster never deletes unknown catalog heroes', () => {
    const { reconcileHeroRoster } = require('../hero-migration');
    const heroesConfig = require('../../shared/heroes-config.json');
    const validIds = new Set(heroesConfig.heroes.map((h) => h.heroId));
    const ctx = {
      validIds,
      heroNameById: Object.fromEntries(heroesConfig.heroes.map((h) => [h.heroId, h.name])),
      portraitById: Object.fromEntries(heroesConfig.heroes.map((h) => [h.heroId, h.portrait])),
      templatesById: Object.fromEntries(heroesConfig.heroes.map((h) => [h.heroId, {
        id: h.heroId, name: h.name, maxStars: h.maxStars, element: h.backendElement,
        base: h.base, portrait: h.portrait, skills: h.skills,
      }])),
    };
    const user = {
      heroMigrationVersion: 4,
      heroes: [
        { uid: 'keep1', templateId: 'future_hero_xyz', name: 'Future', skills: [] },
        { uid: 'keep2', templateId: 'bloodline_militia_spearman', name: 'Spear', skills: [] },
      ],
    };
    reconcileHeroRoster(user, ctx);
    assert.equal(user.heroes.length, 2);
    assert.equal(user.heroes[0].templateId, 'future_hero_xyz');
  });
});

describe('asset guard', () => {
  const { runAssetGuard } = require('../asset-guard');
  const heroesConfig = require('../../shared/heroes-config.json');

  it('all catalog heroes and scene backgrounds exist on disk', () => {
    const report = runAssetGuard(heroesConfig);
    assert.equal(report.ok, true, `missing assets: heroes=${report.heroAudit.missing.length} bg=${report.bgAudit.missing.length}`);
  });
});

describe('account talents (blood rubies)', () => {
  const {
    ensureAccountExpertise,
    defaultAccountExpertise,
    talentUpgradeCost,
    upgradeAccountTalent,
    applyAccountTalentsToStats,
    accountTalentBattleExtras,
    scaleRewardsByAccountTalents,
    rollBloodRubyDrop,
    publicAccountTalentsState,
    TALENT_MAX_LEVEL,
  } = require('../account-talents');

  it('ensureAccountExpertise migrates missing fields', () => {
    const user = { id: 'u1', heroes: [] };
    ensureAccountExpertise(user);
    assert.equal(user.bloodRubies, 0);
    assert.deepEqual(user.expertise, defaultAccountExpertise());
  });

  it('talentUpgradeCost grows from 100', () => {
    assert.equal(talentUpgradeCost(0), 100);
    assert.ok(talentUpgradeCost(5) > talentUpgradeCost(0));
  });

  it('upgradeAccountTalent spends rubies and levels up', () => {
    const user = { id: 'u2', heroes: [], bloodRubies: 500, expertise: defaultAccountExpertise() };
    const r = upgradeAccountTalent(user, 'power');
    assert.equal(r.ok, true);
    assert.equal(user.expertise.power, 1);
    assert.equal(user.bloodRubies, 400);
  });

  it('upgradeAccountTalent rejects when not enough rubies', () => {
    const user = { id: 'u3', heroes: [], bloodRubies: 10, expertise: defaultAccountExpertise() };
    const r = upgradeAccountTalent(user, 'power');
    assert.equal(r.ok, false);
    assert.match(r.error, /Недостаточно/);
  });

  it('applyAccountTalentsToStats boosts str and sta', () => {
    const stats = { str: 100, int: 50, sta: 80, agi: 40, acc: 30 };
    const boosted = applyAccountTalentsToStats(stats, { ...defaultAccountExpertise(), power: 10, vitality: 5 });
    assert.equal(boosted.str, 110);
    assert.equal(boosted.sta, 84);
  });

  it('accountTalentBattleExtras adds crit and defense', () => {
    const extras = accountTalentBattleExtras({ ...defaultAccountExpertise(), defense: 10, critChance: 5, agility: 4, critDamage: 8 });
    assert.equal(extras.statBonuses.defensePct, 0.1);
    assert.equal(extras.critChanceBonus, 0.01);
    assert.equal(extras.equipSpecials.attackSpeed, 0.012);
    assert.equal(extras.equipSpecials.critDamage, 0.08);
  });

  it('scaleRewardsByAccountTalents applies resourceGain', () => {
    const scaled = scaleRewardsByAccountTalents({ gold: 100, wood: 50 }, { ...defaultAccountExpertise(), resourceGain: 10 });
    assert.equal(scaled.gold, 110);
    assert.equal(scaled.wood, 55);
  });

  it('rollBloodRubyDrop returns value for guaranteed contexts', () => {
    const amount = rollBloodRubyDrop('daily_quest', defaultAccountExpertise(), () => 0);
    assert.ok(amount >= 20 && amount <= 50);
  });

  it('publicAccountTalentsState includes upgrade costs', () => {
    const user = { id: 'u4', heroes: [], bloodRubies: 0, expertise: defaultAccountExpertise() };
    const state = publicAccountTalentsState(user);
    assert.equal(state.talents.power.upgradeCost, 100);
    assert.equal(state.talents.power.maxLevel, TALENT_MAX_LEVEL);
  });
});

describe('health payload', () => {
  const { buildHealthPayload, healthStatusCode } = require('../routes/health');

  it('returns 503 when Vercel storage is not ready', () => {
    const code = healthStatusCode({
      ok: false,
      storage: { requiresKvOnVercel: true, ready: false },
    });
    assert.equal(code, 503);
  });

  it('buildHealthPayload exposes storage warning text', async () => {
    const payload = await buildHealthPayload({ users: {}, guildsRef: {}, IS_VERCEL: false });
    assert.equal(typeof payload.storage.warning, 'object'); // null or string
    assert.ok(payload.service === 'age-of-blood-api');
  });
});

describe('territory auto-collect', () => {
  const {
    applyTerritoryAutoCollect,
    territoryAutoCollectPct,
    computeManualCollectAmount,
    publicTerritoryState,
    TERRITORY_MANUAL_COLLECT_BONUS,
  } = require('../territory');

  const helpers = {
    getVipTier: () => ({ bonusIncome: 0 }),
    getResearchEffect: (u, id) => ((u.research && u.research[id]) || 0) * (id === 'excavation' ? 0.07 : 0),
    woodCapFor: () => 8000,
    stoneCapFor: () => 6000,
    normalizeUserResources: (u) => { u.resources = u.resources || {}; },
    normalizeResourceKey: (k) => k,
  };

  it('auto-collect is locked at castle level 1', () => {
    const user = { castleLevel: 1, territory: {}, resources: {}, buildings: { kuznitsa: { level: 1 }, sokrovischnitsa: { level: 1 } } };
    assert.equal(territoryAutoCollectPct(user, helpers), 0);
  });

  it('auto-collect drips resources over time', () => {
    const user = {
      castleLevel: 3,
      research: { excavation: 1 },
      territory: { gold_0: { claimed: true, claimedAt: Date.now() - 3600000, resType: 'gold' } },
      resources: { gold: 0, wood: 100, stone: 100 },
      buildings: { kuznitsa: { level: 2 }, sokrovischnitsa: { level: 2 } },
    };
    const r = applyTerritoryAutoCollect(user, 3600, helpers);
    assert.ok(r.total > 0);
    assert.ok(user.resources.gold > 0);
  });

  it('manual collect includes bonus multiplier', () => {
    const user = {
      castleLevel: 3,
      territory: { gold_0: { claimed: true, claimedAt: Date.now() - 3600000, resType: 'gold' } },
      resources: { wood: 100, stone: 100 },
      buildings: { kuznitsa: { level: 2 }, sokrovischnitsa: { level: 2 } },
      research: {},
    };
    const slot = user.territory.gold_0;
    const base = computeManualCollectAmount(user, slot, 'gold', helpers);
    assert.ok(base > 0);
    assert.equal(TERRITORY_MANUAL_COLLECT_BONUS, 1.15);
    const stats = publicTerritoryState(user, helpers);
    assert.ok(stats.pendingManual >= base);
  });
});

describe('combat v2 mechanics', () => {
  const { simulateBattle } = require('../combat-engine');
  const { resolveSkillBehavior } = require('../skill-behavior');
  const { currentSeasonCombatModifier } = require('../pvp-season');
  const { getMonsterTypeMods } = require('../pve-monsters');

  it('lifesteal heals attacker in combat log or wins', () => {
    const vampire = [{
      name: 'Vamp', stats: { str: 40, int: 10, sta: 30, agi: 10, acc: 12 },
      maxHp: 800, level: 20, lifestealPct: 0.2,
      skills: [{ slot: 1, name: 'Укус', unlockLevel: 1, damagePct: 120, cooldown: 2, level: 5 }],
    }];
    const target = [{
      name: 'Dummy', stats: { str: 10, int: 10, sta: 80, agi: 5, acc: 5 },
      maxHp: 2000, level: 20, skills: [],
    }];
    const result = simulateBattle(vampire, target, null, { seed: 'lifesteal-test' });
    const heals = result.log.filter((e) => e.kind === 'heal' && e.attacker === 'Vamp');
    assert.ok(heals.length > 0 || result.winner === 'A');
  });

  it('mark behavior inferred from skill name', () => {
    const b = resolveSkillBehavior({ name: 'Метка охотника', damagePct: 110 });
    assert.equal(b.mark, true);
  });

  it('team heal behavior inferred from aura text', () => {
    const b = resolveSkillBehavior({ name: 'Аура исцеления', healPct: 20 });
    assert.equal(b.teamHeal, true);
  });

  it('season combat modifier is exposed', () => {
    const mod = currentSeasonCombatModifier();
    assert.ok(mod.id);
    assert.ok(mod.name);
  });

  it('monster type mods differ by species', () => {
    const wolf = getMonsterTypeMods('wolf');
    const slime = getMonsterTypeMods('slime');
    assert.ok(wolf.damageMult > slime.damageMult);
  });
});
