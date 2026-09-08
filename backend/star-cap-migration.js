// Одноразовая правка перелива звёзд (2.0.26).
//
// Баг: uncommon-героев в ростере не осталось, но строка uncommon держала 27%
// в таблицах призыва. Пустой пул uncommon в pickFromRarityPool падал в tier-5
// (легендарки), а золотой алтарь пустым tier-3 уходил в мификов — то есть
// >четверти призывов вместо uncommon выдавали легендарку. Игроки набили лишние
// карты и прокачали звёзды epic/legendary.
//
// Решение владельца («сделать легче всем»): после фикса шансов снимаем перелив —
// у epic и legendary героев максимум 1 звезда. У кого было 0 звёзд — остаётся 0
// (режем только 2+ → 1). rare/common/mythic не трогаем. Сожжённые при фьюзе
// карты НЕ возвращаем — это необратимо.
//
// Применяется лениво при нормализации игрока (см. server.js), один раз на
// игрока по флагу user.starCapVersion.
const STAR_CAP_VERSION = 1;

/**
 * Режет звёзды epic/legendary героев до 1 (2+ → 1; 0 и 1 не трогаем).
 * @returns {number} сколько героев изменено
 */
function capEpicLegendaryStars(user, rarityByTemplate = {}) {
  let changed = 0;
  for (const h of (user.heroes || [])) {
    if (!h) continue;
    const rarity = h.rarity || rarityByTemplate[h.templateId];
    if ((rarity === 'epic' || rarity === 'legendary') && (Number(h.stars) || 0) > 1) {
      h.stars = 1;
      changed += 1;
    }
  }
  return changed;
}

/** Прогоняет правку ровно один раз на игрока (флаг user.starCapVersion). */
function applyStarCapOnce(user, rarityByTemplate) {
  if ((user.starCapVersion || 0) >= STAR_CAP_VERSION) return 0;
  const changed = capEpicLegendaryStars(user, rarityByTemplate);
  user.starCapVersion = STAR_CAP_VERSION;
  return changed;
}

module.exports = { STAR_CAP_VERSION, capEpicLegendaryStars, applyStarCapOnce };
