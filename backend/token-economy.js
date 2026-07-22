/**
 * Game token reward economy — controlled payouts with anti-abuse limits.
 * Actual SPL transfer happens only after server-side eligibility checks.
 */
const { getSolanaConfig } = require('./solana-config');
const { ensurePvpSeasonUser } = require('./pvp-season');

/** @typedef {{ id: string, title: string, description: string, amount: number, category: string, cooldownHours?: number, maxPerDay?: number, requires?: object }} TokenRewardDef */

/** Reward catalog — extend for seasons, PvP, tournaments, clans */
const TOKEN_REWARD_CATALOG = [
  {
    id: 'season_daily_login',
    title: 'Ежедневный вход (сезон)',
    description: 'Награда за вход в игру раз в сутки',
    amount: 5,
    category: 'daily',
    maxPerDay: 1,
    cooldownHours: 20,
  },
  {
    id: 'pvp_win_bonus',
    title: 'Победа в PvP',
    description: 'Бонус за победу в арене (после победного боя)',
    amount: 10,
    category: 'pvp',
    maxPerDay: 5,
    cooldownHours: 1,
  },
  {
    id: 'season_tier_silver',
    title: 'Сезон: Серебро',
    description: 'SPL-награда за 250+ очков сезона арены',
    amount: 15,
    category: 'season',
    perSeason: true,
    requires: { minSeasonPoints: 250 },
  },
  {
    id: 'season_tier_gold',
    title: 'Сезон: Золото',
    description: 'SPL-награда за 700+ очков сезона арены',
    amount: 35,
    category: 'season',
    perSeason: true,
    requires: { minSeasonPoints: 700 },
  },
  {
    id: 'season_tier_platinum',
    title: 'Сезон: Платина',
    description: 'SPL-награда за 1400+ очков сезона арены',
    amount: 60,
    category: 'season',
    perSeason: true,
    requires: { minSeasonPoints: 1400 },
  },
  {
    id: 'season_tier_legend',
    title: 'Сезон: Легенда',
    description: 'SPL-награда за 2500+ очков сезона арены',
    amount: 100,
    category: 'season',
    perSeason: true,
    requires: { minSeasonPoints: 2500 },
  },
  {
    id: 'arena_rating_1200',
    title: 'Рейтинг арены 1200+',
    description: 'Бонус за достижение рейтинга 1200',
    amount: 20,
    category: 'pvp',
    once: true,
    requires: { minArenaRating: 1200 },
  },
  {
    id: 'tower_floor_milestone',
    title: 'Этаж башни (каждые 10)',
    description: 'За прохождение каждого 10-го этажа башни',
    amount: 25,
    category: 'pve',
    maxPerDay: 3,
    cooldownHours: 0,
    requires: { minTowerFloor: 10 },
  },
  {
    id: 'leaderboard_weekly',
    title: 'Топ рейтинга (неделя)',
    description: 'Награда за попадание в топ-100 по мощи (ручной пул)',
    amount: 50,
    category: 'leaderboard',
    maxPerDay: 1,
    cooldownHours: 168,
    manualReview: true,
  },
  {
    id: 'guild_boss_contribution',
    title: 'Удар по боссу альянса',
    description: 'За участие в рейде босса гильдии',
    amount: 8,
    category: 'guild',
    maxPerDay: 3,
    cooldownHours: 4,
  },
  {
    id: 'rare_achievement_first_boss',
    title: 'Первый босс арены',
    description: 'Одноразовая награда за победу над боссом 10-го этажа',
    amount: 100,
    category: 'achievement',
    once: true,
    requires: { minPveTier: 10 },
  },
];

const DAILY_TOKEN_CAP = parseInt(process.env.SOLANA_DAILY_CLAIM_CAP || '200', 10);
const GLOBAL_DAILY_CLAIMS_KEY = 'daily';

