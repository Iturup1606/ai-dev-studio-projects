/** Personal season-finale raid, open on days 28–30. The lasting reward is one hero star. */

const { currentGameSeason } = require('./game-season');
const { dayKey } = require('./utils/date-key');

const FINALE_OPEN_DAY = 28;
const FINALE_ATTACKS_PER_DAY = 3;

function ensureSeasonFinale(user, teamPower, now = Date.now()) {
  const season = currentGameSeason(now);
  if (season.currentDay < FINALE_OPEN_DAY) return { available: false, opensOnDay: FINALE_OPEN_DAY, season };
  if (!user.seasonFinale || user.seasonFinale.seasonId !== season.seasonId) {
    // Three daily attacks are enough even for a low-power returning player.
    const maxHp = Math.max(3, Math.round(Math.max(1, teamPower) * 2.45));
    user.seasonFinale = {
      seasonId: season.seasonId,
      maxHp,
      hp: maxHp,
      defeated: false,
      attacksByDay: {},
      totalDamage: 0,
      rewardedHeroUid: null,
    };
  }
  return { available: true, season, state: user.seasonFinale };
}

function publicSeasonFinale(user, teamPower, now = Date.now()) {
  const result = ensureSeasonFinale(user, teamPower, now);
  if (!result.available) return { available: false, opensOnDay: FINALE_OPEN_DAY, currentDay: result.season.currentDay };
  const attacksUsed = result.state.attacksByDay[dayKey(now)] || 0;
  return {
    available: true,
    currentDay: result.season.currentDay,
    endsAt: result.season.endAt,
    hp: result.state.hp,
    maxHp: result.state.maxHp,
    defeated: result.state.defeated,
    attacksUsed,
    attacksMax: FINALE_ATTACKS_PER_DAY,
    attacksLeft: Math.max(0, FINALE_ATTACKS_PER_DAY - attacksUsed),
    totalDamage: result.state.totalDamage,
    rewardedHeroUid: result.state.rewardedHeroUid,
  };
}

function pickStarRewardHero(user) {
  const team = Array.isArray(user.battleTeam) ? user.battleTeam : [];
  const candidates = team.map((uid) => (user.heroes || []).find((hero) => hero.uid === uid)).filter(Boolean);
  const pool = candidates.length ? candidates : (user.heroes || []);
  return pool
    .filter((hero) => (hero.stars || 1) < (hero.maxStars || 7))
    .sort((a, b) => (a.stars || 1) - (b.stars || 1))[0] || null;
}

function attackSeasonFinale(user, teamPower, now = Date.now()) {
  const ensured = ensureSeasonFinale(user, teamPower, now);
  if (!ensured.available) return { ok: false, error: 'season_finale_locked' };
  const state = ensured.state;
  if (state.defeated) return { ok: false, error: 'season_finale_defeated' };
  const key = dayKey(now);
  const used = state.attacksByDay[key] || 0;
  if (used >= FINALE_ATTACKS_PER_DAY) return { ok: false, error: 'season_finale_daily_limit' };
  const variance = 0.92 + (((used + String(user.id || '').length) % 5) * 0.04);
  const damage = Math.max(1, Math.min(state.hp, Math.round(Math.max(1, teamPower) * variance)));
  state.attacksByDay[key] = used + 1;
  state.hp -= damage;
  state.totalDamage += damage;
  let starReward = null;
  if (state.hp <= 0) {
    state.hp = 0;
    state.defeated = true;
    const hero = pickStarRewardHero(user);
    if (hero) {
      hero.stars = Math.min(hero.maxStars || 7, (hero.stars || 1) + 1);
      state.rewardedHeroUid = hero.uid;
      // templateId — чтобы клиент показал имя героя на языке игрока (heroName.<id>).
      starReward = { heroUid: hero.uid, templateId: hero.templateId || null, heroName: hero.name, stars: hero.stars };
    }
  }
  return { ok: true, damage, defeated: state.defeated, starReward, finale: publicSeasonFinale(user, teamPower, now) };
}

module.exports = { FINALE_OPEN_DAY, FINALE_ATTACKS_PER_DAY, publicSeasonFinale, attackSeasonFinale };
