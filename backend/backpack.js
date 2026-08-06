/** Unified backpack inventory — stacked items keyed as "type:id". */
const BACKPACK_DEFAULT_SLOTS = 40;

function itemKey(type, id) {
  return `${type}:${id}`;
}

function parseItemKey(key) {
  const idx = key.indexOf(':');
  if (idx < 0) return { type: 'misc', id: key };
  return { type: key.slice(0, idx), id: key.slice(idx + 1) };
}

function ensureBackpackItems(user) {
  if (!user.backpackItems) user.backpackItems = {};

  if (user.backpack && typeof user.backpack === 'object') {
    for (const [tid, count] of Object.entries(user.backpack)) {
      if (count > 0) {
        const k = itemKey('card', tid);
        user.backpackItems[k] = (user.backpackItems[k] || 0) + count;
      }
    }
    delete user.backpack;
  }

  if (!user._backpackEquipSynced && Array.isArray(user.equipmentInventory)) {
    for (const rid of user.equipmentInventory) {
      const k = itemKey('equip', rid);
      user.backpackItems[k] = (user.backpackItems[k] || 0) + 1;
    }
    user._backpackEquipSynced = true;
  }
}

const BACKPACK_GEAR_TYPES = new Set(['equip', 'chest', 'material', 'crafted']);

function isGearBackpackType(type) {
  return BACKPACK_GEAR_TYPES.has(type);
}

/** Slots occupied by gear/material/chest items in the backpack grid. */
function backpackUsedSlots(user) {
  ensureBackpackItems(user);
  return Object.entries(user.backpackItems)
    .filter(([, c]) => c > 0)
    .filter(([key]) => isGearBackpackType(parseItemKey(key).type))
    .length;
}

function backpackAddItem(user, type, id, count = 1) {
  ensureBackpackItems(user);
  const k = itemKey(type, id);
  const isNew = !(user.backpackItems[k] > 0);
  if (isGearBackpackType(type) && isNew && backpackUsedSlots(user) >= (user.backpackSlots || BACKPACK_DEFAULT_SLOTS)) {
    return { ok: false, full: true };
  }
  user.backpackItems[k] = (user.backpackItems[k] || 0) + count;
  return { ok: true };
}

/**
 * Есть ли место под ЕЩЁ ОДИН новый предмет снаряжения (1.9.71).
 *
 * С экземплярами каждый скованный меч занимает свою ячейку, поэтому проверять
 * место нужно ДО списания ресурсов — иначе игрок платит и получает «рюкзак
 * полон». Раньше проверка держалась на том, что предмет один на рецепт.
 */
function backpackHasGearSpace(user) {
  ensureBackpackItems(user);
  return backpackUsedSlots(user) < (user.backpackSlots || BACKPACK_DEFAULT_SLOTS);
}

function backpackRemoveItem(user, type, id, count = 1) {
  ensureBackpackItems(user);
  const k = itemKey(type, id);
  const have = user.backpackItems[k] || 0;
  if (have < count) return false;
  const next = have - count;
  if (next <= 0) delete user.backpackItems[k];
  else user.backpackItems[k] = next;
  return true;
}

function backpackCount(user, type, id) {
  ensureBackpackItems(user);
  return user.backpackItems[itemKey(type, id)] || 0;
}

/** Legacy map { templateId: count } for hero cards only. */
function legacyCardBackpack(user) {
  ensureBackpackItems(user);
  const out = {};
  for (const [key, count] of Object.entries(user.backpackItems)) {
    if (count <= 0) continue;
    const { type, id } = parseItemKey(key);
    if (type === 'card') out[id] = count;
  }
  return out;
}

function getBackpackGrid(user) {
  ensureBackpackItems(user);
  const max = user.backpackSlots || BACKPACK_DEFAULT_SLOTS;
  const entries = Object.entries(user.backpackItems)
    .filter(([, c]) => c > 0)
    .map(([key, count]) => ({ key, count, ...parseItemKey(key) }))
    .filter((e) => isGearBackpackType(e.type))
    .sort((a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id));

  const slots = Array.from({ length: max }, (_, i) => entries[i] || null);
  return { slots, used: entries.length, max, entries };
}

function migrateUserBackpack(user) {
  if (user.backpackSlots === undefined) user.backpackSlots = BACKPACK_DEFAULT_SLOTS;
  ensureBackpackItems(user);
}

module.exports = {
  BACKPACK_DEFAULT_SLOTS,
  itemKey,
  parseItemKey,
  ensureBackpackItems,
  backpackUsedSlots,
  backpackAddItem,
  backpackHasGearSpace,
  backpackRemoveItem,
  backpackCount,
  legacyCardBackpack,
  getBackpackGrid,
  migrateUserBackpack,
};
