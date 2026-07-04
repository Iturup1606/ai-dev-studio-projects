/** Display metadata for unified backpack item types. */

export const BACKPACK_ITEM_META = {
  card: { label: 'Карта героя', icon: '🃏', color: '#b27cff' },
  equip: { label: 'Снаряжение', icon: '⚔️', color: '#c9a227' },
  chest: { label: 'Сундук', icon: '🎁', color: '#e8b94d' },
  material: { label: 'Материал', icon: '🧪', color: '#6fcf97' },
  summon: { label: 'Призыв', icon: '✨', color: '#7b7bff' },
};

export const EQUIP_SLOT_META = {
  weapon: { icon: '⚔️', name: 'Оружие' },
  armor: { icon: '🛡️', name: 'Броня' },
  helm: { icon: '⛑️', name: 'Шлем' },
  boots: { icon: '👢', name: 'Сапоги' },
  ring: { icon: '💍', name: 'Кольцо' },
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
  wood: { name: 'Деревянный сундук', icon: '🪵' },
  stone: { name: 'Каменный сундук', icon: '🪨' },
  gold: { name: 'Золотой сундук', icon: '🪙' },
  iron: { name: 'Железный сундук', icon: '⚙️' },
  crystal: { name: 'Хрустальный сундук', icon: '💎' },
  hero: { name: 'Сундук героя', icon: '🎴' },
};

export const MATERIAL_META = {
  iron: { name: 'Железный слиток', icon: '⚙️' },
  dust: { name: 'Пыль героев', icon: '🧪' },
  shard: { name: 'Осколок души', icon: '💠' },
  essence: { name: 'Эссенция', icon: '🔮' },
};

/** Types shown in the gear backpack grid (no hero cards / summons). */
export const BACKPACK_GEAR_TYPES = new Set(['equip', 'chest', 'material']);

export function isBackpackGearItem(item) {
  return item && BACKPACK_GEAR_TYPES.has(item.type);
}

export function filterBackpackGearGrid(slots) {
  if (!Array.isArray(slots)) return [];
  return slots.map((item) => (isBackpackGearItem(item) ? item : null));
}

const EQUIP_IMG_VER = '5';

export function equipImageSrc(recipe) {
  if (!recipe) return '';
  const base = recipe.image || `/images/equipment/${recipe.id}.png`;
  return `${base}?v=${EQUIP_IMG_VER}`;
}

export function formatEquipBonus(bonus) {
  if (!bonus) return '';
  return Object.entries(bonus).map(([k, v]) => `+${v} ${k.toUpperCase()}`).join(' · ');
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

export function resolveBackpackItemDisplay(item, { heroesCatalog, heroLocal, equipmentCatalog }) {
  if (!item) return null;
  const { type, id, count } = item;
  const base = BACKPACK_ITEM_META[type] || { label: 'Предмет', icon: '📦', color: '#9aa3ad' };

  if (type === 'card') {
    const cat = heroesCatalog?.find((h) => h.templateId === id);
    const local = heroLocal?.[id] || {};
    return {
      ...base,
      name: cat?.name || id,
      subtitle: 'Карта героя',
      image: local.portrait || cat?.image || `/images/heroes/${id}.png`,
      canDestroy: cat && cat.rarity !== 'gold' && cat.rarity !== 'legendary',
      destroyType: 'card',
      destroyId: id,
    };
  }

  if (type === 'equip') {
    const recipe = equipmentCatalog?.find((r) => r.id === id);
    const rarity = recipe?.rarity || 'common';
    const rarityMeta = EQUIP_RARITY_META[rarity] || EQUIP_RARITY_META.common;
    const slotMeta = EQUIP_SLOT_META[recipe?.slot] || { icon: '⚔️', name: 'Снаряжение' };
    return {
      ...base,
      name: recipe?.name || id,
      subtitle: slotMeta.name,
      slotIcon: slotMeta.icon,
      image: recipe ? equipImageSrc(recipe) : `/images/equipment/${id}.png`,
      rarity,
      rarityLabel: rarityMeta.label,
      rarityColor: rarityMeta.color,
      rarityGlow: rarityMeta.glow,
      reqLevel: recipe?.reqLevel,
      bonusText: formatEquipBonus(recipe?.bonus),
      specialText: formatEquipSpecial(recipe?.special),
      canDestroy: false,
      isEquipment: true,
    };
  }

  if (type === 'chest') {
    const cm = CHEST_META[id] || { name: id, icon: '🎁' };
    return {
      ...base,
      name: cm.name,
      subtitle: 'Сундук',
      image: null,
      emoji: cm.icon,
      canDestroy: false,
    };
  }

  if (type === 'material') {
    const mm = MATERIAL_META[id] || { name: id, icon: '🧪' };
    return {
      ...base,
      name: mm.name,
      subtitle: 'Материал',
      image: null,
      emoji: mm.icon,
      canDestroy: false,
    };
  }

  if (type === 'summon') {
    return {
      ...base,
      name: 'Карта призыва',
      subtitle: 'Призыв',
      image: '/images/ui/res/res-summon-card.png',
      canDestroy: false,
    };
  }

  return { ...base, name: id, subtitle: type, canDestroy: false };
}
