/** Каталог кузницы — один источник правды для сервера и клиента (через /api/equipment/catalog) */

const { attachGearCosts } = require('./economy');
const { gearColor, activeGearSets, gearSetMultipliers } = require('./gear-sets');
const {
  enrichRecipeCombat,
  calcCombatEquipBonus,
  normalizeItemBonus,
  compactCombatBonus,
  formatCombatBonus,
  formatBonusRange,
} = require('./equipment-roll');

const SPECIAL_LABELS = {
  critDamage: 'Крит. урон',
  attackSpeed: 'Скорость атаки',
  finalDamage: 'Финальный урон',
  damageAbsorb: 'Поглощение урона',
};

const CRAFT_RECIPES_RAW = [
  {
    "id": "iron_sword",
    "slot": "weapon",
    "name": "Железный Меч",
    "rarity": "common",
    "reqLevel": 1,
    "bonus": {
      "str": 20,
      "acc": 8
    }
  },
  {
    "id": "rusty_axe",
    "slot": "weapon",
    "name": "Ржавый Топор",
    "rarity": "common",
    "reqLevel": 5,
    "bonus": {
      "str": 26,
      "acc": 10
    }
  },
  {
    "id": "hunter_bow",
    "slot": "weapon",
    "name": "Лук Охотника",
    "rarity": "common",
    "reqLevel": 8,
    "bonus": {
      "str": 18,
      "acc": 14
    }
  },
  {
    "id": "steel_blade",
    "slot": "weapon",
    "name": "Стальной Клинок",
    "rarity": "rare",
    "reqLevel": 15,
    "bonus": {
      "str": 45,
      "acc": 18
    }
  },
  {
    "id": "silver_saber",
    "slot": "weapon",
    "name": "Серебряная Сабля",
    "rarity": "rare",
    "reqLevel": 18,
    "bonus": {
      "str": 52,
      "acc": 22
    }
  },
  {
    "id": "frost_halberd",
    "slot": "weapon",
    "name": "Морозная Алебарда",
    "rarity": "rare",
    "reqLevel": 22,
    "bonus": {
      "str": 58,
      "int": 12,
      "acc": 20
    }
  },
  {
    "id": "chaos_axe",
    "slot": "weapon",
    "name": "Секира Хаоса",
    "rarity": "epic",
    "reqLevel": 25,
    "bonus": {
      "str": 80,
      "acc": 30
    }
  },
  {
    "id": "dragon_fang",
    "slot": "weapon",
    "name": "Клык Дракона",
    "rarity": "epic",
    "reqLevel": 28,
    "bonus": {
      "str": 90,
      "acc": 34
    }
  },
  {
    "id": "soul_reaper",
    "slot": "weapon",
    "name": "Жнец Душ",
    "rarity": "epic",
    "reqLevel": 32,
    "bonus": {
      "str": 98,
      "int": 18,
      "acc": 36
    }
  },
  {
    "id": "doom_blade",
    "slot": "weapon",
    "name": "Клинок Рока",
    "rarity": "legendary",
    "reqLevel": 38,
    "bonus": {
      "str": 130,
      "acc": 50
    },
    "special": {
      "type": "critDamage",
      "value": 0.35
    }
  },
  {
    "id": "godslayer",
    "slot": "weapon",
    "name": "Губитель Богов",
    "rarity": "legendary",
    "reqLevel": 42,
    "bonus": {
      "str": 148,
      "acc": 58
    },
    "special": {
      "type": "finalDamage",
      "value": 0.22
    }
  },
  {
    "id": "blood_reaver",
    "slot": "weapon",
    "name": "Кровавый Разрушитель",
    "rarity": "legendary",
    "reqLevel": 45,
    "bonus": {
      "str": 155,
      "acc": 62
    },
    "special": {
      "type": "attackSpeed",
      "value": 0.28
    }
  },
  {
    "id": "leather_armor",
    "slot": "armor",
    "name": "Кожаная Броня",
    "rarity": "common",
    "reqLevel": 1,
    "bonus": {
      "sta": 22,
      "str": 5
    }
  },
  {
    "id": "iron_cuirass",
    "slot": "armor",
    "name": "Железная Кираса",
    "rarity": "common",
    "reqLevel": 5,
    "bonus": {
      "sta": 28,
      "str": 7
    }
  },
  {
    "id": "padded_vest",
    "slot": "armor",
    "name": "Стёганка Разведчика",
    "rarity": "common",
    "reqLevel": 8,
    "bonus": {
      "sta": 24,
      "agi": 8
    }
  },
  {
    "id": "chain_mail",
    "slot": "armor",
    "name": "Кольчуга",
    "rarity": "rare",
    "reqLevel": 15,
    "bonus": {
      "sta": 50,
      "str": 12
    }
  },
  {
    "id": "scale_armor",
    "slot": "armor",
    "name": "Чешуйчатый Доспех",
    "rarity": "rare",
    "reqLevel": 18,
    "bonus": {
      "sta": 58,
      "str": 15
    }
  },
  {
    "id": "knight_plate",
    "slot": "armor",
    "name": "Рыцарские Латы",
    "rarity": "rare",
    "reqLevel": 22,
    "bonus": {
      "sta": 65,
      "str": 18
    }
  },
  {
    "id": "plate_armor",
    "slot": "armor",
    "name": "Латный Доспех",
    "rarity": "epic",
    "reqLevel": 25,
    "bonus": {
      "sta": 85,
      "str": 20
    }
  },
  {
    "id": "demon_plate",
    "slot": "armor",
    "name": "Демонический Панцирь",
    "rarity": "epic",
    "reqLevel": 28,
    "bonus": {
      "sta": 95,
      "str": 24
    }
  },
  {
    "id": "dragon_scale",
    "slot": "armor",
    "name": "Чешуя Дракона",
    "rarity": "epic",
    "reqLevel": 32,
    "bonus": {
      "sta": 105,
      "str": 28
    }
  },
  {
    "id": "void_armor",
    "slot": "armor",
    "name": "Доспех Бездны",
    "rarity": "legendary",
    "reqLevel": 38,
    "bonus": {
      "sta": 140,
      "str": 35
    },
    "special": {
      "type": "damageAbsorb",
      "value": 0.18
    }
  },
  {
    "id": "titan_plate",
    "slot": "armor",
    "name": "Титановая Броня",
    "rarity": "legendary",
    "reqLevel": 42,
    "bonus": {
      "sta": 160,
      "str": 40
    },
    "special": {
      "type": "damageAbsorb",
      "value": 0.25
    }
  },
  {
    "id": "phoenix_mail",
    "slot": "armor",
    "name": "Кольчуга Феникса",
    "rarity": "legendary",
    "reqLevel": 45,
    "bonus": {
      "sta": 168,
      "str": 42
    },
    "special": {
      "type": "finalDamage",
      "value": 0.15
    }
  },
  {
    "id": "iron_helm",
    "slot": "helm",
    "name": "Железный Шлем",
    "rarity": "common",
    "reqLevel": 1,
    "bonus": {
      "sta": 15,
      "int": 5
    }
  },
  {
    "id": "bone_helm",
    "slot": "helm",
    "name": "Костяной Шлем",
    "rarity": "common",
    "reqLevel": 5,
    "bonus": {
      "sta": 19,
      "int": 7
    }
  },
  {
    "id": "scout_hood",
    "slot": "helm",
    "name": "Капюшон Разведчика",
    "rarity": "common",
    "reqLevel": 8,
    "bonus": {
      "sta": 14,
      "acc": 10
    }
  },
  {
    "id": "battle_helm",
    "slot": "helm",
    "name": "Боевой Шлем",
    "rarity": "rare",
    "reqLevel": 15,
    "bonus": {
      "sta": 35,
      "int": 12
    }
  },
  {
    "id": "horned_helm",
    "slot": "helm",
    "name": "Рогатый Шлем",
    "rarity": "rare",
    "reqLevel": 18,
    "bonus": {
      "sta": 41,
      "int": 15
    }
  },
  {
    "id": "mage_circlet",
    "slot": "helm",
    "name": "Диadema Мага",
    "rarity": "rare",
    "reqLevel": 22,
    "bonus": {
      "sta": 32,
      "int": 28
    }
  },
  {
    "id": "crown_shadows",
    "slot": "helm",
    "name": "Корона Теней",
    "rarity": "epic",
    "reqLevel": 25,
    "bonus": {
      "sta": 60,
      "int": 25
    }
  },
  {
    "id": "skull_crown",
    "slot": "helm",
    "name": "Венец Черепа",
    "rarity": "epic",
    "reqLevel": 28,
    "bonus": {
      "sta": 68,
      "int": 29
    }
  },
  {
    "id": "arcane_visage",
    "slot": "helm",
    "name": "Маска Арканы",
    "rarity": "epic",
    "reqLevel": 32,
    "bonus": {
      "sta": 72,
      "int": 38
    }
  },
  {
    "id": "divine_crown",
    "slot": "helm",
    "name": "Венец Богов",
    "rarity": "legendary",
    "reqLevel": 38,
    "bonus": {
      "sta": 100,
      "int": 45
    },
    "special": {
      "type": "finalDamage",
      "value": 0.16
    }
  },
  {
    "id": "crown_eternity",
    "slot": "helm",
    "name": "Венец Вечности",
    "rarity": "legendary",
    "reqLevel": 42,
    "bonus": {
      "sta": 115,
      "int": 52
    },
    "special": {
      "type": "critDamage",
      "value": 0.32
    }
  },
  {
    "id": "mind_guard",
    "slot": "helm",
    "name": "Страж Разума",
    "rarity": "legendary",
    "reqLevel": 45,
    "bonus": {
      "sta": 118,
      "int": 58
    },
    "special": {
      "type": "damageAbsorb",
      "value": 0.14
    }
  },
  {
    "id": "leather_boots",
    "slot": "boots",
    "name": "Кожаные Сапоги",
    "rarity": "common",
    "reqLevel": 1,
    "bonus": {
      "agi": 18,
      "acc": 6
    }
  },
  {
    "id": "runner_boots",
    "slot": "boots",
    "name": "Сапоги Бегуна",
    "rarity": "common",
    "reqLevel": 5,
    "bonus": {
      "agi": 23,
      "acc": 8
    }
  },
  {
    "id": "traveler_boots",
    "slot": "boots",
    "name": "Сапоги Странника",
    "rarity": "common",
    "reqLevel": 8,
    "bonus": {
      "agi": 20,
      "sta": 8
    }
  },
  {
    "id": "swift_boots",
    "slot": "boots",
    "name": "Сапоги Ветра",
    "rarity": "rare",
    "reqLevel": 15,
    "bonus": {
      "agi": 40,
      "acc": 14
    }
  },
  {
    "id": "hunter_boots",
    "slot": "boots",
    "name": "Сапоги Охотника",
    "rarity": "rare",
    "reqLevel": 18,
    "bonus": {
      "agi": 47,
      "acc": 17
    }
  },
  {
    "id": "wind_treads",
    "slot": "boots",
    "name": "Наступники Бури",
    "rarity": "rare",
    "reqLevel": 22,
    "bonus": {
      "agi": 52,
      "acc": 20
    }
  },
  {
    "id": "shadow_boots",
    "slot": "boots",
    "name": "Сапоги Тени",
    "rarity": "epic",
    "reqLevel": 25,
    "bonus": {
      "agi": 70,
      "acc": 25
    }
  },
  {
    "id": "phantom_boots",
    "slot": "boots",
    "name": "Сапоги Фантома",
    "rarity": "epic",
    "reqLevel": 28,
    "bonus": {
      "agi": 79,
      "acc": 29
    }
  },
  {
    "id": "thunder_steps",
    "slot": "boots",
    "name": "Шаги Грома",
    "rarity": "epic",
    "reqLevel": 32,
    "bonus": {
      "agi": 86,
      "acc": 32
    }
  },
  {
    "id": "storm_boots",
    "slot": "boots",
    "name": "Сапоги Бури",
    "rarity": "legendary",
    "reqLevel": 38,
    "bonus": {
      "agi": 115,
      "acc": 42
    },
    "special": {
      "type": "attackSpeed",
      "value": 0.25
    }
  },
  {
    "id": "boots_of_god",
    "slot": "boots",
    "name": "Сапоги Бога Скорости",
    "rarity": "legendary",
    "reqLevel": 42,
    "bonus": {
      "agi": 130,
      "acc": 48
    },
    "special": {
      "type": "attackSpeed",
      "value": 0.32
    }
  },
  {
    "id": "void_treads",
    "slot": "boots",
    "name": "Следы Бездны",
    "rarity": "legendary",
    "reqLevel": 45,
    "bonus": {
      "agi": 138,
      "acc": 50
    },
    "special": {
      "type": "critDamage",
      "value": 0.28
    }
  },
  {
    "id": "copper_ring",
    "slot": "ring",
    "name": "Медное Кольцо",
    "rarity": "common",
    "reqLevel": 1,
    "bonus": {
      "int": 20,
      "acc": 5
    }
  },
  {
    "id": "silver_ring",
    "slot": "ring",
    "name": "Серебряное Кольцо",
    "rarity": "common",
    "reqLevel": 5,
    "bonus": {
      "int": 25,
      "acc": 7
    }
  },
  {
    "id": "signet_ring",
    "slot": "ring",
    "name": "Печатка Лорда",
    "rarity": "common",
    "reqLevel": 8,
    "bonus": {
      "int": 22,
      "str": 8
    }
  },
  {
    "id": "mystic_ring",
    "slot": "ring",
    "name": "Мистическое Кольцо",
    "rarity": "rare",
    "reqLevel": 15,
    "bonus": {
      "int": 44,
      "acc": 12
    }
  },
  {
    "id": "sage_ring",
    "slot": "ring",
    "name": "Кольцо Мудреца",
    "rarity": "rare",
    "reqLevel": 18,
    "bonus": {
      "int": 51,
      "acc": 15
    }
  },
  {
    "id": "ember_ring",
    "slot": "ring",
    "name": "Кольцо Углей",
    "rarity": "rare",
    "reqLevel": 22,
    "bonus": {
      "int": 56,
      "str": 14
    }
  },
  {
    "id": "arcane_ring",
    "slot": "ring",
    "name": "Кольцо Арканы",
    "rarity": "epic",
    "reqLevel": 25,
    "bonus": {
      "int": 78,
      "acc": 22
    }
  },
  {
    "id": "ring_of_souls",
    "slot": "ring",
    "name": "Кольцо Душ",
    "rarity": "epic",
    "reqLevel": 28,
    "bonus": {
      "int": 88,
      "acc": 26
    }
  },
  {
    "id": "star_ring",
    "slot": "ring",
    "name": "Кольцо Звёзд",
    "rarity": "epic",
    "reqLevel": 32,
    "bonus": {
      "int": 95,
      "acc": 30
    }
  },
  {
    "id": "ring_of_power",
    "slot": "ring",
    "name": "Кольцо Мощи",
    "rarity": "legendary",
    "reqLevel": 38,
    "bonus": {
      "int": 125,
      "acc": 38
    },
    "special": {
      "type": "finalDamage",
      "value": 0.2
    }
  },
  {
    "id": "ring_infinity",
    "slot": "ring",
    "name": "Кольцо Бесконечности",
    "rarity": "legendary",
    "reqLevel": 42,
    "bonus": {
      "int": 140,
      "acc": 44
    },
    "special": {
      "type": "critDamage",
      "value": 0.38
    }
  },
  {
    "id": "aegis_ring",
    "slot": "ring",
    "name": "Кольцо Эгиды",
    "rarity": "legendary",
    "reqLevel": 45,
    "bonus": {
      "int": 132,
      "sta": 35
    },
    "special": {
      "type": "damageAbsorb",
      "value": 0.16
    }
  }
];

