/**
 * Crafting materials, boss chests, loot tables, and material recipes.
 * Single source of truth for server; exposed via GET /api/craft/config.
 */

const MATERIALS = {
  iron_ore: {
    id: 'iron_ore',
    name: 'Руда',
    rarity: 'common',
    icon: '⛏️',
    description: 'Сырая руда из шахт. Основа кузнечного дела.',
    stackable: true,
  },
  wood_mat: {
    id: 'wood_mat',
    name: 'Древесина (мат.)',
    rarity: 'common',
    icon: '🪵',
    description: 'Материал для кузницы. Не путать с ресурсом дерева замка.',
    stackable: true,
  },
  stone_dust: {
    id: 'stone_dust',
    name: 'Каменная пыль',
    rarity: 'common',
    icon: '🪨',
    description: 'Измельчённый камень для заточки и укрепления.',
    stackable: true,
  },
  beast_leather: {
    id: 'beast_leather',
    name: 'Кожа зверя',
    rarity: 'common',
    icon: '🦴',
    description: 'Шкура поверженного зверя. Гибкая и прочная.',
    stackable: true,
  },
  silver_shard: {
    id: 'silver_shard',
    name: 'Серебряный осколок',
    rarity: 'rare',
    icon: '🪙',
    description: 'Осколок серебра, пропитанный лунным светом.',
    stackable: true,
  },
  blood_crystal: {
    id: 'blood_crystal',
    name: 'Кровавый кристалл',
    rarity: 'rare',
    icon: '🔴',
    description: 'Кристалл, выросший в сердце побеждённого врага.',
    stackable: true,
  },
  rune_shard: {
    id: 'rune_shard',
    name: 'Осколок руны',
    rarity: 'rare',
    icon: '📜',
    description: 'Фрагмент древней руны с остаточной магией.',
    stackable: true,
  },
  magic_essence: {
    id: 'magic_essence',
    name: 'Магическая эссенция',
    rarity: 'rare',
    icon: '✨',
    description: 'Концентрированная магическая субстанция.',
    stackable: true,
  },
  boss_heart: {
    id: 'boss_heart',
    name: 'Сердце босса',
    rarity: 'epic',
    icon: '❤️‍🔥',
    description: 'Пульсирующее сердце поверженного повелителя.',
    stackable: true,
  },
  ancient_seal: {
    id: 'ancient_seal',
    name: 'Древняя печать',
    rarity: 'epic',
    icon: '🔏',
    description: 'Печать забытой эпохи, хранящая силу предков.',
    stackable: true,
  },
  dragon_shard: {
    id: 'dragon_shard',
    name: 'Осколок дракона',
    rarity: 'epic',
    icon: '🐉',
    description: 'Осколок чешуи древнего дракона.',
    stackable: true,
  },
  dark_relic: {
    id: 'dark_relic',
    name: 'Тёмная реликвия',
    rarity: 'epic',
    icon: '🗝️',
    description: 'Артефакт из теней, пропитанный тёмной силой.',
    stackable: true,
  },
  // 1.9.2: событийный материал мирового босса. rarity 'event' — намеренно вне
  // common/rare/epic: осколок НЕ должен попадать в случайные дропы сундуков и
  // переплавку (MATERIALS_BY_RARITY), он выдаётся только за мирового босса.
  // Между сезонами не сбрасывается (seasonPersistent).
  // 1.9.38: валюта ковки. Падает нечасто (боссы, глубокие этажи, сундуки) и
  // НЕ покупается за ресурсы — именно она держит лестницу ковки длинной даже у
  // платящих. Между сезонами не сбрасывается: снаряжение тоже переносится.
  // Камни заточки (2.0.16). Кладутся в попытку по одному и тратятся всегда —
  // и при успехе, и при провале. Взаимоисключаемы: страховка и азарт не
  // складываются, иначе верх лестницы перестал бы быть риском.
  crimson_lot: {
    id: 'crimson_lot',
    name: 'Багровый жребий',
    rarity: 'epic',
    icon: '🎲',
    description: 'Кровь решает за тебя: +10% к шансу заточки, но потолок — 95%, гарантии не бывает. При провале уровень всё равно сгорает.',
    stackable: true,
    seasonPersistent: true,
  },
  oath_seal: {
    id: 'oath_seal',
    name: 'Печать зарока',
    rarity: 'legendary',
    icon: '🛡️',
    description: 'Зарок держит достигнутое: при провале уровень не падает. Цена — шанс успеха вдесятеро меньше. Для верхних уровней, где откат в ноль дороже долгой добычи.',
    stackable: true,
    seasonPersistent: true,
  },
  temper_core: {
    id: 'temper_core',
    name: 'Закалочное ядро',
    rarity: 'epic',
    icon: '🔥',
    description: 'Раскалённое ядро для ковки снаряжения. Редкая добыча из боссов и глубоких этажей.',
    stackable: true,
    seasonPersistent: true,
  },
  world_boss_shard: {
    id: 'world_boss_shard',
    name: 'Осколок мирового босса',
    rarity: 'event',
    icon: '🩸',
    description: 'Кристалл, оставшийся от поверженного мирового босса. Хранится между сезонами.',
    stackable: true,
    seasonPersistent: true,
  },
  // 1.9.71: валюта ПЕРЕКОВКИ (перекат характеристик готового предмета).
  // Намеренно отдельная от закалочного ядра: ковка (+1…+10) и перековка —
  // две разные лестницы, и общая валюта заставляла бы выбирать между ними
  // вслепую. Источники — вторая карта, разбор снаряжения и лавка мирового
  // босса; в случайные дропы сундуков не попадает (нет в MATERIALS_BY_RARITY).
  // Между сезонами не сбрасывается: снаряжение тоже переносится.
  /**
   * «Камень верной руки» — кладётся в ковку и добавляет 10% к шансу успеха
   * (LUCK_STONE_BONUS в economy.js). Кладётся ОДИН за попытку: две штуки не
   * складываются в 20%, иначе легендарка доводится до гарантии и редкость
   * перестаёт что-то значить. Куётся из материалов, которые иначе лежат
   * мёртвым грузом.
   */
  steady_hand_stone: {
    id: 'steady_hand_stone',
    name: 'Камень верной руки',
    rarity: 'rare',
    icon: '🎯',
    description: 'Тёплый на ощупь обломок наковальни старого мастера. +10% к шансу удачной ковки.',
    stackable: true,
  },
  reforge_rune: {
    id: 'reforge_rune',
    name: 'Руна перековки',
    rarity: 'epic',
    icon: '⚒️',
    description: 'Руна, стирающая память металла. Позволяет перековать характеристики готового предмета.',
    stackable: true,
    seasonPersistent: true,
  },
};

