/** Display metadata for unified backpack item types. */
import { uiAsset, equipAsset, materialAsset, craftedAsset } from './imageAssets';
import EQUIPMENT_CATALOG_LOCAL from '../data/equipment.json';

// Версия арта снаряжения живёт в imageAssets (equipAsset уже её проставляет).

export function equipImageSrc(recipe) {
  if (!recipe) return '';
  return equipAsset(recipe);
}

export const BACKPACK_ITEM_META = {
  card: { label: 'Карта героя', icon: '🃏', color: '#b27cff' },
  equip: { label: 'Снаряжение', icon: '⚔️', color: '#c9a227' },
  chest: { label: 'Сундук', icon: '🎁', color: '#e8b94d' },
  material: { label: 'Материал', icon: '🧪', color: '#6fcf97' },
  crafted: { label: 'Созданное', icon: '✨', color: '#d4a5ff' },
  summon: { label: 'Призыв', icon: '✨', color: '#7b7bff' },
};

export const EQUIP_SLOT_META = {
  weapon: { icon: '⚔️', name: 'Оружие', nameKey: 'equip.weapon' },
  armor: { icon: '🛡️', name: 'Броня', nameKey: 'equip.armor' },
  helm: { icon: '⛑️', name: 'Шлем', nameKey: 'equip.helm' },
  boots: { icon: '👢', name: 'Сапоги', nameKey: 'equip.boots' },
  ring: { icon: '💍', name: 'Кольцо', nameKey: 'equip.ring' },
};

// Зеркало backend RARITY_CONFIG.sellGold (×ECON_SCALE=10).
export const EQUIP_SELL_GOLD = {
  common: 4000,
  rare: 12000,
  epic: 32000,
  legendary: 90000,
};

export const EQUIP_RARITY_META = {
  common: { label: 'Обычное', labelKey: 'gearRarity.common', color: '#8a939c', glow: 'rgba(138,147,156,0.35)' },
  rare: { label: 'Редкое', labelKey: 'gearRarity.rare', color: '#b27cff', glow: 'rgba(178,124,255,0.45)' },
  epic: { label: 'Эпическое', labelKey: 'gearRarity.epic', color: '#f6cd5f', glow: 'rgba(246,205,95,0.45)' },
  legendary: { label: 'Легендарное', labelKey: 'gearRarity.legendary', color: '#c0392b', glow: 'rgba(192,57,43,0.5)' },
};

export const EQUIP_SPECIAL_LABELS = {
  critDamage: 'Крит. урон',
  attackSpeed: 'Скорость атаки',
  finalDamage: 'Финальный урон',
  damageAbsorb: 'Поглощение урона',
};

export const CHEST_META = {
  wood: { name: 'Деревянный сундук', nameKey: 'chest.name.wood', icon: '🪵', img: uiAsset('/images/ui/chest/chest-wood.webp') },
  stone: { name: 'Каменный сундук', nameKey: 'chest.name.stone', icon: '🪨', img: uiAsset('/images/ui/chest/chest-wood.webp') },
  gold: { name: 'Золотой сундук', nameKey: 'chest.name.gold', icon: '🪙', img: uiAsset('/images/ui/chest/chest-gold.webp') },
  iron: { name: 'Железный сундук', nameKey: 'chest.name.iron', icon: '⚙️', img: uiAsset('/images/ui/chest/chest-iron.webp') },
  crystal: { name: 'Хрустальный сундук', nameKey: 'chest.name.crystal', icon: '💎' },
  hero: { name: 'Сундук героя', nameKey: 'chest.name.hero', icon: '🎴' },
  boss_common_chest: { name: 'Обычный сундук босса', nameKey: 'chest.name.boss_common_chest', icon: '📦', rarity: 'common', img: uiAsset('/images/ui/chest/boss_common_chest.webp') },
  boss_rare_chest: { name: 'Редкий сундук босса', nameKey: 'chest.name.boss_rare_chest', icon: '💎', rarity: 'rare', img: uiAsset('/images/ui/chest/boss_rare_chest.webp') },
  boss_epic_chest: { name: 'Эпический сундук босса', nameKey: 'chest.name.boss_epic_chest', icon: '👑', rarity: 'epic', img: uiAsset('/images/ui/chest/boss_epic_chest.webp') },
};

