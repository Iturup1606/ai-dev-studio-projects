/**
 * PvP рейтинг, сезоны и матчмейкинг (этап 4).
 * Server-authoritative — рейтинг и очки сезона только на backend.
 */

const { effectiveLordAvatarId } = require('./leaderboards');
// Золото наград писалось до ввода ECON_SCALE и на фоне остальной экономики
// превратилось в копейки — приводим к общему масштабу.
const { ECON_SCALE } = require('./economy');
const { displayLordName } = require('./lord-name');
const { currentGameSeason, isGameSeasonEpochResolved } = require('./game-season');
const DEFAULT_RATING = 1000;
const MIN_RATING = 800;
/**
 * Потолка рейтинга больше нет (2.0.21, жалоба владельца: «рейтинг только до 3К,
 * дальше игрок не может подняться»).
 *
 * Было 3000 — и сильнейшие упирались в него молча: игрок выигрывал бой, видел
 * «+0» к рейтингу и не понимал, сломано это или так задумано. Верхний тир
 * «Легенда» начинается с 2500 очков, то есть весь остальной сезон человек
 * бился за число, которое не двигалось.
 *
 * Нижняя граница остаётся: она бережёт новичков от бесконечного падения после
 * серии поражений. Потолок такой защиты не даёт никому.
 */
const MAX_RATING = Infinity;
const MATCH_RATING_WINDOW = 250;
// Вилка силы автоподбора (решение владельца 13.09 после аудита): при 0.55–1.85×
// исход был предрешён — ×1.24 мощи давало 88.5% побед, ×1.4–1.6 — 98–99%.
// Теперь 0.8–1.25×; нет никого в вилке — тренировочный манекен (рейтинг не
// двигает). Ручной выбор из списка арены вилкой не ограничен (opponentBlockReason).
const MATCH_POWER_RATIO_MIN = 0.8;
const MATCH_POWER_RATIO_MAX = 1.25;

/**
 * Награды за сезон арены.
 *
 * 2.0.19 (решение владельца): АЛМАЗОВ ЗДЕСЬ БОЛЬШЕ НЕТ. Арена была стабильным
 * источником премиум-валюты — до 160 алмазов за сезон с одной ветки, — и это
 * обесценивало и покупку, и все прочие способы их получить. Вместо алмазов
 * ветки платят тем, что арене и подобает: золотом, пылью героев и картами
 * призыва. Суммарная ценность сохранена, изменился вид валюты.
 */
const SEASON_TIERS = [
  {
    id: 'bronze', minPoints: 0, name: 'Бронза', icon: '🥉',
    reward: { gold: 8000 * ECON_SCALE },
    premiumReward: { gold: 12000 * ECON_SCALE, heroDust: 10 },
    eliteReward: { gold: 20000 * ECON_SCALE, heroDust: 20 },
    cosmeticTitle: 'Страж арены',
  },
  {
    id: 'silver', minPoints: 250, name: 'Серебро', icon: '🥈',
    reward: { gold: 22000 * ECON_SCALE },
    premiumReward: { gold: 32000 * ECON_SCALE, heroDust: 22 },
    eliteReward: { gold: 45000 * ECON_SCALE, heroDust: 45 },
    cosmeticTitle: 'Ветеран дуэлей',
  },
  {
    id: 'gold', minPoints: 700, name: 'Золото', icon: '🥇',
    reward: { gold: 45000 * ECON_SCALE, heroDust: 15 },
    premiumReward: { gold: 65000 * ECON_SCALE, heroDust: 40 },
    eliteReward: { gold: 90000 * ECON_SCALE, heroDust: 60 },
    cosmeticTitle: 'Покоритель арены',
  },
  {
    id: 'platinum', minPoints: 1400, name: 'Платина', icon: '💎',
    reward: { gold: 85000 * ECON_SCALE, heroDust: 30 },
    premiumReward: { gold: 120000 * ECON_SCALE, summonCards: 2 },
    eliteReward: { gold: 150000 * ECON_SCALE, summonCards: 3, heroDust: 60 },
    cosmeticTitle: 'Мастер клинка',
  },
  {
    id: 'legend', minPoints: 2500, name: 'Легенда', icon: '👑',
    reward: { gold: 170000 * ECON_SCALE, heroDust: 50 },
    premiumReward: { gold: 220000 * ECON_SCALE, summonCards: 4 },
    eliteReward: { gold: 260000 * ECON_SCALE, summonCards: 6, heroDust: 150 },
    cosmeticTitle: 'Легенда сезона',
  },
];

