/**
 * Beta reward structure — leaderboard rank prizes + special (non-rank) rewards.
 *
 * Design goal: the top-5 feel genuinely exclusive (only they get hero cards),
 * while top-50/100 still walk away with something worthwhile. Hero cards are
 * intentionally limited to top-5 so they keep their value; top-10 get a
 * skin/frame/badge, everyone else diamonds + chests + materials.
 *
 * `applies` lists which leaderboards these rank prizes are awarded on.
 */

const RANK_REWARD_TIERS = [
  {
    id: 'rank_1',
    minRank: 1,
    maxRank: 1,
    label: 'Топ‑1',
    accent: '#ffd54a',
    rewards: [
      { type: 'heroCard', icon: '🃏', text: 'Эксклюзивная карта героя', exclusive: true },
      { type: 'crystals', icon: '💎', amount: 5000, text: '5000 алмазов' },
      { type: 'chest', icon: '🎁', tier: 'rare', amount: 1, text: 'Редкий сундук' },
      { type: 'frame', icon: '🖼️', id: 'beta_winner_frame', text: 'Рамка «Победитель беты»' },
      { type: 'crown', icon: '👑', id: 'beta_winner_crown', text: 'Корона «Победитель беты»' },
      { type: 'role', icon: '👑', id: 'beta_winner', text: 'Роль «Победитель беты»' },
    ],
  },
  {
    id: 'rank_2_3',
    minRank: 2,
    maxRank: 3,
    label: 'Топ‑2–3',
    accent: '#d8dde6',
    rewards: [
      { type: 'heroCard', icon: '🃏', text: 'Эксклюзивная карта героя', exclusive: true },
      { type: 'crystals', icon: '💎', amount: 3000, text: '3000 алмазов' },
      { type: 'chest', icon: '🎁', tier: 'rare', amount: 1, text: 'Редкий сундук' },
      { type: 'frame', icon: '🖼️', id: 'season_elite_frame', text: 'Элитная сезонная рамка' },
    ],
  },
  {
    id: 'rank_4_5',
    minRank: 4,
    maxRank: 5,
    label: 'Топ‑4–5',
    accent: '#e0a463',
    rewards: [
      { type: 'heroSkin', icon: '✨', text: 'Эксклюзивная карта или особый скин героя', exclusive: true },
      { type: 'crystals', icon: '💎', amount: 2000, text: '2000 алмазов' },
      { type: 'chest', icon: '🎁', tier: 'high', amount: 1, text: 'Сундук высокого ранга' },
    ],
  },
  {
    id: 'rank_6_10',
    minRank: 6,
    maxRank: 10,
    label: 'Топ‑6–10',
    accent: '#c98b5e',
    rewards: [
      { type: 'crystals', icon: '💎', amount: 1500, text: '1500 алмазов' },
      { type: 'chest', icon: '🎁', tier: 'rare', amount: 3, text: '3 редких сундука' },
      { type: 'materials', icon: '🧪', text: 'Материалы для прокачки' },
      { type: 'badge', icon: '🎖️', id: 'beta_tester', text: 'Памятный значок бета‑тестера' },
    ],
  },
  {
    id: 'rank_11_25',
    minRank: 11,
    maxRank: 25,
    label: 'Топ‑11–25',
    accent: '#9c7bd0',
    rewards: [
      { type: 'crystals', icon: '💎', amount: 1000, text: '1000 алмазов' },
      { type: 'chest', icon: '🎁', tier: 'rare', amount: 2, text: '2 редких сундука' },
      { type: 'resources', icon: '📦', text: 'Набор ресурсов' },
    ],
  },
  {
    id: 'rank_26_50',
    minRank: 26,
    maxRank: 50,
    label: 'Топ‑26–50',
    accent: '#6f9bd1',
    rewards: [
      { type: 'crystals', icon: '💎', amount: 600, text: '600 алмазов' },
      { type: 'chest', icon: '🎁', tier: 'rare', amount: 1, text: '1 редкий сундук' },
      { type: 'materials', icon: '🧪', text: 'Материалы и ресурсы' },
    ],
  },
  {
    id: 'rank_51_100',
    minRank: 51,
    maxRank: 100,
    label: 'Топ‑51–100',
    accent: '#7d8794',
    rewards: [
      { type: 'crystals', icon: '💎', amount: 300, text: '300 алмазов' },
      { type: 'chest', icon: '🎁', tier: 'common', amount: 1, text: 'Обычный сундук' },
      { type: 'resources', icon: '📦', text: 'Небольшой набор ресурсов' },
    ],
  },
];

// Which leaderboards award the rank prizes above.
const REWARDED_LEADERBOARDS = ['power', 'floors', 'pvp', 'wins'];

// Non-rank beta rewards (granted manually by admins during the beta).
const SPECIAL_REWARDS = [
  { id: 'bug_bounty', icon: '🐛', title: 'За найденные серьёзные баги', text: 'Алмазы + значок «Охотник за багами»' },
  { id: 'best_idea', icon: '💡', title: 'За лучший отзыв или идею', text: 'Алмазы + рамка «Голос беты»' },
  { id: 'daily_active', icon: '🔥', title: 'За активность каждый день', text: 'Ежедневные бонусы + значок активности' },
  { id: 'helper', icon: '🤝', title: 'За помощь другим игрокам', text: 'Алмазы + значок «Наставник»' },
  { id: 'beta_finisher', icon: '🏁', title: 'За прохождение всех этапов беты', text: 'Эксклюзивный сундук + значок «Первопроходец»' },
];

function rewardTierForRank(rank) {
  return RANK_REWARD_TIERS.find((t) => rank >= t.minRank && rank <= t.maxRank) || null;
}

