/**
 * Hero stat upgrades — costs, bonuses, migration.
 * Stat levels are stored on hero.statLevels (not hero.stats combat values).
 */

const STAT_KEYS = [
  'attack',
  'health',
  'defense',
  'intellect',
  'attackSpeed',
  'critChance',
  'critDamage',
];

// 1.9.16 (жалоба владельца: «много улучшений в экспертизе, убери одинаковые и
// сделай их в одну»). Экспертиза героя (str/int/sta/agi/acc, 0/10) и прокачка
// характеристик (1/50) качали ОДНО И ТО ЖЕ: Атака ↔ str, Здоровье ↔ sta,
// Скорость атаки ↔ agi, Крит ↔ acc. Осталась одна лестница — эта; экспертиза
// переносится в неё миграцией (mergeHeroExpertise ниже), очки не сгорают.
//
// Чтобы при слиянии игрок не потерял сырые статы, строка списка теперь даёт и
// процентный эффект, и прибавку к базовому стату:
/**
 * Вес основного стата в показателе «Атака»: ATK = основной×1.8 + второй×1.1
 * (mapHeroForPublic и combat-engine считают именно так). Нужен здесь, чтобы
 * шаг строки в уроне пересчитать в прибавку к сырому стату.
 */
const ATK_PER_PRIMARY = 1.8;

/**
 * Строки, у которых 1-й уровень — это БАЗА, а не первая прибавка.
 *
 * Здоровье и проценты исторически считались от самого уровня (level×step), и
 * трогать их нельзя — это живой баланс. А вот атака и интеллект после 2.0.27
 * дают в бой ощутимую прибавку, и начислять её «просто за то, что строка
 * существует» нельзя: невложенный герой получал бы +28 силы даром, а рост от
 * УРОВНЯ ГЕРОЯ размывался бы этой константой (это и ловит
 * hero-power-level-scaling: множитель ×2.14 на 20-м уровне).
 *
 * Считаем от (уровень − 1) в ОБЕИХ таблицах разом — витрина и бой остаются
 * согласованы, а на 50-м уровне выходит 49×50 = 2450 ≈ «2500 на максимуме».
 */
const ZERO_AT_FIRST_LEVEL = new Set(['attack', 'intellect', 'resourceBoost']);

/**
 * ЧТО СТРОКА РЕАЛЬНО ДАЁТ В БОЮ (2.0.27).
 *
 * Строки «Атака» и «Интеллект» обещали на экране +50 урона за уровень
 * (STAT_STEP ниже, подпись дословно «+400 урона»), а в бой отдавали +1 силы —
 * то есть около +1.8 ATK. Разница в 27 раз: игрок платил алмазы и не видел
 * ничего. Жалоба игрока PIGOTOX: «поднимаю очки, а урон и защита не меняются».
 *
 * Почему так вышло: в 2.0.21 по просьбе владельца («атака и интеллект очень
 * мало добавляют, подними как здоровье — оба должны давать 2500 на максимуме»)
 * шаг подняли 5→50 и 1→50, но ТОЛЬКО в витринной таблице. Боевого пути у этих
 * двух строк нет вовсе: у здоровья он есть (healthBonusFromLevels), у защиты,
 * скорости и крита — тоже (battleExtrasFromStatLevels), а у атаки с
 * интеллектом не было ничего.
 *
 * Чиним не третьей формулой, а тем же каналом: прибавка к СЫРОМУ стату
 * пересчитана из витринного шага. Тогда её видят все разом — карточка, боевой
 * движок и расчёт силы, — и разъехаться им больше негде. Паритет стережёт
 * тест hero-stats-parity.
 *
 * 50 / 1.8 ≈ 28 силы за уровень → на 50-м уровне +1400 силы ≈ +2520 ATK,
 * ровно «2500 на максимуме», как и просил владелец.
 */
const STAT_RAW_GAIN = {
  attack: { str: Math.round(50 / ATK_PER_PRIMARY) },
  health: { sta: 1 },        // своё обещание здоровье отдаёт healthBonusFromLevels
  intellect: { int: Math.round(50 / ATK_PER_PRIMARY) },
  attackSpeed: { agi: 1 },   // процент отдаёт battleExtrasFromStatLevels
  critChance: { acc: 1 },    // процент отдаёт battleExtrasFromStatLevels
};

