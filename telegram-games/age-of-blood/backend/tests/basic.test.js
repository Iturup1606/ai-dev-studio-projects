/**
 * Basic backend tests — run: node --test backend/tests/
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { validateTelegramInitData } = require('../auth/telegram');
const { signSession, verifySession } = require('../auth/session');
const { buildClaimIdempotencyKey, verifyRewardEvent, defaultMapProgress } = require('../token-events');
const { recordSuccessfulClaim, ensureSolanaUser } = require('../token-economy');

describe('telegram initData validation', () => {
  it('rejects empty initData', () => {
    const r = validateTelegramInitData('', 'bot-token');
    assert.equal(r.ok, false);
  });
});

describe('session tokens', () => {
  it('signs and verifies user session', () => {
    const token = signSession('12345');
    assert.equal(verifySession(token), '12345');
    assert.equal(verifySession('bad.token.here'), null);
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
  it('daily login requires today login', () => {
    const user = {
      id: 'u1',
      lastLoginDay: '1999-01-01',
      solana: {},
    };
    const r = verifyRewardEvent(user, 'season_daily_login', {});
    assert.equal(r.ok, false);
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
    addMaterial(user, 'wood', 5);
    assert.equal(canPayMaterials(user, recipe.cost), true);
    payMaterials(user, recipe.cost);
    assert.equal(user.materials.iron_ore, 0);
    assert.equal(user.materials.wood, 0);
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