// Reward types that are auto-applied by grantTierRewards; anything else
// (hero cards, skins, material/resource bundles) is recorded as a claimable
// entry in user.pendingRewards for later fulfillment.
const CLAIMABLE_REWARD_TYPES = new Set(['heroCard', 'heroSkin', 'materials', 'resources']);

function pushUnique(arr, value) {
  if (!arr.includes(value)) arr.push(value);
}

/**
 * Apply a rank tier's rewards to a user. Additive and idempotent per
 * (seasonId, tierId): a second call for the same pair is a no-op.
 *
 *  - crystals            -> applyResourceChange({ crystals })
 *  - chest               -> recorded in user.pendingRewards (claimable, opened later)
 *  - frame               -> user.profileFrame + user.unlockedFrames[]
 *  - badge               -> user.betaBadges[]
 *  - role                -> user.roles[]
 *  - heroCard/heroSkin/… -> recorded in user.pendingRewards (fulfilled manually)
 *
 * `applyResourceChange` is a single-arg closure `(deltas) => …` supplied by the
 * caller (bound to the user + audit context). `opts` may carry `seasonId` and,
 * optionally, `assertNotClaimed`/`recordClaim` from the anti-cheat layer for an
 * extra double-grant guard on top of the local claim-key tracking.
 *
 * @returns {{ granted: object|null, alreadyGranted?: boolean, claimKey: string }}
 */
function grantTierRewards(user, tier, applyResourceChange, opts = {}) {
  if (!user || !tier) return { granted: null, claimKey: '' };

  const seasonId = opts.seasonId || 'beta';
  const claimKey = `${seasonId}:${tier.id}`;

  if (!Array.isArray(user.betaRankRewards)) user.betaRankRewards = [];
  if (user.betaRankRewards.includes(claimKey)) {
    return { granted: null, alreadyGranted: true, claimKey };
  }
  // Optional anti-cheat guard (belt-and-suspenders).
  if (typeof opts.assertNotClaimed === 'function') {
    const dup = opts.assertNotClaimed(user, 'beta_rank_reward', claimKey);
    if (dup && dup.ok === false) {
      pushUnique(user.betaRankRewards, claimKey);
      return { granted: null, alreadyGranted: true, claimKey };
    }
  }

  if (!Array.isArray(user.betaBadges)) user.betaBadges = [];
  if (!Array.isArray(user.roles)) user.roles = [];
  if (!Array.isArray(user.unlockedFrames)) user.unlockedFrames = [];
  if (!Array.isArray(user.ownedCosmetics)) user.ownedCosmetics = [];
  if (!Array.isArray(user.pendingRewards)) user.pendingRewards = [];

  const granted = {
    tierId: tier.id,
    crystals: 0,
    chests: [],
    frames: [],
    crowns: [],
    badges: [],
    roles: [],
    pending: [],
  };

  for (const r of tier.rewards || []) {
    if (!r || !r.type) continue;
    switch (r.type) {
      case 'crystals': {
        const amount = Math.max(0, Math.floor(Number(r.amount) || 0));
        if (amount > 0 && typeof applyResourceChange === 'function') {
          applyResourceChange({ crystals: amount });
          granted.crystals += amount;
        }
        break;
      }
      case 'chest': {
        const amount = Math.max(1, Math.floor(Number(r.amount) || 1));
        const chestTier = r.tier || 'common';
        user.pendingRewards.push({
          type: 'chest', tier: chestTier, amount,
          source: 'beta_rank', tierId: tier.id, seasonId, at: Date.now(),
        });
        granted.chests.push({ tier: chestTier, amount });
        break;
      }
      case 'frame': {
        if (r.id) {
          user.profileFrame = r.id;
          user.equippedFrame = r.id;
          pushUnique(user.unlockedFrames, r.id);
          pushUnique(user.ownedCosmetics, r.id);
          granted.frames.push(r.id);
        }
        break;
      }
      case 'crown': {
        if (r.id) {
          user.equippedCrown = r.id;
          pushUnique(user.ownedCosmetics, r.id);
          granted.crowns.push(r.id);
        }
        break;
      }
      case 'badge': {
        if (r.id) {
          pushUnique(user.betaBadges, r.id);
          granted.badges.push(r.id);
        }
        break;
      }
      case 'role': {
        if (r.id) {
          pushUnique(user.roles, r.id);
          granted.roles.push(r.id);
        }
        break;
      }
      default: {
        // heroCard / heroSkin / materials / resources — record as claimable.
        if (CLAIMABLE_REWARD_TYPES.has(r.type)) {
          const entry = {
            type: r.type, source: 'beta_rank', tierId: tier.id, seasonId,
            text: r.text || null, at: Date.now(),
          };
          if (r.id) entry.id = r.id;
          user.pendingRewards.push(entry);
          granted.pending.push({ type: r.type, id: r.id || null });
        }
        break;
      }
    }
  }

  pushUnique(user.betaRankRewards, claimKey);
  if (typeof opts.recordClaim === 'function') {
    opts.recordClaim(user, 'beta_rank_reward', claimKey, opts.claimMeta || {});
  }

  return { granted, claimKey };
}

function publicBetaRewards() {
  return {
    rankTiers: RANK_REWARD_TIERS,
    rewardedLeaderboards: REWARDED_LEADERBOARDS,
    specialRewards: SPECIAL_REWARDS,
    note: 'Награды беты. Карты героев — только топ‑5.',
  };
}

module.exports = {
  RANK_REWARD_TIERS,
  REWARDED_LEADERBOARDS,
  SPECIAL_REWARDS,
  rewardTierForRank,
  grantTierRewards,
  publicBetaRewards,
};