export const BOSS_CHEST_IDS = ['boss_common_chest', 'boss_rare_chest', 'boss_epic_chest'];

export const MATERIAL_RARITY_META = {
  common: { label: 'Обычный', labelKey: 'matRarity.common', color: '#8a939c', glow: 'rgba(138,147,156,0.35)' },
  rare: { label: 'Редкий', labelKey: 'matRarity.rare', color: '#b27cff', glow: 'rgba(178,124,255,0.45)' },
  epic: { label: 'Эпический', labelKey: 'matRarity.epic', color: '#f6cd5f', glow: 'rgba(246,205,95,0.45)' },
  // 1.9.2: событийная редкость — материалы, которые не падают из сундуков и не
  // участвуют в переплавке (осколок мирового босса).
  event: { label: 'Событие', labelKey: 'matRarity.event', color: '#e0533f', glow: 'rgba(224,83,63,0.45)' },
};

/** Crafting materials catalog (display). Server is source of truth for counts. */
export const CRAFT_MATERIALS = {
  iron_ore: { name: 'Железная руда', nameKey: 'material.name.iron_ore', icon: '⛏️', rarity: 'common', description: 'Сырая руда из шахт.', descriptionKey: 'material.desc.iron_ore' },
  wood_mat: { name: 'Древесина (мат.)', nameKey: 'material.name.wood_mat', icon: '🪵', rarity: 'common', description: 'Материал кузницы, не ресурс замка.', descriptionKey: 'material.desc.wood_mat' },
  stone_dust: { name: 'Каменная пыль', nameKey: 'material.name.stone_dust', icon: '🪨', rarity: 'common', description: 'Измельчённый камень.', descriptionKey: 'material.desc.stone_dust' },
  beast_leather: { name: 'Кожа зверя', nameKey: 'material.name.beast_leather', icon: '🦴', rarity: 'common', description: 'Шкура поверженного зверя.', descriptionKey: 'material.desc.beast_leather' },
  silver_shard: { name: 'Серебряный осколок', nameKey: 'material.name.silver_shard', icon: '🪙', rarity: 'rare', description: 'Осколок серебра.', descriptionKey: 'material.desc.silver_shard' },
  blood_crystal: { name: 'Кровавый кристалл', nameKey: 'material.name.blood_crystal', icon: '🔴', rarity: 'rare', description: 'Кристалл из сердца врага.', descriptionKey: 'material.desc.blood_crystal' },
  rune_shard: { name: 'Осколок руны', nameKey: 'material.name.rune_shard', icon: '📜', rarity: 'rare', description: 'Фрагмент древней руны.', descriptionKey: 'material.desc.rune_shard' },
  magic_essence: { name: 'Магическая эссенция', nameKey: 'material.name.magic_essence', icon: '✨', rarity: 'rare', description: 'Концентрированная магия.', descriptionKey: 'material.desc.magic_essence' },
  boss_heart: { name: 'Сердце босса', nameKey: 'material.name.boss_heart', icon: '❤️‍🔥', rarity: 'epic', description: 'Сердце поверженного повелителя.', descriptionKey: 'material.desc.boss_heart' },
  ancient_seal: { name: 'Древняя печать', nameKey: 'material.name.ancient_seal', icon: '🔏', rarity: 'epic', description: 'Печать забытой эпохи.', descriptionKey: 'material.desc.ancient_seal' },
  dragon_shard: { name: 'Осколок дракона', nameKey: 'material.name.dragon_shard', icon: '🐉', rarity: 'epic', description: 'Осколок чешуи дракона.', descriptionKey: 'material.desc.dragon_shard' },
  dark_relic: { name: 'Тёмная реликвия', nameKey: 'material.name.dark_relic', icon: '🗝️', rarity: 'epic', description: 'Артефакт из теней.', descriptionKey: 'material.desc.dark_relic' },
  world_boss_shard: { name: 'Осколок мирового босса', nameKey: 'material.name.world_boss_shard', icon: '🩸', rarity: 'event', description: 'Кристалл поверженного мирового босса. Хранится между сезонами.', descriptionKey: 'material.desc.world_boss_shard' },
  // 2.0.20: материалы заточки. Их не было в клиентском каталоге, хотя на
  // сервере они есть и падают игрокам — из-за этого ядра и камни не
  // показывались ни в рюкзаке, ни в админской выдаче (жалоба владельца:
  // «добавь в панель отправку ядра заточки, их там нет»).
  temper_core: { name: 'Закалочное ядро', nameKey: 'material.name.temper_core', icon: '🔥', rarity: 'epic', description: 'Валюта заточки: тратится на каждую попытку.', descriptionKey: 'material.desc.temper_core' },
  crimson_lot: { name: 'Багровый жребий', nameKey: 'material.name.crimson_lot', icon: '🎲', rarity: 'epic', description: 'Камень заточки: +10% к шансу, потолок 95%.', descriptionKey: 'material.desc.crimson_lot' },
  // Руна перековки — тоже жила только на сервере: игрок её получал, а в
  // рюкзаке не видел. Нашлось тестом синхронности каталогов.
  reforge_rune: { name: 'Руна перековки', nameKey: 'material.name.reforge_rune', icon: '⚒️', rarity: 'epic', description: 'Стирает память металла: позволяет перековать характеристики вещи.', descriptionKey: 'material.desc.reforge_rune' },
  oath_seal: { name: 'Печать зарока', nameKey: 'material.name.oath_seal', icon: '🛡️', rarity: 'legendary', description: 'Камень заточки: при провале уровень не падает, но шанс вдесятеро меньше.', descriptionKey: 'material.desc.oath_seal' },
  // Камень верной руки (2.0.22): без записи здесь материал не показывался ни в
  // рюкзаке, ни в каталоге — тест синхронности каталогов это и ловит.
  steady_hand_stone: { name: 'Камень верной руки', nameKey: 'material.name.steady_hand_stone', icon: '🎯', rarity: 'rare', description: '+10% к шансу удачной ковки. Кладётся один за попытку.', descriptionKey: 'material.desc.steady_hand_stone' },
};

