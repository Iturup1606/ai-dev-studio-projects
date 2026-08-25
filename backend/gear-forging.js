/**
 * Заточка снаряжения (2.0.16, переработка по ТЗ владельца).
 *
 * КАК РАБОТАЕТ. У предмета есть уровень заточки +1…+10. Каждая попытка может
 * провалиться, и провал ОТКАТЫВАЕТ предмет на нулевой уровень — заточка идёт
 * заново. Это осознанный риск: чем выше забрался, тем больнее падать, и тем
 * ценнее высокий уровень у других игроков.
 *
 * Шансы заданы владельцем: первый уровень — 92% для предметов до эпика и 88%
 * для легендарных и мифических (редкая вещь сопротивляется сильнее), дальше
 * 85%, 70%, 60%, 50% и ниже до 20% на последнем шаге.
 *
 * ЧТО ДАЁТ. Заточка поднимает ДВА показателя, и какие именно — зависит от типа
 * вещи: оружие точат на урон, броню на живучесть. Проценты считаются от
 * НАЧАЛЬНЫХ характеристик героя (как и все прочие проценты в игре), поэтому
 * заточка не множит сама себя вместе со снаряжением и прокачкой.
 *
 * ЧТО БЫЛО. Прежняя ковка давала +4% ко ВСЕМ полям бонуса разом, провал не
 * откатывал уровень, а первые три уровня были гарантированы. Риска не было
 * вовсе, и заточка читалась как «плати и жди», а не как ставка.
 */

const MAX_FORGE_LEVEL = 10;

/** Прибавка за уровень заточки, доля от начальной характеристики героя. */
const FORGE_STAT_BONUS_PER_LEVEL = 0.04;

/**
 * Шанс успеха по уровню (переход С уровня level НА level+1). Значения первого
 * шага заданы владельцем: до эпика 92%, у легендарных и мифических 88%.
 */
const SUCCESS_CHANCE = [
  0.92, // 0 → +1
  0.85, // +1 → +2
  0.70, // +2 → +3
  0.60, // +3 → +4
  0.50, // +4 → +5
  0.42,
  0.35,
  0.30,
  0.25,
  0.20, // +9 → +10
];

/** Шанс первого шага для редких вещей — они сопротивляются сильнее. */
const RARE_FIRST_STEP_CHANCE = 0.88;
const RARE_TIERS = new Set(['legendary', 'mythic']);

/**
 * КАМНИ ЗАТОЧКИ (2.0.16).
 *
 * В попытку можно вложить ровно один камень, и он тратится в любом случае —
 * и при успехе, и при провале. Два камня несовместимы намеренно: иначе
 * страховка и надбавка к шансу вместе убрали бы риск с верхних уровней.
 *
 *  • «Багровый жребий» — +10 процентных пунктов к шансу, но не выше 95%:
 *    гарантии в заточке не бывает. Уровень при провале всё равно сгорает.
 *  • «Печать зарока» — уровень при провале остаётся. Плата суровая: шанс
 *    успеха делится на десять. Нужна там, где откат в ноль дороже, чем
 *    десяток неудачных попыток.
 */
const FORGE_STONES = {
  crimson_lot: { id: 'crimson_lot', chanceBonus: 0.10, chanceMult: 1, keepsLevel: false },
  oath_seal: { id: 'oath_seal', chanceBonus: 0, chanceMult: 0.1, keepsLevel: true },
};
/** Потолок шанса с камнем удачи — гарантированной заточки не существует. */
const STONE_CHANCE_CAP = 0.95;

function forgeStone(stoneId) {
  return FORGE_STONES[String(stoneId || '')] || null;
}

/** Шанс попытки с учётом камня, 0…1. */
function forgeChanceWithStone(currentLevel, rarity = 'rare', stoneId = null) {
  const base = forgeSuccessChance(currentLevel, rarity);
  const stone = forgeStone(stoneId);
  if (!stone) return base;
  return Math.min(STONE_CHANCE_CAP, (base + stone.chanceBonus) * stone.chanceMult);
}

/** Шанс успеха следующей заточки, 0…1. */
function forgeSuccessChance(currentLevel, rarity = 'rare') {
  const idx = Math.max(0, Math.min(SUCCESS_CHANCE.length - 1, Math.floor(currentLevel)));
  if (idx === 0 && RARE_TIERS.has(String(rarity || '').toLowerCase())) return RARE_FIRST_STEP_CHANCE;
  return SUCCESS_CHANCE[idx];
}

