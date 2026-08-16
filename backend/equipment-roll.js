/**
 * Equipment rolls — заточка + 3 свойства (+ 1 красное у легендарок).
 * Каждый крафт = уникальный набор характеристик по редкости.
 */

const COMBAT_STAT_KEYS = ['hp', 'atk', 'def', 'spd', 'crit', 'int'];

const COMBAT_STAT_LABELS = {
  hp: 'HP',
  atk: 'ATK',
  def: 'DEF',
  spd: 'SPD',
  crit: 'CRIT',
  int: 'INT',
};

const MAGE_AFFINITY_IDS = new Set([
  'frost_halberd', 'soul_reaper', 'arcane_visage', 'mystic_ring', 'star_ring',
  'ring_of_souls', 'ember_ring', 'crown_shadows', 'crown_eternity',
  'bone_helm', 'iron_helm', 'battle_helm', 'horned_helm', 'mage_circlet',
  'arcane_ring', 'ring_of_power', 'ring_infinity', 'copper_ring', 'silver_ring',
  'signet_ring', 'sage_ring',
]);

const ROLL_VARIANCE = 0.12;

/** Обычные свойства (зелёные). */
const NORMAL_PROPS = [
  { key: 'atk', label: 'Атака', combat: true, percent: false, weight: 22 },
  { key: 'hp', label: 'Здоровье', combat: true, percent: false, weight: 18 },
  { key: 'def', label: 'Защита', combat: true, percent: false, weight: 16 },
  { key: 'spd', label: 'Скорость', combat: true, percent: false, weight: 14 },
  { key: 'int', label: 'Интеллект', combat: true, percent: false, weight: 14 },
  { key: 'crit', label: 'Крит шанс', combat: true, percent: true, weight: 10 },
  { key: 'critDamage', label: 'Урон крита', combat: false, percent: true, weight: 6 },
];

// TODO(мертвый код): спец-свойства отключены — rollEquipmentItem всегда ставит
// specialProp: null, rollSpecialProp/SPECIAL_PROPS нигде не вызываются.
// Оставлено на случай возврата красных свойств легендарок; удалять вместе с
// aggregateRollMeta/SPECIAL_POWER_MULT, если механика не вернётся.
/** Красные свойства — только легендарки. */
const SPECIAL_PROPS = [
  { key: 'critDamage', label: 'Урон крита', percent: true, weight: 25 },
  { key: 'goldFind', label: 'Жадность', percent: true, weight: 25 },
  { key: 'xpBoost', label: 'Бонус опыта', percent: true, weight: 25 },
  { key: 'lifesteal', label: 'Вампиризм', percent: true, weight: 15 },
  { key: 'finalDamage', label: 'Финальный урон', percent: true, weight: 10 },
];

// sellGold ×ECON_SCALE (10) — раньше значения были не масштабированы, и продажа
// легендарки давала жалкие 9000 золота в экономике, где gold-призыв стоит 50000.
const RARITY_CONFIG = {
  common:    { sharpenMax: 3, mult: 1.0,  sellGold: 4000,   grade: 'C' },
  rare:      { sharpenMax: 4, mult: 1.35, sellGold: 12000,  grade: 'B' },
  epic:      { sharpenMax: 5, mult: 1.7,  sellGold: 32000,  grade: 'A' },
  legendary: { sharpenMax: 5, mult: 2.2,  sellGold: 90000,  grade: 'S' },
};

const AFFINITY_LABELS = { warrior: 'Воин', mage: 'Маг', hybrid: 'Универсал' };

// Версия формата ролла: v2 — плоские свойства без заточки (sharpen: null).
// Роллы с актуальной версией НЕ проходят legacy-миграцию (иначе свежий крафт
// получал фантомную Защиту и пересчёт power — см. migrateLegacyRoll).
const ROLL_VERSION = 3; // v3 — свойства в процентах от статов носителя (1.9.1)

function emptyCombatBonus() {
  return { hp: 0, atk: 0, def: 0, spd: 0, crit: 0, int: 0 };
}