export const CRAFTED_ITEM_META = {
  leather_armor: { name: 'Кожаная броня', nameKey: 'crafted.name.leather_armor', icon: '🦴', rarity: 'common', description: 'Расходник: +8% защита на 5 боёв.', descriptionKey: 'crafted.desc.leather_armor' },
  sharpening_stone: { name: 'Точильный камень', nameKey: 'crafted.name.sharpening_stone', icon: '🪨', rarity: 'common', description: 'Расходник: +10% урон на 5 боёв.', descriptionKey: 'crafted.desc.sharpening_stone' },
  blood_amulet: { name: 'Амулет крови', nameKey: 'crafted.name.blood_amulet', icon: '🩸', rarity: 'rare', description: 'Расходник: +12% макс. HP на 5 боёв.', descriptionKey: 'crafted.desc.blood_amulet' },
  rune_elixir: { name: 'Рунический эликсир', nameKey: 'crafted.name.rune_elixir', icon: '✨', rarity: 'rare', description: 'Расходник: +6% крит и +10% скорость атаки на 5 боёв.', descriptionKey: 'crafted.desc.rune_elixir' },
  hero_seal: { name: 'Печать героя', nameKey: 'crafted.name.hero_seal', icon: '🏅', rarity: 'epic', description: 'Расходник: +10% урон, защита и HP на 3 боя.', descriptionKey: 'crafted.desc.hero_seal' },
  dragon_bulwark: { name: 'Драконий оплот', nameKey: 'crafted.name.dragon_bulwark', icon: '🐉', rarity: 'epic', description: 'Расходник: +15% защита и +10% поглощение на 3 боя.', descriptionKey: 'crafted.desc.dragon_bulwark' },
};

