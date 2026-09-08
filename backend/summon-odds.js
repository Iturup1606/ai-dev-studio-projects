/**
 * Summon odds — the single source of truth for both the displayed table and the
 * actual rolls. Rates are per RARITY, worst→best getting rarer.
 *
 * Owner-set drop rates (crystal/card altar): mythic 0, legendary 2.6, epic 10,
 * then rare/common fill the rest.
 *
 * UNCOMMON УБРАН ИЗ ПРИЗЫВА (2.0.26, решение владельца). Необычных героев в
 * ростере не осталось (каталог: legendary/epic/rare/common), а пустой пул
 * uncommon в pickFromRarityPool падал в tier-5 (легендарки) — то есть 27% строки
 * «uncommon» на деле выдавали ЛЕГЕНДАРКУ. Отсюда жалоба «много легендарных».
 * Долю uncommon (и бывшие 0.4% мификов) добрали rare/common.
 *
 * INVARIANT: chances sum to exactly 100. Enforced by tests/summon-odds.test.js.
 */
const SUMMON_ODDS = [
  /**
   * Мифики убраны из призыва (2.0.21, решение владельца перед сменой сезона):
   * они не переживают сезон, платить за сгорающего на сбросе героя незачем.
   * Строку держим на 0 (а не удаляем), т.к. мифик остаётся наградой за место в
   * сезонном рейтинге и редкость по-прежнему «известная».
   */
  { rarity: 'mythic', chance: 0 },
  { rarity: 'legendary', chance: 2.6 },
  { rarity: 'epic', chance: 10 },
  { rarity: 'rare', chance: 30 },
  { rarity: 'common', chance: 57.4 },
];

/** Worst→best. Lets forceMin floors compare and the client order the table. */
const RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];

// Гарантированная легендарка каждые 50 призывов (1.9.46, решение владельца:
// «30 — слишком дёшево»).
//
// Почему это заметно больше, чем кажется. Пити не просто «страховка» — оно
// поднимает ФАКТИЧЕСКИЙ шанс легендарки над заявленным. При гарантии на 30-м
// призыве реальная доля легендарок была 4.76% против объявленных 2.6% —
// почти вдвое. Гарантию подняли до 100, но сотня оказалась слишком далёкой:
// невезучий игрок шёл к ней неделями и переставал её ощущать как страховку.
//
// 1.9.46 (решение владельца): 100 → 50. Середина между прежними 30 (гарантия
// становилась основным источником легендарок) и 100 (до неё было не дойти).
const SUMMON_PITY_MAX = 50;

/**
 * Действующая таблица шансов с учётом админских ручек (1.9.69).
 *
 * Жалоба владельца: «уменьшаю процент лег и мификов, а статистика показывает
 * старые цифры». Ручки summon.mythicChance и summon.legendaryChance были
 * объявлены в remote-config, но их не читал НИКТО — ни ролл, ни таблица. Число
 * сохранялось и никуда не применялось.
 *
 * Разницу добираем ОБЫЧНЫМИ: сумма обязана остаться ровно 100 (инвариант
 * summon-odds.test.js), а обычные — единственная строка, которую можно двигать
 * не ломая лестницу редкостей. Если урезать лег и мификов сильнее, чем есть
 * обычных, — правку отбрасываем целиком и работаем на базовых числах, иначе
 * получилась бы таблица с отрицательным шансом.
 */
function resolveSummonOdds(overrides = {}) {
  const base = SUMMON_ODDS.map((o) => ({ ...o }));
  const pick = (k, cur) => {
    const v = Number(overrides[k]);
    return Number.isFinite(v) && v >= 0 && v <= 100 ? v : cur;
  };
  const myth = base.find((o) => o.rarity === 'mythic');
  const leg = base.find((o) => o.rarity === 'legendary');
  const common = base.find((o) => o.rarity === 'common');
  /**
   * УБРАННУЮ РЕДКОСТЬ РУЧКА НЕ ВОСКРЕШАЕТ (2.0.25, жалоба владельца: «в призыве
   * появляются мифические, мы их убрали»).
   *
   * Мифики выключены в базовой таблице (chance: 0) — их не должно быть в
   * алтаре. Но админская ручка summon.mythicChance живёт в KV и переживает
   * деплой: значение, выставленное ещё до 2.0.21, продолжало подставляться
   * поверх нуля и возвращало мификов в призыв. Решение владельца обязано быть
   * сильнее сохранённого числа, поэтому ручку слушаем только тогда, когда
   * редкость включена в самой таблице.
   */
  const newMyth = myth.chance > 0 ? pick('mythicChance', myth.chance) : 0;
  const newLeg = pick('legendaryChance', leg.chance);
  const delta = (myth.chance - newMyth) + (leg.chance - newLeg);
  const newCommon = common.chance + delta;
  if (newCommon < 0 || newCommon > 100) return SUMMON_ODDS.map((o) => ({ ...o }));
  myth.chance = newMyth;
  leg.chance = newLeg;
  common.chance = Math.round(newCommon * 1000) / 1000;
  return base;
}

/** @param {() => number} rng injectable for deterministic tests */
function rollRarity(rng = Math.random, odds = SUMMON_ODDS) {
  const roll = rng() * 100;
  let acc = 0;
  for (const o of odds) {
    // Строку с нулевым шансом пропускаем ЯВНО. Сравнение `roll <= acc` на
    // границе истинно, и при rng() === 0 (Math.random это умеет) первая строка
    // таблицы выпадала даже с шансом 0 — то есть выключенная редкость всё-таки
    // могла прийти из алтаря. Раз в жизни вселенной, но такой мифик выглядел бы
    // ровно как баг, который владелец и просил убрать.
    if (o.chance <= 0) continue;
    acc += o.chance;
    if (roll <= acc) return o.rarity;
  }
  return 'common';
}

/** Public odds payload the client renders — never a hand-copied string. */
function summonOddsConfig(overrides = {}) {
  return {
    odds: resolveSummonOdds(overrides).map((o) => ({ rarity: o.rarity, chance: o.chance })),
    pity: {
      max: SUMMON_PITY_MAX,
      guarantees: 'legendary',
      // Only a legendary resets the pity counter; a mythic does NOT — a mythic
      // at pull 29 still leaves the guaranteed legendary at 30 intact.
      resetsOn: ['legendary'],
    },
  };
}

module.exports = { SUMMON_ODDS, RARITY_ORDER, SUMMON_PITY_MAX, rollRarity, resolveSummonOdds, summonOddsConfig };
