// Зеркало backend/gear-sets.js — цвета снаряжения и бонусы за комплект.
// Сервер считает бонус в бою и мощи, фронт — только показывает игроку, поэтому
// таблицы обязаны совпадать (см. gearSets.test.js).

/** Цвет → какие статы усиливает и как называется роль. */
export const COLOR_META = {
  red: { role: 'attack', stats: ['atk', 'crit'], labelKey: 'gearSet.red', hex: '#e0533f' },
  gold: { role: 'tank', stats: ['hp', 'def'], labelKey: 'gearSet.gold', hex: '#e8b94d' },
  violet: { role: 'mage', stats: ['int', 'spd'], labelKey: 'gearSet.violet', hex: '#9b6cf0' },
};

/** Процент за 2 / 3 / 4 / 5 предметов одного цвета и редкости. */
export const SET_BONUS_PCT = {
  common: [1, 2, 3, 4],
  uncommon: [1, 2, 4, 5],
  rare: [2, 3, 5, 7],
  epic: [2, 4, 6, 9],
  legendary: [3, 5, 8, 12],
};

export const MIN_SET_PIECES = 2;

export function gearColor(item) {
  if (!item) return null;
  return typeof item === 'string' ? null : item.color || null;
}

export function setBonusPct(rarity, pieces) {
  const table = SET_BONUS_PCT[rarity];
  if (!table || pieces < MIN_SET_PIECES) return 0;
  return table[Math.min(pieces, 5) - MIN_SET_PIECES] || 0;
}

/** Активные комплекты по списку надетых предметов одного героя. */
export function activeGearSets(items = []) {
  const counts = new Map();
  for (const item of items) {
    const color = gearColor(item);
    const rarity = item?.rarity;
    if (!color || !rarity || !COLOR_META[color]) continue;
    const key = `${color}|${rarity}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const out = [];
  for (const [key, pieces] of counts) {
    const [color, rarity] = key.split('|');
    const pct = setBonusPct(rarity, pieces);
    if (pct <= 0) continue;
    out.push({ color, rarity, pieces, pct, stats: COLOR_META[color].stats, role: COLOR_META[color].role });
  }
  return out.sort((a, b) => b.pct - a.pct || b.pieces - a.pieces);
}

/**
 * Прогресс по цветам для карточки героя: сколько надето и что даст следующий
 * предмет — чтобы игрок видел, ради чего собирать комплект.
 */
export function gearSetProgress(items = []) {
  const counts = new Map();
  for (const item of items) {
    const color = gearColor(item);
    const rarity = item?.rarity;
    if (!color || !rarity || !COLOR_META[color]) continue;
    const key = `${color}|${rarity}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([key, pieces]) => {
      const [color, rarity] = key.split('|');
      return {
        color,
        rarity,
        pieces,
        pct: setBonusPct(rarity, pieces),
        nextPct: pieces < 5 ? setBonusPct(rarity, pieces + 1) : 0,
        stats: COLOR_META[color].stats,
      };
    })
    .sort((a, b) => b.pct - a.pct || b.pieces - a.pieces);
}
