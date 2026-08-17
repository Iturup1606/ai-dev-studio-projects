/**
 * Прибавка от заточки — зеркало backend/gear-forging.js.
 *
 * Вынесено из ForgingSection (2.0.20): те же числа теперь нужны и карточке
 * предмета. Владелец: «статы от заточки нужно отдельно указывать в информации
 * о предмете, чтобы не было вопросов, сколько оно даёт». Держать две копии
 * формулы в двух компонентах — верный способ развести их со временем.
 */

/** Какие два показателя растит заточка — по слоту вещи. */
export const FORGE_STATS_BY_SLOT = {
  weapon: ['atk', 'int'],
  armor: ['hp', 'def'],
  helm: ['def', 'int'],
  boots: ['hp', 'def'],
  ring: ['def', 'hp'],
};

/** Магическая вещь точится наоборот: посох качает колдовство, а не силу удара. */
const MAGE_SWAP = { atk: 'int', int: 'atk' };

/** Очки заточки за уровень — по редкости вещи. */
export const FORGE_POINTS_BY_RARITY = {
  common: 19, uncommon: 28, rare: 41, epic: 60, legendary: 85, mythic: 110,
};

/** Второй показатель слота весит вдвое меньше первого. */
const SECOND_SHARE = 0.5;

export function forgeStatsFor(slot, affinity) {
  const stats = FORGE_STATS_BY_SLOT[String(slot || '').toLowerCase()] || ['atk', 'hp'];
  return String(affinity || '').toLowerCase() === 'mage'
    ? stats.map((s) => MAGE_SWAP[s] || s)
    : stats;
}

/**
 * Сколько даёт заточка на этом уровне: [{ stat, value }, …].
 * Пустой массив, если предмет не точен — карточке нечего показывать.
 */
export function forgeGain(rarity, level, slot, affinity) {
  const lvl = Math.max(0, Math.floor(Number(level) || 0));
  if (!lvl) return [];
  const per = FORGE_POINTS_BY_RARITY[String(rarity || '').toLowerCase()]
    || FORGE_POINTS_BY_RARITY.common;
  return forgeStatsFor(slot, affinity).map((stat, i) => ({
    stat,
    value: Math.round(per * lvl * (i === 0 ? 1 : SECOND_SHARE)),
  }));
}
