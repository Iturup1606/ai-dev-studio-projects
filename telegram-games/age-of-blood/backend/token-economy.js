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
    cooldownHours: 0,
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
    description: 'SPL-награда за 120+ очков сезона арены',
    amount: 15,
    category: 'season',
    perSeason: true,
    requires: { minSeasonPoints: 120 },
  },
  {
    id: 'season_tier_gold',
    title: 'Сезон: Золото',
    description: 'SPL-награда за 280+ очков сезона арены',
    amount: 35,
    category: 'season',
    perSeason: true,
    requires: { minSeasonPoints: 280 },
  },
  {
    id: 'season_tier_platinum',
    title: 'Сезон: Платина',
    description: 'SPL-награда за 520+ очков сезона арены',
    amount: 60,
    category: 'season',
    perSeason: true,
    requires: { minSeasonPoints: 520 },
  },
  {
    id: 'season_tier_legend',
    title: 'Сезон: Легенда',
    description: 'SPL-награда за 900+ очков сезона арены',
    amount: 100,
    category: 'season',
    perSeason: true,
    requires: { minSeasonPoints: 900 },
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
const GLOBAL_DAILY_CLAIMS_KEY = '__totalAmount';
const { isClosedBetaEnabled } = require('./beta-access');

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
  const rewardTotal = Number(bucket[GLOBAL_DAILY_CLAIMS_KEY] ?? bucket.daily ?? 0) || 0;
  const generalClaimTotal = Number(sol.dailyDevnetClaims?.[day]?.total || 0) || 0;
  return rewardTotal + generalClaimTotal;
}

function recordDailyClaim(user, rewardId, amount) {
  const sol = ensureSolanaUser(user);
  const day = todayKey();
  if (!sol.dailyClaimTotals[day]) sol.dailyClaimTotals[day] = {};
  if (sol.dailyClaimTotals[day][GLOBAL_DAILY_CLAIMS_KEY] == null) {
    sol.dailyClaimTotals[day][GLOBAL_DAILY_CLAIMS_KEY] = Number(sol.dailyClaimTotals[day].daily || 0) || 0;
  }
  sol.dailyClaimTotals[day][rewardId] = (sol.dailyClaimTotals[day][rewardId] || 0) + 1;
  sol.dailyClaimTotals[day][GLOBAL_DAILY_CLAIMS_KEY] =
    (sol.dailyClaimTotals[day][GLOBAL_DAILY_CLAIMS_KEY] || 0) + amount;
}