function legacyToCombatMid(legacy = {}) {
  const str = Number(legacy.str) || 0;
  const int_ = Number(legacy.int) || 0;
  const sta = Number(legacy.sta) || 0;
  const agi = Number(legacy.agi) || 0;
  const acc = Number(legacy.acc) || 0;
  return {
    hp: Math.round(sta * 35),
    atk: str,
    def: Math.round(sta * 0.35 + acc * 0.25),
    spd: agi,
    crit: Math.max(0, Math.round(acc * 0.2)),
    int: int_,
  };
}

function inferAffinity(recipe, mid) {
  if (MAGE_AFFINITY_IDS.has(recipe.id)) return 'mage';
  if (recipe.affinity === 'mage' || recipe.affinity === 'warrior' || recipe.affinity === 'hybrid') {
    return recipe.affinity;
  }
  const atk = mid.atk || 0;
  const int_ = mid.int || 0;
  if (int_ > 0 && int_ >= atk * 0.55) return 'mage';
  if (atk > 0 && atk >= int_ * 1.2) return 'warrior';
  return atk >= int_ ? 'warrior' : 'mage';
}

function resolveAffinity(recipe) {
  const mid = legacyToCombatMid(recipe.bonus || {});
  return inferAffinity(recipe, mid);
}

function randInt(min, max, rng = Math.random) {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return lo + Math.floor(rng() * (hi - lo + 1));
}

function randFloat(min, max, rng = Math.random) {
  return min + rng() * (max - min);
}

function pickWeighted(pool, rng = Math.random) {
  const total = pool.reduce((s, p) => s + (p.weight || 1), 0);
  let r = rng() * total;
  for (const p of pool) {
    r -= p.weight || 1;
    if (r <= 0) return p;
  }
  return pool[pool.length - 1];
}

function pickUniqueProps(pool, count, rng = Math.random) {
  const available = [...pool];
  const out = [];
  for (let i = 0; i < count && available.length; i++) {
    const pick = pickWeighted(available, rng);
    out.push(pick);
    const idx = available.indexOf(pick);
    if (idx >= 0) available.splice(idx, 1);
  }
  return out;
}

function basePowerForRecipe(recipe) {
  const mid = legacyToCombatMid(recipe.bonus || {});
  return Math.max(20, Math.round(
    (mid.atk + mid.int) * 2
    + mid.hp / 35
    + mid.def + mid.spd
    + (recipe.reqLevel || 1) * 8
  ));
}

function rollPropValue(def, cfg, rng = Math.random) {
  const base = basePowerForRecipe({ bonus: {}, reqLevel: def.baseReq || 10 });
  if (def.percent) {
    const lo = (def.minPct || 4) * cfg.mult;
    const hi = (def.maxPct || 18) * cfg.mult;
    return Math.round(randFloat(lo, hi, rng) * 10) / 10;
  }
  const scale = (def.scale || 1) * cfg.mult;
  const lo = Math.max(1, Math.round(base * scale * 0.35));
  const hi = Math.max(lo, Math.round(base * scale * 0.85));
  return randInt(lo, hi, rng);
}

function formatPropValue(prop) {
  if (prop.isPercent) return `+${prop.value}%`;
  return `+${Math.round(prop.value)}`;
}

function rollSharpen(recipe, affinity, cfg, rng = Math.random) {
  const level = randInt(1, cfg.sharpenMax, rng);
  const primaryKey = affinity === 'mage' ? 'int' : 'atk';
  const primaryLabel = affinity === 'mage' ? 'Интеллект' : 'Атака';
  const base = basePowerForRecipe(recipe);
  const value = Math.max(5, Math.round(base * cfg.mult * (0.45 + level * 0.12)));
  return {
    level,
    statKey: primaryKey,
    label: primaryLabel,
    value,
  };
}

function rollNormalProps(recipe, cfg, affinity, rng = Math.random) {
  const pool = NORMAL_PROPS.filter((p) => {
    if (affinity === 'warrior' && p.key === 'int') return false;
    if (affinity === 'mage' && p.key === 'atk') return false;
    return true;
  }).map((p) => ({
    ...p,
    minPct: p.key === 'crit' ? 2 : 5,
    maxPct: p.key === 'crit' ? 8 : 16,
    scale: p.key === 'hp' ? 1.2 : 1,
    baseReq: recipe.reqLevel,
  }));
  const picks = pickUniqueProps(pool, 3, rng);
  return picks.map((def) => {
    const value = rollPropValue(def, cfg, rng);
    return {
      key: def.key,
      label: def.label,
      value,
      isPercent: !!def.percent,
      tier: 'normal',
      display: formatPropValue({ value, isPercent: def.percent }),
    };
  });
}

