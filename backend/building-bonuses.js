/**
 * Единственный источник правды по бонусам зданий замка (1.9.43).
 *
 * Жалоба игрока: «Отображаются старые бонусы. Вы изменили кузницу и шахты,
 * цифры совершенно другие». Так и было — панель «Бонусы замка» в профиле
 * считала всё СВОЕЙ копией формул, и копия отстала от игры:
 *
 *   • Шахты. Панель считала постоянные +45% за уровень (1.45^(ур−1)), но в
 *     1.9.38 рост сделали затухающим по полосам (RESOURCE_GROWTH_BANDS). На
 *     13-м уровне панель обещала 259 142/час при настоящих ~98 200 — в 2,6 раза
 *     больше правды.
 *   • Кузница. Панель считала −4% за уровень с потолком 60%, а игра берёт
 *     buildingDiscount с потолком 25%. На 10-м уровне обещали −36% скидки при
 *     настоящих −11,8%.
 *
 * Ровно та же поломка, что уже была со временем стройки и ценой ускорения: у
 * клиента жила вторая реализация формулы, её забыли обновить вместе с балансом,
 * и интерфейс начал врать. Поэтому бонусы теперь СЧИТАЕТ СЕРВЕР и отдаёт
 * готовыми числами — второй реализации взяться неоткуда.
 *
 * Сюда же вынесен buildingDiscount: он жил в server.js, из-за чего
 * hero-progression.js завёл собственную формулу скидки лаборатории и разошёлся
 * с той, по которой игра реально списывает алмазы.
 */
const { resourceProductionPerHour, forgeCraftChanceBonus } = require('./economy');

const MAX_BUILDING_LEVEL = 20;
const BUILDING_MAX_DISCOUNT = 0.25;

/** Скидка здания: линейно от 0 на 1-м уровне до BUILDING_MAX_DISCOUNT на максимуме. */
function buildingDiscount(level) {
  const lvl = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Number(level) || 1));
  return ((lvl - 1) / (MAX_BUILDING_LEVEL - 1)) * BUILDING_MAX_DISCOUNT;
}

/** Уровень здания из профиля, с защитой от мусора. */
function lvl(buildings, key) {
  return Math.max(1, Math.floor(buildings?.[key]?.level || 1));
}

/**
 * Бонусы замка готовыми числами для показа. Каждое значение берётся из той же
 * функции, по которой считает игра, — расхождению взяться неоткуда.
 *
 * pct — проценты для подстановки в текст, rate — добыча в час.
 */
function publicCastleBonuses(user) {
  const b = user?.buildings || {};
  const kazarma = lvl(b, 'kazarma');
  const kuznitsa = lvl(b, 'kuznitsa');
  const akademiya = lvl(b, 'akademiya');
  const laboratoriya = lvl(b, 'laboratoriya');
  const arena = lvl(b, 'arena');
  const sokrovischnitsa = lvl(b, 'sokrovischnitsa');

  return {
    // Урон и HP героев: те же множители, что в боевом расчёте и heroMaxHp.
    kazarma: { level: kazarma, dmg: Math.round(kazarma * 3), hp: Math.round(kazarma * 5) },
    // Скидка на крафт — buildingDiscount, а не «4% за уровень». chance — бонус
    // к шансу ковки с 16 уровня (forgeCraftChanceBonus), тот же, что в броске.
    kuznitsa: {
      level: kuznitsa,
      pct: Math.round(buildingDiscount(kuznitsa) * 100),
      chance: Math.round(forgeCraftChanceBonus(kuznitsa) * 100),
    },
    akademiya: { level: akademiya, xp: Math.round(akademiya * 6) },
    // Скидка на прокачку навыка — тот же buildingDiscount, по которому списывают.
    laboratoriya: { level: laboratoriya, pct: Math.round(buildingDiscount(laboratoriya) * 100) },
    arena: { level: arena, pct: Math.round(arena * 4) },
    sokrovischnitsa: { level: sokrovischnitsa, pct: Math.max(0, sokrovischnitsa - 1) * 3 },
    // Добыча — из resourceProductionPerHour, то есть с затухающим ростом.
    gold_mine: { level: lvl(b, 'gold_mine'), rate: Math.round(resourceProductionPerHour(b, 'gold')) },
    sawmill: { level: lvl(b, 'sawmill'), rate: Math.round(resourceProductionPerHour(b, 'wood')) },
    quarry: { level: lvl(b, 'quarry'), rate: Math.round(resourceProductionPerHour(b, 'stone')) },
    iron_mine: { level: lvl(b, 'iron_mine'), rate: Math.round(resourceProductionPerHour(b, 'iron')) },
  };
}

module.exports = {
  MAX_BUILDING_LEVEL,
  BUILDING_MAX_DISCOUNT,
  buildingDiscount,
  publicCastleBonuses,
};
