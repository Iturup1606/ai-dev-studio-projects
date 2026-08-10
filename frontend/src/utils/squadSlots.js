/**
 * Боевой отряд как ТРИ СЛОТА (1.9.88).
 *
 * Слот значит строй: нулевой — передний, он принимает удары. Пустое место
 * хранится как null и остаётся на месте, иначе снятие танка двигало мага под
 * удар.
 *
 * Здесь же живёт правило «пустой отряд — это выбор игрока». Раньше клиент
 * считал пустой состав отсутствием данных и подставлял прошлый локальный
 * (а если и его нет — первых трёх героев). Из-за этого снятые герои
 * возвращались сами до перезагрузки страницы.
 */
export const SQUAD_SLOTS = 3;

/** Привести что угодно к трём слотам: строка или null в каждом. */
export function padSlots(list) {
  const out = [];
  for (let i = 0; i < SQUAD_SLOTS; i += 1) {
    const raw = Array.isArray(list) ? list[i] : null;
    out.push(raw || null);
  }
  return out;
}

/** Состав для боя — плотный список без дырок. */
export function slotsToTeam(slots) {
  return padSlots(slots).filter(Boolean);
}

/**
 * Какой строй прислал сервер.
 *
 * @returns {Array|null} три слота, либо null — если профиль вообще не несёт
 *          отряда (единственный случай, когда можно оставить локальный).
 */
export function serverSquadSlots(user) {
  if (!user) return null;
  const hasSlots = Array.isArray(user.activeSquad);
  const hasTeam = Array.isArray(user.battleTeam);
  if (!hasSlots && !hasTeam) return null;
  const valid = new Set((user.heroes || []).map((h) => h?.uid).filter(Boolean));
  const keep = (uid) => (uid && valid.has(uid) ? uid : null);
  // activeSquad старше: только он несёт позиции. battleTeam — запасной путь
  // для старых профилей и ответов, где слотов ещё нет.
  if (hasSlots) return padSlots(user.activeSquad.map(keep));
  return padSlots(user.battleTeam.map(keep).filter(Boolean));
}

/** Одинаковы ли два строя (сравниваем ПОЗИЦИИ, а не состав). */
export function sameSlots(a, b) {
  const x = padSlots(a);
  const y = padSlots(b);
  return x.every((uid, i) => uid === y[i]);
}