function rollSpecialProp(cfg, rng = Math.random) {
  const def = pickWeighted(SPECIAL_PROPS.map((p) => ({
    ...p,
    minPct: 8,
    maxPct: 22,
    scale: 1,
    baseReq: 30,
  })), rng);
  const value = rollPropValue(def, cfg, rng);
  return {
    key: def.key,
    label: def.label,
    value,
    isPercent: true,
    tier: 'special',
    display: formatPropValue({ value, isPercent: true }),
  };
}

function propsToBonus(sharpen, props, specialProp) {
  const bonus = emptyCombatBonus();
  const meta = { critDamage: 0, attackSpeed: 0, finalDamage: 0, damageAbsorb: 0, goldFind: 0, xpBoost: 0, lifesteal: 0 };

  if (sharpen?.statKey && COMBAT_STAT_KEYS.includes(sharpen.statKey)) {
    bonus[sharpen.statKey] += sharpen.value || 0;
  }

  for (const p of [...(props || []), specialProp].filter(Boolean)) {
    if (p.isPercent) {
      if (p.key === 'critDamage') meta.critDamage += (p.value || 0) / 100;
      else if (p.key === 'finalDamage') meta.finalDamage += (p.value || 0) / 100;
      else if (p.key === 'goldFind') meta.goldFind += (p.value || 0) / 100;
      else if (p.key === 'xpBoost') meta.xpBoost += (p.value || 0) / 100;
      else if (p.key === 'lifesteal') meta.lifesteal += (p.value || 0) / 100;
      else if (p.key === 'crit' && COMBAT_STAT_KEYS.includes('crit')) bonus.crit += p.value || 0;
    } else if (COMBAT_STAT_KEYS.includes(p.key)) {
      bonus[p.key] += Math.round(p.value || 0);
    }
  }

  return { bonus: compactCombatBonus(bonus), meta };
}

function calcItemPower(sharpen, props, specialProp) {
  let p = (sharpen?.value || 0) * 3 + (sharpen?.level || 0) * 50;
  for (const prop of [...(props || []), specialProp].filter(Boolean)) {
    if (prop.isPercent) p += (prop.value || 0) * 120;
    else p += (prop.value || 0) * 4;
  }
  return Math.round(p);
}

/** Пул статов для свойств снаряжения (крит не роллится — он процентный сам). */
const FLAT_STAT_POOL = [
  { key: 'atk', label: 'Атака', weight: 22 },
  { key: 'hp', label: 'Здоровье', weight: 20 },
  { key: 'def', label: 'Защита', weight: 18 },
  { key: 'spd', label: 'Скорость', weight: 14 },
  { key: 'int', label: 'Интеллект', weight: 14 },
];
/**
 * Сколько свойств по редкости (чем выше — тем больше).
 *
 * 1.9.71 давал эпику ЧЕТЫРЕ свойства («чтоб было похоже» на легендарку,
 * ради второго замка перековки) — экономическая дыра: четвёртое свойство
 * эпика приближало его к легендарке почти бесплатно. Откат (решение
 * владельца): эпик снова ТРИ свойства. Второй замок на 3-свойственном эпике
 * недоступен по построению перековки (validateReforgeRequest отклоняет
 * «закреплено всё»), UI замков считает от фактического числа свойств.
 * Уже выкованные в 1.9.71 эпики с 4 свойствами НЕ срезаются этой правкой
 * (ensureRarityPropCount только доливает, не урезает) — масштаб считается
 * отдельно. Сила редкостей разная: проценты из диапазона своей редкости
 * (RARITY_PCT_RANGE).
 */
const RARITY_PROP_COUNT = { common: 2, rare: 3, epic: 3, legendary: 4 };

