/**
 * Перековка снаряжения (1.9.71) — перекат характеристик готового предмета.
 *
 * Ковка (gear-forging.js) поднимает предмет по лестнице +1…+10 и усиливает то,
 * что уже выпало. Перековка решает другую задачу: предмет выпал с НЕ ТЕМИ
 * характеристиками, и до сих пор с этим нельзя было сделать ничего — только
 * продать и ковать заново, теряя всю ковку.
 *
 * Правила (постановка владельца):
 *  • Первая характеристика предмета НЕ МЕНЯЕТСЯ никогда — она задаёт лицо вещи
 *    (цвет предмета решает, что это за стат, см. COLOR_STAT_PROFILE).
 *  • Остальные перекатываются. До двух из них можно закрепить, но каждый замок
 *    резко дороже: 20 рун без замков, 50 с одним, 100 с двумя.
 *  • С шансом 5% за перековку у предмета появляется ПЯТЫЙ слот — обычная
 *    характеристика (атака, защита, здоровье, интеллект или урон по боссу).
 *    Один раз появившись, он остаётся и дальше перекатывается вместе с прочими.
 *  • Значение внутри диапазона выпадает НЕРАВНОМЕРНО: максимумы редки (вес
 *    смещён к нижней границе, см. rollWeightedValue).
 *  • Перековываются только эпические и легендарные предметы — на обычных и
 *    редких сжигать руны бессмысленно, они сами по себе расходники.
 *
 * Валюта — РУНА ПЕРЕКОВКИ (материал reforge_rune). Источники намеренно разные
 * по характеру: вторая карта (ежедневный ровный приток), разбор снаряжения
 * (переработка ненужного) и лавка мирового босса (обмен добычи события).
 */

/** Материал-валюта перековки. */
const REFORGE_MATERIAL = 'reforge_rune';

/** Редкости, которые вообще можно перековывать. */
const REFORGE_RARITIES = Object.freeze(['epic', 'legendary', 'mythic']);

/**
 * Цена перековки в рунах по числу ЗАКРЕПЛЁННЫХ характеристик.
 * Несменяемая первая в счёт не идёт — она закреплена всегда и бесплатно.
 */
const REFORGE_COST_BY_LOCKS = Object.freeze([20, 50, 100]);

/** Больше двух замков не бывает — иначе перекатывать становится нечего. */
const MAX_LOCKS = REFORGE_COST_BY_LOCKS.length - 1;

function reforgeCost(lockCount = 0) {
  const n = Math.max(0, Math.min(MAX_LOCKS, Math.floor(Number(lockCount) || 0)));
  return REFORGE_COST_BY_LOCKS[n];
}

function canReforgeRarity(rarity) {
  return REFORGE_RARITIES.includes(rarity);
}

/**
 * ── Источник 1: вторая карта ──
 *
 * Руны падают ТОЛЬКО со второй карты (worldIdx 1) — у неё не было своей роли
 * между первой (вход в игру) и третьей (закрыта).
 *
 * Решение владельца: ЗА ОДНУ ХОДКУ КАРТЫ — 100 РУН, а не за каждый бой.
 * Платит десятый этап (босс), которым ходка и заканчивается; этапы 1–9 рун не
 * дают. Так руны — награда за пройденную карту, а не капель за каждую драку:
 * ровно та же логика, по которой алмазы на карте отдали одному боссу.
 *
 * Потолок дохода: одна ходка в сутки (у Elite — две), то есть 100 рун в день
 * и 700 в неделю. Это пять перековок без замков или одна с двумя замками —
 * верх диапазона роллов и дополнительный слот остаются целью, а не рутиной.
 */
const MAP_REFORGE_WORLD_IDX = 1;
const MAP_REFORGE_RUN_RUNES = 100;
/** Этапы 1–9 рун не дают — платит только завершение ходки. */
const MAP_REFORGE_STAGE_RUNES = 0;
const MAP_REFORGE_BOSS_RUNES = MAP_REFORGE_RUN_RUNES;

/** Сколько рун даёт победа на этапе карты (0 — если карта не та или не босс). */
function mapReforgeRunes(worldIdx, stageIdx) {
  if (Number(worldIdx) !== MAP_REFORGE_WORLD_IDX) return 0;
  return Number(stageIdx) === 9 ? MAP_REFORGE_BOSS_RUNES : MAP_REFORGE_STAGE_RUNES;
}

/**
 * ── Источник 2: разбор снаряжения ──
 *
 * Продажа предмета отдаёт руны сверх золота. Обычные и необычные не дают
 * ничего: иначе выгодно было бы штамповать дешёвый крафт ради валюты.
 */
const SALVAGE_RUNES_BY_RARITY = Object.freeze({
  common: 0,
  uncommon: 0,
  rare: 2,
  epic: 6,
  legendary: 15,
  mythic: 25,
});