const MATERIAL_KEYS = [
  'iron_ore', 'wood_mat', 'stone_dust', 'beast_leather',
  'silver_shard', 'blood_crystal', 'rune_shard', 'magic_essence',
  'boss_heart', 'ancient_seal', 'dragon_shard', 'dark_relic',
  'world_boss_shard', 'temper_core', 'reforge_rune', 'crimson_lot', 'oath_seal',
  // Камень верной руки (2.0.22). Без записи ЗДЕСЬ addMaterial молча
  // отказывается его класть: материалов за крафт спишется, камня не появится
  // нигде — ровно тот баг, что уже ловили на «Багровом жребии» (2.0.19).
  'steady_hand_stone',
];

/** Материалы, которые НЕ сбрасываются при смене сезона. */
const SEASON_PERSISTENT_MATERIALS = Object.values(MATERIALS)
  .filter((m) => m.seasonPersistent)
  .map((m) => m.id);

// i18n (1.8.2): каждая контентная запись отдаёт ключ перевода — фронт рендерит
// t(nameKey) с русским name/description как фолбэком. Ключи уже заведены в
// frontend/src/i18n/locales (material.*, recipe.*, crafted.*, chest.name.*).
for (const [id, m] of Object.entries(MATERIALS)) {
  m.nameKey = `material.name.${id}`;
  m.descriptionKey = `material.desc.${id}`;
}

/**
 * Что может выпасть из сундуков. Сердце босса отсюда УБРАНО (2.0.22, решение
 * владельца): оно падает только с мирового босса, и редкая с эпической
 * экипировкой требуют его в каждом рецепте. Из сундука его добыть нельзя —
 * иначе общий бой снова стал бы необязательным.
 */
const MATERIALS_BY_RARITY = {
  common: ['iron_ore', 'wood_mat', 'stone_dust', 'beast_leather'],
  rare: ['silver_shard', 'blood_crystal', 'rune_shard', 'magic_essence'],
  epic: ['ancient_seal', 'dragon_shard', 'dark_relic'],
};