// Проценты убраны: снимаем статичное спец-свойство (%) со всех рецептов — только фикс. числа.
// nameKey — ключ i18n (equip.name.*, frontend equipText.equipName); name — русский фолбэк.
// color — цвет комплекта (красный/золотой/фиолетовый), см. gear-sets.js:
// он же задаёт направленность статов при ролле и бонусы за комплект.
const CRAFT_RECIPES = attachGearCosts(CRAFT_RECIPES_RAW).map(({ special, ...r }) => ({
  ...r,
  color: gearColor(r.id),
  nameKey: `equip.name.${r.id}`,
}));
const RECIPE_BY_ID = Object.fromEntries(CRAFT_RECIPES.map(r => [r.id, r]));

function recipeImage(id) {
  return `/images/equipment/${id}.webp`;
}

function enrichRecipe(recipe) {
  return enrichRecipeCombat({ ...recipe, image: recipeImage(recipe.id) });
}

/**
 * Надетое, сгруппированное по владельцу. Ключ карты — либо «heroUid:slot»
 * (агрегат по всем героям), либо просто slot (гардероб одного героя).
 * Комплекты считаются ПО ГЕРОЮ, иначе красные шмотки разных бойцов слиплись бы
 * в один «комплект».
 */
function groupEquippedByOwner(equippedMap = {}) {
  const groups = {};
  for (const [key, item] of Object.entries(equippedMap || {})) {
    if (!item) continue;
    const owner = key.includes(':') ? key.slice(0, key.indexOf(':')) : '_';
    (groups[owner] = groups[owner] || []).push(item);
  }
  return groups;
}