function currentSeasonInfo(now = Date.now()) {
  return currentGameSeason(now);
}

function hasSeasonPremium(user, seasonId = currentSeasonInfo().seasonId) {
  const bp = user?.battlePass?.[seasonId];
  return !!(bp?.premium || bp?.elite);
}

function hasSeasonElite(user, seasonId = currentSeasonInfo().seasonId) {
  return !!user?.battlePass?.[seasonId]?.elite;
}

// applySeasonReset=false — для чужих профилей в read-only контекстах
// (лидерборд, список соперников): рейтинг и seasonId не мутируем, показываем
// как есть. Сброс сезона делает только rolloverUserSeason при входе игрока.
function ensurePvpSeasonUser(user, { applySeasonReset = true } = {}) {
  if (!user) return user;
  if (user.arenaRating == null) user.arenaRating = DEFAULT_RATING;
  if (!Array.isArray(user.seasonRewardsClaimed)) user.seasonRewardsClaimed = [];
  if (!Array.isArray(user.seasonPremiumRewardsClaimed)) user.seasonPremiumRewardsClaimed = [];
  if (!Array.isArray(user.seasonEliteRewardsClaimed)) user.seasonEliteRewardsClaimed = [];

  const season = currentSeasonInfo();
  if (applySeasonReset && user.seasonId !== season.seasonId) {
    // Как и у игрового сезона (ensureUserGameSeason): не сбрасываем рейтинг,
    // пока эпоха не разрешена чтением maintenance-блоба — иначе инстанс с
    // недочитанным блобом обнулял арену при каждом деплое (симптом BUG-4
    // «счётчики арены сбрасываются после обновлений»).
    if (!isGameSeasonEpochResolved()) {
      console.warn('[pvp-season][reset-deferred]', JSON.stringify({
        userId: user.id, have: user.seasonId || null, want: season.seasonId,
      }));
      if (user.seasonPoints == null) user.seasonPoints = 0;
      if (user.seasonPvpWins == null) user.seasonPvpWins = 0;
      if (user.seasonPvpLosses == null) user.seasonPvpLosses = 0;
      return user;
    }
    user.seasonId = season.seasonId;
    user.seasonPoints = 0;
    user.seasonRewardsClaimed = [];
    user.seasonPremiumRewardsClaimed = [];
    user.seasonEliteRewardsClaimed = [];
    // 2.0.22: сброс ПОЛНЫЙ, до базы — как в rolloverUserSeason (требование
    // владельца «с начала сезона сбросятся все рейтинги, вся арена»).
    //
    // Здесь стоял мягкий сброс (половина отрыва), и он тихо отменял жёсткий:
    // ensurePvpSeasonUser вызывается раньше ролловера, ставит user.seasonId
    // текущим — а rolloverUserSeason обнуляет рейтинг только при
    // user.seasonId !== season.seasonId. Игрок с 3000 получал 2000 вместо 1000.
    user.arenaRating = DEFAULT_RATING;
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
  const premiumClaimed = user.seasonPremiumRewardsClaimed || [];
  const eliteClaimed = user.seasonEliteRewardsClaimed || [];
  const premiumActive = hasSeasonPremium(user);
  const eliteActive = hasSeasonElite(user);
  return SEASON_TIERS.map((t) => ({
    id: t.id,
    name: t.name,
    icon: t.icon,
    minPoints: t.minPoints,
    reward: t.reward,
    premiumReward: t.premiumReward,
    eliteReward: t.eliteReward,
    unlocked: points >= t.minPoints,
    claimed: claimed.includes(t.id),
    claimable: points >= t.minPoints && !claimed.includes(t.id),
    premiumClaimed: premiumClaimed.includes(t.id),
    premiumClaimable: premiumActive && points >= t.minPoints && !premiumClaimed.includes(t.id),
    eliteClaimed: eliteClaimed.includes(t.id),
    eliteClaimable: eliteActive && points >= t.minPoints && !eliteClaimed.includes(t.id),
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
    premiumActive: hasSeasonPremium(user),
    eliteActive: hasSeasonElite(user),
    combatModifier: currentSeasonCombatModifier(),
  };
}

function claimSeasonTier(user, tierId, track = 'free') {
  ensurePvpSeasonUser(user);
  const tier = getSeasonTier(tierId);
  if (!tier) return { ok: false, status: 400, error: 'Неизвестный тир сезона' };

  const points = user.seasonPoints || 0;
  if (points < tier.minPoints) {
    return { ok: false, status: 400, error: 'Тир ещё не достигнут' };
  }

  if (track === 'premium') {
    if (!hasSeasonPremium(user)) {
      return { ok: false, status: 403, error: 'Нужен премиум пропуск сезона' };
    }
    if ((user.seasonPremiumRewardsClaimed || []).includes(tierId)) {
      return { ok: false, status: 400, error: 'Премиум-награда уже получена' };
    }
    return {
      ok: true,
      track,
      tierId,
      reward: tier.premiumReward,
      claimId: `season_premium_${user.seasonId}_${tierId}`,
    };
  }

  if (track === 'elite') {
    if (!hasSeasonElite(user)) {
      return { ok: false, status: 403, error: 'Нужен элитный пропуск сезона ($30)' };
    }
    if ((user.seasonEliteRewardsClaimed || []).includes(tierId)) {
      return { ok: false, status: 400, error: 'Элитная награда уже получена' };
    }
    return {
      ok: true,
      track,
      tierId,
      reward: tier.eliteReward,
      claimId: `season_elite_${user.seasonId}_${tierId}`,
    };
  }

  if ((user.seasonRewardsClaimed || []).includes(tierId)) {
    return { ok: false, status: 400, error: 'Награда уже получена' };
  }
  return {
    ok: true,
    track: 'free',
    tierId,
    reward: tier.reward,
    claimId: `season_${user.seasonId}_${tierId}`,
  };
}

function applySeasonTierClaim(user, tierId, track = 'free') {
  ensurePvpSeasonUser(user);
  if (track === 'premium') {
    if (!user.seasonPremiumRewardsClaimed.includes(tierId)) {
      user.seasonPremiumRewardsClaimed.push(tierId);
    }
    return;
  }
  if (track === 'elite') {
    if (!user.seasonEliteRewardsClaimed.includes(tierId)) {
      user.seasonEliteRewardsClaimed.push(tierId);
    }
    return;
  }
  if (!user.seasonRewardsClaimed.includes(tierId)) {
    user.seasonRewardsClaimed.push(tierId);
  }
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
  return 2;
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

// Сила и герои на арене — у ОТРЯДОВ, что выйдут в бой: heroPowerFn(user, side)
// получает 'attack' для игрока (боевой отряд) и 'defense' для соперника
// (защитный отряд, он обороняет город). squadHeroesFn(opp) — герои того же
// защитного отряда для карточки; без него — первые три героя коллекции.
function cardHeroes(opp, squadHeroesFn) {
  const list = typeof squadHeroesFn === 'function' ? squadHeroesFn(opp) : null;
  return (Array.isArray(list) && list.length ? list : (opp.heroes || [])).slice(0, 3);
}

function pickPvpOpponent(userId, users, heroPowerFn, { squadHeroesFn } = {}) {
  const user = users[userId];
  if (!user) return null;
  ensurePvpSeasonUser(user);
  const myRating = user.arenaRating || DEFAULT_RATING;
  const myPower = Math.max(1, heroPowerFn(user, 'attack'));

  const candidates = Object.values(users)
    .filter((u) => u.id !== userId && (u.heroes || []).length > 0)
    .map((u) => {
      // Чужие профили в read-only подборе не мутируем — их сброс сделает ролловер при входе.
      ensurePvpSeasonUser(u, { applySeasonReset: false });
      const rating = u.arenaRating || DEFAULT_RATING;
      const power = heroPowerFn(u, 'defense');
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
  const inBracket = (c) => c.powerRatio >= MATCH_POWER_RATIO_MIN && c.powerRatio <= MATCH_POWER_RATIO_MAX;
  // Сила важнее рейтинга: вне вилки исход предрешён. Нет равного по силе в окне
  // рейтинга — ищем по всем (ближайшие по рейтингу), нет и там — манекен ниже.
  const inPowerBracket = ratingPool.filter(inBracket);
  const pool = (inPowerBracket.length ? inPowerBracket : candidates.filter(inBracket)).slice(0, 6);

  if (pool.length > 0) {
    const pick = pool[Math.floor(Math.random() * pool.length)];
    const opp = pick.user;
    const matchQuality = pick.dist <= MATCH_RATING_WINDOW
      ? (pick.dist <= 80 ? 'fair' : 'good')
      : 'wide';
    return {
      opponentId: opp.id,
      opponentName: displayLordName(opp),
      opponentRating: pick.rating,
      power: pick.power,
      matchQuality,
      heroes: cardHeroes(opp, squadHeroesFn).map((h) => ({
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

// ── Ручной выбор соперника ────────────────────────────────────────────────
// Игрок видит список всех противников по рейтингу и бьёт кого хочет. Вверх по
// силе — свободно (побить сильного не эксплойт), вниз — только до нижней
// границы бракета: иначе топ фармил бы новичков. Ограничение «не больше
// MAX_SAME_OPPONENT_PER_DAY боёв с одним и тем же» продолжает работать в
// pvp-guard.js и здесь не дублируется.

/** Почему по этому сопернику нельзя нажать «Атаковать» (null — можно). */
// Порог «равные очки»: при разнице рейтинга не больше этого соперника можно
// атаковать при любой разнице силы (по запросу «при одинаковых очках — любого»).
const EQUAL_RATING_BAND = 80;
function opponentBlockReason(/* powerRatio, ratingDist */) {
  // По просьбе: список арены — это ближайшие 10 соперников ВЫШЕ по рейтингу и 10
  // НИЖЕ, и атаковать можно ЛЮБОГО из них, без разницы разрыв в очках/силе.
  // (Раньше «слишком слабых» по силе блокировали от буллинга — убрано.)
  return null;
}

function opponentCard(opp, myPower, squadHeroesFn = null) {
  // Карточка чужого игрока — read-only: сезонный сброс здесь не применяем.
  ensurePvpSeasonUser(opp, { applySeasonReset: false });
  const rating = opp.arenaRating || DEFAULT_RATING;
  return {
    opponentId: opp.id,
    opponentName: displayLordName(opp),
    opponentRating: rating,
    seasonPoints: opp.seasonPoints || 0,
    tier: tierForPoints(opp.seasonPoints || 0).name,
    tierId: tierForPoints(opp.seasonPoints || 0).id,
    lordAvatarTemplateId: effectiveLordAvatarId(opp),
    wins: opp.seasonPvpWins || 0,
    losses: opp.seasonPvpLosses || 0,
    heroes: cardHeroes(opp, squadHeroesFn).map((h) => ({
      name: h.name,
      templateId: h.templateId,
      level: h.level,
      stars: h.stars,
    })),
    _myPower: myPower,
  };
}

// Сколько соперников показывать по каждую сторону рейтинга (выше/ниже игрока).
const PVP_LIST_PER_SIDE = 10;

function listPvpOpponents(userId, users, heroPowerFn, { limit, squadHeroesFn } = {}) {
  const { isTestAccount } = require('./guest-auth');
  const user = users[userId];
  if (!user) return { myRating: DEFAULT_RATING, myPower: 0, opponents: [] };
  ensurePvpSeasonUser(user);
  const myRating = user.arenaRating || DEFAULT_RATING;
  const myPower = Math.max(1, heroPowerFn(user, 'attack'));
  // По запросу: список = 10 соперников ВЫШЕ по рейтингу + 10 НИЖЕ (ближайшие
  // соседи по очкам). limit (если задан) делится поровну на обе стороны.
  const perSide = limit ? Math.max(1, Math.floor(limit / 2)) : PVP_LIST_PER_SIDE;

  const all = Object.values(users)
    .filter((u) => u.id !== userId && (u.heroes || []).length > 0 && !isTestAccount(u.id))
    .map((u) => {
      const power = heroPowerFn(u, 'defense');
      const powerRatio = power / myPower;
      const { _myPower, ...card } = opponentCard(u, myPower, squadHeroesFn);
      const ratingDist = Math.abs(card.opponentRating - myRating);
      const blockedReason = opponentBlockReason(powerRatio, ratingDist);
      return {
        ...card,
        power,
        powerRatio: Math.round(powerRatio * 100) / 100,
        canAttack: !blockedReason,
        blockedReason,
        matchQuality: ratingDist <= 80 ? 'fair'
          : ratingDist <= MATCH_RATING_WINDOW ? 'good' : 'wide',
      };
    });

  // Ближайшие ВЫШЕ по рейтингу (rating > myRating), от самого близкого.
  const aboveAll = all
    .filter((c) => c.opponentRating > myRating)
    .sort((a, b) => (a.opponentRating - b.opponentRating) || (b.seasonPoints - a.seasonPoints));
  // Ближайшие НИЖЕ или равные, от самого близкого вниз.
  const belowAll = all
    .filter((c) => c.opponentRating <= myRating)
    .sort((a, b) => (b.opponentRating - a.opponentRating) || (b.seasonPoints - a.seasonPoints));
  // Цель — 20 соперников: 10 выше + 10 ниже. Если у края рейтинга с одной стороны
  // меньше 10 — добираем недостачу с другой стороны, чтобы список всё равно был 20.
  const target = perSide * 2;
  let aboveN = Math.min(perSide, aboveAll.length);
  let belowN = Math.min(perSide, belowAll.length);
  let deficit = target - aboveN - belowN;
  if (deficit > 0) {
    const addBelow = Math.min(deficit, belowAll.length - belowN);
    belowN += addBelow; deficit -= addBelow;
    const addAbove = Math.min(deficit, aboveAll.length - aboveN);
    aboveN += addAbove;
  }
  const above = aboveAll.slice(0, aboveN);
  const below = belowAll.slice(0, belowN);
  // Итог — сверху вниз по рейтингу: сначала те, кто выше игрока, потом ниже.
  const opponents = [...above.reverse(), ...below];

  return { myRating, myPower, opponents };
}

/** Превью конкретного соперника для сессии боя (или null, если бить нельзя). */
function previewPvpOpponent(userId, opponentId, users, heroPowerFn, { squadHeroesFn } = {}) {
  const user = users[userId];
  const opp = users[opponentId];
  if (!user || !opp || opp.id === userId || !(opp.heroes || []).length) return null;
  ensurePvpSeasonUser(user);
  const myRating = user.arenaRating || DEFAULT_RATING;
  const myPower = Math.max(1, heroPowerFn(user, 'attack'));
  const power = heroPowerFn(opp, 'defense');
  const ratingDist = Math.abs((opp.arenaRating || DEFAULT_RATING) - myRating);
  if (opponentBlockReason(power / myPower, ratingDist)) return null;

  const { _myPower, seasonPoints, tier, lordAvatarTemplateId, wins, losses, ...base } = opponentCard(opp, myPower, squadHeroesFn);
  const dist = Math.abs(base.opponentRating - myRating);
  return {
    ...base,
    power,
    matchQuality: dist <= 80 ? 'fair' : dist <= MATCH_RATING_WINDOW ? 'good' : 'wide',
    handpicked: true,
  };
}

function buildPvpLeaderboard(users, heroPowerFn, limit = 50) {
  const { isTestAccount } = require('./guest-auth');
  return Object.values(users)
    .filter((u) => (u.heroes || []).length > 0 && !isTestAccount(u.id))
    .map((u) => {
      // Лидерборд — read-only: не применяем сезонный сброс к чужим профилям,
      // иначе игрок потом получит двойной мягкий сброс при своём ролловере.
      ensurePvpSeasonUser(u, { applySeasonReset: false });
      return {
        id: u.id,
        firstName: displayLordName(u),
        lordAvatarTemplateId: effectiveLordAvatarId(u),
        frame: u.equippedFrame || 'frame_none',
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
  hasSeasonPremium,
  hasSeasonElite,
  publicSeasonState,
  publicSeasonTiers,
  claimSeasonTier,
  applySeasonTierClaim,
  pickPvpOpponent,
  listPvpOpponents,
  previewPvpOpponent,
  applyPvpSeasonOutcome,
  buildPvpLeaderboard,
  getSeasonTier,
  formatSeasonCountdown,
  tierForPoints,
};