/**
 * Цели переплавки «редкий → эпический» (reforgeRareToEpic) — ОТДЕЛЬНО от пула
 * сундуков выше. MATERIALS_BY_RARITY.epic задаёт, что ПАДАЕТ из сундуков, и
 * Сердце босса оттуда убрано намеренно (2.0.22): добывается только с мирового
 * босса. Но переплавка — не дроп: экран обмена предлагает Сердце босса целью,
 * и использование сундукового пула как whitelist молча сломало этот обмен
 * («Выберите эпический материал назначения» при выбранном Сердце).
 * Валютные эпики (temper_core, reforge_rune, crimson_lot) сюда не входят:
 * переплавлять редкое в валюту заточки/перековки не задумано.
 */
const EPIC_REFORGE_TARGETS = Object.freeze([...MATERIALS_BY_RARITY.epic, 'boss_heart']);

const BOSS_CHEST_TYPES = {
  boss_common_chest: {
    id: 'boss_common_chest',
    name: 'Обычный сундук босса',
    icon: '📦',
    dropCount: { min: 2, max: 4 },
    rarityWeights: { common: 0.85, rare: 0.13, epic: 0.02 },
  },
  boss_rare_chest: {
    id: 'boss_rare_chest',
    name: 'Редкий сундук босса',
    icon: '💎',
    dropCount: { min: 3, max: 5 },
    rarityWeights: { common: 0.45, rare: 0.48, epic: 0.07 },
  },
  boss_epic_chest: {
    id: 'boss_epic_chest',
    name: 'Эпический сундук босса',
    icon: '👑',
    dropCount: { min: 4, max: 7 },
    rarityWeights: { common: 0.10, rare: 0.55, epic: 0.35 },
  },
};

const BOSS_DROP_RATES = {
  normal: { boss_common_chest: 0.70, boss_rare_chest: 0.25, boss_epic_chest: 0.05 },
  enhanced: { boss_common_chest: 0.40, boss_rare_chest: 0.45, boss_epic_chest: 0.15 },
  world: { boss_common_chest: 0.20, boss_rare_chest: 0.50, boss_epic_chest: 0.30 },
};

for (const [id, chest] of Object.entries(BOSS_CHEST_TYPES)) {
  chest.nameKey = `chest.name.${id}`;
}

const MATERIAL_CRAFT_RECIPES = [
  {
    id: 'steady_hand_stone',
    name: 'Камень верной руки',
    icon: '🎯',
    rarity: 'rare',
    description: '+10% к шансу удачной ковки. Кладётся один за попытку.',
    outputType: 'material',
    outputId: 'steady_hand_stone',
    // БЕЗ сердца босса (аудит 02.09, жалобы «камней мало»): сердце — самый
    // дефицитный материал игры (3/5/8 за вещь + фейлы), и камень за сердце
    // был строго НЕВЫГОДЕН: попытка легендарки с камнем — 8+1 сердец при 75%
    // (ожидание ~12 сердец на вещь) против 8 при 65% (~12.3) — страховка
    // ничего не экономила. Цена — редкий ярус: участие в боссах по-прежнему
    // нужно (сундуки), но без конкуренции за сердца.
    cost: { stone_dust: 25, iron_ore: 20, silver_shard: 8, rune_shard: 4 },
  },
  {
    id: 'iron_sword',
    name: 'Железный меч',
    icon: '⚔️',
    rarity: 'common',
    description: 'Простой, но надёжный клинок кузнеца.',
    outputType: 'equip',
    outputId: 'iron_sword',
    cost: { iron_ore: 10, wood_mat: 5 },
  },
  {
    id: 'leather_armor',
    name: 'Кожаная броня',
    icon: '🦴',
    rarity: 'common',
    description: 'Лёгкая броня из шкуры зверя.',
    outputType: 'crafted',
    outputId: 'leather_armor',
    cost: { beast_leather: 8, wood_mat: 4 },
  },
  {
    id: 'sharpening_stone',
    name: 'Точильный камень',
    icon: '🪨',
    rarity: 'common',
    description: 'Временно усиливает атаку героя.',
    outputType: 'crafted',
    outputId: 'sharpening_stone',
    cost: { stone_dust: 6, iron_ore: 4 },
  },
  {
    id: 'blood_amulet',
    name: 'Амулет крови',
    icon: '🩸',
    rarity: 'rare',
    description: 'Амулет, питающийся кровью врагов.',
    outputType: 'crafted',
    outputId: 'blood_amulet',
    cost: { blood_crystal: 3, magic_essence: 5, silver_shard: 2 },
  },
  {
    id: 'rune_elixir',
    name: 'Рунический эликсир',
    icon: '✨',
    rarity: 'rare',
    description: 'Усиливает крит и скорость на одну сессию фарма.',
    outputType: 'crafted',
    outputId: 'rune_elixir',
    cost: { rune_shard: 4, magic_essence: 3, blood_crystal: 2 },
  },
  {
    id: 'hero_seal',
    name: 'Печать героя',
    icon: '🏅',
    rarity: 'epic',
    description: 'Древняя печать, усиливающая дух воина.',
    outputType: 'crafted',
    outputId: 'hero_seal',
    cost: { rune_shard: 5, ancient_seal: 1, magic_essence: 3 },
  },
  {
    id: 'dragon_bulwark',
    name: 'Драконий оплот',
    icon: '🐉',
    rarity: 'epic',
    description: 'Мощный защитный артефакт из осколков дракона.',
    outputType: 'crafted',
    outputId: 'dragon_bulwark',
    cost: { dragon_shard: 2, boss_heart: 1, dark_relic: 1 },
  },
];