/**
 * Какие ДВА показателя поднимает заточка — по типу вещи (ТЗ владельца:
 * «оружие это атака и инт, броня хп и защита, кольцо защита и хп»).
 * Остальные слоты достроены по смыслу: шлем бережёт голову, сапоги — тело.
 */
/**
 * 2.0.19: здоровье убрано из заточки и заменено защитой. Причина та же, что и в
 * самом снаряжении: очки HP множились на 35, и «+2975 HP» на броне невозможно
 * было сравнить с «+425 к атаке» на оружии. Защита в бою и так превращается в
 * живучесть (sta), поэтому смысл слота сохранился, а числа встали в один ряд.
 */
const FORGE_STATS_BY_SLOT = {
  weapon: ['atk', 'int'],
  armor: ['hp', 'def'],
  helm: ['def', 'int'],
  boots: ['hp', 'def'],
  ring: ['def', 'hp'],
};
/**
 * Магическая вещь точится наоборот (2.0.17, ТЗ владельца: «а если магическое
 * оружие, то 425 интеллекта и 214 атаки»). Меняем местами атаку и интеллект —
 * посох не должен качать силу удара сильнее, чем колдовство.
 */
const MAGE_SWAP = { atk: 'int', int: 'atk' };
const FORGE_STATS_DEFAULT = ['atk', 'hp'];

function forgeStatsForSlot(slot, affinity = null) {
  const stats = FORGE_STATS_BY_SLOT[String(slot || '').toLowerCase()] || FORGE_STATS_DEFAULT;
  if (String(affinity || '').toLowerCase() !== 'mage') return stats;
  return stats.map((s) => MAGE_SWAP[s] || s);
}

/**
 * ОЧКИ ЗАТОЧКИ ЗА УРОВЕНЬ (2.0.17, решение владельца: «к защите 100, к
 * интеллекту 50 — а не одинаково, и значения зависят от редкости вещи»).
 *
 * Заточка даёт плоские значения, как и само снаряжение. Главный показатель
 * слота весит вдвое больше второго: оружие затачивают ради урона, броню ради
 * живучести — вклад должен это показывать, а не размазываться поровну.
 */
const FORGE_POINTS_BY_RARITY = {
  common: 19,
  uncommon: 28,
  rare: 41,
  epic: 60,
  legendary: 85,
  mythic: 110,
};
/** Доля второго показателя от главного. */
const FORGE_SECOND_SHARE = 0.5;
/** Здоровье измеряется тысячами — очки переводятся в него отдельно. */
// 2.0.19: здоровье в ОБЩЕЙ шкале — множителя больше нет (см. equipment-roll).
const FORGE_HP_SCALE = 1;

function forgePointsPerLevel(rarity) {
  return FORGE_POINTS_BY_RARITY[String(rarity || '').toLowerCase()] || FORGE_POINTS_BY_RARITY.common;
}

/** Устаревший множитель — оставлен для старых вызовов и витрин. */
function forgeStatMultiplier(forgeLevel) {
  const lvl = Math.max(0, Math.min(MAX_FORGE_LEVEL, Math.floor(forgeLevel || 0)));
  return 1 + lvl * FORGE_STAT_BONUS_PER_LEVEL;
}

/**
 * Прибавка заточки к бойцу, посчитанная от НАЧАЛЬНЫХ характеристик героя.
 *
 * @param {object} baseStats начальные статы носителя { str, int, sta, agi, acc }
 * @param {string} slot      слот вещи — от него зависит, что растёт
 * @param {number} forgeLevel уровень заточки
 * @returns {{ str, int, sta, agi, hp }} плоские прибавки
 */
function forgeBonusFromBase(baseStats = {}, slot = null, forgeLevel = 0, rarity = 'common', affinity = null) {
  const lvl = Math.max(0, Math.min(MAX_FORGE_LEVEL, Math.floor(forgeLevel || 0)));
  const out = { str: 0, int: 0, sta: 0, agi: 0, hp: 0 };
  if (!lvl) return out;
  const perLevel = forgePointsPerLevel(rarity);
  forgeStatsForSlot(slot, affinity).forEach((stat, i) => {
    // Первый показатель слота — главный, второй весит вдвое меньше.
    const points = Math.round(perLevel * lvl * (i === 0 ? 1 : FORGE_SECOND_SHARE));
    if (stat === 'atk') out.str += points;
    else if (stat === 'int') out.int += points;
    else if (stat === 'def') out.sta += points;
    else if (stat === 'spd') out.agi += points;
    else if (stat === 'hp') out.hp += points * FORGE_HP_SCALE;
  });
  return out;
}