// 1.9.0: статы задаёт ЦВЕТ предмета — красный бьёт, золотой держит, фиолетовый
// колдует. primary — гарантированный «главный» стат (он крупнее остальных),
// weights — вероятность добора остальных свойств.
const COLOR_STAT_PROFILE = {
  red:    { primary: 'atk', weights: { atk: 0, spd: 20, hp: 14, def: 10, int: 3 } },
  gold:   { primary: 'def', weights: { def: 0, hp: 30, spd: 8,  atk: 8,  int: 4 } },
  violet: { primary: 'int', weights: { int: 0, spd: 18, hp: 14, def: 8,  atk: 3 } },
};

/**
 * 1.9.1 (решение владельца): снаряжение даёт ПРОЦЕНТЫ от статов носителя, а не
 * плоские числа.
 *
 * Почему: плоские значения роллились от reqLevel предмета и не зависели от героя.
 * В итоге полный легендарный комплект давал ~22 500 мощи против 700 у самого
 * героя 30 уровня — вклад героя был 3%, вся игра сводилась к шмоту, а монстры
 * (их таблицы писались под «чистого» героя) превращались в мишени.
 *
 * Проценты решают это навсегда: вклад шмота считается ОТ героя, поэтому доля
 * остаётся одинаковой на любом уровне — герой ~65%, комплект ~35%.
 * Диапазон [min, max] и качество ролла (жёлтый/зелёный/красный) работают
 * по-прежнему, только в процентах.
 */
const RARITY_PCT_RANGE = {
  //            главный стат         второстепенные
  common:    { primary: [12, 22], secondary: [6, 11] },
  uncommon:  { primary: [16, 28], secondary: [8, 14] },
  rare:      { primary: [22, 36], secondary: [11, 18] },
  epic:      { primary: [30, 48], secondary: [15, 24] },
  legendary: { primary: [40, 62], secondary: [20, 31] },
  mythic:    { primary: [50, 75], secondary: [25, 37] },
};

/** Границы процента для стата предмета: [min, max]. */
function pctRange(rarity, isPrimary) {
  const def = RARITY_PCT_RANGE[rarity] || RARITY_PCT_RANGE.common;
  const [min, max] = isPrimary ? def.primary : def.secondary;
  return { min, max };
}

/**
 * Качество ролла внутри диапазона: нижняя треть — low (жёлтый), середина — mid
 * (зелёный), верхняя треть — high (красный). Игрок сразу видит, максимальные
 * ли характеристики выпали.
 */
function rollQuality(value, min, max) {
  const lo = Number(min);
  const hi = Number(max);
  const v = Number(value);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || !Number.isFinite(v)) return null;
  if (hi <= lo) return 'high';
  const pos = (v - lo) / (hi - lo);
  if (pos < 1 / 3) return 'low';
  if (pos < 2 / 3) return 'mid';
  return 'high';
}

/** Свойства предмета: проценты к статам носителя. */
function rollPercentProps(recipe, affinity, rng = Math.random) {
  const rarity = recipe.rarity || 'common';
  const profile = COLOR_STAT_PROFILE[recipe.color]
    || COLOR_STAT_PROFILE[affinity === 'mage' ? 'violet' : 'red'];
  const count = RARITY_PROP_COUNT[rarity] || 2;
  const pool = FLAT_STAT_POOL
    .filter((p) => p.key !== profile.primary && (profile.weights[p.key] || 0) > 0)
    .map((p) => ({ ...p, weight: profile.weights[p.key] }));
  const primaryDef = FLAT_STAT_POOL.find((p) => p.key === profile.primary) || FLAT_STAT_POOL[0];
  const chosen = [primaryDef, ...pickUniqueProps(pool, Math.max(0, count - 1), rng)];
  return chosen.map((def, i) => {
    const { min, max } = pctRange(rarity, i === 0);
    const value = randInt(min, max, rng);
    return {
      key: def.key,
      label: def.label,
      value,
      min,
      max,
      quality: rollQuality(value, min, max),
      isPercent: true,
      primary: i === 0,
      tier: 'normal',
      display: `+${value}%`,
    };
  });
}

/**
 * Плоская прибавка предмета КОНКРЕТНОМУ носителю: процент × его собственный стат.
 * wearer — боевые значения героя БЕЗ снаряжения ({ atk, hp, def, spd, int }),
 * иначе получилась бы обратная связь «шмот усиливает шмот».
 */
