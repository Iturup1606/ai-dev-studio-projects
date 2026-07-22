const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  ACHIEVEMENTS, publicAchievements, claimAchievement, completedAchievementsCount,
} = require('../achievements');

/** Minimal user the achievement stat-fns read from. */
const mkUser = (over = {}) => ({
  wins: 0, heroes: [], lordLevel: 1, pveTier: 0, towerFloor: 0, referralCount: 0,
  resources: { gold: 0, crystals: 0 }, ...over,
});

describe('achievements — unlock conditions', () => {
  it('nothing is claimable at a fresh account', () => {
    const u = mkUser();
    for (const a of publicAchievements(u)) {
      assert.equal(a.claimable, false, `${a.id} must not be claimable at zero`);
    }
  });

  it('a tier becomes claimable exactly when the stat reaches its target', () => {
    // battles_won tier 1 target = 10
    const below = publicAchievements(mkUser({ wins: 9 })).find((a) => a.id === 'battles_won');
    const at = publicAchievements(mkUser({ wins: 10 })).find((a) => a.id === 'battles_won');
    assert.equal(below.claimable, false, '9 wins < 10 → not claimable');
    assert.equal(at.claimable, true, '10 wins == target → claimable');
  });

  it('derives progress from live stats, no separate tracking', () => {
    const a = publicAchievements(mkUser({ heroes: [{}, {}, {}] })).find((x) => x.id === 'heroes_collected');
    assert.equal(a.value, 3);
    assert.equal(a.target, 5); // next goal
  });
});

describe('achievements — one-time claim, no double reward', () => {
  it('claims the reached tier once and returns its reward', () => {
    const u = mkUser({ wins: 10 });
    const r = claimAchievement(u, 'battles_won');
    assert.equal(r.ok, true);
    // Ожидания синхронизированы с текущим дизайном: 5000 × ECON_SCALE(10) = 50 000
    assert.deepEqual(r.reward, { gold: 50000 });
    assert.equal(u.achievementsClaimed.battles_won, 0, 'tier index 0 recorded');
  });

  it('a second claim with no new progress yields nothing', () => {
    const u = mkUser({ wins: 10 });
    assert.equal(claimAchievement(u, 'battles_won').ok, true);
    const again = claimAchievement(u, 'battles_won');
    assert.equal(again.ok, false);
    assert.equal(again.error, 'nothing to claim');
  });

  it('claiming after reaching a HIGHER tier grants only the new tiers', () => {
    const u = mkUser({ wins: 10 });
    claimAchievement(u, 'battles_won'); // tier 0 (gold 50000 с учётом ECON_SCALE)
    u.wins = 50; // now tier 1 reached (crystals 20)
    const r = claimAchievement(u, 'battles_won');
    assert.equal(r.ok, true);
    assert.deepEqual(r.reward, { crystals: 20 }, 'only the newly reached tier, not gold again');
    assert.equal(u.achievementsClaimed.battles_won, 1);
  });

  it('jumping straight to the top tier catches up all unclaimed tiers, summed', () => {
    const u = mkUser({ wins: 200 }); // reaches tiers 0,1,2 at once
    const r = claimAchievement(u, 'battles_won');
    assert.equal(r.ok, true);
    // tier0 gold 50000 (5000 × ECON_SCALE) + tier1 crystals 20 + tier2 crystals 50
    assert.deepEqual(r.reward, { gold: 50000, crystals: 70 });
    assert.equal(u.achievementsClaimed.battles_won, 2, 'top tier recorded');
    assert.equal(claimAchievement(u, 'battles_won').ok, false, 'maxed → nothing more');
  });

  it('unknown achievement id is rejected', () => {
    const r = claimAchievement(mkUser(), 'does_not_exist');
    assert.equal(r.ok, false);
  });
});

describe('achievements — persisted state (what reaches KV)', () => {
  it('claim state lives on user.achievementsClaimed and survives a serialize round-trip', () => {
    const u = mkUser({ wins: 50 });
    claimAchievement(u, 'battles_won');
    // Simulate KV save+reload: JSON is exactly what storage.js persists.
    const reloaded = JSON.parse(JSON.stringify(u));
    const after = publicAchievements(reloaded).find((a) => a.id === 'battles_won');
    // Tier 0 and 1 were claimed together (wins 50 ≥ 50) — next pursued tier is 2.
    assert.equal(reloaded.achievementsClaimed.battles_won, 1);
    assert.equal(after.tier, 3, 'after reload the pursued tier is preserved');
    assert.equal(after.claimable, false, 'already-claimed tier is not re-claimable after reload');
  });
});

describe('achievements — completed count feeds titles', () => {
  it('counts only fully-maxed achievements', () => {
    assert.equal(completedAchievementsCount(mkUser()), 0);
    // Max out battles_won (200) and lord_level (30) fully.
    const u = mkUser({ wins: 200, lordLevel: 30 });
    assert.equal(completedAchievementsCount(u), 2);
  });

  it('publicAchievements exposes a coherent shape', () => {
    const a = publicAchievements(mkUser({ wins: 200 })).find((x) => x.id === 'battles_won');
    assert.ok(['id', 'value', 'tier', 'target', 'reward', 'claimable', 'maxed', 'totalTiers'].every((k) => k in a));
    assert.equal(a.totalTiers, 3);
    assert.equal(a.claimable, true);
  });

  it('every achievement has exactly 3 tiers with ascending targets', () => {
    for (const a of ACHIEVEMENTS) {
      assert.equal(a.tiers.length, 3, `${a.id} should have 3 tiers`);
      const targets = a.tiers.map((t) => t.target);
      assert.deepEqual(targets, [...targets].sort((x, y) => x - y), `${a.id} targets ascending`);
    }
  });
});
