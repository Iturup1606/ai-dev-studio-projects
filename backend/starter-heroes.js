/**
 * Стартовые герои и боевой отряд — единая логика для init, миграций и /api/user.
 */

const { STARTER_HERO_IDS } = require('./hero-migration');
const { squadAssignments } = require('./territory-squads');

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

  // Автозаполнение — только пока игрок сам не очистил отряд: иначе нельзя
  // было бы «убрать всех троих и выбрать новых» (команда тут же возвращалась).
  if (!team.length && heroes.length > 0 && !user.battleTeamCleared) {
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

  // Боевой отряд (= отряд 1) на шахте нельзя пересобрать — как и в updateSquads.
  if (squadAssignments(user)[0] !== undefined && unique.join(',') !== (user.battleTeam || []).join(',')) {
    return {
      ok: false,
      status: 400,
      error: 'Отряд 1 добывает ресурсы на шахте — забери его с карты территорий, чтобы изменить состав',
      code: 'SQUAD_MINING',
    };
  }

  user.battleTeam = unique;
  user.battleTeamCleared = unique.length === 0;
  user.activeSquad = battleTeamToSquad(unique);
  ensureSquads(user); // отряд 1 = боевой; дубликаты уходят из отрядов 2–3
  ensureActiveHero(user);
  return { ok: true, battleTeam: [...user.battleTeam] };
}

// ── Три отряда по 3 героя ──────────────────────────────────────────────
// Отряд 1 = боевой (user.battleTeam) — вся боевая логика продолжает читать
// battleTeam. Герой может стоять только в ОДНОМ отряде.
const MAX_SQUADS = 3;

function ensureSquads(user) {
  ensureBattleTeam(user);
  if (!Array.isArray(user.squads) || user.squads.length !== MAX_SQUADS) {
    user.squads = [[...(user.battleTeam || [])], [], []];
  }
  // Отряд 1 всегда зеркалит боевой состав; из остальных выкидываем дубликаты.
  user.squads[0] = [...(user.battleTeam || [])];
  const seen = new Set(user.squads[0]);
  const validUids = new Set((user.heroes || []).map((h) => h.uid));
  for (let i = 1; i < MAX_SQUADS; i += 1) {
    user.squads[i] = (Array.isArray(user.squads[i]) ? user.squads[i] : [])
      .map(String)
      .filter((uid) => {
        if (!uid || seen.has(uid) || !validUids.has(uid)) return false;
        seen.add(uid);
        return true;
      })
      .slice(0, MAX_BATTLE_TEAM);
  }
  return user.squads;
}

function updateSquads(user, squads) {
  if (!user) return { ok: false, error: 'not found', code: 'USER_NOT_FOUND' };
  ensureSquads(user);
  if (!Array.isArray(squads) || squads.length !== MAX_SQUADS) {
    return { ok: false, error: 'Нужно 3 отряда', code: 'SQUADS_SHAPE' };
  }
  const validUids = new Set((user.heroes || []).map((h) => h.uid));
  const seen = new Set();
  const clean = [];
  for (const sq of squads) {
    const arr = [];
    for (const raw of (Array.isArray(sq) ? sq : [])) {
      const id = String(raw || '');
      if (!id) continue;
      if (!validUids.has(id)) {
        return { ok: false, error: 'Герой не получен или заблокирован', code: 'HERO_NOT_UNLOCKED' };
      }
      if (seen.has(id)) {
        return { ok: false, error: 'Герой уже стоит в другом отряде', code: 'HERO_IN_OTHER_SQUAD' };
      }
      seen.add(id);
      arr.push(id);
    }
    if (arr.length > MAX_BATTLE_TEAM) {
      return { ok: false, error: 'В отряде максимум 3 героя', code: 'MAX_TEAM_SIZE_3' };
    }
    clean.push(arr);
  }
  // Отряд на шахте нельзя пересобрать: иначе его герои уходили воевать,
  // а слот шахты продолжал копать без них (добыча чисто время-based).
  const mining = squadAssignments(user);
  for (const idxStr of Object.keys(mining)) {
    const idx = Number(idxStr);
    const before = (user.squads[idx] || []).join(',');
    const after = (clean[idx] || []).join(',');
    if (before !== after) {
      return {
        ok: false,
        status: 400,
        error: `Отряд ${idx + 1} добывает ресурсы на шахте — забери его с карты территорий, чтобы изменить состав`,
        code: 'SQUAD_MINING',
      };
    }
  }
  user.squads = clean.map((a2) => [...a2]);
  user.battleTeam = [...clean[0]];
  user.battleTeamCleared = clean[0].length === 0;
  user.activeSquad = battleTeamToSquad(user.battleTeam);
  ensureActiveHero(user);
  return { ok: true, squads: clean.map((a2) => [...a2]) };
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
  ensureSquads,
  updateSquads,
  resolveBattleTeamUids,
  battleTeamToSquad,
  squadToBattleTeam,
  assertOwnedHero,
  MAX_BATTLE_TEAM,
};