export const MATERIAL_CRAFT_RECIPES = [
  {
    id: 'iron_sword',
    name: 'Железный меч',
    nameKey: 'recipe.name.iron_sword',
    icon: '⚔️',
    rarity: 'common',
    description: 'Простой, но надёжный клинок кузнеца.',
    descriptionKey: 'recipe.desc.iron_sword',
    outputType: 'equip',
    outputId: 'iron_sword',
    cost: { iron_ore: 10, wood_mat: 5 },
  },
  {
    id: 'leather_armor',
    name: 'Кожаная броня',
    nameKey: 'recipe.name.leather_armor',
    icon: '🦴',
    rarity: 'common',
    description: 'Лёгкая броня из шкуры зверя.',
    descriptionKey: 'recipe.desc.leather_armor',
    outputType: 'crafted',
    outputId: 'leather_armor',
    cost: { beast_leather: 8, wood_mat: 4 },
  },
  {
    id: 'sharpening_stone',
    name: 'Точильный камень',
    nameKey: 'recipe.name.sharpening_stone',
    icon: '🪨',
    rarity: 'common',
    description: 'Временно усиливает атаку героя.',
    descriptionKey: 'recipe.desc.sharpening_stone',
    outputType: 'crafted',
    outputId: 'sharpening_stone',
    cost: { stone_dust: 6, iron_ore: 4 },
  },
  {
    id: 'blood_amulet',
    name: 'Амулет крови',
    nameKey: 'recipe.name.blood_amulet',
    icon: '🩸',
    rarity: 'rare',
    description: 'Амулет, питающийся кровью врагов.',
    descriptionKey: 'recipe.desc.blood_amulet',
    outputType: 'crafted',
    outputId: 'blood_amulet',
    cost: { blood_crystal: 3, magic_essence: 5, silver_shard: 2 },
  },
  {
    id: 'rune_elixir',
    name: 'Рунический эликсир',
    nameKey: 'recipe.name.rune_elixir',
    icon: '✨',
    rarity: 'rare',
    description: 'Усиливает крит и скорость на одну сессию фарма.',
    descriptionKey: 'recipe.desc.rune_elixir',
    outputType: 'crafted',
    outputId: 'rune_elixir',
    cost: { rune_shard: 4, magic_essence: 3, blood_crystal: 2 },
  },
  {
    id: 'hero_seal',
    name: 'Печать героя',
    nameKey: 'recipe.name.hero_seal',
    icon: '🏅',
    rarity: 'epic',
    description: 'Древняя печать, усиливающая дух воина.',
    descriptionKey: 'recipe.desc.hero_seal',
    outputType: 'crafted',
    outputId: 'hero_seal',
    cost: { rune_shard: 5, ancient_seal: 1, magic_essence: 3 },
  },
  {
    id: 'dragon_bulwark',
    name: 'Драконий оплот',
    nameKey: 'recipe.name.dragon_bulwark',
    icon: '🐉',
    rarity: 'epic',
    description: 'Мощный защитный артефакт из осколков дракона.',
    descriptionKey: 'recipe.desc.dragon_bulwark',
    outputType: 'crafted',
    outputId: 'dragon_bulwark',
    cost: { dragon_shard: 2, boss_heart: 1, dark_relic: 1 },
  },
];

/** Types shown in the gear backpack grid (no hero cards / summons). */
export const BACKPACK_GEAR_TYPES = new Set(['equip', 'chest', 'material', 'crafted']);

export function isBackpackGearItem(item) {
  return item && BACKPACK_GEAR_TYPES.has(item.type);
}

export function filterBackpackGearGrid(slots) {
  if (!Array.isArray(slots)) return [];
  return slots.map((item) => (isBackpackGearItem(item) ? item : null));
}

/** Короткие подписи боевых статов для строки свойств предмета. */
// bossDamage — характеристика дополнительного слота перековки (1.9.71).
export const EQUIP_STAT_LABELS = {
  hp: 'HP', atk: 'ATK', def: 'DEF', spd: 'SPD', crit: 'CRIT', int: 'INT', bossDamage: '👹 DMG',
};

export function formatEquipBonus(bonus) {
  if (!bonus) return '';
  const labels = { hp: 'HP', atk: 'ATK', def: 'DEF', spd: 'SPD', crit: 'CRIT', int: 'INT', str: 'ATK', sta: 'HP', agi: 'SPD', acc: 'CRIT' };
  const order = ['hp', 'atk', 'def', 'spd', 'crit', 'int', 'str', 'sta', 'agi', 'acc'];
  const seen = new Set();
  const parts = [];
  for (const k of order) {
    const v = Number(bonus[k]) || 0;
    if (v <= 0) continue;
    const label = labels[k] || k.toUpperCase();
    if (seen.has(label)) continue;
    seen.add(label);
    parts.push(`+${v}${k === 'crit' ? '%' : ''} ${label}`);
  }
  return parts.join(' · ');
}