function salvageRunes(rarity) {
  return SALVAGE_RUNES_BY_RARITY[rarity] || 0;
}

/* ─────────────────────────── сам перекат ─────────────────────────── */

const {
  pctRange, rollQuality, percentItemPower, resolveAffinity,
  COLOR_STAT_PROFILE, FLAT_STAT_POOL, pickWeighted,
} = require('./equipment-roll');

/**
 * Шанс дополнительного слота за одну перековку.
 *
 * Слот сверх редкости предмета: у эпика становится четыре характеристики
 * вместо трёх, у легендарки — пять вместо четырёх. Появившись, слот остаётся
 * навсегда и дальше перекатывается наравне с остальными.
 */
const BONUS_SLOT_CHANCE = 0.05;

/** Что может выпасть в дополнительном слоте. */
const BONUS_SLOT_KEYS = Object.freeze(['atk', 'def', 'hp', 'int', 'bossDamage']);

/** Урон по боссу — не процент от стата героя, поэтому у него свой диапазон. */
const BOSS_DAMAGE_PCT_RANGE = Object.freeze({
  epic: [6, 12],
  legendary: [8, 16],
  mythic: [10, 20],
});

const BOSS_DAMAGE_KEY = 'bossDamage';
const BOSS_DAMAGE_LABEL = 'Урон по боссу';

/**
 * Значение внутри диапазона со смещением к нижней границе.
 *
 * Равномерный ролл делал бы максимум таким же обычным, как минимум, и вся
 * перековка сводилась бы к паре попыток. Показатель степени 2.2 оставляет
 * верхнюю десятую диапазона примерно в 5% случаев — максимум остаётся целью.
 */
const ROLL_BIAS = 2.2;

function rollWeightedValue(min, max, rng = Math.random) {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  const u = Math.min(1, Math.max(0, rng()));
  return Math.round(lo + (hi - lo) * Math.pow(u, ROLL_BIAS));
}

/** Диапазон характеристики в слоте перековки. */
function slotRange(rarity, key, primary) {
  if (key === BOSS_DAMAGE_KEY) {
    const [min, max] = BOSS_DAMAGE_PCT_RANGE[rarity] || BOSS_DAMAGE_PCT_RANGE.epic;
    return { min, max };
  }
  // Ключ стата важен: у здоровья он свой масштаб (сейчас общий, но функция
  // обязана получать его — иначе перековка снова разойдётся с крафтом).
  return pctRange(rarity, primary, key);
}

function labelForKey(key) {
  if (key === BOSS_DAMAGE_KEY) return BOSS_DAMAGE_LABEL;
  return (FLAT_STAT_POOL.find((p) => p.key === key) || {}).label || key;
}

function makeProp(key, rarity, { primary = false, bonusSlot = false } = {}, rng = Math.random) {
  const { min, max } = slotRange(rarity, key, primary);
  const value = rollWeightedValue(min, max, rng);
  // 2.0.20 (баг игрока: «после перековки характеристики показывает процентами»).
  // Перековка осталась единственным местом, где свойства помечались как
  // процентные: снаряжение перевели в значения ещё в 2.0.18, а здесь стояло
  // жёсткое isPercent: true. Игрок видел «+508%» вместо «+508», а в бою
  // работало значение — карточка врала про собственный предмет.
  //
  // Исключение одно и настоящее: урон по боссу и правда считается в процентах.
  const isPercent = key === BOSS_DAMAGE_KEY;
  return {
    key,
    label: labelForKey(key),
    value,
    min,
    max,
    quality: rollQuality(value, min, max),
    isPercent,
    primary,
    tier: bonusSlot ? 'bonus' : 'normal',
    bonusSlot: bonusSlot || undefined,
    display: isPercent ? `+${value}%` : `+${value}`,
  };
}

/** Пул характеристик для переката: профиль цвета минус уже занятые. */
function rerollPool(recipe, taken) {
  const affinity = resolveAffinity(recipe || {});
  const profile = COLOR_STAT_PROFILE[recipe?.color]
    || COLOR_STAT_PROFILE[affinity === 'mage' ? 'violet' : 'red'];
  return FLAT_STAT_POOL
    .filter((p) => !taken.has(p.key) && (profile.weights[p.key] || 0) > 0)
    .map((p) => ({ ...p, weight: profile.weights[p.key] }));
}