function ensureSolanaUser(user) {
  if (!user.solana) {
    user.solana = {
      walletAddress: null,
      walletVerifiedAt: null,
      pendingAuth: null,
      tokenBalanceCached: '0',
      lastTokenSyncAt: null,
      claimedRewards: {},
      rewardHistory: [],
      txHistory: [],
      dailyClaimTotals: {},
      // Future: nftHeroes, nftItems, staking, marketplace
      nft: { heroes: [], items: [] },
      staking: null,
    };
  }
  if (!user.solana.claimedRewards) user.solana.claimedRewards = {};
  if (!user.solana.rewardHistory) user.solana.rewardHistory = [];
  if (!user.solana.txHistory) user.solana.txHistory = [];
  if (!user.solana.dailyClaimTotals) user.solana.dailyClaimTotals = {};
  if (!user.solana.nft) user.solana.nft = { heroes: [], items: [] };
  return user.solana;
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function getRewardDef(rewardId) {
  return TOKEN_REWARD_CATALOG.find((r) => r.id === rewardId) || null;
}

function countClaimsToday(user, rewardId) {
  const sol = ensureSolanaUser(user);
  const day = todayKey();
  const bucket = sol.dailyClaimTotals[day] || {};
  return bucket[rewardId] || 0;
}

function totalClaimedToday(user) {
  const sol = ensureSolanaUser(user);
  const day = todayKey();
  const bucket = sol.dailyClaimTotals[day] || {};
  return Object.values(bucket).reduce((s, n) => s + n, 0);
}

function recordDailyClaim(user, rewardId, amount) {
  const sol = ensureSolanaUser(user);
  const day = todayKey();
  if (!sol.dailyClaimTotals[day]) sol.dailyClaimTotals[day] = {};
  sol.dailyClaimTotals[day][rewardId] = (sol.dailyClaimTotals[day][rewardId] || 0) + 1;
  sol.dailyClaimTotals[day][GLOBAL_DAILY_CLAIMS_KEY] =
    (sol.dailyClaimTotals[day][GLOBAL_DAILY_CLAIMS_KEY] || 0) + amount;
}

function meetsRequirements(user, def) {
  const req = def.requires || {};
  if (req.minTowerFloor != null && (user.towerFloor || 0) < req.minTowerFloor) return false;
  if (req.minPveTier != null && (user.pveTier || 0) < req.minPveTier) return false;
  if (req.minWins != null && (user.wins || 0) < req.minWins) return false;
  if (req.minSeasonPoints != null && (user.seasonPoints || 0) < req.minSeasonPoints) return false;
  if (req.minArenaRating != null && (user.arenaRating || 0) < req.minArenaRating) return false;
  return true;
}

function lastClaimAt(user, rewardId) {
  const sol = ensureSolanaUser(user);
  const entry = sol.claimedRewards[rewardId];
  return entry?.lastAt || 0;
}

/**
 * Check if user can claim a reward (does not mutate state).
 */
function evaluateClaimEligibility(user, rewardId) {
  ensurePvpSeasonUser(user);
  const def = getRewardDef(rewardId);
  if (!def) return { ok: false, error: 'Unknown reward' };

  const sol = ensureSolanaUser(user);
  if (!sol.walletAddress || !sol.walletVerifiedAt) {
    return { ok: false, error: 'Подключите и подтвердите Solana-кошелёк' };
  }

  if (def.manualReview) {
    return { ok: false, error: 'Эта награда выдаётся вручную администрацией сезона' };
  }

  if (def.once && sol.claimedRewards[rewardId]?.count > 0) {
    return { ok: false, error: 'Награда уже получена' };
  }

  if (def.perSeason && sol.claimedRewards[rewardId]?.seasonId === user.seasonId) {
    return { ok: false, error: 'Награда сезона уже получена' };
  }

  if (!meetsRequirements(user, def)) {
    return { ok: false, error: 'Условия награды ещё не выполнены' };
  }

  const maxPerDay = def.maxPerDay ?? 999;
  if (countClaimsToday(user, rewardId) >= maxPerDay) {
    return { ok: false, error: 'Дневной лимит этой награды исчерпан' };
  }

  const cooldownMs = (def.cooldownHours || 0) * 3600 * 1000;
  const lastAt = lastClaimAt(user, rewardId);
  if (cooldownMs > 0 && Date.now() - lastAt < cooldownMs) {
    const waitMin = Math.ceil((cooldownMs - (Date.now() - lastAt)) / 60000);
    return { ok: false, error: `Подождите ещё ~${waitMin} мин` };
  }

  const projectedDaily = totalClaimedToday(user) + def.amount;
  if (projectedDaily > DAILY_TOKEN_CAP) {
    return { ok: false, error: `Дневной лимит токенов (${DAILY_TOKEN_CAP}) исчерпан` };
  }

  return { ok: true, def, amount: def.amount };
}

function recordSuccessfulClaim(user, rewardId, amount, txSignature) {
  const def = getRewardDef(rewardId);
  const sol = ensureSolanaUser(user);
  const now = Date.now();
  const prev = sol.claimedRewards[rewardId] || { count: 0, totalAmount: 0 };
  sol.claimedRewards[rewardId] = {
    count: prev.count + 1,
    totalAmount: prev.totalAmount + amount,
    lastAt: now,
    seasonId: def?.perSeason ? user.seasonId : prev.seasonId,
  };
  recordDailyClaim(user, rewardId, amount);

  const historyEntry = {
    id: `${rewardId}_${now}`,
    rewardId,
    amount,
    at: now,
    txSignature: txSignature || null,
    status: txSignature ? 'confirmed' : 'pending',
  };
  sol.rewardHistory.unshift(historyEntry);
  if (sol.rewardHistory.length > 100) sol.rewardHistory.length = 100;

  if (txSignature) {
    sol.txHistory.unshift({
      type: 'reward_claim',
      amount,
      signature: txSignature,
      at: now,
      status: 'confirmed',
    });
    if (sol.txHistory.length > 50) sol.txHistory.length = 50;
  }

  return historyEntry;
}

function pendingRewardContext(user, rewardId) {
  const events = user.solana?.tokenEvents || {};
  const unused = Object.values(events)
    .filter((event) => !event.used)
    .sort((a, b) => (b.at || 0) - (a.at || 0));

  if (rewardId === 'pvp_win_bonus') {
    const event = unused.find((item) => item.eventType === 'pvp_win');
    return event ? { battleId: event.eventId } : null;
  }
  if (rewardId === 'guild_boss_contribution') {
    const event = unused.find((item) => item.eventType === 'guild_boss');
    return event ? { bossAttackId: event.eventId } : null;
  }
  if (rewardId === 'rare_achievement_first_boss') {
    const event = unused.find((item) => item.eventType === 'pve_boss_win');
    return event ? { battleId: event.eventId } : null;
  }
  if (rewardId === 'tower_floor_milestone') {
    const claimed = user.solana?.claimedTowerMilestones || {};
    const event = unused.find((item) => item.eventType === 'tower_milestone' && item.floor % 10 === 0 && !claimed[item.floor]);
    if (event) return { floor: event.floor };
    const floor = Number(user.towerFloor || 0);
    if (floor >= 10 && floor % 10 === 0 && !claimed[floor]) return { floor };
  }
  return null;
}

function publicTokenRewards(user) {
  return TOKEN_REWARD_CATALOG.map((def) => {
    const eligibility = evaluateClaimEligibility(user, def.id);
    const sol = ensureSolanaUser(user);
    const claimed = sol.claimedRewards[def.id];
    const claimContext = pendingRewardContext(user, def.id);
    const needsEvent = ['pvp_win_bonus', 'tower_floor_milestone', 'guild_boss_contribution', 'rare_achievement_first_boss'].includes(def.id);
    const claimable = eligibility.ok && (!needsEvent || !!claimContext);
    return {
      id: def.id,
      title: def.title,
      description: def.description,
      amount: def.amount,
      category: def.category,
      claimable,
      reason: eligibility.ok
        ? (claimable ? null : 'Сначала выполните игровое событие для этой награды')
        : eligibility.error,
      claimContext: claimable ? claimContext : null,
      claimedCount: claimed?.count || 0,
      once: !!def.once,
      perSeason: !!def.perSeason,
      manualReview: !!def.manualReview,
    };
  });
}

function publicSolanaState(user) {
  const sol = ensureSolanaUser(user);
  const cfg = getSolanaConfig();
  return {
    walletAddress: sol.walletAddress,
    walletVerified: !!sol.walletVerifiedAt,
    walletVerifiedAt: sol.walletVerifiedAt,
    tokenBalanceCached: sol.tokenBalanceCached,
    lastTokenSyncAt: sol.lastTokenSyncAt,
    tokenSymbol: cfg.tokenSymbol || 'BLOOD',
    network: cfg.network,
    isMainnet: cfg.isMainnet,
    payoutsEnabled: cfg.payoutsEnabled,
    rewards: publicTokenRewards(user),
    dailyClaimedTotal: totalClaimedToday(user),
    dailyClaimCap: DAILY_TOKEN_CAP,
    nft: { heroCount: (sol.nft?.heroes || []).length, itemCount: (sol.nft?.items || []).length },
    stakingActive: !!sol.staking,
  };
}

module.exports = {
  TOKEN_REWARD_CATALOG,
  DAILY_TOKEN_CAP,
  ensureSolanaUser,
  evaluateClaimEligibility,
  recordSuccessfulClaim,
  publicSolanaState,
  publicTokenRewards,
  getRewardDef,
  pendingRewardContext,
};
