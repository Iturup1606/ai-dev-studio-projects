/**
 * Отряды на шахтах.
 *
 * Шахту нельзя просто «захватить и забыть»: внутри сидят монстры, и чтобы
 * добывать ресурс, туда нужно отправить один из трёх отрядов. Отряд остаётся
 * на шахте, пока игрок не заберёт его обратно — и всё это время он ЗАНЯТ:
 * в арену и прочие бои его не поставить. Отрядов три, шахт восемь, поэтому
 * игрок постоянно выбирает: копать или воевать.
 */

const MAX_SQUADS = 3;

/** Список отрядов игрока (три слота по 3 героя). */
function squadsOf(user) {
  const raw = Array.isArray(user?.squads) ? user.squads : [];
  return Array.from({ length: MAX_SQUADS }, (_, i) => (Array.isArray(raw[i]) ? raw[i].filter(Boolean) : []));
}

/** squadIndex → slotKey шахты, которую он занимает. */
function squadAssignments(user) {
  const out = {};
  for (const [slotKey, slot] of Object.entries(user?.territory || {})) {
    if (!slot?.claimed) continue;
    const idx = Number(slot.squadIndex);
    if (Number.isInteger(idx) && idx >= 0 && idx < MAX_SQUADS) out[idx] = slotKey;
  }
  return out;
}

function isSquadBusy(user, squadIndex) {
  return Object.prototype.hasOwnProperty.call(squadAssignments(user), Number(squadIndex));
}

/** Индексы отрядов, которые сейчас свободны И не пустые. */
function freeSquadIndexes(user) {
  const busy = squadAssignments(user);
  return squadsOf(user)
    .map((uids, i) => ({ i, uids }))
    .filter(({ i, uids }) => uids.length > 0 && !Object.prototype.hasOwnProperty.call(busy, i))
    .map(({ i }) => i);
}

/**
 * Проверка перед отправкой отряда на шахту.
 * Возвращает { ok, heroUids } либо { ok: false, status, error, code }.
 */
function requireFreeSquad(user, squadIndex) {
  const idx = Number(squadIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= MAX_SQUADS) {
    return { ok: false, status: 400, error: 'Укажи отряд 1–3', code: 'SQUAD_INDEX_INVALID' };
  }
  const uids = squadsOf(user)[idx];
  if (!uids.length) {
    return { ok: false, status: 400, error: `Отряд ${idx + 1} пуст — собери его во вкладке «Герои»`, code: 'SQUAD_EMPTY' };
  }
  const busySlot = squadAssignments(user)[idx];
  if (busySlot) {
    return { ok: false, status: 400, error: `Отряд ${idx + 1} уже работает на другой шахте`, code: 'SQUAD_BUSY' };
  }
  return { ok: true, heroUids: [...uids] };
}

/**
 * Проверка перед обычным боем (арена, PvP, башня…): боевой отряд не должен
 * стоять на шахте. Отряд 1 — это user.battleTeam, вся боевая логика читает его.
 */
function requireSquadNotMining(user, squadIndex = 0) {
  const slotKey = squadAssignments(user)[Number(squadIndex)];
  if (!slotKey) return { ok: true };
  const free = freeSquadIndexes(user);
  const busyCount = Object.keys(squadAssignments(user)).length;
  let hint;
  if (free.length) {
    hint = `Свободен отряд ${free.map((i) => i + 1).join(', ')} — переключись на него во вкладке «Герои».`;
  } else if (busyCount >= MAX_SQUADS) {
    hint = 'Все отряды на шахтах — забери один из них с карты территорий.';
  } else {
    hint = 'Забери его с шахты или собери другой отряд во вкладке «Герои».';
  }
  return {
    ok: false,
    status: 400,
    code: 'SQUAD_MINING',
    error: `Отряд ${Number(squadIndex) + 1} добывает ресурсы на шахте. ${hint}`,
  };
}

/** Освободить отряд, снятый с шахты. */
function clearSlotSquad(slot) {
  if (slot) delete slot.squadIndex;
}

module.exports = {
  MAX_SQUADS,
  squadsOf,
  squadAssignments,
  isSquadBusy,
  freeSquadIndexes,
  requireFreeSquad,
  requireSquadNotMining,
  clearSlotSquad,
};
