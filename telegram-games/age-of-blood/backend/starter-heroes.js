/**
 * Стартовые герои и активный отряд — единая логика для init, миграций и /api/user.
 */

/**
 * @param {object} user
 * @param {{ rollHero: Function, addHeroToUser: Function }} deps
 * @returns {object[]|null} pulls для welcome-модалки или null если уже есть герои
 */
function ensureStarterHeroes(user, deps) {
  if (!user) return null;
  if (!Array.isArray(user.heroes)) user.heroes = [];

  if (user.heroes.length > 0) {
    ensureActiveHero(user);
    ensureActiveSquad(user);
    return null;
  }

  const { rollHero, addHeroToUser } = deps;
  const pulls = [
    addHeroToUser(user, rollHero(false, 4)),
    addHeroToUser(user, rollHero(false, 3)),
    addHeroToUser(user, rollHero(false, 2)),
  ];

  user.firstLogin = false;
  user.starterGranted = true;
  ensureActiveHero(user);
  ensureActiveSquad(user);
  return pulls;
}

function ensureActiveHero(user) {
  const heroes = user.heroes || [];
  if (!heroes.length) {
    user.activeHeroId = null;
    return;
  }
  const valid = heroes.some((h) => h.uid === user.activeHeroId);
  if (!valid) user.activeHeroId = heroes[0].uid;
}

function ensureActiveSquad(user) {
  const heroes = user.heroes || [];
  const validUids = new Set(heroes.map((h) => h.uid));

  let squad = Array.isArray(user.activeSquad) ? [...user.activeSquad] : [];
  while (squad.length < 3) squad.push(null);
  squad = squad.slice(0, 3).map((uid) => (uid && validUids.has(uid) ? uid : null));

  if (!squad.some(Boolean) && heroes.length > 0) {
    heroes.slice(0, 3).forEach((h, i) => { squad[i] = h.uid; });
  }

  user.activeSquad = squad;
}

function assertOwnedHero(user, heroUid) {
  return (user.heroes || []).find((h) => h.uid === heroUid) || null;
}

module.exports = {
  ensureStarterHeroes,
  ensureActiveHero,
  ensureActiveSquad,
  assertOwnedHero,
};
