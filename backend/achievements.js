const { ECON_SCALE } = require('./economy');
/**
 * Achievements / medals. Progress is DERIVED from existing player stats (wins,
 * heroes, lord level, floors, tower, referrals) — no extra per-action tracking.
 * Each achievement has 3 tiers; claimed tiers are stored on user.achievementsClaimed
 * ({ [id]: highestClaimedTierIndex }). Rewards are one-time per tier.
 */

const ACHIEVEMENTS = [
  { id: 'battles_won', cat: 'battle', icon: '⚔️', stat: (u) => u.wins || 0, tiers: [
    { target: 10, reward: { gold: 5000 * ECON_SCALE } },
    { target: 50, reward: { crystals: 20 } },
    { target: 200, reward: { crystals: 50 } },
  ] },
  { id: 'heroes_collected', cat: 'collection', icon: '🦸', stat: (u) => (Array.isArray(u.heroes) ? u.heroes.length : 0), tiers: [
    { target: 5, reward: { gold: 5000 * ECON_SCALE } },
    { target: 15, reward: { crystals: 20 } },
    { target: 30, reward: { crystals: 60 } },
  ] },
  { id: 'lord_level', cat: 'progress', icon: '👑', stat: (u) => u.lordLevel || 1, tiers: [
    { target: 5, reward: { gold: 3000 * ECON_SCALE } },
    { target: 15, reward: { crystals: 15 } },
    { target: 30, reward: { crystals: 40 } },
  ] },
  { id: 'floors_cleared', cat: 'progress', icon: '🗺️', stat: (u) => u.pveTier || 0, tiers: [
    { target: 5, reward: { gold: 4000 * ECON_SCALE } },
    { target: 20, reward: { crystals: 20 } },
    { target: 50, reward: { crystals: 50 } },
  ] },
  { id: 'tower_floor', cat: 'progress', icon: '🏯', stat: (u) => u.towerFloor || 0, tiers: [
    { target: 5, reward: { gold: 4000 * ECON_SCALE } },
    { target: 15, reward: { crystals: 20 } },
    { target: 30, reward: { crystals: 50 } },
  ] },
  { id: 'friends_invited', cat: 'social', icon: '🤝', stat: (u) => u.referralCount || 0, tiers: [
    { target: 1, reward: { crystals: 10 } },
    { target: 5, reward: { crystals: 30 } },
    { target: 10, reward: { crystals: 60 } },
  ] },
];

const ACH_BY_ID = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));

function ensureAchievements(user) {
  if (!user.achievementsClaimed || typeof user.achievementsClaimed !== 'object') {
    user.achievementsClaimed = {};
  }
  return user.achievementsClaimed;
}

function highestReachedTier(def, value) {
  let reached = -1;
  def.tiers.forEach((t, i) => { if (value >= t.target) reached = i; });
  return reached;
}

/** Per-achievement progress for the client (value, current target, claim state). */
function publicAchievements(user) {
  const claimed = ensureAchievements(user);
  return ACHIEVEMENTS.map((a) => {
    const value = a.stat(user);
    const claimedTier = Number.isInteger(claimed[a.id]) ? claimed[a.id] : -1;
    const reachedTier = highestReachedTier(a, value);
    const nextIdx = Math.min(a.tiers.length - 1, claimedTier + 1);
    return {
      id: a.id,
      cat: a.cat,
      icon: a.icon,
      value,
      tier: nextIdx + 1,               // 1-based tier currently being pursued
      target: a.tiers[nextIdx].target, // next goal
      reward: a.tiers[nextIdx].reward,
      claimable: reachedTier > claimedTier,
      maxed: claimedTier >= a.tiers.length - 1,
      totalTiers: a.tiers.length,
    };
  });
}

/** Claim every reached-but-unclaimed tier of one achievement. Returns summed reward. */
function claimAchievement(user, id) {
  const def = ACH_BY_ID.get(id);
  if (!def) return { ok: false, error: 'unknown achievement' };
  const claimed = ensureAchievements(user);
  const value = def.stat(user);
  const claimedTier = Number.isInteger(claimed[id]) ? claimed[id] : -1;
  const reachedTier = highestReachedTier(def, value);
  if (reachedTier <= claimedTier) return { ok: false, error: 'nothing to claim' };

  const reward = {};
  for (let i = claimedTier + 1; i <= reachedTier; i++) {
    for (const [k, v] of Object.entries(def.tiers[i].reward)) reward[k] = (reward[k] || 0) + v;
  }
  claimed[id] = reachedTier;
  return { ok: true, reward, tier: reachedTier };
}

/**
 * Стена достижений (1.9.67) — до пяти значков, которые игрок сам вынес в
 * профиль. Приём Rise of Kingdoms: витрину собирает игрок, а не автоподбор.
 *
 * Хранится ТОЛЬКО список id. Прогресс, тиры и иконки по-прежнему считаются в
 * publicAchievements от текущих статов — копии этих чисел в профиле не живут,
 * иначе витрина отстанет от реального прогресса.
 */
const SHOWCASE_MAX = 5;
const ACHIEVEMENT_IDS = new Set(ACHIEVEMENTS.map((a) => a.id));

/** Список, который игрок выбрал сам. Пустой список = автоподбор на клиенте. */
function showcaseAchievements(user) {
  const raw = Array.isArray(user?.showcaseAchievements) ? user.showcaseAchievements : [];
  return raw.filter((id) => ACHIEVEMENT_IDS.has(id)).slice(0, SHOWCASE_MAX);
}

function setShowcaseAchievements(user, ids) {
  if (!Array.isArray(ids)) return { ok: false, error: 'ids must be an array', code: 'BAD_INPUT' };
  if (ids.length > SHOWCASE_MAX) {
    return { ok: false, error: `Не больше ${SHOWCASE_MAX} значков на стене`, code: 'SHOWCASE_FULL' };
  }
  const seen = new Set();
  const clean = [];
  for (const id of ids) {
    if (typeof id !== 'string' || !ACHIEVEMENT_IDS.has(id)) {
      return { ok: false, error: 'unknown achievement', code: 'BAD_ACHIEVEMENT' };
    }
    if (seen.has(id)) continue;
    seen.add(id);
    clean.push(id);
  }
  user.showcaseAchievements = clean;
  return { ok: true, showcase: clean };
}

/** Count of fully-completed achievements — feeds titles / prestige later. */
function completedAchievementsCount(user) {
  const claimed = ensureAchievements(user);
  return ACHIEVEMENTS.reduce((n, a) => {
    const value = a.stat(user);
    return n + (highestReachedTier(a, value) >= a.tiers.length - 1 ? 1 : 0);
  }, 0);
}

module.exports = {
  ACHIEVEMENTS,
  SHOWCASE_MAX,
  publicAchievements,
  showcaseAchievements,
  setShowcaseAchievements,
  claimAchievement,
  completedAchievementsCount,
};
