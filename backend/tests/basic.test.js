/**
 * Basic backend tests — run: node --test backend/tests/
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { validateTelegramInitData } = require('../auth/telegram');
const { signSession, verifySession } = require('../auth/session');
const { buildClaimIdempotencyKey, verifyRewardEvent, defaultMapProgress } = require('../token-events');
const { recordSuccessfulClaim, ensureSolanaUser, publicTokenRewards, pendingRewardContext } = require('../token-economy');

describe('telegram initData validation', () => {
  it('rejects empty initData', () => {
    const r = validateTelegramInitData('', 'bot-token');
    assert.equal(r.ok, false);
  });
});

describe('PvE monster catalog', () => {
  const { PVE_MONSTER_STANCES, MONSTER_BASE_STATS, pveMonsterBattleImage } = require('../pve-monsters');
  const HEROES_CFG = require('../../shared/heroes-config.json');
  const heroById = new Map(HEROES_CFG.heroes.map((h) => [h.heroId, h]));

  it('пул подземелья — шесть героев battle-arena (2.1.x: монстры удалены)', () => {
    // Ростер 8 → 6 (2.1.x): ba_celestial и ba_magma убраны — их AoE-наборы
    // складывались в единственное непроходимое трио пула (стены F23/F33,
    // 1–7% побед стартера при 96–100% у соседей). Подробности — в
    // pve-monsters.js у PVE_MONSTER_STANCES.
    assert.deepEqual(PVE_MONSTER_STANCES, [
      'ba_inferno', 'ba_arachnid', 'ba_timewarden', 'ba_shadowpaw',
      'ba_duskblade', 'ba_lich',
    ]);
    for (const id of PVE_MONSTER_STANCES) {
      assert.ok(MONSTER_BASE_STATS[id], `${id}: нет базовых статов`);
      const hero = heroById.get(id);
      assert.ok(hero, `${id}: нет шаблона в heroes-config`);
      assert.ok(hero.skills.length >= 4, `${id}: меньше четырёх навыков`);
      const asset = path.join(__dirname, '..', '..', 'frontend', 'public', hero.battleSide);
      assert.equal(fs.existsSync(asset), true, `${id} battle sprite missing`);
      assert.match(pveMonsterBattleImage(PVE_MONSTER_STANCES.indexOf(id), 0), new RegExp(`/battle-arena/heroes/${id}/`));
    }
  });
});

describe('session tokens', () => {
  it('signs and verifies user session', () => {
    const token = signSession('12345');
    assert.equal(verifySession(token)?.userId, '12345');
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
    assert.equal(auth.userId, 'user_42');
    assert.equal(auth.source, 'session');
    assert.equal(auth.ver, 0);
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
  const { ensureGuestSecret, verifyGuestSecret, verifyGuestInitAccess, isGuestUserId } = require('../guest-auth');

  it('issues and verifies guest secret', () => {
    const user = { id: 'guest_abc123' };
    const secret = ensureGuestSecret(user);
    assert.ok(secret);
    assert.equal(verifyGuestSecret(user, secret).ok, true);
    assert.equal(verifyGuestSecret(user, 'wrong').ok, false);
  });

  it('allows init migration when secret not yet set', () => {
    const user = { id: 'guest_legacy' };
    assert.equal(verifyGuestSecret(user, null).ok, false);
    const init = verifyGuestInitAccess(user, null, { deviceId: 'device-abc' });
    assert.equal(init.ok, true);
    assert.equal(init.migrated, true);
    assert.ok(user.guestSecret);
    assert.equal(user.guestDeviceId, 'device-abc');
  });

  it('rejects legacy migration without device id', () => {
    const user = { id: 'guest_legacy2' };
    const init = verifyGuestInitAccess(user, null, {});
    assert.equal(init.ok, false);
    assert.equal(init.code, 'GUEST_DEVICE_REQUIRED');
  });

  it('rejects legacy migration from wrong device', () => {
    const user = { id: 'guest_legacy3', guestDeviceId: 'device-a' };
    const init = verifyGuestInitAccess(user, null, { deviceId: 'device-b' });
    assert.equal(init.ok, false);
    assert.equal(init.code, 'GUEST_DEVICE_MISMATCH');
  });

  it('requires secret after migration', () => {
    const user = { id: 'guest_x', guestSecret: 'abc123' };
    assert.equal(verifyGuestSecret(user, 'wrong').ok, false);
    assert.equal(verifyGuestSecret(user, 'abc123').ok, true);
  });

  it('detects guest ids', () => {
    assert.equal(isGuestUserId('guest_x'), true);
    assert.equal(isGuestUserId('12345'), false);
  });
});

describe('env guard', () => {
  const { isWeakSessionSecret, getAuthMode } = require('../env-guard');

  it('rejects weak session secrets', () => {
    assert.equal(isWeakSessionSecret(''), true);
    assert.equal(isWeakSessionSecret('short'), true);
    assert.equal(isWeakSessionSecret('dev-session-secret-change-in-production'), true);
    assert.equal(isWeakSessionSecret('a'.repeat(32)), false);
  });

  it('detects auth modes', () => {
    const prevGuest = process.env.AUTH_ALLOW_GUEST;
    const prevTg = process.env.TELEGRAM_BOT_TOKEN;
    try {
      delete process.env.AUTH_ALLOW_GUEST;
      delete process.env.TELEGRAM_BOT_TOKEN;
      assert.equal(getAuthMode(), 'none');
      process.env.AUTH_ALLOW_GUEST = '1';
      assert.equal(getAuthMode(), 'guest');
      process.env.TELEGRAM_BOT_TOKEN = 'x';
      assert.equal(getAuthMode(), 'hybrid');
      delete process.env.AUTH_ALLOW_GUEST;
      assert.equal(getAuthMode(), 'telegram');
    } finally {
      if (prevGuest === undefined) delete process.env.AUTH_ALLOW_GUEST;
      else process.env.AUTH_ALLOW_GUEST = prevGuest;
      if (prevTg === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
      else process.env.TELEGRAM_BOT_TOKEN = prevTg;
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
    // Потолок навыков поднят 5 → 10 (WIP 04.09, SKILL_MAX_LEVEL = 10): уровень
    // 10 попадает в окно перков hasSkillPerk, поэтому этот навык уже получил
    // «−1 ход перезарядки» за 3-й уровень (SKILL_COOLDOWN_LEVEL) и ещё −1 за 7-й
    // (SKILL_COOLDOWN2_LEVEL, 2.1.x) — от него ждём разрыв 3, а контрольный навык
    // 1 уровня с тем же cooldown 5 — разрыв 5.
    attacker.skills = [{ slot: 1, name: 'Heavy Slash', unlockLevel: 1, damagePct: 250, cooldown: 5, level: 10 }];
    const rookie = baseFighter('Rookie');
    rookie.level = 30;
    rookie.skills = [{ slot: 1, name: 'Rookie Slash', unlockLevel: 1, damagePct: 250, cooldown: 5, level: 1 }];
    const defender = { ...baseFighter('Defender', 'B'), skills: [] };
    const result = simulateBattle([attacker, rookie], [defender], null, { seed: 'damage-cooldown' });
    const uses = result.log.filter((e) => e.attacker === 'Attacker' && e.skillName === 'Heavy Slash');
    assert.ok(uses.length > 0);
    if (uses.length > 1) {
      const roundsGap = uses[1].round - uses[0].round;
      assert.ok(roundsGap >= 3, `навык 10 уровня с перками «−1 ход» ×2: разрыв ${roundsGap} < 3`);
    }
    const rookieUses = result.log.filter((e) => e.attacker === 'Rookie' && e.skillName === 'Rookie Slash');
    assert.ok(rookieUses.length > 0);
    if (rookieUses.length > 1) {
      const rookieGap = rookieUses[1].round - rookieUses[0].round;
      assert.ok(rookieGap >= 5, `навык 1 уровня без перков держит cooldown из конфига: разрыв ${rookieGap} < 5`);
    }
  });

  it('pure utility buff skills do not deal fallback damage', () => {
    const { isPureUtilitySkill } = require('../skill-behavior');
    const skill = {
      slot: 4,
      name: 'Foresight',
      desc: 'Raises ally CRIT for 1 turn.',
      unlockLevel: 1,
      damagePct: 0,
      healPct: 0,
      durationTurns: 1,
      cooldown: 0,
      level: 3,
    };
    assert.equal(isPureUtilitySkill(skill), true);

    const buffer = baseFighter('Buffer');
    buffer.level = 50;
    buffer.skills = [skill];
    const enemy = { ...baseFighter('Enemy', 'B'), skills: [] };
    const result = simulateBattle([buffer], [enemy], null, { seed: 'buff-ult-no-dmg' });
    const foresight = result.log.filter((e) => e.skillName === 'Foresight');
    assert.ok(foresight.length > 0);
    assert.ok(foresight.every((e) => e.kind === 'buff' || e.damage === 0));
    assert.equal(foresight.some((e) => e.kind === 'ultimate' && e.damage > 0), false);
  });

  it('taunt utility skill applies without dealing damage', () => {
    const tank = baseFighter('Tank');
    tank.level = 30;
    tank.skills = [{
      slot: 3,
      name: 'Hold the Line',
      desc: 'Raises ally DEF for 1 turn and draws slight threat.',
      unlockLevel: 1,
      damagePct: 0,
      healPct: 0,
      durationTurns: 1,
      cooldown: 0,
      level: 2,
    }];
    const enemy = { ...baseFighter('Enemy', 'B'), skills: [] };
    const result = simulateBattle([tank], [enemy], null, { seed: 'taunt-buff' });
    const buffUses = result.log.filter((e) => e.skillName === 'Hold the Line');
    assert.ok(buffUses.length > 0);
    assert.ok(buffUses.every((e) => !(e.damage > 0)));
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
  const { assertNotClaimed, recordClaim } = require('../anti-cheat/idempotency');

  it('tracks quest progress per day', () => {
    const user = { dailyQuests: null };
    questProgress(user, 'battles', 2);
    const dq = ensureDailyQuests(user);
    assert.equal(dq.progress.battles, 2);
    const publicQ = publicDailyQuests(user);
    assert.ok(publicQ.some((q) => q.id === 'battles3'));
  });

  it('quest claim ids use date field so a new day can claim again', () => {
    const user = { id: 'guest_quest_day', dailyQuests: null, security: { claims: {} } };
    const dq = ensureDailyQuests(user);
    assert.ok(dq.date);
    assert.equal(dq.dayKey, undefined);
    const todayId = `quest_battles3_${dq.date}`;
    const legacyId = 'quest_battles3_today';
    recordClaim(user, 'quest', legacyId, {});
    assert.equal(assertNotClaimed(user, 'quest', legacyId).ok, false);
    assert.equal(assertNotClaimed(user, 'quest', todayId).ok, true);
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

  it('exposes verified event context for claim buttons', () => {
    const user = {
      id: 'u1',
      seasonId: 's1',
      solana: { walletAddress: 'addr', walletVerifiedAt: Date.now(), tokenEvents: {} },
      towerFloor: 10,
    };
    user.solana.tokenEvents['pvp_win:battle_1'] = { eventType: 'pvp_win', eventId: 'battle_1', at: Date.now() };
    assert.deepEqual(pendingRewardContext(user, 'pvp_win_bonus'), { battleId: 'battle_1' });
    const reward = publicTokenRewards(user).find((item) => item.id === 'pvp_win_bonus');
    assert.equal(reward.claimable, true);
    assert.deepEqual(reward.claimContext, { battleId: 'battle_1' });
  });
});

describe('map progress', () => {
  // 1.9.38: три карты независимы — прогресс каждой начинается с нуля, а
  // доступ решает уровень героя (isWorldUnlocked), а не прохождение соседней.
  it('defaultMapProgress открывает все три карты с нулевого этажа', () => {
    const mp = defaultMapProgress();
    assert.equal(mp.forest, 0);
    assert.equal(mp.desert, 0);
    assert.equal(mp.winter, 0);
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
  const { defaultMaterialsMap, MATERIAL_KEYS, MATERIALS_BY_RARITY } = require('../craft-config');

  it('ensureUserMaterials initializes all keys', () => {
    const user = {};
    ensureUserMaterials(user);
    // 1.9.2: 12 крафтовых + событийный осколок мирового босса.
    assert.equal(Object.keys(user.materials).length, MATERIAL_KEYS.length);
    assert.equal(user.materials.iron_ore, 0);
    assert.equal(user.materials.dark_relic, 0);
    assert.equal(user.materials.world_boss_shard, 0);
  });

  it('осколок мирового босса не попадает в случайные пулы материалов', () => {
    // Событийная валюта не должна падать из сундуков и переплавки — иначе её
    // можно фармить в обход самого события.
    for (const [rarity, ids] of Object.entries(MATERIALS_BY_RARITY)) {
      assert.ok(!ids.includes('world_boss_shard'), `осколок попал в пул ${rarity}`);
    }
  });

  it('rollBossChestLoot даёт ОДИН материал стопкой (2.0.27)', () => {
    // Решение владельца: «не все материалы должны падать, а один материал».
    // Раньше сундук бросал 2–4 разных по одному-двум — набор размазывался, и
    // на рецепт, который просит десятки штук ОДНОГО вида, не хватало ничего.
    for (const chestId of ['boss_common_chest', 'boss_rare_chest', 'boss_epic_chest']) {
      for (let i = 0; i < 30; i += 1) {
        const drops = rollBossChestLoot(chestId);
        assert.ok(Array.isArray(drops));
        assert.equal(drops.length, 1, `${chestId}: должен быть ровно один материал`);
        assert.ok(drops[0].materialId && drops[0].count > 0);
      }
    }
  });

  it('объём боссового сундука не упал вместе с разнообразием', () => {
    // Форму меняли, ценность — нет: весь dropCount уходит в один материал.
    const { BOSS_CHEST_TYPES } = require('../craft-config');
    for (const [chestId, chest] of Object.entries(BOSS_CHEST_TYPES)) {
      for (let i = 0; i < 40; i += 1) {
        const [drop] = rollBossChestLoot(chestId);
        assert.ok(
          drop.count >= chest.dropCount.min && drop.count <= chest.dropCount.max,
          `${chestId}: ${drop.count} вне диапазона ${chest.dropCount.min}–${chest.dropCount.max}`,
        );
      }
    }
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
    // Cost-agnostic: grant exactly the recipe cost so this doesn't re-hardcode a price.
    for (const [mat, qty] of Object.entries(recipe.cost)) addMaterial(user, mat, qty);
    assert.equal(canPayMaterials(user, recipe.cost), true);
    payMaterials(user, recipe.cost);
    for (const mat of Object.keys(recipe.cost)) assert.equal(user.materials[mat], 0);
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

describe('crafted consumables', () => {
  const {
    useCraftedItem,
    consumeCraftBuffBattle,
    applyCraftedBuffsToTeam,
    rollBeastLeatherFromBoss,
  } = require('../crafted-items');
  const { backpackAddItem } = require('../backpack');

  it('useCraftedItem consumes backpack item and sets battle buff', () => {
    const user = { backpackItems: {}, craftBuffs: [] };
    backpackAddItem(user, 'crafted', 'sharpening_stone', 1);
    const result = useCraftedItem(user, 'sharpening_stone');
    assert.equal(result.ok, true);
    assert.equal(user.craftBuffs.length, 1);
    assert.equal(user.craftBuffs[0].battlesLeft, 5);
  });

  it('consumeCraftBuffBattle decrements battles remaining', () => {
    const user = { craftBuffs: [{ id: 'blood_amulet', battlesLeft: 2 }] };
    consumeCraftBuffBattle(user);
    assert.equal(user.craftBuffs[0].battlesLeft, 1);
    consumeCraftBuffBattle(user);
    assert.equal(user.craftBuffs.length, 0);
  });

  it('applyCraftedBuffsToTeam boosts fighter damageMult', () => {
    const user = { craftBuffs: [{ id: 'sharpening_stone', battlesLeft: 3 }] };
    const team = [{ name: 'Hero', maxHp: 1000, hp: 1000, stats: { str: 10 }, damageMult: 1 }];
    const buffed = applyCraftedBuffsToTeam(team, user);
    assert.ok(buffed[0].damageMult > 1);
  });

  it('rollBeastLeatherFromBoss only drops on normal tier', () => {
    let normalHits = 0;
    for (let i = 0; i < 200; i++) {
      if (rollBeastLeatherFromBoss('normal') > 0) normalHits += 1;
    }
    assert.ok(normalHits > 0);
    assert.equal(rollBeastLeatherFromBoss('world'), 0);
  });
});

describe('beast leather converter', () => {
  const { convertResourceToMaterial, RESOURCE_MATERIAL_CONVERTERS } = require('../economy-features');
  const { ECON_SCALE } = require('../economy');

  it('gold converter targets beast_leather', () => {
    assert.equal(RESOURCE_MATERIAL_CONVERTERS.gold.materialId, 'beast_leather');
    const plan = convertResourceToMaterial({}, 'gold', 1);
    assert.equal(plan.ok, true);
    assert.equal(plan.materialId, 'beast_leather');
    assert.equal(plan.totalRes, 800 * ECON_SCALE);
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
    // 1.9.14 (решение владельца): характеристики стоят ТОЛЬКО алмазы, первая
    // покупка 50 (крит-шанс 100). Золото и мягкие ресурсы из цены убраны — до
    // этого строка стоила gold 1500 + iron 300 и цены нельзя было сравнить.
    assert.deepEqual(Object.keys(c1), ['crystals']);
    assert.equal(c1.crystals, 50);
    assert.equal(upgradeCostFor('critChance', 1).crystals, 100);
    assert.ok(c2.crystals > c1.crystals);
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
    // 2.0.21: шаг атаки поднят 5 → 50 (на максимуме ~2500, как у здоровья).
    // 2.0.27: считается с ВТОРОГО уровня — первый это база, иначе невложенный
    // герой получал бы прибавку даром (см. ZERO_AT_FIRST_LEVEL в hero-stats).
    assert.equal(getStatBonusValue('attack', 3), 100);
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
    // 1.5.8: 1-й уровень = 150K золота (было 14K, +50%), вторичный = 1200×ECON_SCALE.
    assert.equal(c0.gold, 150000);
    assert.equal(c0.iron, 12000);
    assert.ok(c3.gold > c0.gold);
    assert.ok(c3.iron > c0.iron);
  });

  it('вторичный ресурс — мягкий (int переведён с алмазов на камень)', () => {
    // 1.5.8: экспертиза больше не берёт алмазы; int теперь на камне.
    assert.ok(!expertiseCostFor('int', 0).crystals);
    assert.ok(expertiseCostFor('int', 0).stone >= 12000);
    assert.ok(expertiseCostFor('sta', 0).wood >= 12000);
    assert.equal(expertiseCostFor('agi', 0).stone, 12000);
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

  const KEYS = ['SOLANA_NETWORK', 'SOLANA_RPC_URL', 'SOLANA_TOKEN_MINT', 'SOLANA_TREASURY_SECRET_KEY'];
  function snapshot() {
    const s = {};
    KEYS.forEach((k) => { s[k] = process.env[k]; });
    return s;
  }
  function restore(s) {
    KEYS.forEach((k) => {
      if (s[k] === undefined) delete process.env[k];
      else process.env[k] = s[k];
    });
  }

  it('enabled on mainnet-beta with RPC + mint set', () => {
    const prev = snapshot();
    process.env.SOLANA_NETWORK = 'mainnet-beta';
    process.env.SOLANA_RPC_URL = 'https://rpc.example.com';
    process.env.SOLANA_TOKEN_MINT = '8s8zKRRZnSi6o7PGh9SYhQ1LB5u9FkJqCBjDM8S5i4p9';
    try {
      const cfg = getSolanaConfig();
      assert.equal(cfg.enabled, true);
      assert.equal(cfg.isMainnet, true);
      assert.equal(cfg.network, 'mainnet-beta');
      assert.equal(cfg.tokenSymbol, 'BLOOD');
      assert.equal(cfg.unavailableReason, null);
    } finally {
      restore(prev);
    }
  });

  it('safely disabled (no crash) when Mainnet mint/RPC are missing', () => {
    const prev = snapshot();
    process.env.SOLANA_NETWORK = 'mainnet-beta';
    delete process.env.SOLANA_RPC_URL;
    delete process.env.SOLANA_TOKEN_MINT;
    try {
      const cfg = getSolanaConfig();
      assert.equal(cfg.enabled, false);
      assert.equal(cfg.payoutsEnabled, false);
      assert.equal(cfg.unavailableReason, 'rpc_missing');
    } finally {
      restore(prev);
    }
  });

  it('never falls back to a public devnet RPC', () => {
    const prev = snapshot();
    process.env.SOLANA_NETWORK = 'mainnet-beta';
    delete process.env.SOLANA_RPC_URL;
    try {
      const cfg = getSolanaConfig();
      assert.equal(cfg.rpcUrl, '');
      assert.ok(!/devnet/.test(cfg.rpcUrl));
    } finally {
      restore(prev);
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
    // 2.0.21 (аудит): начисление переехало в роут, к ресурсному леджеру — здесь
    // остаётся списание пыли и состав награды. Прямая запись в профиль не
    // попадала в журнал экономики: недельный обмен был невидим в отчётах.
    assert.deepEqual(r.grant, r.reward, 'состав выдачи должен уехать в роут целиком');
    assert.equal(user.heroDust, 200, 'пыль обязана списаться здесь же (2000 − 1800)');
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
    const archer = getHeroBalanceMods('ba_silverwind');
    const chrono = getHeroBalanceMods('ba_timewarden');
    const warden = getHeroBalanceMods('ba_grimhorn');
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

  it('computeUserPower adds equipment to heroes (1.7.0: per-hero gear, counted once)', () => {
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
      'h1:weapon': { bonus: { str: 10, int: 0, sta: 0, agi: 0, acc: 0 } },
    }));
    assert.ok(withGear.total > empty.total);
    // 1.7.0: экипировка персональная — предмет действует только на носителя,
    // в рейтинге учитывается ОДИН раз (множитель ×размер отряда упразднён).
    assert.equal(withGear.equipment, 30);
    assert.equal(withGear.equipmentPerHero, 30);
    assert.equal(withGear.equipmentTeamSize, 1);
    assert.ok(withGear.combatRating > empty.combatRating);
    assert.ok(heroCombatRating(user.heroes[0], statsAtLevel(user.heroes[0])) >= heroCombatPower(user.heroes[0], statsAtLevel(user.heroes[0])));
  });

  it('computeUserPower суммирует предметы разных носителей по одному разу', () => {
    const user = {
      battleTeam: ['a', 'b'],
      heroes: [{
        uid: 'a', level: 1, stars: 1,
        base: { str: 20, int: 10, sta: 10, agi: 10, acc: 10 },
        statLevels: defaultStatLevels(),
        stats: { str: 20, int: 10, sta: 10, agi: 10, acc: 10 },
      }],
    };
    const withGear = computeUserPower(user, statsAtLevel, () => ({
      'a:weapon': { bonus: { str: 10, int: 0, sta: 0, agi: 0, acc: 0 } },
      'b:weapon': { bonus: { str: 10, int: 0, sta: 0, agi: 0, acc: 0 } },
    }));
    // Два носителя × меч (+10 str) = 2 × 30, без дополнительного ×teamSize.
    assert.equal(withGear.equipment, 60);
    assert.equal(withGear.equipmentTeamSize, 1);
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
      { id: 'ba_dawnguard', name: 'A', maxStars: 5, tier: 2, base: { str: 10, int: 10, sta: 10, agi: 10, acc: 10 } },
      { id: 'ba_silverwind', name: 'B', maxStars: 5, tier: 2, base: { str: 10, int: 10, sta: 10, agi: 10, acc: 10 } },
      { id: 'ba_dawnacolyte', name: 'C', maxStars: 5, tier: 2, base: { str: 10, int: 10, sta: 10, agi: 10, acc: 10 } },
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

// Монте-карло коридоры башни пиним к нейтральной неделе (armor_break — без
// on-hit статуса и hp/dmg множителей): иначе win rate и HP босса зависели от
// календарной недели weekly-модификатора (frost_slow просаживал F10 до ~47%,
// F30 до ~9% при коридорах 75–90% и 20–60%).
const BOSS_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const NEUTRAL_BOSS_WEEK_NOW = (() => {
  const { WEEKLY_BOSS_MODIFIERS } = require('../pve-bosses');
  const idx = WEEKLY_BOSS_MODIFIERS.findIndex((m) => m.id === 'armor_break');
  return idx * BOSS_WEEK_MS; // week № idx → week % modifiers.length === idx
})();

describe('tower win-rate simulator', () => {
  const { runTowerWinRateSim, buildReferencePlayerTeam } = require('../tower-winrate-sim');
  const { buildSuperMonsterTeam } = require('../pve-bosses');
  const { simulateBattle } = require('../combat-engine');

  it('reference team has positive HP and damage', () => {
    const team = buildReferencePlayerTeam(10);
    assert.equal(team.length, 3);
    assert.ok(team.every((h) => h.maxHp > 500));
  });

  // 1.9.1: боевые числа подняты ×3 (герои, монстры и боссы синхронно) — коридор
  // сдвинут на тот же множитель. Соотношение «HP босса к урону отряда» не
  // изменилось, изменился только масштаб чисел.
  // Elimination-перекалибровка (BOSS_DIFF f10 1.78→1.37): под боем до уничтожения
  // HP-бюджет босса снижен, иначе референс-отряд 10 уровня не добивал F10 никогда
  // (0% побед). Замер на нейтральной неделе: 23016.
  it('F10 boss HP is in target band (~шкала × боевой множитель)', () => {
    // 2.0.19: коридор задан относительно общей шкалы боевых чисел, а не числом.
    // Прежние 20k–26k были записаны для ×3 и разъезжались при каждом подъёме.
    // 2.0.20: коридор 200k–360k. Характеристики героев остались прежними
    // (решение владельца), а живучесть добавлена в формулу боя — боевой запас
    // умножается на BATTLE_HP_MULT, и у босса тоже. Сам босс от этого не стал
    // толще относительно игрока: вырос масштаб обеих сторон. Замер: 1063434.
    // 2.1.x: коридор пересчитан от боевого множителя напрямую — он и есть
    // масштаб боевого запаса (0.3 вместо 8, конец таймаут-меты, см.
    // combat-scale). Сложность рубежа держится СИЛОЙ босса (BOSS_STAT_DIFF),
    // запас лишь следует шкале. Замер после перекалибровки: 12488.
    const { MONSTER_STAT_SCALE, BATTLE_HP_MULT } = require('../combat-scale');
    const SCALE = MONSTER_STAT_SCALE / 3;
    const boss = buildSuperMonsterTeam(10, 10, NEUTRAL_BOSS_WEEK_NOW)[0];
    assert.ok(boss.maxHp >= 30000 * BATTLE_HP_MULT * SCALE, `boss HP too low: ${boss.maxHp}`);
    assert.ok(boss.maxHp <= 60000 * BATTLE_HP_MULT * SCALE, `boss HP too high: ${boss.maxHp}`);
    assert.ok(boss.weeklyModifier?.id);
  });

  it('milestone bosses expose real battle sprites', () => {
    // 2.1.x (решение владельца): на рубежах стоят МИФИКИ, а не boss_*-монстры.
    // Босс — герой, поэтому арт берётся из battle-arena, а monsterId/unitType
    // 'monster' не проставляются: иначе клиент искал бы монстро-стойку, которой
    // у героя нет.
    for (const [floor, heroId] of [
      [10, 'ba_dragonlord'],
      [20, 'ba_tempestgod'],
      [30, 'ba_chaos'],
      [40, 'ba_phoenix'],
      [50, 'ba_gaia'],
    ]) {
      const boss = buildSuperMonsterTeam(floor, 10)[0];
      assert.equal(boss.templateId, heroId, `F${floor} boss must be ${heroId}`);
      assert.equal(boss.monsterId, undefined, `F${floor} boss must not be a monster`);
      assert.equal(boss.unitType, undefined, `F${floor} boss must not be a monster`);
      assert.match(boss.image, new RegExp(`/images/battle-arena/heroes/${heroId}/`));
      const asset = path.join(__dirname, '..', '..', 'frontend', 'public', boss.image.split('?')[0].replace(/^\//, ''));
      assert.equal(fs.existsSync(asset), true, `F${floor} boss sprite missing: ${boss.image}`);
    }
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

  // Target ~75–90% под elimination (бой до уничтожения, предел раундов — только
  // страховка): первый рубеж — реальная проверка, но проходимая для референс-
  // отряда 10 уровня. Промежуточная перепривязка на отряд 40 уровня (F10 ≥95%)
  // была следствием старых бюджетов BOSS_DIFF, откалиброванных под победу по
  // очкам: референс 10 уровня «выигрывал» F10 в 100% боёв, НЕ УБИВАЯ супер-
  // монстра, а под добиванием проигрывал всегда (0%). После перекалибровки
  // BOSS_DIFF (pve-bosses.js) контракт возвращён к отряду 10 уровня с честным
  // двусторонним коридором: верхняя граница не даёт рубежу стать бесплатным,
  // нижняя — стеной.
  it('первая сотня башни — лёгкая зона (F10 75–90% для отряда 10 уровня)', () => {
    // Seed: без него 400 независимых прогонов давали разброс и границы флакали.
    const report = runTowerWinRateSim({ floors: [10], runs: 400, playerLevel: 10, seed: 'tower-f10-mc', now: NEUTRAL_BOSS_WEEK_NOW });
    const row = report.byFloor[10];
    assert.ok(row.winRate >= 75, `вход в башню должен быть лёгким: ${row.winRate}%`);
    assert.ok(row.winRate <= 90, `F10 не должен быть бесплатным: ${row.winRate}%`);
  });

  it('за первой сотней башня становится настоящей проверкой', () => {
    // Тот же отряд 10 уровня: если F200 остаётся лёгким — кривая слишком пологая.
    const report = runTowerWinRateSim({ floors: [200], runs: 200, playerLevel: 10, seed: 'tower-f200-mc', now: NEUTRAL_BOSS_WEEK_NOW });
    const row = report.byFloor[200];
    assert.ok(row.winRate <= 60, `F200 не должен быть лёгким для отряда 10 уровня: ${row.winRate}%`);
  });

  it('F20 milestone stays in the easy zone', () => {
    // Перепривязка под elimination после перекалибровки BOSS_DIFF (см.
    // комментарий к F10 выше): отряд 10 уровня добивает Матриарха в 60–70% боёв.
    const report = runTowerWinRateSim({ floors: [20], runs: 400, playerLevel: 10, seed: 'tower-f20-mc', now: NEUTRAL_BOSS_WEEK_NOW });
    const row = report.byFloor[20];
    assert.ok(row.winRate >= 60,
      `F20 в лёгкой зоне должен проходиться: ${row.winRate}%`);
    assert.ok(row.winRate <= 70,
      `F20 не должен быть бесплатным: ${row.winRate}%`);
  });
});

describe('tower balance curve', () => {
  const { runTowerWinRateSim } = require('../tower-winrate-sim');

  it('keeps the F30 milestone inside the easy zone', () => {
    // Elimination-перекалибровка (BOSS_DIFF f30 0.8→1.17): под добиванием тиран
    // при 0.8 схлопывался (100% побед отряда 10 уровня). Цель — 40–55% для
    // референс-отряда 10 уровня: третий рубеж — уже настоящая проверка.
    const report = runTowerWinRateSim({ floors: [30], runs: 400, playerLevel: 10, seed: 'tower-f30-mc', now: NEUTRAL_BOSS_WEEK_NOW });
    const row = report.byFloor[30];
    assert.ok(row.winRate >= 40,
      `F30 в первой сотне должен проходиться: ${row.winRate}%`);
    assert.ok(row.winRate <= 55,
      `F30 не должен быть бесплатным: ${row.winRate}%`);
  });

  // 1.9.3: frost_slow больше не «неделя стены». Раньше freeze (пропуск хода с
  // каждого удара босса, 100%) ронял F100 до ~19% при 52-65% у остальных
  // недель; заменён на slow. Контракт стережёт дно frost-недели на первом
  // босс-этаже рабочей зоны (F100).
  //
  // Elimination-перепривязка (BOSS_DIFF f30 0.8→1.17 поднял сложность всех
  // этажей >20): стартовый референс-отряд F100 не добивает ни на 30, ни на 60
  // уровне — и не должен, глубина рассчитана на развитый отряд. Контракт
  // перенесён на развитый отряд (легендарные герои 30 уровня, эпический
  // комплект ×1.51): frost-неделя обязана оставаться проходимой. Замер 100%
  // при коридоре ≥80%.
  it('frost week does not wall the tower (F100 ≥80% для развитого отряда)', () => {
    const { WEEKLY_BOSS_MODIFIERS } = require('../pve-bosses');
    const frostIdx = WEEKLY_BOSS_MODIFIERS.findIndex((m) => m.id === 'frost_slow');
    const frostNow = frostIdx * BOSS_WEEK_MS;
    const report = runTowerWinRateSim({ floors: [100], runs: 200, playerLevel: 30, seed: 'tower-f100-frost-mc', now: frostNow,
      playerOptions: { heroSet: 'legendary', gearMult: 1.51, kazarmaLevel: 8, combatResearch: 0.2, stars: 2 } });
    assert.ok(report.byFloor[100].winRate >= 80,
      `frost-неделя не должна быть стеной на F100: ${report.byFloor[100].winRate}%`);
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
    assert.equal(user.heroes[0].templateId, 'ba_dawnguard');
    assert.equal(user.heroShards.ba_dawnguard, 5);
    assert.equal(user.heroShards.ba_silverwind, 2);
    assert.equal(user.backpackItems['card:ba_dawnacolyte'], 1);
    assert.equal(user.lordAvatarTemplateId, 'ba_duskthorn');
    assert.equal(user.heroMigrationVersion, 5);
    assert.ok(user.heroes[0].skills?.length >= 1);
    assert.match(user.heroes[0].skills[0].name, /Dawn|Crescent|Smite|Light/i);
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
        { uid: 'x2', templateId: 'ba_dawnguard', name: 'Old name', skills: [{ slot: 1, name: 'Legacy', level: 1 }] },
      ],
    };
    migrateUserHeroData(user, { validIds, heroNameById, portraitById, templatesById });
    assert.equal(user.heroMigrationVersion, 5);
    assert.equal(user.heroes.length, 2);
    assert.equal(user.heroes[0].templateId, 'ba_dawnguard');
    assert.equal(user.heroes[1].templateId, 'ba_dawnguard');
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
        { uid: 'keep2', templateId: 'ba_dawnguard', name: 'Spear', skills: [] },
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
    assert.ok(amount >= 8 && amount <= 18);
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

describe('territory settle (lazy accrual)', () => {
  const {
    settleTerritory,
    territoryAutoCollectPct,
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

  it('settle drips auto-collect into resources over time', () => {
    const now = Date.now();
    const user = {
      castleLevel: 3,
      createdAt: now - 30 * 24 * 3600e3,
      research: { excavation: 1 },
      territory: { gold_0: { claimed: true, claimedAt: now - 3600000, resType: 'gold' } },
      resources: { gold: 0, wood: 100, stone: 100 },
      buildings: { kuznitsa: { level: 2 }, sokrovischnitsa: { level: 2 } },
    };
    const r = settleTerritory(user, now, helpers);
    assert.ok(r.autoTotal > 0);
    assert.ok(user.resources.gold > 0);
    // Ручная доля (1 − autoPct) копится в слоте, а не в ресурсах.
    assert.ok(user.territory.gold_0.accruedManual > 0);
  });

  it('manual pool pays the tier yield without hidden bonus', () => {
    const now = Date.now();
    const mkUser = () => ({
      castleLevel: 1, // автосбора нет — вся добыча идёт в ручной пул
      createdAt: now - 30 * 24 * 3600e3,
      territory: {},
      resources: { wood: 100, stone: 100 },
      buildings: { kuznitsa: { level: 2 }, sokrovischnitsa: { level: 2 } },
      research: {},
    });
    // Час на шахте ур.1 (40К за 4 ч, 1.4.2: добыча ÷6) — это 10К базовой добычи.
    const u1 = mkUser();
    u1.territory.gold_0 = { claimed: true, claimedAt: now - 3600000, resType: 'gold' };
    settleTerritory(u1, now, helpers);
    const base = Math.floor(u1.territory.gold_0.accruedManual);
    assert.ok(base >= 10000, `ожидали >= 10000, получили ${base}`);
    assert.equal(TERRITORY_MANUAL_COLLECT_BONUS, 1);
    // Шахта ур.2 отдаёт вдвое больше за то же время.
    const u2 = mkUser();
    u2.territory.gold_1 = { claimed: true, claimedAt: now - 3600000, resType: 'gold' };
    settleTerritory(u2, now, helpers);
    const tier2 = Math.floor(u2.territory.gold_1.accruedManual);
    assert.equal(tier2, base * 2);
    const stats = publicTerritoryState(u1, helpers);
    assert.ok(stats.pendingManual >= base);
  });
});

describe('combat v2 mechanics', () => {
  const { simulateBattle, classifySkillAction } = require('../combat-engine');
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

  it('explicit catalog behavior overrides inference and keeps combat mirrors', () => {
    const b = resolveSkillBehavior({
      name: 'Mystery Skill',
      desc: 'Does something vague.',
      damagePct: 0,
      healPct: 0,
      behavior: { taunt: true, buffDef: true, shield: true },
    });
    assert.equal(b.taunt, true);
    assert.equal(b.buffDef, true);
    assert.equal(b.shield, true);
    assert.equal(b.utilityOnly, true);
    assert.equal(b.hasDamage, false);
    assert.equal(b.hasHeal, false);
  });

  it('heal skills do not apply offensive statuses to allies', () => {
    const { resolveSkillFx } = require('../battle-effects');
    const skill = { name: 'Ember Blessing', damagePct: 0, healPct: 69 };
    const fx = resolveSkillFx(skill.name, 'heal', 'support', skill);
    assert.equal(fx.statusApply, 'regen');
    assert.notEqual(fx.statusApply, 'burn');

    const hex = resolveSkillFx('Hex Nest', 'heal', 'support', { name: 'Hex Nest', damagePct: 0, healPct: 105 });
    assert.equal(hex.statusApply, 'regen');
    assert.notEqual(hex.statusApply, 'poison');
  });

  it('blood skills do not auto-silence', () => {
    const { resolveSkillFx } = require('../battle-effects');
    const fx = resolveSkillFx('Blood Frenzy', 'power', 'power', { name: 'Blood Frenzy', damagePct: 150, healPct: 0 });
    assert.notEqual(fx.statusApply, 'silence');
    const prayer = resolveSkillFx('Blood Prayer', 'heal', 'support', { name: 'Blood Prayer', damagePct: 0, healPct: 40 });
    assert.notEqual(prayer.statusApply, 'silence');
  });

  it('utility slow applies to enemy via behavior', () => {
    const binder = [{
      name: 'Binder',
      stats: { str: 20, int: 40, sta: 40, agi: 30, acc: 20 },
      maxHp: 1200,
      level: 40,
      skills: [{
        slot: 1, name: 'Glacial Bind', unlockLevel: 1, damagePct: 0, healPct: 0,
        durationTurns: 3, cooldown: 0, level: 5,
        behavior: { slow: true },
      }],
    }];
    const target = [{
      name: 'Target',
      stats: { str: 10, int: 10, sta: 80, agi: 50, acc: 10 },
      maxHp: 3000,
      level: 20,
      skills: [],
    }];
    const result = simulateBattle(binder, target, null, { seed: 'glacial-slow' });
    const bindLog = result.log.filter((e) => e.skillName === 'Glacial Bind');
    assert.ok(bindLog.length > 0);
    assert.ok(bindLog.some((e) => e.statusApply === 'slow'
      || (e.appliedStatuses || []).some((s) => s.type === 'slow')));
  });

  it('damage+shield skills deal damage (not support-only heal)', () => {
    const tank = [{
      name: 'Tank',
      stats: { str: 50, int: 10, sta: 60, agi: 20, acc: 20 },
      maxHp: 2000,
      level: 40,
      skills: [{
        slot: 1, name: 'Blood Barrier', unlockLevel: 1, damagePct: 185, healPct: 0,
        durationTurns: 1, cooldown: 0, level: 5,
        behavior: { shield: true, buffDef: true, taunt: true },
      }],
    }];
    const target = [{
      name: 'Dummy',
      stats: { str: 10, int: 10, sta: 80, agi: 5, acc: 5 },
      maxHp: 5000,
      level: 20,
      skills: [],
    }];
    assert.equal(classifySkillAction(tank[0].skills[0], 'power'), 'hybrid');
    const result = simulateBattle(tank, target, null, { seed: 'blood-barrier-dmg' });
    const barrierHits = result.log.filter((e) => e.skillName === 'Blood Barrier' && e.damage > 0);
    assert.ok(barrierHits.length > 0, 'Blood Barrier must deal damage');
    const falseHeals = result.log.filter((e) => e.skillName === 'Blood Barrier' && e.kind === 'heal');
    assert.equal(falseHeals.length, 0, 'healPct=0 must not invent heals');
    assert.ok(result.log.some((e) => e.skillName === 'Blood Barrier'
      && ((e.appliedStatuses || []).some((s) => s.type === 'shield' || s.type === 'taunt')
        || e.statusApply === 'shield' || e.statusApply === 'taunt')));
  });

  it('damage hits do not apply friendly FX statuses to enemies', () => {
    const { OFFENSIVE_STATUSES } = require('../battle-effects');
    const tank = [{
      name: 'Tank',
      stats: { str: 50, int: 10, sta: 60, agi: 20, acc: 20 },
      maxHp: 2000,
      level: 40,
      skills: [{
        slot: 1, name: 'Blood Barrier', unlockLevel: 1, damagePct: 185, healPct: 0,
        durationTurns: 1, cooldown: 0, level: 5,
        behavior: { shield: true, buffDef: true, taunt: true },
      }],
    }];
    const target = [{
      name: 'Dummy',
      stats: { str: 10, int: 10, sta: 80, agi: 5, acc: 5 },
      maxHp: 5000,
      level: 20,
      skills: [],
    }];
    const result = simulateBattle(tank, target, null, { seed: 'no-friendly-fx-on-hit' });
    const dmgHits = result.log.filter((e) => e.skillName === 'Blood Barrier' && e.damage > 0);
    assert.ok(dmgHits.length > 0);
    for (const e of dmgHits) {
      if (e.statusApply) {
        assert.ok(OFFENSIVE_STATUSES.has(e.statusApply), `friendly status on foe: ${e.statusApply}`);
      }
    }
    assert.ok(result.log.some((e) => e.skillName === 'Blood Barrier' && e.kind === 'buff'
      && (e.statusApply === 'shield' || (e.appliedStatuses || []).some((s) => s.type === 'shield'))));
  });

  it('Chapel Wall is hybrid guard and does not infer buffAtk from damage text', () => {
    const skill = {
      name: 'Chapel Wall',
      desc: 'Reduces damage taken for 1 turn and protects the weakest ally.',
      damagePct: 151,
      healPct: 0,
      behavior: { shield: true, buffDef: true },
    };
    const b = resolveSkillBehavior(skill);
    assert.equal(b.buffAtk, false);
    assert.equal(b.shield, true);
    assert.equal(classifySkillAction(skill, 'power'), 'hybrid');
  });

  it('Binding Rune does not false-positive slow from Binding', () => {
    const b = resolveSkillBehavior({
      name: 'Binding Rune',
      desc: 'Damages one enemy and has a chance to silence them for 1 turn.',
      damagePct: 165,
      healPct: 0,
      behavior: { silence: true },
    });
    assert.equal(b.silence, true);
    assert.equal(b.slow, false);
  });

  it('slot-2 single-target damage is power, not aoe', () => {
    const spear = {
      name: 'Spear Thrust',
      desc: 'Basic melee strike that deals moderate physical damage.',
      damagePct: 119,
      healPct: 0,
      slot: 2,
    };
    assert.equal(classifySkillAction(spear, 'aoe'), 'power');

    const attacker = [{
      name: 'Spearman',
      stats: { str: 80, int: 20, sta: 60, agi: 40, acc: 50 },
      maxHp: 2000,
      level: 25,
      skills: [{ ...spear, unlockLevel: 1, cooldown: 1 }],
    }];
    const enemies = [1, 2, 3].map((i) => ({
      name: `E${i}`,
      stats: { str: 10, int: 10, sta: 10, agi: 1, acc: 1 },
      maxHp: 5000,
      level: 1,
      skills: [],
    }));
    const result = simulateBattle(attacker, enemies, null, { seed: 'aoe-false-test', maxRounds: 4 });
    const byRound = {};
    for (const e of result.log) {
      if (e.skillName !== 'Spear Thrust' || !(e.damage > 0)) continue;
      byRound[e.round] = (byRound[e.round] || 0) + 1;
    }
    assert.ok(Object.keys(byRound).length > 0);
    assert.ok(Object.values(byRound).every((n) => n === 1), `expected 1 hit/round, got ${JSON.stringify(byRound)}`);
  });

  it('real AoE skills still hit all enemies', () => {
    const skill = {
      name: 'Pale Storm',
      desc: 'AoE frost damage.',
      damagePct: 86,
      healPct: 0,
      slot: 2,
      unlockLevel: 1,
      cooldown: 1,
      behavior: { aoe: true },
    };
    assert.equal(classifySkillAction(skill, 'aoe'), 'aoe');
    const attacker = [{
      name: 'Shaman',
      stats: { str: 20, int: 80, sta: 40, agi: 40, acc: 50 },
      maxHp: 2000,
      level: 25,
      skills: [skill],
    }];
    const enemies = [1, 2, 3].map((i) => ({
      name: `E${i}`,
      stats: { str: 10, int: 10, sta: 10, agi: 1, acc: 1 },
      maxHp: 5000,
      level: 1,
      skills: [],
    }));
    const result = simulateBattle(attacker, enemies, null, { seed: 'pale-aoe', maxRounds: 3 });
    const byRound = {};
    for (const e of result.log) {
      if (e.skillName !== 'Pale Storm' || !(e.damage > 0)) continue;
      byRound[e.round] = (byRound[e.round] || 0) + 1;
    }
    assert.ok(Object.values(byRound).some((n) => n === 3), `expected 3 hits in a round, got ${JSON.stringify(byRound)}`);
  });

  it('lifesteal emits heal log entries', () => {
    const vampire = [{
      name: 'Vamp',
      stats: { str: 40, int: 10, sta: 30, agi: 10, acc: 12 },
      maxHp: 800,
      level: 20,
      lifestealPct: 0.2,
      skills: [{ slot: 1, name: 'Укус', unlockLevel: 1, damagePct: 120, cooldown: 2, level: 5 }],
    }];
    const target = [{
      name: 'Dummy',
      stats: { str: 10, int: 10, sta: 80, agi: 5, acc: 5 },
      maxHp: 2000,
      level: 20,
      skills: [],
    }];
    const result = simulateBattle(vampire, target, null, { seed: 'lifesteal-test' });
    const heals = result.log.filter((e) => e.kind === 'heal' && e.actionType === 'lifesteal');
    assert.ok(heals.length > 0, 'expected lifesteal heal log entries');
    assert.ok(heals.every((e) => e.damage < 0));
  });

  it('thorns emit reflect log entries', () => {
    const attacker = [{
      name: 'A',
      stats: { str: 50, int: 10, sta: 30, agi: 10, acc: 20 },
      maxHp: 1000,
      level: 20,
      skills: [{ slot: 1, name: 'Hit', unlockLevel: 1, damagePct: 100, cooldown: 1 }],
    }];
    const target = [{
      name: 'T',
      stats: { str: 10, int: 10, sta: 80, agi: 5, acc: 5 },
      maxHp: 3000,
      level: 20,
      skills: [],
      thornsPct: 0.2,
    }];
    const result = simulateBattle(attacker, target, null, { seed: 'thorns-test' });
    const refl = result.log.filter((e) => e.kind === 'reflect' && e.actionType === 'thorns');
    assert.ok(refl.length > 0);
    assert.ok(refl.every((e) => e.damage > 0 && e.target === 'A'));
  });

  it('dot status ticks each round', () => {
    const dotted = [{
      name: 'Victim',
      stats: { str: 10, int: 10, sta: 80, agi: 5, acc: 5 },
      maxHp: 2000,
      level: 20,
      skills: [],
      statuses: [{ type: 'dot', expiresRound: 99, power: 1 }],
    }];
    const idle = [{
      name: 'Idle',
      stats: { str: 5, int: 5, sta: 50, agi: 1, acc: 1 },
      maxHp: 5000,
      level: 20,
      skills: [],
    }];
    // Victim on side A will tick before acting; Idle is tanky so fight lasts
    const result = simulateBattle(dotted, idle, null, { seed: 'dot-tick', maxRounds: 3 });
    const ticks = result.log.filter((e) => e.kind === 'dot' && e.actionType === 'status_tick' && e.target === 'Victim');
    assert.ok(ticks.length >= 2, `expected dot ticks, got ${ticks.length}`);
    assert.ok(ticks.every((e) => e.damage > 0));
  });

  it('Dragonpiercer stays single-target despite limited AoE text', () => {
    assert.equal(classifySkillAction({
      name: 'Dragonpiercer',
      desc: 'Huge single-target vs bosses; fragile and limited AoE.',
      damagePct: 320,
      healPct: 0,
      behavior: { aoe: false },
    }, 'power'), 'power');
  });

  it('team results include active statuses', () => {
    const dotted = [{
      name: 'Victim',
      stats: { str: 10, int: 10, sta: 80, agi: 5, acc: 5 },
      maxHp: 2000,
      level: 20,
      skills: [],
      statuses: [{ type: 'shield', expiresRound: 99, power: 1 }],
    }];
    const idle = [{
      name: 'Idle',
      stats: { str: 5, int: 5, sta: 50, agi: 1, acc: 1 },
      maxHp: 5000,
      level: 20,
      skills: [],
    }];
    const result = simulateBattle(dotted, idle, null, { seed: 'status-result', maxRounds: 2 });
    const victim = result.teamAResult.find((h) => h.name === 'Victim');
    assert.ok(victim);
    assert.ok(Array.isArray(victim.statuses));
    assert.ok(victim.statuses.some((s) => s.type === 'shield'));
  });

  it('Mist Veil applies blind from ACC-lowering text', () => {
    const b = resolveSkillBehavior({
      name: 'Mist Veil',
      desc: 'Lowers enemy ACC for 1 turn.',
      damagePct: 129,
      healPct: 0,
      behavior: { blind: true },
    });
    assert.equal(b.blind, true);
    const attacker = [{
      name: 'Mist',
      stats: { str: 20, int: 60, sta: 40, agi: 40, acc: 40 },
      maxHp: 1500,
      level: 20,
      skills: [{
        slot: 1,
        name: 'Mist Veil',
        desc: 'Lowers enemy ACC for 1 turn.',
        damagePct: 129,
        healPct: 0,
        unlockLevel: 1,
        cooldown: 1,
        durationTurns: 1,
        behavior: { blind: true },
      }],
    }];
    const target = [{
      name: 'Dummy',
      stats: { str: 10, int: 10, sta: 80, agi: 5, acc: 5 },
      maxHp: 4000,
      level: 20,
      skills: [],
    }];
    const result = simulateBattle(attacker, target, null, { seed: 'mist-1', maxRounds: 8 });
    const hit = result.log.find((e) => e.skillName === 'Mist Veil' && e.statusApply === 'blind');
    assert.ok(hit, 'expected blind statusApply on Mist Veil hit');
  });

  it('AoE skills with healPct also heal allies', () => {
    const skill = {
      name: 'Primordial Bloodstorm',
      desc: 'Damages all enemies and heals allies.',
      damagePct: 210,
      healPct: 45,
      slot: 1,
      unlockLevel: 1,
      cooldown: 1,
      behavior: { aoe: true, teamHeal: true, mark: true },
    };
    assert.equal(classifySkillAction(skill, 'power'), 'aoe');
    const attacker = [{
      name: 'Matriarch',
      stats: { str: 80, int: 60, sta: 70, agi: 50, acc: 50 },
      maxHp: 2000,
      level: 40,
      skills: [skill],
    }];
    const enemies = [1, 2, 3].map((i) => ({
      name: `E${i}`,
      stats: { str: 5, int: 5, sta: 5, agi: 1, acc: 1 },
      maxHp: 3000,
      level: 1,
      skills: [],
    }));
    const result = simulateBattle(attacker, enemies, null, { seed: 'bloodstorm-heal', maxRounds: 12 });
    const heals = result.log.filter((e) => e.kind === 'heal' && e.skillName === 'Primordial Bloodstorm');
    const hits = result.log.filter((e) => e.skillName === 'Primordial Bloodstorm' && e.damage > 0);
    assert.ok(hits.length >= 3, 'expected multi-target hits');
    assert.ok(heals.length > 0, 'expected heal logs from hybrid AoE');
  });

  it('elemental skills resolve thematic FX (Pale Storm, Rot Cloud, Anvil Strike)', () => {
    const { resolveSkillFx } = require('../battle-effects');
    const pale = resolveSkillFx('Pale Storm', 'aoe', 'aoe', {
      name: 'Pale Storm', desc: 'AoE frost damage.', damagePct: 86, healPct: 0,
    });
    assert.equal(pale.groundFx, 'ice');
    assert.equal(pale.statusApply, 'slow');

    const rot = resolveSkillFx('Rot Cloud', 'aoe', 'aoe', {
      name: 'Rot Cloud', desc: 'Poisons all enemies lightly.', damagePct: 96, healPct: 0,
    });
    assert.equal(rot.groundFx, 'poison');
    assert.equal(rot.statusApply, 'poison');

    const anvil = resolveSkillFx('Anvil Strike', 'power', 'power', {
      name: 'Anvil Strike', desc: 'Burns the target for 2 turns.', damagePct: 129, healPct: 0,
    });
    assert.equal(anvil.groundFx, 'fire');
    assert.equal(anvil.statusApply, 'burn');

    const hell = resolveSkillFx('Hell Cleaver', 'power', 'power', {
      name: 'Hell Cleaver', desc: 'Heavy strike that spreads burn to nearby foes.', damagePct: 148, healPct: 0,
    });
    assert.equal(hell.groundFx, 'fire');
    assert.equal(hell.statusApply, 'burn');
  });

  it('cleave splash hits a second foe', () => {
    const skill = {
      name: 'Ravager Cleaver',
      desc: 'Heavy melee that cleaves a second foe.',
      damagePct: 148,
      healPct: 0,
      // Слот 1: с 2026-09-13 слот 3 у героя — ульта от ярости, а не навык на
      // перезарядке; тест проверяет рикошет, а не ульту.
      slot: 1,
      unlockLevel: 1,
      cooldown: 1,
      behavior: { splash: true },
    };
    const b = resolveSkillBehavior(skill);
    assert.equal(b.splash, true);
    assert.equal(classifySkillAction(skill, 'power'), 'power');
    const attacker = [{
      name: 'Ravager',
      stats: { str: 90, int: 20, sta: 60, agi: 40, acc: 50 },
      maxHp: 2000,
      level: 30,
      skills: [skill],
    }];
    const enemies = [1, 2, 3].map((i) => ({
      name: `E${i}`,
      stats: { str: 5, int: 5, sta: 5, agi: 1, acc: 1 },
      maxHp: 4000,
      level: 1,
      skills: [],
    }));
    const result = simulateBattle(attacker, enemies, null, { seed: 'cleave-splash', maxRounds: 5 });
    const byRound = {};
    for (const e of result.log) {
      if (e.skillName !== 'Ravager Cleaver' || !(e.damage > 0)) continue;
      byRound[e.round] = (byRound[e.round] || 0) + 1;
    }
    assert.ok(Object.values(byRound).some((n) => n === 2), `expected 2 hits in a round, got ${JSON.stringify(byRound)}`);
  });

  it('respects maxRounds and applies Hourglass Bind freeze', () => {
    const tank = [{
      name: 'TankA',
      stats: { str: 5, int: 5, sta: 80, agi: 5, acc: 5 },
      maxHp: 8000,
      level: 40,
      skills: [],
    }];
    const tankB = [{
      name: 'TankB',
      stats: { str: 5, int: 5, sta: 80, agi: 5, acc: 5 },
      maxHp: 8000,
      level: 40,
      skills: [],
    }];
    const short = simulateBattle(tank, tankB, null, { seed: 'max-rounds', maxRounds: 3 });
    const maxRoundSeen = short.log.reduce((m, e) => Math.max(m, e.round || 0), 0);
    assert.ok(maxRoundSeen <= 3, `expected rounds <= 3, got ${maxRoundSeen}`);

    const chrono = [{
      name: 'Chronarch',
      stats: { str: 10, int: 60, sta: 40, agi: 80, acc: 40 },
      maxHp: 2000,
      level: 20,
      skills: [{
        slot: 1,
        name: 'Hourglass Bind',
        desc: "Freezes one enemy's action gauge and lowers their SPD for 2 turns.",
        unlockLevel: 1,
        damagePct: 0,
        healPct: 0,
        durationTurns: 2,
        cooldown: 1,
        behavior: { freeze: true, slow: true },
        level: 3,
      }],
    }];
    const foe = [{
      name: 'Foe',
      stats: { str: 40, int: 10, sta: 50, agi: 10, acc: 10 },
      maxHp: 3000,
      level: 20,
      skills: [],
    }];
    const result = simulateBattle(chrono, foe, null, { seed: 'hg-0', maxRounds: 8 });
    const bind = result.log.find((e) => e.skillName === 'Hourglass Bind');
    assert.ok(bind, 'expected Hourglass Bind to cast');
    assert.equal(bind.statusApply, 'freeze');
    const skipped = result.log.some((e) => e.kind === 'skip' && e.statusApply === 'freeze');
    assert.ok(skipped, 'expected foe to skip a turn while frozen');
  });

  it('caps single-hit damage relative to target maxHp', () => {
    const attacker = [{
      name: 'Nuke',
      stats: { str: 500, int: 500, sta: 40, agi: 90, acc: 90 },
      maxHp: 2000,
      level: 50,
      rage: 100,
      skills: [{
        slot: 4,
        name: 'Storm Lancer',
        desc: 'AoE lightning around the target.',
        unlockLevel: 40,
        damagePct: 400,
        healPct: 0,
        cooldown: 0,
        behavior: { aoe: true },
        level: 10,
      }],
    }];
    // Force rage ultimate on first action via high rage — chooseAction checks rage >= 100
    attacker[0].rage = 100;
    const target = [{
      name: 'Dummy',
      stats: { str: 1, int: 1, sta: 100, agi: 1, acc: 1 },
      maxHp: 1000,
      level: 1,
      skills: [],
    }];
    // Prep overwrites rage to 0 — so use a power skill instead
    attacker[0].skills = [{
      slot: 1,
      name: 'Big Hit',
      unlockLevel: 1,
      damagePct: 500,
      healPct: 0,
      cooldown: 0,
      level: 10,
    }];
    const result = simulateBattle(attacker, target, null, { seed: 'hit-cap', maxRounds: 2 });
    const hits = result.log.filter((e) => e.damage > 0 && e.target === 'Dummy');
    assert.ok(hits.length > 0, 'expected at least one hit');
    for (const h of hits) {
      assert.ok(h.damage <= 600, `hit ${h.damage} exceeded power cap 60% of 1000`);
    }
  });


  it('early heroes have slot-4 ultimates and utility skills have behavior', () => {
    const heroesConfig = require('../../shared/heroes-config.json');
    const early = [
      'ba_dawnguard', 'ba_silverwind', 'ba_dawnacolyte',
      'ba_briarback', 'ba_brassram', 'ba_stoneshell',
      'ba_blade', 'ba_lunara', 'ba_duskthorn',
      'ba_duskblade', 'ba_cinderhorn',
    ];
    for (const id of early) {
      const hero = heroesConfig.heroes.find((h) => h.heroId === id);
      assert.ok(hero, id);
      assert.ok(hero.skills.some((s) => s.slot === 4), `${id} missing slot 4`);
    }
    const util = heroesConfig.heroes.flatMap((h) => h.skills || [])
      .filter((s) => Number(s.damagePct || 0) <= 0 && Number(s.healPct || 0) <= 0
        && ('damagePct' in s || 'healPct' in s));
    assert.ok(util.length > 0);
    assert.ok(util.every((s) => s.behavior && typeof s.behavior === 'object'));
  });

  it('HERO template load preserves catalog skill behavior', () => {
    const heroesConfig = require('../../shared/heroes-config.json');
    const spearman = heroesConfig.heroes.find((h) => h.heroId === 'ba_dawnguard');
    // Второй слот — утилитарный у всех героев (2.1.x): лечение, щит, снятие
    // дебаффов. Ищем по СЛОТУ, а не по имени навыка: имя переписывается вместе
    // с текстами, и пин по строке ломался на каждом переименовании.
    const hold = spearman.skills.find((s) => s.slot === 2 && !s.passive);
    assert.ok(hold, 'у ba_dawnguard нет второго слота');
    assert.ok(hold.healPct > 0 || hold.behavior?.regen || hold.behavior?.shield,
      'второй слот обязан поддерживать отряд, а не бить');
  });

  it('season combat modifier is exposed', () => {
    const mod = currentSeasonCombatModifier();
    assert.ok(mod.id);
    assert.ok(mod.name);
  });

  it('monster type mods differ by species', () => {
    // 2.1.x: рядовых монстров не осталось — type mods заданы мировым боссам
    // (характер, а не лишняя сила, см. MONSTER_TYPE_MODS в pve-monsters).
    const morvella = getMonsterTypeMods('morvella_blood_eclipse');
    const gravemaw = getMonsterTypeMods('gravemaw_colossus_prime');
    assert.ok(morvella.damageMult > gravemaw.damageMult);
  });

  it('uses stable side-aware combatant ids for mirrored PvP teams', () => {
    const unit = (uid) => ({
      uid, name: 'Mirror', templateId: 'mirror_hero',
      stats: { str: 30, int: 10, sta: 30, agi: 10, acc: 10 },
      maxHp: 500, level: 1, skills: [],
    });
    const result = simulateBattle([unit('a')], [unit('b')], null, { seed: 'mirror-sides', maxRounds: 2 });
    assert.notEqual(result.teamAResult[0].combatantId, result.teamBResult[0].combatantId);
    assert.ok(result.log.every((e) => e.attackerSide === 'A' || e.attackerSide === 'B'));
    assert.ok(result.log.every((e) => e.targetSide === 'A' || e.targetSide === 'B'));
  });

  it('clamps overkill to remaining HP before logs and lifesteal', () => {
    const attacker = [{
      name: 'Finisher', stats: { str: 100, int: 10, sta: 30, agi: 100, acc: 100 },
      maxHp: 1000, hp: 500, level: 1, skills: [], lifestealPct: 0.45,
    }];
    const target = [{
      name: 'One HP', stats: { str: 1, int: 1, sta: 1, agi: 1, acc: 1 },
      maxHp: 100, hp: 1, level: 1, skills: [],
    }];
    const result = simulateBattle(attacker, target, null, { seed: 'overkill-clamp', useCurrentHp: true });
    const hit = result.log.find((e) => e.damage > 0 && e.target === 'One HP');
    assert.equal(hit.damage, 1);
    assert.ok((hit.lifestealHeal || 0) <= 1);
  });

  it('grants AoE rage once per action rather than once per target', () => {
    const skill = {
      slot: 1, name: 'Rage Storm', unlockLevel: 1, cooldown: 1,
      damagePct: 40, behavior: { aoe: true },
    };
    const attacker = [{
      name: 'Caster', stats: { str: 30, int: 30, sta: 30, agi: 100, acc: 100 },
      maxHp: 1000, level: 1, skills: [skill],
    }];
    const enemies = [1, 2, 3].map((i) => ({
      name: `Target ${i}`, stats: { str: 1, int: 1, sta: 100, agi: 1, acc: 1 },
      maxHp: 5000, level: 1, skills: [],
    }));
    // 1.9.61: навыки идут со ВТОРОГО раунда, поэтому одного раунда больше не
    // хватает. Берём первый раунд, в котором навык вообще сработал, — проверяем
    // ярость за ДЕЙСТВИЕ, а не за цель, и не зависим от того, когда он выпал.
    let aoeHits = [];
    for (let i = 0; i < 100 && aoeHits.length < 3; i += 1) {
      const result = simulateBattle(attacker, enemies, null, { seed: `aoe-rage-${i}`, maxRounds: 4 });
      const all = result.log.filter((e) => e.skillName === skill.name && e.damage > 0);
      if (!all.length) continue;
      const firstRound = all[0].round;
      aoeHits = all.filter((e) => e.round === firstRound);
    }
    assert.equal(aoeHits.length, 3);
    // Ярость начисляется за действие: у всех трёх попаданий одного удара она
    // обязана совпадать. Точное значение больше не фиксируем — к этому моменту
    // боец уже накопил ярость за обычный удар первого раунда.
    const rages = new Set(aoeHits.map((e) => e.attackerRage));
    assert.equal(rages.size, 1, `ярость за цель, а не за действие: ${[...rages].join(', ')}`);
  });
});

describe('waves battle session', () => {
  const { ensureSecurityProfile } = require('../anti-cheat/security-profile');
  const { createPveBattleSession, consumePveBattleSession } = require('../anti-cheat/battle-sessions');

  it('creates and consumes waves session once', async () => {
    const user = { id: 'guest_waves_test' };
    ensureSecurityProfile(user);
    const session = await createPveBattleSession(user, { type: 'waves' });
    assert.ok(session.battleId);
    assert.equal(session.type, 'waves');

    const first = await consumePveBattleSession(user, session.battleId);
    assert.equal(first.ok, true);
    assert.equal(first.session.type, 'waves');

    const second = await consumePveBattleSession(user, session.battleId);
    assert.equal(second.ok, false);
    assert.equal(second.code, 'BATTLE_ALREADY_PLAYED');
  });
});

describe('territory battle session', () => {
  const { ensureSecurityProfile } = require('../anti-cheat/security-profile');
  const { createPveBattleSession, consumePveBattleSession } = require('../anti-cheat/battle-sessions');

  it('stores slot meta and rejects reuse', async () => {
    const user = { id: 'guest_terr_test' };
    ensureSecurityProfile(user);
    const session = await createPveBattleSession(user, {
      type: 'territory',
      slotKey: 'gold_0',
      resType: 'gold',
      slotIndex: 0,
    });
    assert.equal(session.type, 'territory');
    assert.equal(session.slotKey, 'gold_0');
    assert.equal(session.resType, 'gold');
    assert.equal(session.slotIndex, 0);

    const first = await consumePveBattleSession(user, session.battleId);
    assert.equal(first.ok, true);
    const second = await consumePveBattleSession(user, session.battleId);
    assert.equal(second.ok, false);
  });
});

describe('expedition claim idempotency', () => {
  const { ensureSecurityProfile } = require('../anti-cheat/security-profile');
  const { assertNotClaimed, recordClaim } = require('../anti-cheat/idempotency');

  it('blocks double claim for same readyAt', () => {
    const user = { id: 'guest_exp_test' };
    ensureSecurityProfile(user);
    const claimId = 'exp_1234567890';
    assert.equal(assertNotClaimed(user, 'expedition', claimId).ok, true);
    recordClaim(user, 'expedition', claimId, {});
    const dup = assertNotClaimed(user, 'expedition', claimId);
    assert.equal(dup.ok, false);
    assert.equal(dup.code, 'ALREADY_CLAIMED');
  });
});

describe('equipment combat rolls', () => {
  const {
    rollEquipmentItem,
    normalizeItemBonus,
    calcCombatEquipBonus,
    RARITY_CONFIG,
  } = require('../equipment-roll');
  const { enrichRecipe, CRAFT_RECIPES } = require('../equipment-data');

  // 1.9.1: свойства снаряжения — ПРОЦЕНТЫ от статов носителя. Плоские значения
  // роллились от reqLevel предмета и не зависели от героя: полный легендарный
  // комплект давал ~22 500 мощи против 700 у самого героя, вклад героя — 3%.
  it('rolls only percent properties, no sharpen/special', () => {
    const recipe = enrichRecipe(CRAFT_RECIPES.find((r) => r.id === 'iron_sword')); // common
    for (let i = 0; i < 15; i++) {
      const roll = rollEquipmentItem(recipe);
      assert.equal(roll.props.length, 2); // common = 2 свойства
      assert.equal(roll.sharpen, null);
      assert.equal(roll.specialProp, null);
      // 2.0.17: свойства снова плоские — но теперь откалиброваны так, что
      // герой решает больше вещи (см. tests/gear-percent.test.js).
      assert.ok(roll.props.every((p) => p.isPercent === false), 'свойства должны быть в значениях');
      assert.ok(roll.props.every((p) => p.value >= p.min && p.value <= p.max), 'процент внутри диапазона');
      assert.ok(roll.power > 0);
    }
  });

  it('legendary gets more props and bigger percents than common', () => {
    const legendary = enrichRecipe(CRAFT_RECIPES.find((r) => r.rarity === 'legendary'));
    const common = enrichRecipe(CRAFT_RECIPES.find((r) => r.rarity === 'common'));
    const legRoll = rollEquipmentItem(legendary);
    const comRoll = rollEquipmentItem(common);
    // 2.0.19: у легендарки ЧЕТЫРЕ свойства, пятое выпадает с шансом 5% — оно
    // больше не гарантия. У эпика три, у обычной две.
    assert.ok(legRoll.props.length === 4 || legRoll.props.length === 5,
      `легендарка выдала ${legRoll.props.length} свойств вместо 4–5`);
    assert.equal(legRoll.specialProp, null);
    // 2.0.18: все свойства — значения, процентов в снаряжении нет.
    assert.ok(legRoll.props.every((p) => p.isPercent === false), 'все свойства — значения');
    const primary = (roll) => roll.props.find((p) => p.primary);
    assert.ok(
      primary(legRoll).min > primary(comRoll).max,
      'даже худшая легендарка должна быть сильнее лучшего обычного предмета',
    );
  });

  // 1.9.0: главный стат задаёт ЦВЕТ предмета, а не affinity — красный бьёт,
  // золотой держит, фиолетовый колдует (см. gear-sets.js, COLOR_STAT_PROFILE).
  it('primary prop follows item color: red→ATK, gold→DEF, violet→INT', () => {
    const red = enrichRecipe(CRAFT_RECIPES.find((r) => r.id === 'rusty_axe'));
    const gold = enrichRecipe(CRAFT_RECIPES.find((r) => r.id === 'hunter_bow'));
    const violet = enrichRecipe(CRAFT_RECIPES.find((r) => r.id === 'iron_sword'));
    assert.equal(red.color, 'red');
    assert.equal(gold.color, 'gold');
    assert.equal(violet.color, 'violet');
    const roll = (recipe) => rollEquipmentItem(recipe, () => 0.5);
    assert.equal(roll(red).sharpen, null);
    assert.equal(roll(red).props[0].key, 'atk'); // основной стат — первый
    assert.equal(roll(gold).props[0].key, 'def');
    assert.equal(roll(violet).props[0].key, 'int');
  });

  it('normalizes legacy str bonus to ATK', () => {
    const b = normalizeItemBonus({ str: 10, int: 0, sta: 0, agi: 0, acc: 0 });
    assert.equal(b.atk, 10);
    const total = calcCombatEquipBonus({ weapon: { bonus: { str: 10, int: 0, sta: 0, agi: 0, acc: 0 } } });
    assert.equal(total.atk, 10);
  });

  it('sell gold scales by rarity', () => {
    // Values are ×ECON_SCALE (10); assert ordering + scale rather than magic numbers.
    assert.equal(RARITY_CONFIG.common.sellGold, 4000);
    assert.equal(RARITY_CONFIG.legendary.sellGold, 90000);
    assert.ok(RARITY_CONFIG.legendary.sellGold > RARITY_CONFIG.epic.sellGold);
    assert.ok(RARITY_CONFIG.epic.sellGold > RARITY_CONFIG.rare.sellGold);
    assert.ok(RARITY_CONFIG.rare.sellGold > RARITY_CONFIG.common.sellGold);
  });
});

describe('lord display name', () => {
  const {
    isPlaceholderLordName,
    normalizeLordName,
    applyLordName,
    displayLordName,
  } = require('../lord-name');
  const { buildPowerLeaderboard } = require('../leaderboards');

  it('treats Герой as placeholder and syncs nick', () => {
    assert.equal(isPlaceholderLordName('Герой'), true);
    assert.equal(normalizeLordName('Д').ok, false);
    const u = { id: 'guest_abcd1234', firstName: 'Герой', heroes: [{ templateId: 'h1' }], wins: 0, losses: 0 };
    assert.equal(displayLordName(u), 'Лорд 1234');
    assert.equal(applyLordName(u, 'Дракон', { force: true }).ok, true);
    assert.equal(u.firstName, 'Дракон');
    const board = buildPowerLeaderboard({ [u.id]: u }, () => 100, 10);
    assert.equal(board[0].firstName, 'Дракон');
  });
});

describe('PvE enemy art by mode', () => {
  const { resolvePveEnemyArt } = require('../pve-monsters');

  it('maps battle contexts to enemy art modes', () => {
    assert.equal(resolvePveEnemyArt({ type: 'pve' }), 'monsters');
    assert.equal(resolvePveEnemyArt({ type: 'map' }), 'undead');
    assert.equal(resolvePveEnemyArt({ type: 'tower' }), 'heroes');
    assert.equal(resolvePveEnemyArt({ type: 'waves' }), 'heroes');
  });
});

describe('combat front-line targeting', () => {
  const { pickTarget, COMBAT_TARGETING } = require('../combat-engine');
  const mk = (name, role, curHp, sta) => ({ name, role, curHp, side: 'B', stats: { sta } });

  // 1.9.21 (решение владельца): «в бою в центре стоит танк и все его первым
  // бьют». Обхода строя стрелками больше нет — раньше маг, лучник и ассасин
  // доставали тыл, из-за чего игрок видел танка по центру и удары мимо него.
  // Подробные проверки правила — в tests/combat-frontline.test.js.
  it('никто не обходит живого танка — ни ближний бой, ни стрелки', () => {
    const enemies = [mk('Tank', 'tank', 1000, 60), mk('Squishy', 'mage', 300, 12)];
    for (const role of ['mage', 'archer', 'assassin', 'cavalry', 'melee', 'support']) {
      assert.equal(pickTarget({ role, side: 'A' }, enemies, null, () => 0.5).name, 'Tank',
        `${role} обязан бить танка, пока тот жив`);
    }
  });

  it('танк пал — удар переходит на того, кто занял центр', () => {
    const tank = mk('Tank', 'tank', 0, 60);
    const enemies = [tank, mk('Squishy', 'mage', 300, 12)];
    assert.equal(pickTarget({ role: 'cavalry', side: 'A' }, enemies, null, () => 0.5).name, 'Squishy');
  });

  it('a taunt overrides the bypass', () => {
    const taunted = mk('Squishy', 'mage', 300, 12);
    taunted.statuses = [{ type: 'taunt', expiresRound: 5 }];
    const enemies = [mk('Tank', 'tank', 1000, 60), taunted];
    // even a mage is dragged onto the taunting fighter (here the squishy) — taunt wins
    assert.equal(pickTarget({ role: 'assassin', side: 'A' }, enemies, null, () => 0.5, 1).name, 'Squishy');
  });

  it('exposes tunable front-line knobs', () => {
    // 1.9.21: веса агро (tankFocus) больше нет — цель задаёт строй, а не
    // рулетка. Осталась одна ручка: штраф за удар мимо живого танка.
    assert.equal(COMBAT_TARGETING.tankFocus, undefined);
    assert.ok(COMBAT_TARGETING.rangedCoverPenalty >= 0 && COMBAT_TARGETING.rangedCoverPenalty < 1);
  });
});

describe('territory squads — отряды на шахтах', () => {
  const ts = require('../territory-squads');
  const { territoryGuardTier, territoryRate } = require('../territory');

  const mining = (squadIndex) => ({ claimed: true, resType: 'gold', squadIndex });

  it('занятый отряд нельзя отправить на вторую шахту', () => {
    const user = { squads: [['a'], ['b'], ['c']], territory: { gold_0: mining(0) } };
    assert.equal(ts.requireFreeSquad(user, 0).code, 'SQUAD_BUSY');
    assert.equal(ts.requireFreeSquad(user, 1).ok, true);
  });

  it('пустой отряд на шахту не идёт', () => {
    const user = { squads: [['a'], [], []], territory: {} };
    assert.equal(ts.requireFreeSquad(user, 1).code, 'SQUAD_EMPTY');
  });

  it('боевой отряд на шахте не допускается в бой', () => {
    const free = { squads: [['a'], ['b'], ['c']], territory: {} };
    assert.equal(ts.requireSquadNotMining(free, 0).ok, true);
    const busy = { squads: [['a'], ['b'], ['c']], territory: { gold_0: mining(0) } };
    const res = ts.requireSquadNotMining(busy, 0);
    assert.equal(res.ok, false);
    assert.equal(res.code, 'SQUAD_MINING');
  });

  it('когда все три отряда копают — свободных нет', () => {
    const user = {
      squads: [['a'], ['b'], ['c']],
      territory: { gold_0: mining(0), wood_0: { ...mining(1), resType: 'wood' }, iron_1: { ...mining(2), resType: 'iron' } },
    };
    assert.deepEqual(ts.freeSquadIndexes(user), []);
    assert.match(ts.requireSquadNotMining(user, 0).error, /Все отряды на шахтах/);
  });

  it('логово ур.2 сильнее логова ур.1 и по составу, и по HP', () => {
    const mid = territoryGuardTier(0);
    const hard = territoryGuardTier(1);
    assert.ok(hard.count > mid.count);
    assert.ok(hard.hpMult > mid.hpMult);
    assert.ok(hard.statMult > mid.statMult);
    // и добыча ур.2 ровно вдвое выше
    assert.equal(territoryRate(1), territoryRate(0) * 2);
  });
});

describe('territory recall — штраф за досрочный отзыв', () => {
  const { recallPenaltyPct, TERRITORY_CAP_HOURS } = require('../territory');
  const at = (hoursAgo) => ({ claimed: true, claimedAt: Date.now() - hoursAgo * 3600000 });

  it('до 2 часов сгорает 50%', () => {
    assert.equal(recallPenaltyPct(at(0.1)), 0.5);
    assert.equal(recallPenaltyPct(at(1.9)), 0.5);
  });

  it('на третьем часу — 35%', () => {
    assert.equal(recallPenaltyPct(at(2.1)), 0.35);
    assert.equal(recallPenaltyPct(at(2.9)), 0.35);
  });

  it('на последнем часу — 25%', () => {
    assert.equal(recallPenaltyPct(at(3.5)), 0.25);
  });

  it('полный цикл отработан — штрафа нет', () => {
    assert.equal(recallPenaltyPct(at(TERRITORY_CAP_HOURS)), 0);
    assert.equal(recallPenaltyPct(at(TERRITORY_CAP_HOURS + 5)), 0);
  });

  it('незанятая шахта штрафа не имеет', () => {
    assert.equal(recallPenaltyPct({ claimed: false }), 0);
  });
});

/**
 * Боссовые сундуки открываются ПАЧКОЙ (2.0.28).
 *
 * Жалоба игрока: «boss chest u cant open all». Клиент шлёт количество с 1.9.70,
 * а серверная ветка /api/chest/open его молча игнорировала и вскрывала ровно
 * один — кнопка «открыть все» открывала один сундук из двадцати.
 */