// Экспертиза давала +2 к сырому стату за очко, строка списка даёт +1 за уровень,
// поэтому одно очко = два уровня: сила героя при переносе не меняется.
const EXPERTISE_TO_STAT = {
  str: 'attack',
  sta: 'health',
  int: 'intellect',
  agi: 'attackSpeed',
  acc: 'critChance',
};
const EXPERTISE_LEVELS_PER_POINT = 2;

const MAX_STAT_LEVEL = 50;
const COST_GROWTH = 1.35;
// Премиальная валюта росла тем же 1.35, что и золото: прокачать ОДНУ
// характеристику до 50 стоило 69,5 млн алмазов при доходе F2P ~36 500 в год —
// то есть уровни выше ~15 были недостижимы в принципе. Мягкие ресурсы растут
// по-прежнему круто (это и есть долгая цель), алмазы — заметно спокойнее.
const PREMIUM_COST_GROWTH = 1.12;
const PREMIUM_RESOURCES = new Set(['crystals']);

const HERO_STAT_DEFS = {
  // Базы золота/материалов ×ECON_SCALE(10), чтобы соответствовать масштабу экономики
  // (прокачка героя 25k золота, призыв 50k). Кристаллы — премиум, не масштабируем.
  attack: {
    id: 'attack',
    name: 'Атака',
    icon: '⚔️',
    description: 'Увеличивает урон героя в бою.',
    crystals: 50,
    premium: true,
  },
  health: {
    id: 'health',
    name: 'Здоровье',
    icon: '❤️',
    description: 'Увеличивает запас HP героя.',
    crystals: 50,
    premium: true,
  },
  defense: {
    id: 'defense',
    name: 'Защита',
    icon: '🛡️',
    description: 'Снижает входящий урон.',
    crystals: 50,
    premium: true,
  },
  intellect: {
    id: 'intellect',
    name: 'Интеллект',
    icon: '🔮',
    description: 'Сила магических навыков и урон от интеллекта.',
    crystals: 50,
    premium: true,
  },
  attackSpeed: {
    id: 'attackSpeed',
    name: 'Скорость атаки',
    icon: '⚡',
    description: 'Повышает шанс дополнительного удара и скорость хода.',
    crystals: 50,
    premium: true,
  },
  critChance: {
    id: 'critChance',
    name: 'Крит шанс',
    icon: '🎯',
    description: 'Повышает шанс критического удара и точность.',
    crystals: 100,
    premium: true,
  },
  critDamage: {
    id: 'critDamage',
    name: 'Крит урон',
    icon: '💥',
    description: 'Усиливает критические удары.',
    crystals: 50,
    premium: true,
  },
};

function defaultStatLevels() {
  const out = {};
  for (const k of STAT_KEYS) out[k] = 1;
  return out;
}

function ensureHeroStatLevels(hero) {
  if (!hero.statLevels || typeof hero.statLevels !== 'object') {
    hero.statLevels = defaultStatLevels();
    return hero.statLevels;
  }
  for (const k of STAT_KEYS) {
    if (hero.statLevels[k] == null || hero.statLevels[k] < 1) hero.statLevels[k] = 1;
    hero.statLevels[k] = Math.min(MAX_STAT_LEVEL, Math.floor(hero.statLevels[k]));
  }
  return hero.statLevels;
}

// 1.9.16 (решение владельца): характеристики качаются ТОЛЬКО за алмазы, первая
// покупка — 50 алмазов, крит-шанс — 100. Мягкие ресурсы (золото/железо/дерево)
// из цены убраны: раньше строка стоила золото + ресурс + иногда алмазы, и цену
// невозможно было сравнить между собой.
function upgradeCostFor(statKey, currentLevel) {
  const def = HERO_STAT_DEFS[statKey];
  if (!def) return null;
  const exp = Math.max(0, currentLevel - 1);
  return { crystals: Math.round(def.crystals * Math.pow(PREMIUM_COST_GROWTH, exp)) };
}

