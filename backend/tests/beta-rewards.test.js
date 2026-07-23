/**
 * Beta rank rewards tests — run: node --test backend/tests/beta-rewards.test.js
 *
 * Покрывает:
 *  - автовыдачу наград с механикой (сундуки в рюкзак, материалы, ресурсы,
 *    карты призыва, косметика) вместо записи в pendingRewards;
 *  - идемпотентность (повторная раздача не дублирует выдачу);
 *  - claimKey per-лидерборд (топ в двух рейтингах = два приза);
 *  - prosperity в списке рейтингов с призами.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  RANK_REWARD_TIERS,
  REWARDED_LEADERBOARDS,
  rewardTierForRank,
  grantTierRewards,
  publicBetaRewards,
} = require('../beta-rewards');
const { backpackCount } = require('../backpack');

function mockUser(id = 'u1') {
  return {
    id,
    firstName: 'Test',
    resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0 },
  };
}

// Мок applyResourceChange: применяет дельты к ресурсам и запоминает вызовы.
function makeResourceApplier(user, calls = []) {
  return (deltas) => {
    calls.push({ ...deltas });
    for (const [k, v] of Object.entries(deltas)) {
      user.resources[k] = (user.resources[k] || 0) + v;
    }
  };
}

function tierById(id) {
  return RANK_REWARD_TIERS.find((t) => t.id === id);
}

describe('beta rank rewards — автовыдача', () => {
  it('rank_1: алмазы мгновенно, сундук в рюкзак, косметика/роль сразу, heroCard без id — в pending', () => {
    const user = mockUser();
    const calls = [];
    const result = grantTierRewards(user, tierById('rank_1'), makeResourceApplier(user, calls), {
      seasonId: 's1', leaderboardId: 'power',
    });

    assert.equal(result.claimKey, 's1:power:rank_1');
    assert.equal(result.granted.crystals, 5000);
    assert.equal(user.resources.crystals, 5000);
    // Сундук НЕ в pendingRewards — лежит в рюкзаке как железный (rare → iron).
    assert.equal(backpackCount(user, 'chest', 'iron'), 1);
    assert.deepEqual(result.granted.chests, [{ tier: 'rare', chestId: 'iron', amount: 1 }]);
    // Косметика и роль — сразу.
    assert.equal(user.equippedFrame, 'beta_winner_frame');
    assert.ok(user.unlockedFrames.includes('beta_winner_frame'));
    assert.equal(user.equippedCrown, 'beta_winner_crown');
    assert.ok(user.ownedCosmetics.includes('beta_winner_frame'));
    assert.ok(user.ownedCosmetics.includes('beta_winner_crown'));
    assert.ok(user.roles.includes('beta_winner'));
    // Ручной выдачи осталась только «эксклюзивная карта героя» без конкретного id.
    assert.equal(user.pendingRewards.length, 1);
    assert.equal(user.pendingRewards[0].type, 'heroCard');
    assert.equal(user.pendingRewards[0].leaderboardId, 'power');
  });

  it('materials и resources начисляются сразу, а не пишутся в pendingRewards', () => {
    const user = mockUser();
    const calls = [];
    const res = grantTierRewards(user, tierById('rank_26_50'), makeResourceApplier(user, calls), {
      seasonId: 's1', leaderboardId: 'power',
    });
    assert.equal(user.materials.iron_ore, 5);
    assert.equal(user.materials.silver_shard, 2);
    assert.equal(res.granted.materials.iron_ore, 5);
    assert.ok(!user.pendingRewards.some((p) => p.type === 'materials'));

    const res2 = grantTierRewards(user, tierById('rank_11_25'), makeResourceApplier(user, calls), {
      seasonId: 's1', leaderboardId: 'power',
    });
    assert.equal(user.resources.gold, 5000);
    assert.equal(user.resources.wood, 2500);
    assert.equal(user.resources.iron, 1000);
    assert.equal(res2.granted.resources.gold, 5000);
    assert.ok(!user.pendingRewards.some((p) => p.type === 'resources'));
  });

  it('heroCard с id — карта в рюкзак, heroSkin с id — в ownedCosmetics, summonCards — в ресурсы', () => {
    const user = mockUser();
    const tier = {
      id: 'custom',
      rewards: [
        { type: 'heroCard', id: 'bloodline_militia_spearman' },
        { type: 'heroSkin', id: 'skin_test' },
        { type: 'summonCards', amount: 3 },
      ],
    };
    const res = grantTierRewards(user, tier, makeResourceApplier(user), {
      seasonId: 's1', leaderboardId: 'power',
    });
    assert.equal(backpackCount(user, 'card', 'bloodline_militia_spearman'), 1);
    assert.deepEqual(res.granted.heroCards, ['bloodline_militia_spearman']);
    assert.ok(user.ownedCosmetics.includes('skin_test'));
    assert.deepEqual(res.granted.skins, ['skin_test']);
    assert.equal(user.resources.summonCards, 3);
    assert.equal(res.granted.summonCards, 3);
    assert.equal(user.pendingRewards.length, 0);
  });

  it('полный рюкзак — сундук уходит в pendingRewards, чтобы не потерялся', () => {
    const user = mockUser();
    // Один занятый gear-слот из одного доступного → рюкзак полон.
    user.backpackSlots = 1;
    user.backpackItems = { 'equip:old_sword': 1 };
    const res = grantTierRewards(user, tierById('rank_51_100'), makeResourceApplier(user), {
      seasonId: 's1', leaderboardId: 'power',
    });
    assert.equal(backpackCount(user, 'chest', 'wood'), 0);
    const pendingChest = user.pendingRewards.find((p) => p.type === 'chest');
    assert.ok(pendingChest, 'сундук записан на ручную выдачу');
    assert.equal(pendingChest.tier, 'common');
    assert.ok(res.granted.pending.some((p) => p.type === 'chest'));
  });
});

describe('beta rank rewards — идемпотентность', () => {
  it('повторная раздача того же рейтинга — no-op', () => {
    const user = mockUser();
    const apply = makeResourceApplier(user);
    const opts = { seasonId: 's1', leaderboardId: 'power' };
    grantTierRewards(user, tierById('rank_6_10'), apply, opts);
    const again = grantTierRewards(user, tierById('rank_6_10'), apply, opts);

    assert.equal(again.alreadyGranted, true);
    assert.equal(again.granted, null);
    assert.equal(user.resources.crystals, 1500, 'алмазы не задвоились');
    assert.equal(backpackCount(user, 'chest', 'iron'), 3, 'сундуки не задвоились');
    assert.equal(user.materials.iron_ore, 5, 'материалы не задвоились');
  });

  it('claimKey per-лидерборд: топ в двух рейтингах получает два приза', () => {
    const user = mockUser();
    const apply = makeResourceApplier(user);
    const first = grantTierRewards(user, tierById('rank_6_10'), apply, { seasonId: 's1', leaderboardId: 'power' });
    const second = grantTierRewards(user, tierById('rank_6_10'), apply, { seasonId: 's1', leaderboardId: 'prosperity' });

    assert.equal(first.claimKey, 's1:power:rank_6_10');
    assert.equal(second.claimKey, 's1:prosperity:rank_6_10');
    assert.ok(!second.alreadyGranted, 'второй рейтинг — отдельный приз');
    assert.equal(user.resources.crystals, 3000, 'приз за каждый рейтинг');
    assert.equal(backpackCount(user, 'chest', 'iron'), 6);
    // А повтор по каждому из рейтингов — по-прежнему no-op.
    assert.equal(grantTierRewards(user, tierById('rank_6_10'), apply, { seasonId: 's1', leaderboardId: 'power' }).alreadyGranted, true);
    assert.equal(grantTierRewards(user, tierById('rank_6_10'), apply, { seasonId: 's1', leaderboardId: 'prosperity' }).alreadyGranted, true);
  });
});

describe('beta rank rewards — prosperity', () => {
  it('1.5: призовые только у застройки и арены', () => {
    assert.deepEqual([...REWARDED_LEADERBOARDS].sort(), ['prosperity', 'pvp']);
    assert.ok(publicBetaRewards().rewardedLeaderboards.includes('prosperity'));
    // Топ-1 арены получает 3000 алмазов против 5000 у застройки.
    const byMode = publicBetaRewards().rankTiersByMode;
    const top = (mode) => byMode[mode][0].rewards.find((r) => r.type === 'crystals').amount;
    assert.equal(top('prosperity'), 5000);
    assert.equal(top('pvp'), 3000);
  });

  it('rewardTierForRank по-прежнему накрывает топ-100', () => {
    assert.equal(rewardTierForRank(1).id, 'rank_1');
    assert.equal(rewardTierForRank(100).id, 'rank_51_100');
    assert.equal(rewardTierForRank(101), null);
  });
});
