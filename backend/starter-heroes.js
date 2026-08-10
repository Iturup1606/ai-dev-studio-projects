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
 * Отряд как ТРИ СЛОТА, а не список (1.9.88).
 *
 * Раньше отряд хранился плотным массивом, и снятие героя из первого слота
 * сдвигало остальных: убрал танка — маг встал в передний ряд и начал получать
 * удары. Слот значит строй, поэтому дырка обязана оставаться дыркой.
 *
 * Боевой состав (battleTeam) остаётся плотным: бою нужны участники, а не
 * расстановка — её он читает из позиции в squads[0].
 */
function padSquad(list) {
  const out = [];
  for (let i = 0; i < MAX_BATTLE_TEAM; i += 1) {
    const raw = Array.isArray(list) ? list[i] : null;
    const uid = raw == null ? '' : String(raw);
    out.push(uid || null);
  }
  return out;
}

/** Сколько героев реально стоит в отряде (дырки не считаются). */
function squadSize(squad) {
  return (Array.isArray(squad) ? squad : []).filter(Boolean).length;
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

  // Расстановка живёт в activeSquad (слоты), состав — в battleTeam. Слоты
  // старше: из них выводится состав, а не наоборот, иначе позиции теряются.
  let slots = padSquad(user.activeSquad).map((uid) => (uid && validUids.has(uid) ? uid : null));
  if (!slots.some(Boolean) && Array.isArray(user.battleTeam)) {
    slots = battleTeamToSquad(user.battleTeam.filter((uid) => uid && validUids.has(uid)));
  }

  // Автозаполнение — только пока игрок сам не очистил отряд: иначе нельзя
  // было бы «убрать всех троих и выбрать новых» (команда тут же возвращалась).
  if (!slots.some(Boolean) && heroes.length > 0 && !user.battleTeamCleared) {
    slots = battleTeamToSquad(heroes.slice(0, MAX_BATTLE_TEAM).map((h) => h.uid));
  }

  user.activeSquad = slots;
  user.battleTeam = squadToBattleTeam(slots);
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
    user.squads = [padSquad(user.activeSquad), padSquad([]), padSquad([])];
  }
  // Отряд 1 всегда зеркалит боевой — но по СЛОТАМ, а не по списку: раньше
  // здесь стоял плотный battleTeam, и расстановка первого отряда съезжала
  // к началу при каждом чтении профиля.
  user.squads[0] = padSquad(user.activeSquad);
  const seen = new Set(user.squads[0].filter(Boolean));
  const validUids = new Set((user.heroes || []).map((h) => h.uid));
  for (let i = 1; i < MAX_SQUADS; i += 1) {
    user.squads[i] = padSquad(user.squads[i]).map((uid) => {
      if (!uid || seen.has(uid) || !validUids.has(uid)) return null;
      seen.add(uid);
      return uid;
    });
  }
  return user.squads;
}

/**
 * Сделать боевым отряд под номером index (1.9.40).
 *
 * Три отряда в игре были ХРАНИЛИЩЕМ, а не пресетами: ensureSquads жёстко
 * держит squads[0] === battleTeam, и переключиться на второй или третий состав
 * было нельзя — приходилось вручную перекладывать героев под каждый режим.
 * Смена порядка отрядов и есть переключение: боевым всегда остаётся первый.
 *
 * Отряд на шахте трогать нельзя по той же причине, что и в updateSquads:
 * добыча привязана к составу, а не к времени.
 */
function activateSquad(user, index) {
  if (!user) return { ok: false, error: 'not found', code: 'USER_NOT_FOUND' };
  // Number(null) === 0, поэтому проверяем ИСХОДНОЕ значение: null не должен
  // молча превращаться в «первый отряд».
  const idx = typeof index === 'number' ? index : Number.parseInt(index, 10);
  if (!Number.isInteger(idx) || idx < 0 || idx >= MAX_SQUADS) {
    return { ok: false, error: 'Неизвестный отряд', code: 'SQUAD_INDEX_INVALID' };
  }
  ensureSquads(user);
  if (idx === 0) return { ok: true, squads: user.squads, battleTeam: user.battleTeam, unchanged: true };
  if (!squadSize(user.squads[idx])) {
    return { ok: false, error: 'Этот отряд пуст — собери его сначала', code: 'SQUAD_EMPTY' };
  }
  const mining = squadAssignments(user);
  if (mining[idx] !== undefined || mining[0] !== undefined) {
    return {
      ok: false,
      status: 400,
      error: 'Отряд добывает ресурсы на шахте — забери его с карты территорий',
      code: 'SQUAD_MINING',
    };
  }
  const next = [...user.squads];
  [next[0], next[idx]] = [next[idx], next[0]];
  user.squads = next.map((a) => padSquad(a));
  // Пересадка отряда сохраняет СТРОЙ: кто стоял впереди — там и останется.
  user.activeSquad = padSquad(user.squads[0]);
  user.battleTeam = squadToBattleTeam(user.squads[0]);
  user.battleTeamCleared = user.battleTeam.length === 0;
  return { ok: true, squads: user.squads, battleTeam: user.battleTeam };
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
    const list = Array.isArray(sq) ? sq : [];
    if (list.length > MAX_BATTLE_TEAM) {
      return { ok: false, error: 'В отряде максимум 3 героя', code: 'MAX_TEAM_SIZE_3' };
    }
    // Дырки СОХРАНЯЕМ: null — это пустой слот строя, а не отсутствие данных.
    // Схлопывать их нельзя, иначе снятие переднего героя двигает остальных.
    const arr = padSquad(list);
    for (const id of arr) {
      if (!id) continue;
      if (!validUids.has(id)) {
        return { ok: false, error: 'Герой не получен или заблокирован', code: 'HERO_NOT_UNLOCKED' };
      }
      if (seen.has(id)) {
        return { ok: false, error: 'Герой уже стоит в другом отряде', code: 'HERO_IN_OTHER_SQUAD' };
      }
      seen.add(id);
    }
    clean.push(arr);
  }
  // Отряд на шахте нельзя пересобрать: иначе его герои уходили воевать,
  // а слот шахты продолжал копать без них (добыча чисто время-based).
  const mining = squadAssignments(user);
  for (const idxStr of Object.keys(mining)) {
    const idx = Number(idxStr);
    // Сравниваем СОСТАВ, а не расстановку: шахте важно, кто копает, а перестановка
    // внутри отряда добычу не меняет и запрещать её незачем.
    const composition = (sq) => (sq || []).filter(Boolean).slice().sort().join(',');
    const before = composition(user.squads[idx]);
    const after = composition(clean[idx]);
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
  // activeSquad хранит СТРОЙ первого отряда — копируем слот в слот, а не через
  // плотный battleTeam: иначе позиции схлопнулись бы к началу.
  user.activeSquad = padSquad(clean[0]);
  user.battleTeam = squadToBattleTeam(clean[0]);
  user.battleTeamCleared = user.battleTeam.length === 0;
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
  activateSquad,
  resolveBattleTeamUids,
  battleTeamToSquad,
  squadToBattleTeam,
  padSquad,
  squadSize,
  assertOwnedHero,
  MAX_BATTLE_TEAM,
};