export function formatEquipBonusRange(range) {
  if (!range) return '';
  const labels = { hp: 'HP', atk: 'ATK', def: 'DEF', spd: 'SPD', crit: 'CRIT', int: 'INT' };
  return Object.entries(range)
    .filter(([, pair]) => Array.isArray(pair) && (Number(pair[0]) > 0 || Number(pair[1]) > 0))
    .map(([k, [lo, hi]]) => {
      const suffix = k === 'crit' ? '%' : '';
      return lo === hi
        ? `+${lo}${suffix} ${labels[k] || k}`
        : `+${lo}–${hi}${suffix} ${labels[k] || k}`;
    })
    .join(' · ');
}

export function formatEquipSpecial(special) {
  if (!special?.type) return null;
  const pct = Math.round((special.value || 0) * 100);
  return `+${pct}% ${EQUIP_SPECIAL_LABELS[special.type] || special.type}`;
}

export function parseBackpackKey(key) {
  const idx = key.indexOf(':');
  if (idx < 0) return { type: 'misc', id: key };
  return { type: key.slice(0, idx), id: key.slice(idx + 1) };
}

export function cardCountFromBackpack(backpackItems, templateId) {
  if (!backpackItems) return 0;
  return backpackItems[`card:${templateId}`] || 0;
}

export function legacyBackpackFromItems(backpackItems) {
  const out = {};
  if (!backpackItems) return out;
  for (const [key, count] of Object.entries(backpackItems)) {
    if (count <= 0) continue;
    const { type, id } = parseBackpackKey(key);
    if (type === 'card') out[id] = count;
  }
  return out;
}