/**
 * Сумма боевых бонусов (HP/ATK/DEF/SPD/CRIT/INT) с экипированных предметов
 * с учётом бонусов за цветной комплект (1.9.0): 2+ предмета одного цвета и
 * редкости на одном герое усиливают «свои» статы цвета на проценты.
 */
function calcEquipStatBonus(equippedMap = {}) {
  const total = {};
  for (const items of Object.values(groupEquippedByOwner(equippedMap))) {
    const bonus = calcCombatEquipBonus(items);
    const mult = gearSetMultipliers(items);
    for (const [key, value] of Object.entries(bonus)) {
      total[key] = (total[key] || 0) + Math.round(value * (mult[key] || 1));
    }
  }
  return compactCombatBonus(total);
}

/** Активные комплекты по владельцу — для карточки героя и отладки. */
function equippedGearSets(equippedMap = {}) {
  const out = {};
  for (const [owner, items] of Object.entries(groupEquippedByOwner(equippedMap))) {
    const sets = activeGearSets(items);
    if (sets.length) out[owner] = sets;
  }
  return out;
}

// TODO(мертвый код): special снят со всех рецептов (см. CRAFT_RECIPES ниже —
// поле вырезается при сборке каталога), а роллы всегда имеют specialProp: null,
// поэтому агрегат фактически возвращает нули. Оставлено на случай возврата
// спец-свойств легендарок; удалять вместе с SPECIAL_PROPS/aggregateRollMeta.
/** Суммирует особые бонусы легендарок (по одному типу на предмет, стакаются между слотами) */
function aggregateEquipSpecials(equippedMap = {}) {
  const out = { critDamage: 0, attackSpeed: 0, finalDamage: 0, damageAbsorb: 0 };
  Object.values(equippedMap || {}).forEach(item => {
    if (!item?.special?.type) return;
    const t = item.special.type;
    if (out[t] !== undefined) out[t] += item.special.value || 0;
  });
  return out;
}

function formatSpecial(special) {
  if (!special) return null;
  const label = SPECIAL_LABELS[special.type] || special.type;
  const pct = Math.round((special.value || 0) * 100);
  return { label, text: `+${pct}% ${label}` };
}

module.exports = {
  CRAFT_RECIPES,
  RECIPE_BY_ID,
  SPECIAL_LABELS,
  enrichRecipe,
  calcEquipStatBonus,
  equippedGearSets,
  aggregateEquipSpecials,
  formatSpecial,
  recipeImage,
  normalizeItemBonus,
  compactCombatBonus,
  formatCombatBonus,
  formatBonusRange,
};
