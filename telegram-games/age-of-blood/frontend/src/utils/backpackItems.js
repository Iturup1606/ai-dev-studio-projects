/** Display metadata for unified backpack item types. */
import { uiAsset, equipAsset, materialAsset, craftedAsset } from './imageAssets';
import EQUIPMENT_CATALOG_LOCAL from '../data/equipment.json';

const EQUIP_IMG_VER = '6';

export function equipImageSrc(recipe) {
  if (!recipe) return '';
  return equipAsset(recipe).replace(/\?v=[^&]+/, `?v=${EQUIP_IMG_VER}`);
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
  weapon: { icon: '⚔️', name: 'Оружие' },
  armor: { icon: '🛡️', name: 'Броня' },
  helm: { icon: '⛑️', name: 'Шлем' },
  boots: { icon: '👢', name: 'Сапоги' },
  ring: { icon: '💍', name: 'Кольцо' },
};

export const EQUIP_SELL_GOLD = {
  common: 400,
  rare: 1200,
  epic: 3200,
  legendary: 9000,
};

export const EQUIP_RARITY_META = {
  common: { label: 'Обычное', color: '#9aa3ad', glow: 'rgba(154,163,173,0.35)' },
  rare: { label: 'Редкое', color: '#5aa7e0', glow: 'rgba(90,167,224,0.4)' },
  epic: { label: 'Эпическое', color: '#f6cd5f', glow: 'rgba(246,205,95,0.45)' },
  legendary: { label: 'Легендарное', color: '#c0392b', glow: 'rgba(192,57,43,0.5)' },
};

export const EQUIP_SPECIAL_LABELS = {
  critDamage: 'Крит. урон',
  attackSpeed: 'Скорость атаки',
  finalDamage: 'Финальный урон',
  damageAbsorb: 'Поглощение урона',
};

export const CHEST_META = {
  wood: { name: 'Деревянный сундук', icon: '🪵', img: uiAsset('/images/ui/chest/chest-wood.webp') },
  stone: { name: 'Каменный сундук', icon: '🪨', img: uiAsset('/images/ui/chest/chest-wood.webp') },
  gold: { name: 'Золотой сундук', icon: '🪙', img: uiAsset('/images/ui/chest/chest-gold.webp') },
  iron: { name: 'Железный сундук', icon: '⚙️', img: uiAsset('/images/ui/chest/chest-iron.webp') },
  crystal: { name: 'Хрустальный сундук', icon: '💎' },
  hero: { name: 'Сундук героя', icon: '🎴' },
  boss_common_chest: { name: 'Обычный сундук босса', icon: '📦', rarity: 'common', img: uiAsset('/images/ui/chest/boss_common_chest.webp') },
  boss_rare_chest: { name: 'Редкий сундук босса', icon: '💎', rarity: 'rare', img: uiAsset('/images/ui/chest/boss_rare_chest.webp') },
  boss_epic_chest: { name: 'Эпический сундук босса', icon: '👑', rarity: 'epic', img: uiAsset('/images/ui/chest/boss_epic_chest.webp') },
};

export const BOSS_CHEST_IDS = ['boss_common_chest', 'boss_rare_chest', 'boss_epic_chest'];

export const MATERIAL_RARITY_META = {
  common: { label: 'Обычный', color: '#9aa3ad', glow: 'rgba(154,163,173,0.35)' },
  rare: { label: 'Редкий', color: '#5aa7e0', glow: 'rgba(90,167,224,0.4)' },
  epic: { label: 'Эпический', color: '#f6cd5f', glow: 'rgba(246,205,95,0.45)' },
};

/** Crafting materials catalog (display). Server is source of truth for counts. */
export const CRAFT_MATERIALS = {
  iron_ore: { name: 'Железная руда', icon: '⛏️', rarity: 'common', description: 'Сырая руда из шахт.' },
  wood_mat: { name: 'Древесина (мат.)', icon: '🪵', rarity: 'common', description: 'Материал кузницы, не ресурс замка.' },
  stone_dust: { name: 'Каменная пыль', icon: '🪨', rarity: 'common', description: 'Измельчённый камень.' },
  beast_leather: { name: 'Кожа зверя', icon: '🦴', rarity: 'common', description: 'Шкура поверженного зверя.' },
  silver_shard: { name: 'Серебряный осколок', icon: '🪙', rarity: 'rare', description: 'Осколок серебра.' },
  blood_crystal: { name: 'Кровавый кристалл', icon: '🔴', rarity: 'rare', description: 'Кристалл из сердца врага.' },
  rune_shard: { name: 'Осколок руны', icon: '📜', rarity: 'rare', description: 'Фрагмент древней руны.' },
  magic_essence: { name: 'Магическая эссенция', icon: '✨', rarity: 'rare', description: 'Концентрированная магия.' },
  boss_heart: { name: 'Сердце босса', icon: '❤️‍🔥', rarity: 'epic', description: 'Сердце поверженного повелителя.' },
  ancient_seal: { name: 'Древняя печать', icon: '🔏', rarity: 'epic', description: 'Печать забытой эпохи.' },
  dragon_shard: { name: 'Осколок дракона', icon: '🐉', rarity: 'epic', description: 'Осколок чешуи дракона.' },
  dark_relic: { name: 'Тёмная реликвия', icon: '🗝️', rarity: 'epic', description: 'Артефакт из теней.' },
};