/**
 * Закалочный материал — редкий дроп. Своя валюта ковки: её нельзя купить
 * ресурсами, только выбить, поэтому лестница остаётся длинной даже у платящих.
 */
const TEMPER_MATERIAL = 'temper_core';

/** Сколько закалочных ядер нужно на переход с уровня level. */
function temperCoresFor(level) {
  // 2.0.16: попытка стоит от ТРЁХ ядер (как в референсе владельца) и дорожает
  // с уровнем. Прежняя единица делала нижние уровни почти бесплатными, а
  // теперь провал сбрасывает прогресс — цена должна чувствоваться сразу.
  return Math.max(3, 3 + Math.floor(level / 2)); // +0..+1: 3 шт, +2..+3: 4 шт, … +9: 7 шт
}

/**
 * Ресурсы за попытку. Растут вдвое медленнее, чем требования к материалу:
 * основной барьер — именно материал, а не мягкая валюта.
 */
const FORGE_RESOURCE_BASE = 250000;
const FORGE_RESOURCE_GROWTH = 1.45;

function forgeCost(currentLevel, rarity = 'rare') {
  const lvl = Math.max(0, Math.floor(currentLevel));
  // 2.0.17 (решение владельца): заточка стоит ТОЛЬКО закалочные ядра. Железо,
  // камень и алмазы убраны — ресурсы и так уходят на стройку, а барьером
  // должен быть редкий материал, иначе заточка превращается в проверку
  // ресурсного дохода, а не в риск.
  const rarityMult = { common: 1, uncommon: 1, rare: 1, epic: 1.5, legendary: 2, mythic: 2.5 }[rarity] || 1;
  const cores = Math.max(1, Math.round(temperCoresFor(lvl) * rarityMult));
  return { materials: { [TEMPER_MATERIAL]: cores } };
}

/**
 * Итог попытки ковки. rng передаётся снаружи — так тест воспроизводим, а
 * сервер подставляет Math.random.
 */
function attemptForge(currentLevel, rng = Math.random, rarity = 'rare', stoneId = null) {
  const lvl = Math.max(0, Math.floor(currentLevel));
  if (lvl >= MAX_FORGE_LEVEL) return { ok: false, code: 'FORGE_MAXED' };
  const stone = forgeStone(stoneId);
  const chance = forgeChanceWithStone(lvl, rarity, stoneId);
  const success = rng() < chance;
  return {
    ok: true,
    success,
    chance,
    // Провал сбрасывает заточку в ноль (ТЗ владельца): начинать приходится
    // заново, поэтому высокий уровень — настоящее достижение, а не вопрос
    // времени. Прежняя ковка просто съедала попытку.
    // Провал сбрасывает заточку в ноль — кроме случая, когда вложена «Печать
    // зарока»: она держит достигнутый уровень, за это и платят шансом.
    newLevel: success ? lvl + 1 : (stone?.keepsLevel ? lvl : 0),
    lostLevels: success || stone?.keepsLevel ? 0 : lvl,
    stone: stone?.id || null,
    stoneSpent: !!stone,
    guaranteed: false,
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
  SUCCESS_CHANCE,
  RARE_FIRST_STEP_CHANCE,
  FORGE_STONES,
  // Плоский список камней заточки — чтобы economy.js мог исключить их из
  // рецептов снаряжения, не зная внутренностей FORGE_STONES.
  FORGE_STONE_IDS: Object.keys(FORGE_STONES),
  STONE_CHANCE_CAP,
  forgeStone,
  forgeChanceWithStone,
  FORGE_STATS_BY_SLOT,
  forgeStatsForSlot,
  forgeBonusFromBase,
  FORGE_POINTS_BY_RARITY,
  FORGE_SECOND_SHARE,
  forgePointsPerLevel,
  TEMPER_MATERIAL,
  forgeSuccessChance,
  forgeStatMultiplier,
  temperCoresFor,
  forgeCost,
  attemptForge,
};