// 1.9.16 (решение владельца: «в характеристиках скорость атаки, крит-урон и
// крит-шанс — слишком большие проценты, уменьши»). Прежние шаги упирались в
// боевые потолки задолго до 50 уровня, и всё сверх них просто пропадало:
//   • скорость атаки 3%/ур. → +150%: шанс доп. удара переваливал за 100% уже на
//     34 уровне, дальше строка не делала ничего;
//   • крит-урон 5%/ур. → +250%: множитель крита ограничен ×3.5 (1.8 + 1.7), то
//     есть всё выше +170% сгорало;
//   • крит-шанс 1%/ур. → +50% при потолке шанса 55% — одна строка съедала весь
//     потолок, точность и экипировка теряли смысл.
// Новые шаги укладываются в потолки целиком и оставляют место снаряжению.
const STAT_STEP = {
  // 2.0.21 (замечание владельца: «атака и интеллект очень мало добавляют,
  // подними как здоровье — оба должны давать 2500 на максимуме»).
  //
  // Шаги были несопоставимы: здоровье 50/уровень давало +2500 за все пятьдесят
  // уровней, атака 5/уровень — всего +250, а интеллект по единице — жалкие +50.
  // На фоне тысячных значений героя обе строки не двигали ничего: игрок платил
  // алмазы и не видел разницы. Теперь у всех трёх один шаг и один потолок.
  attack: 50,         // 5 → 50: +2500 за 50 уровней, как у здоровья
  health: 50,         // не менялось
  // Защита в бою ограничена 35% (battleExtrasFromStatLevels), а шаг 2%/ур. давал
  // «+100% защиты» на карточке — две трети из них не работали. 0.7 × 50 = ровно
  // потолок: подпись больше не обещает того, чего нет.
  defense: 0.7,
  intellect: 50,      // 1 → 50: было +50 за всю прокачку, теперь +2500
  attackSpeed: 0.5,   // было 3 → на 50 уровне +25% вместо +150%
  critChance: 0.3,    // было 1 → на 50 уровне +15% вместо +50%
  critDamage: 1,      // было 5 → на 50 уровне +50% вместо +250%
  // resourceBoost убран из прокачки в 1.9.16, но у старых профилей уровни есть —
  // шаг сохраняем, иначе их пассивный доход обнулился бы.
  resourceBoost: 2,
};

function getStatBonusValue(statKey, level) {
  const lv = Math.max(1, level || 1);
  const step = STAT_STEP[statKey];
  if (step == null) return 0;
  const levels = ZERO_AT_FIRST_LEVEL.has(statKey) ? Math.max(0, lv - 1) : lv;
  // Округление до десятых: шаги 0.5 и 0.3 дают дробь, и без него на карточке
  // вылезало «+0.30000000000000004%».
  return Math.round(levels * step * 10) / 10;
}

function getStatBonusLabel(statKey, level) {
  const v = getStatBonusValue(statKey, level);
  switch (statKey) {
    case 'attack': return `+${v} урона`;
    case 'health': return `+${v} HP`;
    case 'defense': return `+${v}% защиты`;
    case 'attackSpeed': return `+${v}% скорости`;
    case 'critChance': return `+${v}% крита`;
    case 'critDamage': return `+${v}% крит-урона`;
    case 'intellect': return `+${v} интеллекта`;
    case 'resourceBoost': return `+${v}% добычи`;
    default: return `+${v}`;
  }
}

/**
 * Прибавки к сырым статам от уровней списка. После слияния с экспертизой (1.9.16)
 * строка даёт не только процентный эффект, но и стат: иначе перенесённые очки
 * экспертизы (agi/acc/int) просто исчезли бы из боя.
 */
function applyStatLevelsToStats(baseStats, statLevels) {
  const lv = statLevels || defaultStatLevels();
  const out = { ...baseStats };
  for (const [statKey, gains] of Object.entries(STAT_RAW_GAIN)) {
    const raw = Math.max(1, lv[statKey] || 1);
    // Атака и интеллект начинают давать со ВТОРОГО уровня (см. ZERO_AT_FIRST_LEVEL):
    // первый — база. Здоровье и проценты как считались от уровня, так и считаются.
    const level = ZERO_AT_FIRST_LEVEL.has(statKey) ? raw - 1 : raw;
    for (const [rawKey, perLevel] of Object.entries(gains)) {
      out[rawKey] = (out[rawKey] || 0) + level * perLevel;
    }
  }
  return out;
}