export const CRAFTED_ITEM_META = {
  leather_armor: { name: 'Кожаная броня', icon: '🦴', rarity: 'common', description: 'Расходник: +8% защита на 5 боёв.' },
  sharpening_stone: { name: 'Точильный камень', icon: '🪨', rarity: 'common', description: 'Расходник: +10% урон на 5 боёв.' },
  blood_amulet: { name: 'Амулет крови', icon: '🩸', rarity: 'rare', description: 'Расходник: +12% макс. HP на 5 боёв.' },
  rune_elixir: { name: 'Рунический эликсир', icon: '✨', rarity: 'rare', description: 'Расходник: +6% крит и +10% скорость атаки на 5 боёв.' },
  hero_seal: { name: 'Печать героя', icon: '🏅', rarity: 'epic', description: 'Расходник: +10% урон, защита и HP на 3 боя.' },
  dragon_bulwark: { name: 'Драконий оплот', icon: '🐉', rarity: 'epic', description: 'Расходник: +15% защита и +10% поглощение на 3 боя.' },
};

export const MATERIAL_CRAFT_RECIPES = [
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

/** Types shown in the gear backpack grid (no hero cards / summons). */
export const BACKPACK_GEAR_TYPES = new Set(['equip', 'chest', 'material', 'crafted']);

export function isBackpackGearItem(item) {
  return item && BACKPACK_GEAR_TYPES.has(item.type);
}

export function filterBackpackGearGrid(slots) {
  if (!Array.isArray(slots)) return [];
  return slots.map((item) => (isBackpackGearItem(item) ? item : null));
}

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
      image: local.portrait || cat?.image || '/images/heroes/placeholder.png',
      canDestroy: cat && !['gold', 'legendary', 'mythic', 'epic'].includes(cat.rarity),
      destroyType: 'card',
      destroyId: id,
    };
  }

  if (type === 'equip') {
    const recipe = equipmentCatalog?.find((r) => r.id === id)
      || EQUIPMENT_CATALOG_LOCAL.find((r) => r.id === id);
    const roll = equipmentRolls?.[id] || null;
    const rarity = recipe?.rarity || 'common';
    const rarityMeta = EQUIP_RARITY_META[rarity] || EQUIP_RARITY_META.common;
    const slotMeta = EQUIP_SLOT_META[recipe?.slot] || { icon: '⚔️', name: 'Снаряжение' };
    const bonusFromRoll = roll?.bonus;
    return {
      ...base,
      id,
      recipe,
      roll,
      name: recipe?.name || id,
      subtitle: slotMeta.name,
      slotIcon: slotMeta.icon,
      image: recipe ? equipImageSrc(recipe) : equipAsset(id),
      rarity,
      rarityLabel: rarityMeta.label,
      rarityColor: rarityMeta.color,
      rarityGlow: rarityMeta.glow,
      reqLevel: recipe?.reqLevel,
      bonusText: bonusFromRoll ? formatEquipBonus(bonusFromRoll) : '',
      specialText: roll?.specialProp ? `${roll.specialProp.display} ${roll.specialProp.label}` : formatEquipSpecial(recipe?.special),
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
      subtitle: 'Сундук',
      image: cm.img || (BOSS_CHEST_IDS.includes(id) ? uiAsset(`/images/ui/chest/${id}.webp`) : null),
      rarity: cm.rarity,
      rarityLabel: rarityMeta?.label,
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
      subtitle: 'Созданный предмет',
      image: ci.image ? uiAsset(ci.image) : craftedAsset(id),
      emoji: ci.icon,
      canDestroy: false,
      rarity: ci.rarity,
      rarityLabel: rarityMeta.label,
      rarityColor: rarityMeta.color,
      rarityGlow: rarityMeta.glow,
      description: ci.description,
    };
  }

  if (type === 'material') {
    const mm = materialsCatalog?.[id] || CRAFT_MATERIALS[id] || { name: id, icon: '🧪', rarity: 'common' };
    const rarityMeta = MATERIAL_RARITY_META[mm.rarity] || MATERIAL_RARITY_META.common;
    return {
      ...base,
      name: mm.name,
      subtitle: 'Материал',
      image: mm.image ? uiAsset(mm.image) : materialAsset(id),
      emoji: mm.icon,
      canDestroy: false,
      rarity: mm.rarity,
      rarityLabel: rarityMeta.label,
      rarityColor: rarityMeta.color,
      rarityGlow: rarityMeta.glow,
    };
  }

  if (type === 'summon') {
    return {
      ...base,
      name: 'Карта призыва',
      subtitle: 'Призыв',
      image: uiAsset('/images/ui/res/res-summon-card.png'),
      canDestroy: false,
    };
  }

  return { ...base, name: id, subtitle: type, canDestroy: false };
}