const CRAFTED_ITEMS = {
  leather_armor: {
    id: 'leather_armor',
    name: 'Кожаная броня',
    icon: '🦴',
    rarity: 'common',
    description: 'Расходник: +8% защита на 5 боёв.',
  },
  sharpening_stone: {
    id: 'sharpening_stone',
    name: 'Точильный камень',
    icon: '🪨',
    rarity: 'common',
    description: 'Расходник: +10% урон на 5 боёв.',
  },
  blood_amulet: {
    id: 'blood_amulet',
    name: 'Амулет крови',
    icon: '🩸',
    rarity: 'rare',
    description: 'Расходник: +12% макс. HP на 5 боёв.',
  },
  rune_elixir: {
    id: 'rune_elixir',
    name: 'Рунический эликсир',
    icon: '✨',
    rarity: 'rare',
    description: 'Расходник: +6% крит и +10% скорость атаки на 5 боёв.',
  },
  hero_seal: {
    id: 'hero_seal',
    name: 'Печать героя',
    icon: '🏅',
    rarity: 'epic',
    description: 'Расходник: +10% урон, защита и HP на 3 боя.',
  },
  dragon_bulwark: {
    id: 'dragon_bulwark',
    name: 'Драконий оплот',
    icon: '🐉',
    rarity: 'epic',
    description: 'Расходник: +15% защита и +10% поглощение на 3 боя.',
  },
};

const RARITY_COLORS = {
  common: '#9aa3ad',
  rare: '#5aa7e0',
  epic: '#f6cd5f',
  event: '#e0533f', // событийные материалы (мировой босс)
};

for (const recipe of MATERIAL_CRAFT_RECIPES) {
  recipe.nameKey = `recipe.name.${recipe.id}`;
  recipe.descriptionKey = `recipe.desc.${recipe.id}`;
}
for (const [id, item] of Object.entries(CRAFTED_ITEMS)) {
  item.nameKey = `crafted.name.${id}`;
  item.descriptionKey = `crafted.desc.${id}`;
}

function defaultMaterialsMap() {
  const out = {};
  for (const k of MATERIAL_KEYS) out[k] = 0;
  return out;
}

function publicCraftConfig() {
  const materials = {};
  for (const [k, v] of Object.entries(MATERIALS)) {
    materials[k] = { ...v, image: `/images/materials/${k}.webp` };
  }
  const craftedItems = {};
  for (const [k, v] of Object.entries(CRAFTED_ITEMS)) {
    craftedItems[k] = { ...v, image: `/images/crafted/${k}.webp` };
  }
  return {
    materials,
    bossChests: BOSS_CHEST_TYPES,
    bossDropRates: BOSS_DROP_RATES,
    recipes: MATERIAL_CRAFT_RECIPES,
    // Рецепты камней заточки (2.0.16): интерфейс рисует их отдельной вкладкой,
    // поэтому список приходит с сервера — правки цены не требуют пересборки.
    stoneRecipes: require('./stone-recipes').STONE_RECIPES,
    craftedItems,
    rarityColors: RARITY_COLORS,
  };
}

module.exports = {
  MATERIALS,
  MATERIAL_KEYS,
  MATERIALS_BY_RARITY,
  EPIC_REFORGE_TARGETS,
  SEASON_PERSISTENT_MATERIALS,
  BOSS_CHEST_TYPES,
  BOSS_DROP_RATES,
  MATERIAL_CRAFT_RECIPES,
  CRAFTED_ITEMS,
  RARITY_COLORS,
  defaultMaterialsMap,
  publicCraftConfig,
};
