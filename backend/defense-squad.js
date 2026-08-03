/**
 * Защитный отряд PvP (1.9.40).
 *
 * ЧТО БЫЛО. При нападении на игрока защищался его БОЕВОЙ отряд — тот самый,
 * которым он сам ходит в атаку. Из этого следовали две неприятности:
 *
 *  1. Никакого выбора. Состав для атаки и для обороны — это разные задачи:
 *     в атаке нужен урон, в обороне живучесть. Игрок не мог развести их.
 *  2. Оборона менялась молча. Стоило переставить отряд под подземелье — и твой
 *     город всю ночь защищал состав, собранный совсем для другого.
 *
 * ЧТО СТАЛО. Отдельный список героев для обороны. Он НЕ пересекается с
 * механикой трёх отрядов: герой может стоять и в бою, и в защите одновременно —
 * оборона пассивна, она никого не занимает (в отличие от шахты).
 *
 * Пока защитный отряд не собран, обороняет боевой — как и раньше. Так у
 * существующих игроков ничего не ломается в момент выкладки.
 */

const MAX_DEFENSE_SQUAD = 3;

/** Нормализует список: только свои герои, без повторов, не длиннее лимита. */
function normalizeDefenseSquad(user, uids) {
  const own = new Set((user?.heroes || []).map((h) => h.uid));
  const out = [];
  for (const raw of Array.isArray(uids) ? uids : []) {
    const id = String(raw || '');
    if (!id || !own.has(id) || out.includes(id)) continue;
    out.push(id);
    if (out.length >= MAX_DEFENSE_SQUAD) break;
  }
  return out;
}

/** Гарантирует поле и чистит его от героев, которых у игрока уже нет. */
function ensureDefenseSquad(user) {
  if (!user) return [];
  const cleaned = normalizeDefenseSquad(user, user.defenseSquad);
  user.defenseSquad = cleaned;
  return cleaned;
}

/**
 * Кто реально обороняет.
 * Пустой защитный отряд → боевой, как было до 1.9.40.
 *
 * @param {string[]} battleTeamUids запасной вариант
 */
function resolveDefenders(user, battleTeamUids) {
  const own = ensureDefenseSquad(user);
  if (own.length) return own;
  return Array.isArray(battleTeamUids) ? battleTeamUids : [];
}

/**
 * Задать защитный отряд.
 * @returns {{ok:true, defenseSquad:string[]}|{ok:false, error:string, code:string}}
 */
function updateDefenseSquad(user, uids) {
  if (!user) return { ok: false, error: 'not found', code: 'USER_NOT_FOUND' };
  if (!Array.isArray(uids)) {
    return { ok: false, error: 'Нужен список героев', code: 'DEFENSE_SHAPE' };
  }
  const own = new Set((user.heroes || []).map((h) => h.uid));
  for (const raw of uids) {
    const id = String(raw || '');
    if (id && !own.has(id)) {
      return { ok: false, error: 'Героя нет в коллекции', code: 'DEFENSE_HERO_INVALID' };
    }
  }
  if (uids.filter(Boolean).length > MAX_DEFENSE_SQUAD) {
    return { ok: false, error: `В защите максимум ${MAX_DEFENSE_SQUAD} героя`, code: 'DEFENSE_MAX_SIZE' };
  }
  user.defenseSquad = normalizeDefenseSquad(user, uids);
  return { ok: true, defenseSquad: user.defenseSquad };
}

/** Состояние для интерфейса. */
function publicDefenseSquad(user) {
  const squad = ensureDefenseSquad(user);
  return {
    squad,
    max: MAX_DEFENSE_SQUAD,
    // false → город обороняет боевой отряд (поведение до 1.9.40).
    custom: squad.length > 0,
  };
}

module.exports = {
  MAX_DEFENSE_SQUAD,
  normalizeDefenseSquad,
  ensureDefenseSquad,
  resolveDefenders,
  updateDefenseSquad,
  publicDefenseSquad,
};