function checkRequirements(user, def) {
  const req = def.requires || {};
  if (req.minTowerFloor != null && (user.towerFloor || 0) < req.minTowerFloor) {
    return { ok: false, error: `Нужно пройти этаж башни ${req.minTowerFloor} (сейчас ${user.towerFloor || 0})`, code: 'TOWER_LEVEL_REQUIRED' };
  }
  if (req.minPveTier != null && (user.pveTier || 0) < req.minPveTier) {
    return { ok: false, error: `Нужно победить босса уровня ${req.minPveTier}`, code: 'PVE_TIER_REQUIRED' };
  }
  if (req.minWins != null && (user.wins || 0) < req.minWins) {
    return { ok: false, error: `Нужно побед: ${req.minWins} (сейчас ${user.wins || 0})`, code: 'WINS_REQUIRED' };
  }
  if (req.minSeasonPoints != null && (user.seasonPoints || 0) < req.minSeasonPoints) {
    return { ok: false, error: `Нужно ${req.minSeasonPoints} очков сезона (сейчас ${user.seasonPoints || 0})`, code: 'SEASON_POINTS_REQUIRED' };
  }
  if (req.minArenaRating != null && (user.arenaRating || 0) < req.minArenaRating) {
    return { ok: false, error: `Нужен рейтинг арены ${req.minArenaRating} (сейчас ${user.arenaRating || 0})`, code: 'ARENA_RATING_REQUIRED' };
  }
  return { ok: true };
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
  if (!def) return { ok: false, error: 'Неизвестная награда', code: 'UNKNOWN_REWARD' };

  if (isClosedBetaEnabled() && (!user.betaAccess || !user.walletVerified || user.walletNetwork !== 'devnet')) {
    return { ok: false, error: 'Требуется одобренный доступ к закрытой пред-бете', code: 'BETA_ACCESS_REQUIRED' };
  }

  const sol = ensureSolanaUser(user);
  if (!sol.walletAddress || !sol.walletVerifiedAt) {
    return { ok: false, error: 'Подключите и подтвердите Solana-кошелёк', code: 'WALLET_NOT_LINKED' };
  }

  if (def.manualReview) {
    return { ok: false, error: 'Эта награда выдаётся вручную администрацией сезона', code: 'MANUAL_REVIEW' };
  }

  if (def.once && sol.claimedRewards[rewardId]?.count > 0) {
    return { ok: false, error: 'Награда уже получена', code: 'ALREADY_CLAIMED' };
  }

  if (def.perSeason && sol.claimedRewards[rewardId]?.seasonId === user.seasonId) {
    return { ok: false, error: 'Награда сезона уже получена', code: 'ALREADY_CLAIMED' };
  }

  const requirements = checkRequirements(user, def);
  if (!requirements.ok) return requirements;

  const maxPerDay = def.maxPerDay ?? 999;
  if (countClaimsToday(user, rewardId) >= maxPerDay) {
    return { ok: false, error: 'Дневной лимит этой награды исчерпан', code: 'REWARD_DAILY_LIMIT' };
  }

  const cooldownMs = (def.cooldownHours || 0) * 3600 * 1000;
  const lastAt = lastClaimAt(user, rewardId);
  if (cooldownMs > 0 && Date.now() - lastAt < cooldownMs) {
    const waitMin = Math.ceil((cooldownMs - (Date.now() - lastAt)) / 60000);
    return {
      ok: false,
      error: `Подождите ещё ~${waitMin} мин`,
      code: 'REWARD_COOLDOWN',
      nextClaimAt: lastAt + cooldownMs,
      waitMs: cooldownMs - (Date.now() - lastAt),
    };
  }

  const projectedDaily = totalClaimedToday(user) + def.amount;
  if (projectedDaily > DAILY_TOKEN_CAP) {
    return { ok: false, error: `Дневной лимит токенов (${DAILY_TOKEN_CAP}) исчерпан`, code: 'TOKEN_DAILY_CAP' };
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
  if (rewardId === 'season_daily_login') sol.dailyClaimAt = now;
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

function publicTokenRewards(user) {
  // Lazy import avoids a token-economy <-> token-events initialization cycle.
  const { verifyRewardEvent } = require('./token-events');
  return TOKEN_REWARD_CATALOG.map((def) => {
    const eligibility = evaluateClaimEligibility(user, def.id);
    const eventEligibility = eligibility.ok ? verifyRewardEvent(user, def.id, {}) : null;
    const claimable = !!(eligibility.ok && eventEligibility?.ok);
    const failure = eligibility.ok ? eventEligibility : eligibility;
    const sol = ensureSolanaUser(user);
    const claimed = sol.claimedRewards[def.id];
    const alreadyClaimed = !!(
      (def.once && claimed?.count > 0)
      || (def.perSeason && claimed?.seasonId === user.seasonId)
      || (def.id === 'season_daily_login' && countClaimsToday(user, def.id) >= 1)
    );
    const status = claimable
      ? 'available'
      : alreadyClaimed
        ? 'claimed'
        : def.manualReview
          ? 'manual'
          : 'locked';
    const nextClaimAt = failure?.nextClaimAt || (
      def.id === 'season_daily_login' && alreadyClaimed
        ? Date.parse(`${new Date(Date.now() + 86400000).toISOString().slice(0, 10)}T00:00:00.000Z`)
        : null
    );
    return {
      id: def.id,
      title: def.title,
      description: def.description,
      amount: def.amount,
      category: def.category,
      claimable,
      status,
      reason: claimable ? null : failure?.error || 'Награда недоступна',
      reasonCode: claimable ? null : failure?.code || 'REWARD_NOT_ELIGIBLE',
      claimedCount: claimed?.count || 0,
      alreadyClaimed,
      nextClaimAt,
      waitMs: nextClaimAt ? Math.max(0, nextClaimAt - Date.now()) : null,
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
    betaAccess: !!user.betaAccess,
    inviteCodeId: user.inviteCodeId || null,
    walletAddress: sol.walletAddress,
    walletVerified: isClosedBetaEnabled()
      ? !!(user.walletVerified && sol.walletVerifiedAt)
      : !!sol.walletVerifiedAt,
    walletNetwork: user.walletNetwork || 'devnet',
    approvedAt: user.approvedAt || null,
    approvedBy: user.approvedBy || null,
    linkedAt: user.linkedAt || null,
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
    dailyClaimAt: sol.dailyClaimAt || null,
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
  totalClaimedToday,
};
