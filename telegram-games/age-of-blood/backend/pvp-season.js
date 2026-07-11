/**
 * PvP рейтинг, сезоны и матчмейкинг (этап 4).
 * Server-authoritative — рейтинг и очки сезона только на backend.
 */

const { effectiveLordAvatarId } = require('./leaderboards');
const { displayLordName } = require('./lord-name');

const SEASON_LENGTH_MS = 7 * 24 * 60 * 60 * 1000;
const SEASON_EPOCH = Date.parse('2026-01-01T00:00:00Z');
const DEFAULT_RATING = 1000;
const MIN_RATING = 800;
const MAX_RATING = 3000;
const MATCH_RATING_WINDOW = 250;
const MATCH_POWER_RATIO_MIN = 0.55;
const MATCH_POWER_RATIO_MAX = 1.85;

const SEASON_TIERS = [
  { id: 'bronze', minPoints: 0, name: 'Бронза', icon: '🥉', reward: { gold: 500, crystals: 15 }, cosmeticTitle: 'Страж арены' },
  { id: 'silver', minPoints: 120, name: 'Серебро', icon: '🥈', reward: { gold: 1200, crystals: 35 }, cosmeticTitle: 'Ветеран дуэлей' },
  { id: 'gold', minPoints: 280, name: 'Золото', icon: '🥇', reward: { gold: 2500, crystals: 70 }, cosmeticTitle: 'Покоритель арены' },
  { id: 'platinum', minPoints: 520, name: 'Платина', icon: '💎', reward: { gold: 4000, crystals: 120 }, cosmeticTitle: 'Мастер клинка' },
  { id: 'legend', minPoints: 900, name: 'Легенда', icon: '👑', reward: { gold: 7000, crystals: 200 }, cosmeticTitle: 'Легенда сезона' },
];

function currentSeasonInfo(now = Date.now()) {
  const index = Math.max(0, Math.floor((now - SEASON_EPOCH) / SEASON_LENGTH_MS));
  const startAt = SEASON_EPOCH + index * SEASON_LENGTH_MS;
  const endAt = startAt + SEASON_LENGTH_MS;
  return {
    seasonId: `s${index}`,
    seasonIndex: index,
    startAt,
    endAt,
    msRemaining: Math.max(0, endAt - now),
  };
}

function ensurePvpSeasonUser(user) {
  if (!user) return user;
  if (user.arenaRating == null) user.arenaRating = DEFAULT_RATING;
  if (!Array.isArray(user.seasonRewardsClaimed)) user.seasonRewardsClaimed = [];

  const season = currentSeasonInfo();
  if (user.seasonId !== season.seasonId) {
    const prevRating = user.arenaRating || DEFAULT_RATING;
    user.seasonId = season.seasonId;
    user.seasonPoints = 0;
    user.seasonRewardsClaimed = [];
    user.arenaRating = Math.round(prevRating * 0.88 + DEFAULT_RATING * 0.12);
    user.seasonPvpWins = 0;
    user.seasonPvpLosses = 0;
  }
  if (user.seasonPoints == null) user.seasonPoints = 0;
  if (user.seasonPvpWins == null) user.seasonPvpWins = 0;
  if (user.seasonPvpLosses == null) user.seasonPvpLosses = 0;
  return user;
}

function tierForPoints(points) {
  let current = SEASON_TIERS[0];
  for (const t of SEASON_TIERS) {
    if (points >= t.minPoints) current = t;
  }
  return current;
}

function nextTierForPoints(points) {
  return SEASON_TIERS.find((t) => t.minPoints > points) || null;
}

function publicSeasonTiers(user) {
  const points = user.seasonPoints || 0;
  const claimed = user.seasonRewardsClaimed || [];
  return SEASON_TIERS.map((t) => ({
    id: t.id,
    name: t.name,
    icon: t.icon,
    minPoints: t.minPoints,
    reward: t.reward,
    unlocked: points >= t.minPoints,
    claimed: claimed.includes(t.id),
    claimable: points >= t.minPoints && !claimed.includes(t.id),
  }));
}

