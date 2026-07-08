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

  it('reforge consumes 4 common materials', () => {
    const user = { materials: { iron_ore: 10 } };
    const r = reforgeCommonMaterials(user, 'iron_ore', 1);
    assert.equal(r.ok, true);
    assert.equal(user.materials.iron_ore, 6);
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

  it('weighted combat rating favors STA over raw sum', () => {
    const tankStats = { str: 10, int: 10, sta: 30, agi: 10, acc: 10 };
    const glassStats = { str: 30, int: 10, sta: 10, agi: 10, acc: 10 };
    assert.ok(weightedStatsPower(tankStats) > weightedStatsPower(glassStats));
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
    assert.ok(heroCombatRating(user.heroes[0], statsAtLevel(user.heroes[0])) > heroCombatPower(user.heroes[0], statsAtLevel(user.heroes[0])));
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

  it('F10 boss HP is in softened target band (~6k–12k)', () => {
    const boss = buildSuperMonsterTeam(10, 10)[0];
    assert.ok(boss.maxHp >= 6000, `boss HP too low: ${boss.maxHp}`);
    assert.ok(boss.maxHp <= 12000, `boss HP too high: ${boss.maxHp}`);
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

  it('monte-carlo F10 win rate is neither trivial nor impossible', () => {
    const report = runTowerWinRateSim({ floors: [10], runs: 200, playerLevel: 10 });
    const row = report.byFloor[10];
    assert.ok(row.winRate >= 5, `win rate too low: ${row.winRate}%`);
    assert.ok(row.winRate <= 95, `win rate too high: ${row.winRate}%`);
  });
});

describe('hero catalog migration', () => {
  const { migrateUserHeroData } = require('../hero-migration');

  it('maps legacy templateIds to 2D catalog heroes', () => {
    const heroesConfig = require('../../shared/heroes-config.json');
    const validIds = new Set(heroesConfig.heroes.map((h) => h.heroId));
    const heroNameById = Object.fromEntries(heroesConfig.heroes.map((h) => [h.heroId, h.name]));
    const portraitById = Object.fromEntries(heroesConfig.heroes.map((h) => [h.heroId, h.portrait]));
    const user = {
      heroMigrationVersion: 0,
      heroes: [{ uid: 'old_1', templateId: 'bronislav', name: 'Old', image: '/images/heroes/bronislav.webp' }],
      heroShards: { bronislav: 5, zhdan: 2 },
      backpackItems: { 'card:istoma': 1 },
      lordAvatarTemplateId: 'ledyanaya_strazha',
      battleTeam: ['old_1'],
      activeHeroId: 'old_1',
    };
    migrateUserHeroData(user, { validIds, heroNameById, portraitById });
    assert.equal(user.heroes[0].templateId, 'bloodline_militia_spearman');
    assert.equal(user.heroShards.bloodline_militia_spearman, 5);
    assert.equal(user.heroShards.ash_village_archer, 2);
    assert.equal(user.backpackItems['card:candle_acolyte'], 1);
    assert.equal(user.lordAvatarTemplateId, 'grave_mist_adept');
    assert.equal(user.heroMigrationVersion, 2);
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