export function resolveBackpackItemDisplay(item, { heroesCatalog, heroLocal, equipmentCatalog, equipmentRolls, craftConfig } = {}) {
  if (!item) return null;
  const { type, id, count } = item;
  const base = BACKPACK_ITEM_META[type] || { label: 'Предмет', icon: '📦', color: '#9aa3ad' };
  const materialsCatalog = craftConfig?.materials;
  const craftedCatalog = craftConfig?.craftedItems;

  if (type === 'card') {
    const cat = heroesCatalog?.find((h) => h.templateId === id);
    const local = heroLocal?.[id] || {};
    return {
      ...base,
      name: cat?.name || id,
      subtitle: 'Карта героя',
      subtitleKey: 'backpack.sub.card',
      image: local.portrait || cat?.image || '/images/heroes/placeholder.png',
      canDestroy: cat && !['gold', 'legendary', 'mythic', 'epic'].includes(cat.rarity),
      destroyType: 'card',
      destroyId: id,
    };
  }

  if (type === 'equip') {
    // 1.9.71: в инвентаре лежит itemUid ЭКЗЕМПЛЯРА, а рецепт записан в ролле.
    // Старые ключи (сам recipeId) тоже понимаем — профиль мог не пройти
    // миграцию, и предмет не должен исчезать с экрана из-за этого.
    const roll = equipmentRolls?.[id] || null;
    const recipeId = roll?.recipeId || id;
    const recipe = equipmentCatalog?.find((r) => r.id === recipeId)
      || EQUIPMENT_CATALOG_LOCAL.find((r) => r.id === recipeId);
    const rarity = recipe?.rarity || 'common';
    const rarityMeta = EQUIP_RARITY_META[rarity] || EQUIP_RARITY_META.common;
    const slotMeta = EQUIP_SLOT_META[recipe?.slot] || { icon: '⚔️', name: 'Снаряжение' };
    // Свойства предмета живут в roll.props (плоского bonus у ролла нет).
    //
    // 2.0.17: свойства снова в ЗНАЧЕНИЯХ, и «%» дописывается только там, где
    // свойство и правда процентное — старые роллы v3 и крит. Условие раньше
    // требовало хотя бы одного процентного свойства, поэтому у новых вещей
    // подпись пропадала целиком: игрок видел предмет без характеристик.
    const bonusFromRoll = roll?.bonus;
    const percentText = Array.isArray(roll?.props) && roll.props.length
      ? roll.props.map((pr) => `${pr.display || `+${pr.value}${pr.isPercent ? '%' : ''}`} ${EQUIP_STAT_LABELS[pr.key] || pr.key.toUpperCase()}`).join(' · ')
      : '';
    // Спец-свойства отключены: recipe.special вырезан из каталога на бэкенде,
    // roll.specialProp всегда null — блока спец-свойства в деталях предмета нет.
    return {
      ...base,
      id,
      recipeId,
      recipe,
      roll,
      name: recipe?.name || recipeId,
      nameKey: `equip.name.${recipeId}`,
      subtitle: slotMeta.name,
      subtitleKey: slotMeta.nameKey || 'backpack.sub.equip',
      slotIcon: slotMeta.icon,
      image: recipe ? equipImageSrc(recipe) : equipAsset(recipeId),
      rarity,
      rarityLabel: rarityMeta.label,
      rarityLabelKey: rarityMeta.labelKey,
      rarityColor: rarityMeta.color,
      rarityGlow: rarityMeta.glow,
      reqLevel: recipe?.reqLevel,
      bonusText: percentText || (bonusFromRoll ? formatEquipBonus(bonusFromRoll) : ''),
      specialText: roll?.specialProp ? `${roll.specialProp.display} ${roll.specialProp.label}` : '',
      specialType: null,
      specialPct: null,
      power: roll?.power || 0,
      canDestroy: false,
      isEquipment: true,
    };
  }

  if (type === 'chest') {
    const cm = CHEST_META[id] || { name: id, icon: '🎁' };
    const rarityMeta = cm.rarity ? MATERIAL_RARITY_META[cm.rarity] : null;
    return {
      ...base,
      name: cm.name,
      nameKey: cm.nameKey,
      subtitle: 'Сундук',
      subtitleKey: 'backpack.sub.chest',
      image: cm.img || (BOSS_CHEST_IDS.includes(id) ? uiAsset(`/images/ui/chest/${id}.webp`) : null),
      rarity: cm.rarity,
      rarityLabel: rarityMeta?.label,
      rarityLabelKey: rarityMeta?.labelKey,
      rarityColor: rarityMeta?.color,
      rarityGlow: rarityMeta?.glow,
    };
  }

  if (type === 'crafted') {
    const ci = craftedCatalog?.[id] || CRAFTED_ITEM_META[id] || { name: id, icon: '✨', rarity: 'common' };
    const rarityMeta = MATERIAL_RARITY_META[ci.rarity] || MATERIAL_RARITY_META.common;
    return {
      ...base,
      name: ci.name,
      nameKey: ci.nameKey || `crafted.name.${id}`,
      subtitle: 'Созданный предмет',
      subtitleKey: 'backpack.sub.crafted',
      image: ci.image ? uiAsset(ci.image) : craftedAsset(id),
      emoji: ci.icon,
      canDestroy: false,
      rarity: ci.rarity,
      rarityLabel: rarityMeta.label,
      rarityLabelKey: rarityMeta.labelKey,
      rarityColor: rarityMeta.color,
      rarityGlow: rarityMeta.glow,
      description: ci.description,
      descriptionKey: ci.descriptionKey,
    };
  }

  if (type === 'material') {
    const mm = materialsCatalog?.[id] || CRAFT_MATERIALS[id] || { name: id, icon: '🧪', rarity: 'common' };
    const rarityMeta = MATERIAL_RARITY_META[mm.rarity] || MATERIAL_RARITY_META.common;
    return {
      ...base,
      name: mm.name,
      nameKey: mm.nameKey || `material.name.${id}`,
      subtitle: 'Материал',
      subtitleKey: 'backpack.sub.material',
      image: mm.image ? uiAsset(mm.image) : materialAsset(id),
      emoji: mm.icon,
      canDestroy: false,
      rarity: mm.rarity,
      rarityLabel: rarityMeta.label,
      rarityLabelKey: rarityMeta.labelKey,
      rarityColor: rarityMeta.color,
      rarityGlow: rarityMeta.glow,
    };
  }

  if (type === 'summon') {
    return {
      ...base,
      name: 'Карта призыва',
      nameKey: 'resources.summonCards',
      subtitle: 'Призыв',
      subtitleKey: 'backpack.sub.summon',
      image: uiAsset('/images/ui/res/res-summon-card.png'),
      canDestroy: false,
    };
  }

  return { ...base, name: id, subtitle: type, canDestroy: false };
}