function publicSeasonState(user) {
  ensurePvpSeasonUser(user);
  const season = currentSeasonInfo();
  const points = user.seasonPoints || 0;
  const tier = tierForPoints(points);
  const next = nextTierForPoints(points);

  return {
    ...season,
    points,
    tier: { id: tier.id, name: tier.name, icon: tier.icon, minPoints: tier.minPoints },
    nextTier: next
      ? { id: next.id, name: next.name, icon: next.icon, minPoints: next.minPoints, pointsNeeded: next.minPoints - points }
      : null,
    tiers: publicSeasonTiers(user),
    arenaRating: user.arenaRating || DEFAULT_RATING,
    seasonWins: user.seasonPvpWins || 0,
    seasonLosses: user.seasonPvpLosses || 0,
    combatModifier: currentSeasonCombatModifier(),
  };
}

function expectedScore(rating, opponentRating) {
  return 1 / (1 + 10 ** ((opponentRating - rating) / 400));
}

function computeRatingDelta(userRating, opponentRating, won) {
  const K = 28;
  const expected = expectedScore(userRating, opponentRating);
  const actual = won ? 1 : 0;
  let delta = Math.round(K * (actual - expected));
  if (won) delta = Math.max(8, delta);
  else delta = Math.min(-5, delta);
  const after = Math.max(MIN_RATING, Math.min(MAX_RATING, userRating + delta));
  return { before: userRating, after, delta: after - userRating };
}

function computeSeasonPointsDelta(userRating, opponentRating, won) {
  if (won) {
    const upset = Math.max(0, Math.floor((opponentRating - userRating) / 40));
    return 28 + Math.min(22, upset);
  }
  return 10;
}

function applyPvpSeasonOutcome(user, { won, opponentId, opponentRating, userRating }) {
  ensurePvpSeasonUser(user);
  const ratingBefore = userRating ?? user.arenaRating ?? DEFAULT_RATING;
  const oppRating = opponentRating ?? ratingBefore;

  const rating = computeRatingDelta(ratingBefore, oppRating, won);
  const seasonDelta = computeSeasonPointsDelta(ratingBefore, oppRating, won);
  const pointsBefore = user.seasonPoints || 0;

  user.arenaRating = rating.after;
  user.seasonPoints = pointsBefore + seasonDelta;
  if (won) user.seasonPvpWins = (user.seasonPvpWins || 0) + 1;
  else user.seasonPvpLosses = (user.seasonPvpLosses || 0) + 1;

  const tierBefore = tierForPoints(pointsBefore).id;
  const tierAfter = tierForPoints(user.seasonPoints).id;

  return {
    ratingBefore: rating.before,
    ratingAfter: rating.after,
    ratingDelta: rating.delta,
    seasonPointsBefore: pointsBefore,
    seasonPointsAfter: user.seasonPoints,
    seasonPointsDelta: seasonDelta,
    tierBefore,
    tierAfter,
    tierPromoted: tierAfter !== tierBefore,
    opponentRating: oppRating,
  };
}