function gearBonusForWearer(roll, wearer = {}) {
  const out = emptyCombatBonus();
  for (const prop of roll?.props || []) {
    const own = Number(wearer[prop.key]) || 0;
    if (!own) continue;
    // Минимум +1: на низких уровнях статы малы и процент округлялся в ноль —
    // предмет надевался, а в карточке не менялось ничего.
    if (prop.isPercent) out[prop.key] += Math.max(1, Math.round(own * (Number(prop.value) || 0) / 100));
    else out[prop.key] += Math.round(Number(prop.value) || 0);
  }
  return compactCombatBonus(out);
}

/**
 * «Урон по боссу» с одного предмета (1.9.71), в долях: 12% → 0.12.
 *
 * Это НЕ процент от стата носителя — он не проходит через gearBonusForWearer
 * (там прибавка считается к боевым статам, а урона по боссу среди них нет).
 * Множитель применяется в бою, и только когда цель помечена боссом.
 */
function rollBossDamage(roll) {
  return (roll?.props || []).reduce(
    (sum, p) => (p?.key === 'bossDamage' ? sum + (Number(p.value) || 0) / 100 : sum),
    0,
  );
}

/** Суммарный «урон по боссу» надетого набора. */
function aggregateBossDamage(equippedMap = {}) {
  return Object.values(equippedMap || {}).reduce((sum, item) => sum + rollBossDamage(item?.roll), 0);
}

/** Мощь предмета в отрыве от носителя — по сумме процентов (для сортировки/показа). */
function percentItemPower(props) {
  return Math.round((props || []).reduce((s, p) => s + (Number(p.value) || 0) * (p.primary ? 12 : 8), 0));
}

/** Полный ролл предмета при крафте — только фикс. случайные числа. */
function rollEquipmentItem(recipe, rng = Math.random) {
  const rarity = recipe.rarity || 'common';
  const cfg = RARITY_CONFIG[rarity] || RARITY_CONFIG.common;
  const affinity = resolveAffinity(recipe);
  const props = rollPercentProps(recipe, affinity, rng);
  // bonus остаётся пустым: плоская прибавка считается от носителя в момент
  // надевания (gearBonusForWearer) — у разных героев она разная.
  const bonus = {};
  const meta = { critDamage: 0, attackSpeed: 0, finalDamage: 0, damageAbsorb: 0, goldFind: 0, xpBoost: 0, lifesteal: 0 };
  const power = percentItemPower(props);

  return {
    itemUid: `eq_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
    v: ROLL_VERSION,
    sharpen: null,
    props,
    specialProp: null,
    bonus,
    meta,
    power,
    affinity,
    affinityLabel: AFFINITY_LABELS[affinity] || affinity,
    color: recipe.color || null,
    grade: cfg.grade,
    craftedAt: Date.now(),
  };
}

/** Миграция старых flat-bonus роллов. */
function migrateLegacyRoll(roll, recipe) {
  if (roll?.sharpen && roll?.props) return roll;
  const bonus = normalizeItemBonus(roll?.bonus || {});
  const affinity = resolveAffinity(recipe || {});
  const cfg = RARITY_CONFIG[recipe?.rarity || 'common'] || RARITY_CONFIG.common;
  const primaryKey = affinity === 'mage' ? 'int' : 'atk';
  const sharpen = {
    level: 1,
    statKey: primaryKey,
    label: primaryKey === 'int' ? 'Интеллект' : 'Атака',
    value: bonus[primaryKey] || bonus.atk || bonus.int || 10,
  };
  const props = COMBAT_STAT_KEYS
    .filter((k) => k !== primaryKey && bonus[k] > 0)
    .slice(0, 3)
    .map((k) => ({
      key: k,
      label: COMBAT_STAT_LABELS[k],
      value: bonus[k],
      isPercent: k === 'crit',
      tier: 'normal',
      display: formatPropValue({ value: bonus[k], isPercent: k === 'crit' }),
    }));
  while (props.length < 3) {
    props.push({
      key: 'def',
      label: 'Защита',
      value: Math.max(1, Math.round((sharpen.value || 10) * 0.15)),
      isPercent: false,
      tier: 'normal',
      display: `+${Math.max(1, Math.round((sharpen.value || 10) * 0.15))}`,
    });
  }
  const { bonus: b2, meta } = propsToBonus(sharpen, props, null);
  return {
    itemUid: roll?.itemUid || `eq_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
    v: ROLL_VERSION,
    sharpen,
    props: props.slice(0, 3),
    specialProp: null,
    bonus: b2,
    meta,
    power: calcItemPower(sharpen, props, null),
    affinity,
    affinityLabel: AFFINITY_LABELS[affinity],
    grade: cfg.grade,
    migrated: true,
    craftedAt: roll?.craftedAt || Date.now(),
  };
}

