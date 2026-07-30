/**
 * Цвета снаряжения и бонусы за комплект (1.9.0).
 *
 * Каждый предмет каталога окрашен: КРАСНЫЙ — атака, ЗОЛОТОЙ — танк (защита/HP),
 * ФИОЛЕТОВЫЙ — маг (интеллект). На каждую пару слот+редкость приходится ровно
 * три предмета — по одному каждого цвета, поэтому «1 из 3» в кузнице = выбор
 * между цветами.
 *
 * Комплект считается по ОДНОМУ герою: сколько на нём надето предметов одного
 * цвета И одной редкости. От 2 штук идёт процентный бонус к «своим» статам
 * цвета; чем выше редкость — тем сильнее бонус (эпик и легенда никогда не
 * совпадают, это требование владельца).
 */

/** id предмета → цвет. Источник — арт-архив (04_common/red/… и т.д.). */
const GEAR_COLOR = {
  // common · red
  rusty_axe: 'red',
  iron_cuirass: 'red',
  bone_helm: 'red',
  runner_boots: 'red',
  copper_ring: 'red',
  // common · gold
  hunter_bow: 'gold',
  leather_armor: 'gold',
  scout_hood: 'gold',
  traveler_boots: 'gold',
  signet_ring: 'gold',
  // common · violet
  iron_sword: 'violet',
  padded_vest: 'violet',
  iron_helm: 'violet',
  leather_boots: 'violet',
  silver_ring: 'violet',
  // rare · red
  steel_blade: 'red',
  knight_plate: 'red',
  battle_helm: 'red',
  hunter_boots: 'red',
  ember_ring: 'red',
  // rare · gold
  silver_saber: 'gold',
  chain_mail: 'gold',
  horned_helm: 'gold',
  wind_treads: 'gold',
  sage_ring: 'gold',
  // rare · violet
  frost_halberd: 'violet',
  scale_armor: 'violet',
  mage_circlet: 'violet',
  swift_boots: 'violet',
  mystic_ring: 'violet',
  // epic · red
  chaos_axe: 'red',
  demon_plate: 'red',
  skull_crown: 'red',
  shadow_boots: 'red',
  ring_of_souls: 'red',
  // epic · gold
  dragon_fang: 'gold',
  dragon_scale: 'gold',
  arcane_visage: 'gold',
  thunder_steps: 'gold',
  star_ring: 'gold',
  // epic · violet
  soul_reaper: 'violet',
  plate_armor: 'violet',
  crown_shadows: 'violet',
  phantom_boots: 'violet',
  arcane_ring: 'violet',
  // legendary · red
  blood_reaver: 'red',
  phoenix_mail: 'red',
  mind_guard: 'red',
  storm_boots: 'red',
  ring_of_power: 'red',
  // legendary · gold
  godslayer: 'gold',
  titan_plate: 'gold',
  divine_crown: 'gold',
  boots_of_god: 'gold',
  aegis_ring: 'gold',
  // legendary · violet
  doom_blade: 'violet',
  void_armor: 'violet',
  crown_eternity: 'violet',
  void_treads: 'violet',
  ring_infinity: 'violet',
};

/** Какие боевые статы усиливает цвет и как называется его роль. */
const COLOR_META = {
  red:    { role: 'attack', label: 'Красный комплект',   stats: ['atk', 'crit'] },
  gold:   { role: 'tank',   label: 'Золотой комплект',   stats: ['hp', 'def'] },
  violet: { role: 'mage',   label: 'Фиолетовый комплект', stats: ['int', 'spd'] },
};

/**
 * Процент бонуса: [2 предмета, 3, 4, 5].
 * Легендарка — пример владельца (2 → 3%, 3 → 5%), остальные редкости заведомо
 * другие, чтобы эпик и легенда не совпадали.
 */
const SET_BONUS_PCT = {
  common:    [1, 2, 3, 4],
  uncommon:  [1, 2, 4, 5],
  rare:      [2, 3, 5, 7],
  epic:      [2, 4, 6, 9],
  legendary: [3, 5, 8, 12],
};

const MIN_SET_PIECES = 2;

function gearColor(idOrItem) {
  if (!idOrItem) return null;
  if (typeof idOrItem === 'string') return GEAR_COLOR[idOrItem] || null;
  return idOrItem.color || GEAR_COLOR[idOrItem.id] || null;
}

function setBonusPct(rarity, pieces) {
  const table = SET_BONUS_PCT[rarity];
  if (!table || pieces < MIN_SET_PIECES) return 0;
  return table[Math.min(pieces, 5) - MIN_SET_PIECES] || 0;
}

/**
 * Активные комплекты героя.
 * items — надетые предметы: [{ id, rarity, color }] (color необязателен).
 * Возвращает [{ color, rarity, pieces, pct, stats, label }] — по одной записи
 * на пару цвет+редкость, где набралось хотя бы MIN_SET_PIECES.
 */
function activeGearSets(items = []) {
  const counts = new Map();
  for (const item of items) {
    if (!item) continue;
    const color = gearColor(item);
    const rarity = item.rarity;
    if (!color || !rarity || !COLOR_META[color]) continue;
    const key = `${color}|${rarity}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const out = [];
  for (const [key, pieces] of counts) {
    const [color, rarity] = key.split('|');
    const pct = setBonusPct(rarity, pieces);
    if (pct <= 0) continue;
    out.push({
      color,
      rarity,
      pieces,
      pct,
      stats: COLOR_META[color].stats,
      role: COLOR_META[color].role,
      label: COLOR_META[color].label,
    });
  }
  // Сильные комплекты первыми — так их показывает и карточка героя.
  return out.sort((a, b) => b.pct - a.pct || b.pieces - a.pieces);
}

/**
 * Множители статов от комплектов: { atk: 1.05, hp: 1.03, … }.
 * Проценты одного стата от разных комплектов складываются.
 */
function gearSetMultipliers(items = []) {
  const mult = {};
  for (const set of activeGearSets(items)) {
    for (const stat of set.stats) {
      mult[stat] = (mult[stat] || 0) + set.pct / 100;
    }
  }
  const out = {};
  for (const [stat, add] of Object.entries(mult)) out[stat] = 1 + add;
  return out;
}

module.exports = {
  GEAR_COLOR,
  COLOR_META,
  SET_BONUS_PCT,
  MIN_SET_PIECES,
  gearColor,
  setBonusPct,
  activeGearSets,
  gearSetMultipliers,
};