/** Проверка запроса на перековку до всяких списаний. */
function validateReforgeRequest(roll, recipe, locks) {
  if (!roll || !Array.isArray(roll.props) || !roll.props.length) {
    return { ok: false, code: 'REFORGE_ITEM_UNROLLED', error: 'У предмета нет характеристик' };
  }
  if (!canReforgeRarity(recipe?.rarity)) {
    return { ok: false, code: 'REFORGE_RARITY_LOCKED', error: 'Перековываются только эпические и легендарные предметы' };
  }
  const total = roll.props.length;
  if (total < 2) {
    return { ok: false, code: 'REFORGE_NOTHING_TO_ROLL', error: 'Перековывать нечего: у предмета одна характеристика' };
  }
  const list = Array.isArray(locks) ? locks : [];
  const unique = [...new Set(list.map((i) => Math.floor(Number(i))))];
  if (unique.length !== list.length) {
    return { ok: false, code: 'REFORGE_LOCKS_DUPLICATE', error: 'Одна характеристика закреплена дважды' };
  }
  if (unique.length > MAX_LOCKS) {
    return { ok: false, code: 'REFORGE_LOCKS_LIMIT', error: `Закрепить можно не больше ${MAX_LOCKS} характеристик` };
  }
  for (const idx of unique) {
    if (!Number.isFinite(idx) || idx < 1 || idx >= total) {
      // Индекс 0 — та самая несменяемая характеристика: закреплять её нечем,
      // она и так не перекатывается, а замок на неё съел бы платный слот.
      return { ok: false, code: 'REFORGE_LOCK_INVALID', error: 'Нельзя закрепить эту характеристику' };
    }
  }
  if (unique.length >= total - 1) {
    return { ok: false, code: 'REFORGE_NOTHING_TO_ROLL', error: 'Закреплено всё, что можно перековать' };
  }
  return { ok: true, locks: unique, cost: reforgeCost(unique.length) };
}

/**
 * Перекат характеристик предмета.
 *
 * Возвращает НОВЫЙ объект ролла — вызывающий сам решает, записывать ли его
 * (списание материала уже прошло, но при ошибке предмет не должен пострадать).
 */
function reforgeItemRoll(roll, recipe, { locks = [], rng = Math.random } = {}) {
  const rarity = recipe?.rarity || 'epic';
  const kept = new Set([0, ...locks.map((i) => Math.floor(Number(i)))]);
  const props = roll.props.map((p) => ({ ...p }));

  // Занятые характеристики: несменяемая и закреплённые. Остальные слоты
  // перекатываются целиком — и значение, и сама характеристика.
  const taken = new Set([...kept].map((i) => props[i]?.key).filter(Boolean));
  const rerolled = [];
  for (let i = 1; i < props.length; i += 1) {
    if (kept.has(i)) continue;
    const before = props[i];
    const pool = rerollPool(recipe, taken);
    // Пул опустел (у предмета больше слотов, чем характеристик в профиле
    // цвета) — оставляем ключ прежним и перекатываем только значение.
    const key = pool.length ? pickWeighted(pool, rng).key : before.key;
    taken.add(key);
    props[i] = makeProp(key, rarity, {
      primary: !!before.primary,
      bonusSlot: !!before.bonusSlot,
    }, rng);
    rerolled.push({ index: i, before, after: props[i] });
  }

  // Дополнительный слот — 5% за попытку, и только если его ещё нет.
  let bonusSlotAdded = null;
  const hasBonusSlot = props.some((p) => p.bonusSlot);
  if (!hasBonusSlot && rng() < BONUS_SLOT_CHANCE) {
    const busy = new Set(props.map((p) => p.key));
    const candidates = BONUS_SLOT_KEYS.filter((k) => !busy.has(k));
    if (candidates.length) {
      const key = candidates[Math.floor(rng() * candidates.length) % candidates.length];
      bonusSlotAdded = makeProp(key, rarity, { bonusSlot: true }, rng);
      props.push(bonusSlotAdded);
    }
  }

  return {
    roll: { ...roll, props, power: percentItemPower(props) },
    rerolled,
    bonusSlotAdded,
  };
}

module.exports = {
  BONUS_SLOT_CHANCE,
  BONUS_SLOT_KEYS,
  BOSS_DAMAGE_KEY,
  BOSS_DAMAGE_LABEL,
  BOSS_DAMAGE_PCT_RANGE,
  ROLL_BIAS,
  rollWeightedValue,
  slotRange,
  validateReforgeRequest,
  reforgeItemRoll,
  REFORGE_MATERIAL,
  REFORGE_RARITIES,
  REFORGE_COST_BY_LOCKS,
  MAX_LOCKS,
  MAP_REFORGE_WORLD_IDX,
  MAP_REFORGE_RUN_RUNES,
  MAP_REFORGE_STAGE_RUNES,
  MAP_REFORGE_BOSS_RUNES,
  SALVAGE_RUNES_BY_RARITY,
  reforgeCost,
  canReforgeRarity,
  mapReforgeRunes,
  salvageRunes,
};