function pickPvpOpponent(userId, users, heroPowerFn) {
  const user = users[userId];
  if (!user) return null;
  ensurePvpSeasonUser(user);
  const myRating = user.arenaRating || DEFAULT_RATING;
  const myPower = Math.max(1, heroPowerFn(user));

  const candidates = Object.values(users)
    .filter((u) => u.id !== userId && (u.heroes || []).length > 0)
    .map((u) => {
      ensurePvpSeasonUser(u);
      const rating = u.arenaRating || DEFAULT_RATING;
      const power = heroPowerFn(u);
      const powerRatio = power / myPower;
      return {
        user: u,
        rating,
        power,
        powerRatio,
        dist: Math.abs(rating - myRating),
      };
    })
    .sort((a, b) => a.dist - b.dist);

  const inRatingWindow = candidates.filter((c) => c.dist <= MATCH_RATING_WINDOW);
  const ratingPool = inRatingWindow.length ? inRatingWindow : candidates;
  const inPowerBracket = ratingPool.filter(
    (c) => c.powerRatio >= MATCH_POWER_RATIO_MIN && c.powerRatio <= MATCH_POWER_RATIO_MAX,
  );
  const pool = (inPowerBracket.length ? inPowerBracket : ratingPool).slice(0, 6);

  if (pool.length > 0) {
    const pick = pool[Math.floor(Math.random() * pool.length)];
    const opp = pick.user;
    const matchQuality = inRatingWindow.length
      ? (pick.dist <= 80 ? 'fair' : 'good')
      : 'wide';
    return {
      opponentId: opp.id,
      opponentName: displayLordName(opp),
      opponentRating: pick.rating,
      power: pick.power,
      matchQuality,
      heroes: opp.heroes.slice(0, 3).map((h) => ({
        name: h.name,
        templateId: h.templateId,
        level: h.level,
        stars: h.stars,
      })),
    };
  }

  const botRating = Math.max(
    MIN_RATING,
    myRating + Math.floor(Math.random() * 140) - 70,
  );
  return {
    opponentId: null,
    opponentName: 'Тренировочный манекен',
    opponentRating: botRating,
    power: 1100 + Math.floor(Math.random() * 900) + Math.floor(myRating / 3),
    matchQuality: 'bot',
    heroes: [
      { name: 'Страж арены', templateId: null, level: 12, stars: 3 },
      { name: 'Наёмник', templateId: null, level: 10, stars: 2 },
    ],
  };
}

function buildPvpLeaderboard(users, heroPowerFn, limit = 50) {
  return Object.values(users)
    .filter((u) => (u.heroes || []).length > 0)
    .map((u) => {
      ensurePvpSeasonUser(u);
      return {
        id: u.id,
        firstName: displayLordName(u),
        lordAvatarTemplateId: effectiveLordAvatarId(u),
        arenaRating: u.arenaRating || DEFAULT_RATING,
        seasonPoints: u.seasonPoints || 0,
        power: heroPowerFn(u),
        wins: u.seasonPvpWins || 0,
        losses: u.seasonPvpLosses || 0,
      };
    })
    .sort((a, b) => b.arenaRating - a.arenaRating || b.seasonPoints - a.seasonPoints)
    .slice(0, limit)
    .map((entry, i) => ({ ...entry, rank: i + 1 }));
}

function getSeasonTier(tierId) {
  return SEASON_TIERS.find((t) => t.id === tierId) || null;
}

const SEASON_COMBAT_MODIFIERS = [
  { id: 'fire_surge', name: 'Всплеск пламени', icon: '🔥', element: 'fire', elementDamageBonus: 1.12 },
  { id: 'ice_age', name: 'Ледниковый период', icon: '❄️', element: 'ice', elementDamageBonus: 1.12 },
  { id: 'storm_front', name: 'Грозовой фронт', icon: '⚡', element: 'lightning', elementDamageBonus: 1.12 },
  { id: 'healers_bane', name: 'Подавление лечения', icon: '🚫', healFactor: 0.85 },
  { id: 'tank_fortress', name: 'Крепость танков', icon: '🛡️', role: 'tank', damageTakenMult: 0.92 },
];

function currentSeasonCombatModifier(now = Date.now()) {
  const { seasonIndex } = currentSeasonInfo(now);
  return SEASON_COMBAT_MODIFIERS[seasonIndex % SEASON_COMBAT_MODIFIERS.length];
}

function formatSeasonCountdown(ms) {
  const totalMin = Math.ceil(ms / 60000);
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  if (days > 0) return `${days} д ${hours} ч`;
  if (hours > 0) return `${hours} ч`;
  return `${Math.max(1, totalMin)} мин`;
}

module.exports = {
  SEASON_TIERS,
  SEASON_COMBAT_MODIFIERS,
  DEFAULT_RATING,
  currentSeasonInfo,
  currentSeasonCombatModifier,
  ensurePvpSeasonUser,
  publicSeasonState,
  publicSeasonTiers,
  pickPvpOpponent,
  applyPvpSeasonOutcome,
  buildPvpLeaderboard,
  getSeasonTier,
  formatSeasonCountdown,
  tierForPoints,
};
