// Одноразовая правка перелива после бага пустого uncommon-пула (2.0.26).
//
// Баг: uncommon-героев в ростере нет, но строка uncommon держала 27% в таблицах
// призыва. Пустой пул uncommon в pickFromRarityPool падал в tier-5 (легендарки),
// а золотой алтарь пустым tier-3 уходил в мификов — >четверти призывов вместо
// uncommon выдавали легендарку. Игроки набили лишние карты и звёзды.
//
// Решение владельца: у epic и legendary героев оставить РОВНО 1 звезду. Поле
// hero.stars единично-базовое (свежий = 1 = «0 звёзд», карточка рисует stars−1),
// поэтому «1 звезда на экране» = stars=2. Ставим stars=2 всем epic/legendary
// (у кого было больше — срезаем, у кого 0 звёзд — тоже станет 1, вернуть исходное
// нельзя). rare/common/mythic и их звёзды не трогаем. Карты-дубли epic/legendary
// подрезаются отдельно в server.js (оставляем 1). Всё необратимо.
//
// v1 резал stars до 1 (= 0 звёзд на экране) — оказалось не то. v2 ставит stars=2
// (= 1 звезда) и чистит карты; версия поднята, чтобы прогналось заново по всем.
const STAR_CAP_VERSION = 2;

// stars=2 → карточка показывает 1 звезду (heroStarCount = stars − 1).
const ONE_STAR = 2;

/**
 * Ставит epic/legendary героям ровно 1 звезду на экране (hero.stars = 2).
 * @returns {number} сколько героев изменено
 */
function setEpicLegendaryOneStar(user, rarityByTemplate = {}) {
  let changed = 0;
  for (const h of (user.heroes || [])) {
    if (!h) continue;
    const rarity = h.rarity || rarityByTemplate[h.templateId];
    if ((rarity === 'epic' || rarity === 'legendary') && (Number(h.stars) || 0) !== ONE_STAR) {
      h.stars = ONE_STAR;
      changed += 1;
    }
  }
  return changed;
}

module.exports = { STAR_CAP_VERSION, ONE_STAR, setEpicLegendaryOneStar };