/** Детерминированный ГПСЧ из строки — чтобы миграция давала один и тот же результат. */
function seededRng(seed) {
  let h = 1779033703 ^ String(seed).length;
  for (let i = 0; i < String(seed).length; i += 1) {
    h = Math.imul(h ^ String(seed).charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a += 0x6D2B79F5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Миграция 1.9.1: плоские роллы (v≤2) → проценты.
 *
 * Старые значения пересчитать «как есть» нельзя: они роллились от reqLevel
 * предмета и не имели процентного смысла. Поэтому предмет перекатывается в новую
 * систему ДЕТЕРМИНИРОВАННО (сид — itemUid): один и тот же предмет всегда даёт
 * один и тот же результат, повторная загрузка профиля ничего не меняет.
 */
function migrateFlatRollToPercent(roll, recipe) {
  const rng = seededRng(roll?.itemUid || recipe?.id || 'aob');
  const affinity = resolveAffinity(recipe || {});
  const props = rollPercentProps(recipe || {}, affinity, rng);
  return {
    ...roll,
    v: ROLL_VERSION,
    props,
    sharpen: null,
    specialProp: null,
    bonus: {},
    meta: { critDamage: 0, attackSpeed: 0, finalDamage: 0, damageAbsorb: 0, goldFind: 0, xpBoost: 0, lifesteal: 0 },
    power: percentItemPower(props),
    migratedFrom: roll?.v || 1,
  };
}

/**
 * Догоняет число свойств до нормы своей редкости (1.9.71).
 *
 * У эпика стало четыре свойства вместо трёх, и предметы, скованные раньше,
 * обязаны получить недостающий слот — иначе игрок с «старым» эпиком навсегда
 * слабее того, кто скуёт такой же сегодня.
 *
 * Ролл ДЕТЕРМИНИРОВАННЫЙ (сид — itemUid): нормализация проходит при каждой
 * загрузке профиля, и случайный бросок здесь означал бы бесплатный перекат
 * четвёртой характеристики по кнопке «обновить».
 */
function ensureRarityPropCount(roll, recipe) {
  const rarity = recipe?.rarity || 'common';
  const want = RARITY_PROP_COUNT[rarity] || 2;
  const props = Array.isArray(roll?.props) ? roll.props : [];
  if (!roll || props.length >= want) return roll;

  const affinity = resolveAffinity(recipe || {});
  const profile = COLOR_STAT_PROFILE[recipe?.color]
    || COLOR_STAT_PROFILE[affinity === 'mage' ? 'violet' : 'red'];
  const rng = seededRng(`${roll.itemUid || recipe?.id || 'aob'}:propcount:${want}`);
  const taken = new Set(props.map((p) => p.key));
  const next = [...props];

  while (next.length < want) {
    const pool = FLAT_STAT_POOL
      .filter((p) => !taken.has(p.key) && (profile.weights[p.key] || 0) > 0)
      .map((p) => ({ ...p, weight: profile.weights[p.key] }));
    if (!pool.length) break;
    const def = pickWeighted(pool, rng);
    taken.add(def.key);
    const { min, max } = pctRange(rarity, false);
    const value = randInt(min, max, rng);
    next.push({
      key: def.key,
      label: def.label,
      value,
      min,
      max,
      quality: rollQuality(value, min, max),
      isPercent: true,
      primary: false,
      tier: 'normal',
      display: `+${value}%`,
    });
  }

  if (next.length === props.length) return roll;
  return { ...roll, props: next, power: percentItemPower(next) };
}

function normalizeRoll(roll, recipe) {
  if (!roll) return null;
  // Актуальная версия — возвращаем как есть: свежий крафт не должен
  // мигрироваться. Число свойств всё равно проверяем: норма редкости менялась
  // уже после того, как роллы получили версию v3.
  if (roll.v === ROLL_VERSION) return ensureRarityPropCount(roll, recipe);
  // Всё, что старше v3, переезжает на проценты (плоские значения больше не
  // применяются нигде — combat/мощь ждут процентных props).
  if (!roll.v || roll.v < ROLL_VERSION) return migrateFlatRollToPercent(roll, recipe);
  // Роллы окна 1.4.2–1.4.9: itemUid и flat-пропсы уже есть, v ещё не проставлен,
  // заточки нет (sharpen: null). Это актуальный формат — проставляем версию без
  // миграции, иначе migrateLegacyRoll добавляет фантомную Защиту. Легаси-роллы
  // до flat-формата всегда имели truthy sharpen, поэтому пересечения нет.
  if (roll.itemUid && Array.isArray(roll.props) && roll.sharpen == null) {
    roll.v = ROLL_VERSION;
    return ensureRarityPropCount(roll, recipe);
  }
  if (roll.sharpen && roll.props) return roll;
  return migrateLegacyRoll(roll, recipe);
}

function compactCombatBonus(bonus) {
  const full = normalizeItemBonus(bonus);
  const out = {};
  for (const key of COMBAT_STAT_KEYS) {
    if (full[key] > 0) out[key] = full[key];
  }
  return out;
}

function normalizeItemBonus(bonus) {
  if (!bonus) return emptyCombatBonus();
  if (bonus.str != null || bonus.sta != null) return legacyToCombatMid(bonus);
  const out = emptyCombatBonus();
  for (const key of COMBAT_STAT_KEYS) {
    out[key] = Math.max(0, Math.round(Number(bonus[key]) || 0));
  }
  return out;
}

function calcCombatEquipBonus(equippedMap = {}) {
  const total = emptyCombatBonus();
  Object.values(equippedMap || {}).forEach((item) => {
    const b = normalizeItemBonus(item?.bonus);
    for (const key of COMBAT_STAT_KEYS) total[key] += b[key] || 0;
  });
  return total;
}

// TODO(мертвый код): meta у роллов всегда нулевая (specialProp: null, процентных
// свойств нет) — агрегат фактически возвращает нули. См. TODO у SPECIAL_PROPS.
function aggregateRollMeta(equippedMap = {}) {
  const out = { critDamage: 0, attackSpeed: 0, finalDamage: 0, damageAbsorb: 0, goldFind: 0, xpBoost: 0, lifesteal: 0 };
  Object.values(equippedMap || {}).forEach((item) => {
    const m = item?.meta || {};
    for (const k of Object.keys(out)) out[k] += m[k] || 0;
    if (item?.special?.type && out[item.special.type] !== undefined) {
      out[item.special.type] += item.special.value || 0;
    }
  });
  return out;
}

/**
 * Бонус предмета → прибавка к статам бойца, ОДИН В ОДИН (2.0.11).
 *
 * Требование владельца: «+40% INT и +20% ATK должны давать ровно 40% от
 * интеллекта и 20% от атаки — без формул». Здесь была развесовка: защита
 * растекалась в стойкость и точность, здоровье добавляло ещё и стойкость, крит
 * шёл в точность с коэффициентом 2.5. Вместе с витринной ATK в базе процентов
 * это давало вещи, где одна строка весила вдвое больше другой при том же
 * проценте.
 *
 * Теперь каждое свойство ложится на свой стат: атака → сила, интеллект →
 * интеллект, защита → стойкость, скорость → ловкость, здоровье → HP, крит →
 * шанс крита (и точность, из которой шанс и растёт).
 */
function combatBonusToFighterMods(combatBonus = {}) {
  const b = normalizeItemBonus(combatBonus);
  return {
    stats: {
      str: b.atk,
      int: b.int,
      sta: b.def,
      agi: b.spd,
      acc: b.crit,
    },
    flatHp: b.hp,
    critChanceBonus: b.crit * 0.01,
  };
}

function formatCombatBonus(bonus) {
  const b = normalizeItemBonus(bonus);
  // Экипировка персональная с 1.7.0 (hero.gear) — бонус получает только
  // носящий герой, суффикс «всему отряду» из эпохи комплекта лорда убран.
  return COMBAT_STAT_KEYS
    .filter((k) => b[k] > 0)
    .map((k) => `+${b[k]}${k === 'crit' ? '%' : ''} ${COMBAT_STAT_LABELS[k]}`)
    .join(' · ');
}

function formatBonusRange() {
  return '';
}

/**
 * Что МОЖЕТ выпасть у предмета — для показа до крафта.
 * Возвращает { count, percent: true, list: [{ key, label, min, max, primary }] }:
 * главный стат гарантирован (у него и проценты выше), остальные выбираются
 * случайно. Диапазоны — те же, что и у самого ролла (pctRange).
 */
function rollPreviewRanges(recipe) {
  const rarity = recipe?.rarity || 'common';
  const affinity = resolveAffinity(recipe || {});
  const profile = COLOR_STAT_PROFILE[recipe?.color]
    || COLOR_STAT_PROFILE[affinity === 'mage' ? 'violet' : 'red'];
  const count = RARITY_PROP_COUNT[rarity] || 2;
  const entry = (def, primary) => ({
    key: def.key,
    label: def.label,
    primary,
    ...pctRange(rarity, primary),
  });
  const primaryDef = FLAT_STAT_POOL.find((p) => p.key === profile.primary) || FLAT_STAT_POOL[0];
  const others = FLAT_STAT_POOL
    .filter((p) => p.key !== primaryDef.key && (profile.weights[p.key] || 0) > 0)
    .map((p) => entry(p, false));
  return { count, percent: true, list: [entry(primaryDef, true), ...others] };
}

function enrichRecipeCombat(recipe) {
  const affinity = resolveAffinity(recipe);
  const cfg = RARITY_CONFIG[recipe.rarity || 'common'] || RARITY_CONFIG.common;
  return {
    ...recipe,
    affinity,
    affinityLabel: AFFINITY_LABELS[affinity] || affinity,
    grade: cfg.grade,
    // Что может выпасть — показываем игроку до крафта (карточка предмета).
    // bonus: {} — ролл считается от ЭТОГО же объекта (см. ниже), иначе превью
    // покажет одни числа, а крафт выдаст другие.
    rollRanges: rollPreviewRanges({ ...recipe, bonus: {} }),
    // Каталог без статов — только превью для крафта.
    bonus: {},
    bonusRange: null,
    bonusMid: {},
    bonusText: '',
  };
}

function sellGoldForRecipe(recipe) {
  const cfg = RARITY_CONFIG[recipe?.rarity || 'common'] || RARITY_CONFIG.common;
  return cfg.sellGold;
}

// Legacy aliases
function rollEquipmentBonus(recipe, rng) {
  return rollEquipmentItem(recipe, rng).bonus;
}

function midpointBonus(recipe) {
  return rollEquipmentItem(recipe, () => 0.5).bonus;
}

module.exports = {
  COMBAT_STAT_KEYS,
  COMBAT_STAT_LABELS,
  AFFINITY_LABELS,
  RARITY_CONFIG,
  ROLL_VERSION,
  emptyCombatBonus,
  compactCombatBonus,
  legacyToCombatMid,
  rollEquipmentItem,
  rollEquipmentBonus,
  midpointBonus,
  migrateLegacyRoll,
  normalizeRoll,
  normalizeItemBonus,
  calcCombatEquipBonus,
  aggregateRollMeta,
  combatBonusToFighterMods,
  formatCombatBonus,
  formatBonusRange,
  enrichRecipeCombat,
  resolveAffinity,
  sellGoldForRecipe,
  calcItemPower,
  rollQuality,
  gearBonusForWearer,
  migrateFlatRollToPercent,
  percentItemPower,
  pctRange,
  RARITY_PCT_RANGE,
  RARITY_PROP_COUNT,
  rollPreviewRanges,
  ensureRarityPropCount,
  COLOR_STAT_PROFILE,
  FLAT_STAT_POOL,
  pickWeighted,
  randInt,
  rollBossDamage,
  aggregateBossDamage,
};
