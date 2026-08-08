/**
 * Ковка снаряжения (1.9.38) — долгий сток, которого в игре не было.
 *
 * Аудит прокачки показал перекос: застройка съедала всё, герои были недостижимы,
 * а кузница почти ничего не стоила — легендарный предмет это полтора дня
 * ресурсного дохода. В референсах именно снаряжение и есть многомесячная
 * лестница: в Summoners War доведение одной руны до +15 стоит 684–894 тысячи
 * маны и рассчитано на риск, в Whiteout Survival мифический гир идёт до
 * уровня 100 с растущей ценой материалов.
 *
 * Здесь та же идея, но проще и честнее:
 *
 *  • Ковка идёт по уровням +1…+10 у КАЖДОГО предмета.
 *  • Каждый уровень требует ЗАКАЛОЧНЫЙ МАТЕРИАЛ, который падает нечасто, плюс
 *    ресурсы и (с определённого уровня) алмазы.
 *  • Успех НЕ гарантирован: чем выше уровень, тем меньше шанс. Провал сжигает
 *    материалы, но НЕ откатывает уровень — игрок теряет попытку, а не прогресс.
 *    Полный откат, как в Summoners War, для нашей аудитории слишком жесток.
 *  • На «безопасных» уровнях (до +3) шанс 100%: новичок не должен упереться в
 *    рандом на первых шагах.
 *
 * Бонус: каждый уровень ковки даёт +4% к характеристикам предмета, +10 уровень
 * = +40%. Это заметно, но не ломает баланс боя.
 */

const MAX_FORGE_LEVEL = 10;
const FORGE_STAT_BONUS_PER_LEVEL = 0.04;

/** Уровни, на которых ковка не может провалиться. */
const GUARANTEED_UNTIL = 3;

/**
 * Шанс успеха по уровню (переход С уровня level НА level+1).
 * До +3 гарантия, дальше падает с 85% до 30%.
 */
const SUCCESS_CHANCE = [
  1.00, // 0 → +1
  1.00, // +1 → +2
  1.00, // +2 → +3
  0.85, // +3 → +4
  0.75,
  0.65,
  0.55,
  0.45,
  0.38,
  0.30, // +9 → +10
];

/** Шанс успеха следующей ковки, 0…1. */
function forgeSuccessChance(currentLevel) {
  const idx = Math.max(0, Math.min(SUCCESS_CHANCE.length - 1, Math.floor(currentLevel)));
  return SUCCESS_CHANCE[idx];
}

/** Множитель характеристик от ковки: +4% за уровень. */
function forgeStatMultiplier(forgeLevel) {
  const lvl = Math.max(0, Math.min(MAX_FORGE_LEVEL, Math.floor(forgeLevel || 0)));
  return 1 + lvl * FORGE_STAT_BONUS_PER_LEVEL;
}

/**
 * Закалочный материал — редкий дроп. Своя валюта ковки: её нельзя купить
 * ресурсами, только выбить, поэтому лестница остаётся длинной даже у платящих.
 */
const TEMPER_MATERIAL = 'temper_core';

/** Сколько закалочных ядер нужно на переход с уровня level. */
function temperCoresFor(level) {
  return Math.max(1, Math.floor(level / 2) + 1); // +1..+2: 1 шт, +3..+4: 2 шт, … +9: 5 шт
}

/**
 * Ресурсы за попытку. Растут вдвое медленнее, чем требования к материалу:
 * основной барьер — именно материал, а не мягкая валюта.
 */
const FORGE_RESOURCE_BASE = 250000;
const FORGE_RESOURCE_GROWTH = 1.45;

function forgeCost(currentLevel, rarity = 'rare') {
  const lvl = Math.max(0, Math.floor(currentLevel));
  const rarityMult = { common: 0.5, uncommon: 0.7, rare: 1, epic: 1.6, legendary: 2.4 }[rarity] || 1;
  const res = Math.round(FORGE_RESOURCE_BASE * Math.pow(FORGE_RESOURCE_GROWTH, lvl) * rarityMult);
  const cost = {
    iron: res,
    stone: Math.round(res * 0.6),
    materials: { [TEMPER_MATERIAL]: temperCoresFor(lvl) },
  };
  // С +6 попытка стоит ещё и алмазов: верх лестницы должен быть осознанным.
  if (lvl >= 6) cost.crystals = 100 * (lvl - 5);
  return cost;
}

/**
 * Итог попытки ковки. rng передаётся снаружи — так тест воспроизводим, а
 * сервер подставляет Math.random.
 */
function attemptForge(currentLevel, rng = Math.random) {
  const lvl = Math.max(0, Math.floor(currentLevel));
  if (lvl >= MAX_FORGE_LEVEL) return { ok: false, code: 'FORGE_MAXED' };
  const chance = forgeSuccessChance(lvl);
  const success = lvl < GUARANTEED_UNTIL ? true : rng() < chance;
  return {
    ok: true,
    success,
    chance,
    newLevel: success ? lvl + 1 : lvl,
    guaranteed: lvl < GUARANTEED_UNTIL,
  };
}

/**
 * Применяет ковку к боевому бонусу предмета.
 *
 * Живёт здесь, а не в server.js, по двум причинам: рядом с самой лестницей
 * ковки, и потому что иначе это не проверить числами — множитель уже однажды
 * пролежал без вызова, а интерфейс всё это время обещал игроку проценты.
 *
 * Масштабируются ТОЛЬКО числовые поля: в бонусе есть и служебные (текст,
 * флаги), их трогать нельзя.
 */
function applyForgeToBonus(bonus, forgeLevel) {
  const mult = forgeStatMultiplier(forgeLevel);
  if (!bonus || typeof bonus !== 'object' || mult === 1) return bonus;
  const out = {};
  for (const [key, value] of Object.entries(bonus)) {
    out[key] = typeof value === 'number' && Number.isFinite(value)
      ? Math.round(value * mult)
      : value;
  }
  return out;
}

module.exports = {
  MAX_FORGE_LEVEL,
  FORGE_STAT_BONUS_PER_LEVEL,
  applyForgeToBonus,
  GUARANTEED_UNTIL,
  SUCCESS_CHANCE,
  TEMPER_MATERIAL,
  forgeSuccessChance,
  forgeStatMultiplier,
  temperCoresFor,
  forgeCost,
  attemptForge,
};