describe('пачка боссовых сундуков', () => {
  const { openBossChests, ensureUserMaterials } = require('../materials');
  const { backpackAddItem, backpackCount } = require('../backpack');

  const withChests = (id, n) => {
    const user = { backpackItems: {}, materials: {} };
    ensureUserMaterials(user);
    backpackAddItem(user, 'chest', id, n);
    return user;
  };

  it('открывает столько, сколько попросили', () => {
    const user = withChests('boss_epic_chest', 20);
    const r = openBossChests(user, 'boss_epic_chest', 20);
    assert.equal(r.ok, true);
    assert.equal(r.opened, 20);
    assert.equal(backpackCount(user, 'chest', 'boss_epic_chest'), 0, 'все сундуки списаны');
  });

  it('броски ПОШТУЧНЫЕ — пачка не вырождается в один умноженный дроп', () => {
    // Иначе двадцать сундуков дали бы один материал ×20 вместо россыпи, и
    // смысл открывать пачкой пропал бы: рецепты просят разные трофеи.
    const user = withChests('boss_epic_chest', 30);
    const r = openBossChests(user, 'boss_epic_chest', 30);
    assert.ok(r.drops.length > 1, `видов материалов ${r.drops.length} — броски слиплись в один`);
  });

  it('просьба сверх остатка обрезается, а не отклоняется', () => {
    const user = withChests('boss_common_chest', 3);
    const r = openBossChests(user, 'boss_common_chest', 999);
    assert.equal(r.opened, 3);
    assert.equal(backpackCount(user, 'chest', 'boss_common_chest'), 0);
  });

  it('без сундуков — понятный отказ, а не пустой успех', () => {
    const user = withChests('boss_common_chest', 0);
    const r = openBossChests(user, 'boss_common_chest', 5);
    assert.equal(r.ok, false);
    assert.match(r.error, /рюкзак/i);
  });

  it('роут /api/chest/open читает количество и для боссовых', () => {
    // Контракт: раньше ветка боссовых сундуков не смотрела на count вовсе.
    const fs2 = require('node:fs');
    const path2 = require('node:path');
    const src = fs2.readFileSync(path2.join(__dirname, '..', 'server.js'), 'utf8');
    const i = src.indexOf('if (isBossChestId(chestId))');
    const branch = src.slice(i, i + 1800);
    assert.match(branch, /parseBoundedInt\(count/, 'ветка обязана разбирать count');
    assert.match(branch, /openBossChests\(user, chestId/, 'и звать пакетное открытие');
    assert.match(branch, /questProgress\(user, 'chestsOpened', result\.opened\)/, 'задание считает все открытые');
  });
});
