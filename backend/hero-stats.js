/**
 * Hero stat upgrades — costs, bonuses, migration.
 * Stat levels are stored on hero.statLevels (not hero.stats combat values).
 */

const STAT_KEYS = [
  'attack',
  'health',
  'defense',
  'attackSpeed',
  'critChance',
  'critDamage',
  'resourceBoost',
];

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
    resources: { iron: 200 },
    baseGold: 1000,
    premium: false,
  },
  health: {
    id: 'health',
    name: 'Здоровье',
    icon: '❤️',
    description: 'Увеличивает запас HP героя.',
    resources: { wood: 200 },
    baseGold: 1000,
    premium: false,
  },
  defense: {
    id: 'defense',
    name: 'Защита',
    icon: '🛡️',
    description: 'Снижает входящий урон.',
    resources: { stone: 200 },
    baseGold: 1000,
    premium: false,
  },
  attackSpeed: {
    id: 'attackSpeed',
    name: 'Скорость атаки',
    icon: '⚡',
    description: 'Повышает шанс дополнительного удара.',
    resources: { crystals: 10 },
    baseGold: 1500,
    premium: true,
  },
  critChance: {
    id: 'critChance',
    name: 'Крит шанс',
    icon: '🎯',
    description: 'Повышает шанс критического удара.',
    resources: { crystals: 10 },
    baseGold: 1500,
    premium: true,
  },
  critDamage: {
    id: 'critDamage',
    name: 'Крит урон',
    icon: '💥',
    description: 'Усиливает критические удары.',
    resources: { iron: 150, crystals: 8 },
    baseGold: 1800,
    premium: true,
  },
  resourceBoost: {
    id: 'resourceBoost',
    name: 'Добыча ресурсов',
    icon: '⛏️',
    description: 'Увеличивает пассивный доход замка.',
    resources: { wood: 150, stone: 150 },
    baseGold: 800,
    premium: false,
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

// 1.5.8: цены улучшения характеристик подняты на +50% (STAT_COST_MULT) — иначе
// игроки прокачивали характеристики за сезон.
const STAT_COST_MULT = 1.5;
function upgradeCostFor(statKey, currentLevel) {
  const def = HERO_STAT_DEFS[statKey];
  if (!def) return null;
  const exp = Math.max(0, currentLevel - 1);
  const cost = { gold: Math.round(def.baseGold * Math.pow(COST_GROWTH, exp) * STAT_COST_MULT) };
  for (const [res, base] of Object.entries(def.resources)) {
    const growth = PREMIUM_RESOURCES.has(res) ? PREMIUM_COST_GROWTH : COST_GROWTH;
    cost[res] = Math.round(base * Math.pow(growth, exp) * STAT_COST_MULT);
  }
  return cost;
}

function getStatBonusValue(statKey, level) {
  const lv = Math.max(1, level || 1);
  switch (statKey) {
    case 'attack': return lv * 5;
    case 'health': return lv * 50;
    case 'defense': return lv * 2;
    case 'attackSpeed': return lv * 3;
    case 'critChance': return lv * 1;
    case 'critDamage': return lv * 5;
    case 'resourceBoost': return Math.max(0, lv - 1) * 2;
    default: return 0;
  }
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
    case 'resourceBoost': return `+${v}% добычи`;
    default: return `+${v}`;
  }
}

function applyStatLevelsToStats(baseStats, statLevels) {
  const lv = statLevels || defaultStatLevels();
  const attackBonus = getStatBonusValue('attack', lv.attack);
  return {
    ...baseStats,
    str: (baseStats.str || 0) + Math.round(attackBonus / 5),
    sta: (baseStats.sta || 0) + Math.round(getStatBonusValue('health', lv.health) / 50),
  };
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
