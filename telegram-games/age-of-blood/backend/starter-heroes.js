/**
 * Стартовые герои и боевой отряд — единая логика для init, миграций и /api/user.
 */

const { STARTER_HERO_IDS } = require('./hero-migration');

const MAX_BATTLE_TEAM = 3;

function squadToBattleTeam(squad) {
  return (Array.isArray(squad) ? squad : []).filter(Boolean).slice(0, MAX_BATTLE_TEAM);
}

function battleTeamToSquad(team) {
  const squad = [...(Array.isArray(team) ? team : [])].filter(Boolean).slice(0, MAX_BATTLE_TEAM);
  while (squad.length < MAX_BATTLE_TEAM) squad.push(null);
  return squad;
}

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
    ensureBattleTeam(user);
    return null;
  }

  const { addHeroToUser, getTemplateById, starterTemplateIds = STARTER_HERO_IDS } = deps;
  if (!getTemplateById) {
    throw new Error('ensureStarterHeroes requires getTemplateById');
  }
  const pulls = starterTemplateIds.map((id) => {
    const template = getTemplateById(id);
    if (!template) throw new Error(`Starter hero missing from catalog: ${id}`);
    return addHeroToUser(user, template);
  });

  user.firstLogin = false;
  user.starterGranted = true;
  ensureActiveHero(user);
  ensureBattleTeam(user);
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

function ensureBattleTeam(user) {
  const heroes = user.heroes || [];
  const validUids = new Set(heroes.map((h) => h.uid));

  let team = Array.isArray(user.battleTeam) ? [...user.battleTeam] : [];
  if (!team.length && Array.isArray(user.activeSquad) && user.activeSquad.some(Boolean)) {
    team = squadToBattleTeam(user.activeSquad);
  }

  team = team.filter((uid) => uid && validUids.has(uid));

  if (!team.length && heroes.length > 0) {
    team = heroes.slice(0, MAX_BATTLE_TEAM).map((h) => h.uid);
  }

  user.battleTeam = team.slice(0, MAX_BATTLE_TEAM);
  user.activeSquad = battleTeamToSquad(user.battleTeam);
  ensureActiveHero(user);
}

/** @deprecated alias — use ensureBattleTeam */
function ensureActiveSquad(user) {
  ensureBattleTeam(user);
}

function updateBattleTeam(user, heroIds) {
  if (!user) return { ok: false, error: 'not found', code: 'USER_NOT_FOUND' };
  ensureBattleTeam(user);

  const heroes = user.heroes || [];
  const validUids = new Set(heroes.map((h) => h.uid));
  const ids = Array.isArray(heroIds) ? heroIds.map(String) : [];

  if (ids.length > MAX_BATTLE_TEAM) {
    return { ok: false, error: 'Можно выбрать только 3 героя', code: 'MAX_TEAM_SIZE_3' };
  }

  const unique = [];
  for (const id of ids) {
    if (!id) continue;
    if (!validUids.has(id)) {
      return { ok: false, error: 'Герой не получен или заблокирован', code: 'HERO_NOT_UNLOCKED' };
    }
    if (!unique.includes(id)) unique.push(id);
  }

  user.battleTeam = unique;
  user.activeSquad = battleTeamToSquad(unique);
  ensureActiveHero(user);
  return { ok: true, battleTeam: [...user.battleTeam] };
}

function resolveBattleTeamUids(user) {
  ensureBattleTeam(user);
  return [...(user.battleTeam || [])];
}

function assertOwnedHero(user, heroUid) {
  return (user.heroes || []).find((h) => h.uid === heroUid) || null;
}

module.exports = {
  STARTER_HERO_IDS,
  ensureStarterHeroes,
  ensureActiveHero,
  ensureActiveSquad,
  ensureBattleTeam,
  updateBattleTeam,
  resolveBattleTeamUids,
  battleTeamToSquad,
  squadToBattleTeam,
  assertOwnedHero,
  MAX_BATTLE_TEAM,
};