/**
 * Перенос очков экспертизы героя в общий список (1.9.16).
 *
 * Одно очко = два уровня соответствующей строки: экспертиза давала +2 к сырому
 * стату, уровень даёт +1 — сила героя после переноса та же. Очки обнуляются,
 * чтобы бонус не посчитался дважды (его же продолжает считать heroPowerParts).
 * Идемпотентна: повторный вызов ничего не делает, очков уже нет.
 *
 * @returns {boolean} были ли перенесены очки
 */
function mergeHeroExpertise(hero) {
  const exp = hero?.expertise;
  if (!exp || typeof exp !== 'object') return false;
  const spent = Object.values(exp).reduce((s, v) => s + (Number(v) || 0), 0);
  if (spent <= 0) return false;

  const lv = ensureHeroStatLevels(hero);
  for (const [expKey, statKey] of Object.entries(EXPERTISE_TO_STAT)) {
    const points = Math.max(0, Math.floor(Number(exp[expKey]) || 0));
    if (!points) continue;
    lv[statKey] = Math.min(MAX_STAT_LEVEL, lv[statKey] + points * EXPERTISE_LEVELS_PER_POINT);
    exp[expKey] = 0;
  }
  return true;
}

function healthBonusFromLevels(statLevels) {
  return getStatBonusValue('health', statLevels?.health || 1);
}

function battleExtrasFromStatLevels(statLevels) {
  const lv = statLevels || defaultStatLevels();
  const defensePct = Math.min(0.35, getStatBonusValue('defense', lv.defense) * 0.01);
  return {
    statBonuses: { defensePct },
    critChanceBonus: getStatBonusValue('critChance', lv.critChance) * 0.01,
    equipSpecials: {
      attackSpeed: getStatBonusValue('attackSpeed', lv.attackSpeed) * 0.01,
      critDamage: getStatBonusValue('critDamage', lv.critDamage) * 0.01,
    },
  };
}

/**
 * 1.9.16 (решение владельца: «добычу ресурсов убери, она не нужна»): строка
 * убрана из списка прокачки. Уже купленные уровни продолжают работать — молча
 * отнимать у игрока оплаченный доход нельзя. У новых профилей поля нет, и
 * множитель просто равен 1.
 */
function globalResourceBoostMultiplier(user) {
  if (!user?.heroes?.length) return 1;
  let maxLv = 1;
  for (const h of user.heroes) {
    const lv = ensureHeroStatLevels(h);
    if (lv.resourceBoost > maxLv) maxLv = lv.resourceBoost;
  }
  return 1 + getStatBonusValue('resourceBoost', maxLv) * 0.01;
}

function publicStatLevels(hero) {
  const lv = ensureHeroStatLevels(hero);
  const out = {};
  for (const key of STAT_KEYS) {
    const level = lv[key];
    out[key] = {
      level,
      bonus: getStatBonusValue(key, level),
      bonusLabel: getStatBonusLabel(key, level),
      nextBonus: level < MAX_STAT_LEVEL ? getStatBonusValue(key, level + 1) : null,
      nextBonusLabel: level < MAX_STAT_LEVEL ? getStatBonusLabel(key, level + 1) : null,
      upgradeCost: level < MAX_STAT_LEVEL ? upgradeCostFor(key, level) : null,
      maxed: level >= MAX_STAT_LEVEL,
    };
  }
  return out;
}

module.exports = {
  STAT_KEYS,
  STAT_STEP,
  STAT_RAW_GAIN,
  EXPERTISE_TO_STAT,
  EXPERTISE_LEVELS_PER_POINT,
  mergeHeroExpertise,
  MAX_STAT_LEVEL,
  PREMIUM_COST_GROWTH,
  HERO_STAT_DEFS,
  defaultStatLevels,
  ensureHeroStatLevels,
  upgradeCostFor,
  getStatBonusValue,
  getStatBonusLabel,
  applyStatLevelsToStats,
  healthBonusFromLevels,
  battleExtrasFromStatLevels,
  globalResourceBoostMultiplier,
  publicStatLevels,
};
