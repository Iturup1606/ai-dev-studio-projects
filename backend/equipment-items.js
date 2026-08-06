/**
 * Предметы экипировки как ЭКЗЕМПЛЯРЫ (1.9.71).
 *
 * До этой версии снаряжение ключевалось идентификатором РЕЦЕПТА: в
 * equipmentInventory лежал `iron_sword`, в equipmentRolls — ролл под тем же
 * ключом, в hero.gear — снова он. Отсюда прямое следствие: второй такой же меч
 * было некуда положить, и крафт отвечал «Такой предмет уже создан». Игрок не
 * мог выковать два кольца или перековывать запасной комплект.
 *
 * Теперь ключ — itemUid экземпляра, а рецепт записан внутри ролла (roll.recipeId).
 * Мечей может быть сколько угодно, у каждого свои характеристики, своя ковка и
 * своя перековка.
 *
 * Переезд одноразовый и идемпотентный: migrateEquipmentToUids переписывает
 * инвентарь, роллы, уровни ковки, рюкзак и ссылки hero.gear, после чего ставит
 * флаг. Предметы игроков при этом не теряются — uid берётся из самого ролла
 * (он там был с 1.4.2), а если ролла нет, генерируется новый.
 */

const { RECIPE_BY_ID } = require('./equipment-data');

function newItemUid() {
  return `eq_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Идентификатор рецепта для предмета из инвентаря.
 *
 * Понимает оба вида ключей: uid экземпляра (актуальный) и голый recipeId
 * (профиль, до которого миграция ещё не дошла, — например при чтении чужого
 * снапшота). Возвращает null, если предмет не опознан.
 */
function recipeIdOf(user, itemId) {
  const fromRoll = user?.equipmentRolls?.[itemId]?.recipeId;
  if (fromRoll && RECIPE_BY_ID[fromRoll]) return fromRoll;
  return RECIPE_BY_ID[itemId] ? itemId : null;
}

/** Рецепт предмета из инвентаря (или null). */
function recipeOf(user, itemId) {
  const recipeId = recipeIdOf(user, itemId);
  return recipeId ? RECIPE_BY_ID[recipeId] : null;
}

/** Все экземпляры игрока: [{ itemUid, recipeId, roll }]. */
function ownedItems(user) {
  return (user?.equipmentInventory || [])
    .map((itemUid) => {
      const recipeId = recipeIdOf(user, itemUid);
      return recipeId ? { itemUid, recipeId, roll: user.equipmentRolls?.[itemUid] || null } : null;
    })
    .filter(Boolean);
}

/** Занят ли предмет героем — и каким. */
function heroWearing(user, itemUid) {
  return (user?.heroes || []).find(
    (h) => h && Object.values(h.gear || {}).includes(itemUid),
  ) || null;
}

/**
 * Одноразовый переезд профиля на экземпляры.
 * Возвращает true, если что-то переписали.
 */
function migrateEquipmentToUids(user) {
  if (!user || user.equipUidMigrated) return false;
  user.equipUidMigrated = true;

  const inventory = Array.isArray(user.equipmentInventory) ? user.equipmentInventory : [];
  const rolls = (user.equipmentRolls && typeof user.equipmentRolls === 'object') ? user.equipmentRolls : {};
  const forgeLevels = (user.forgeLevels && typeof user.forgeLevels === 'object') ? user.forgeLevels : {};

  const uidByRecipe = {};
  const nextInventory = [];
  const nextRolls = {};
  const nextForge = {};

  for (const id of inventory) {
    // Уже uid (повторный прогон на профиле, где миграция шла частично) —
    // оставляем как есть, лишь бы ролл знал свой рецепт.
    if (!RECIPE_BY_ID[id]) {
      const roll = rolls[id];
      if (roll?.recipeId && RECIPE_BY_ID[roll.recipeId]) {
        nextInventory.push(id);
        nextRolls[id] = roll;
        if (forgeLevels[id]) nextForge[id] = forgeLevels[id];
      }
      continue;
    }
    const roll = rolls[id] || null;
    const uid = roll?.itemUid || newItemUid();
    uidByRecipe[id] = uid;
    nextInventory.push(uid);
    nextRolls[uid] = { ...(roll || {}), itemUid: uid, recipeId: id };
    // Уровень ковки принадлежит экземпляру, а не рецепту, — переносим вместе.
    if (forgeLevels[id]) nextForge[uid] = forgeLevels[id];
  }

  user.equipmentInventory = nextInventory;
  user.equipmentRolls = nextRolls;
  user.forgeLevels = nextForge;

  // Ссылки надетых предметов.
  for (const hero of user.heroes || []) {
    if (!hero || typeof hero !== 'object' || !hero.gear) continue;
    for (const [slot, id] of Object.entries(hero.gear)) {
      if (id && uidByRecipe[id]) hero.gear[slot] = uidByRecipe[id];
    }
  }

  // Рюкзак: ключи equip:<recipeId> → equip:<uid>.
  if (user.backpackItems && typeof user.backpackItems === 'object') {
    for (const key of Object.keys(user.backpackItems)) {
      if (!key.startsWith('equip:')) continue;
      const id = key.slice('equip:'.length);
      delete user.backpackItems[key];
      if (uidByRecipe[id]) user.backpackItems[`equip:${uidByRecipe[id]}`] = 1;
      else if (nextRolls[id]) user.backpackItems[key] = 1;
    }
  }

  return true;
}

module.exports = {
  newItemUid,
  recipeIdOf,
  recipeOf,
  ownedItems,
  heroWearing,
  migrateEquipmentToUids,
};
