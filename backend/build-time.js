/**
 * Время постройки — главный ограничитель прогресса (1.9.38).
 *
 * До этого релиза стройка занимала минуты: улучшение 15-го уровня — 70 минут,
 * 19-го — четыре часа. Ограничителем были ресурсы, а после того как аудит
 * экономики выровнял кривые (docs/economy-audit-2026-08.md), копить на
 * улучшение стало полдня максимум — то есть ограничителя не осталось вовсе.
 *
 * В играх, на которые мы смотрим, работает наоборот: ресурсы копятся сами, а
 * упирается игрок в таймеры и число строителей. Та же золотая шахта в Clash of
 * Clans на 15-м уровне строится 2 дня 18 часов (coc.guide/resource/gold-mine),
 * склад — до четырёх суток, и параллельно идёт лишь 2–6 строек.
 *
 * Повторяем эту форму: полосы роста времени зеркалят полосы цен, но растут
 * быстрее — так время обгоняет ресурсы и становится настоящим лимитом.
 * Слотов у игрока два, сезон 30 дней, значит бюджет — 60 слото-суток.
 * Программа сезона (190 улучшений) в него намеренно НЕ помещается.
 */

/** Базовое время первого улучшения, секунды. */
const BUILD_BASE_SECONDS = 60;

/** Полосы роста времени за уровень. Растут быстрее цен — время обгоняет ресурсы. */
const BUILD_TIME_BANDS = [
  { upTo: 5, rate: 1.55 },   // 1→5: минуты, новичка не тормозим
  { upTo: 12, rate: 1.70 },  // 6→12: часы, появляется планирование
  { upTo: Infinity, rate: 1.55 }, // 13+: сутки и больше, но без бесконечности
];

/** Множитель времени для улучшения ДО уровня level+1 (level — текущий). */
function buildTimeMultiplier(level) {
  let mult = 1;
  let prev = 1;
  for (const band of BUILD_TIME_BANDS) {
    const top = Math.min(level, band.upTo);
    if (top <= prev) continue;
    mult *= Math.pow(band.rate, top - prev);
    prev = top;
    if (prev >= level) break;
  }
  return mult;
}

/** Секунды на улучшение здания с уровня level до level+1. */
function buildingUpgradeDuration(level) {
  return Math.round(BUILD_BASE_SECONDS * buildTimeMultiplier(Math.max(1, level)));
}

/** Замок дороже по времени в пять раз — он открывает всё остальное. */
function castleUpgradeDuration(castleLevel) {
  return Math.round(5 * BUILD_BASE_SECONDS * buildTimeMultiplier(Math.max(1, castleLevel)));
}

module.exports = {
  BUILD_BASE_SECONDS,
  BUILD_TIME_BANDS,
  buildTimeMultiplier,
  buildingUpgradeDuration,
  castleUpgradeDuration,
};
