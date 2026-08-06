/**
 * Персональная экипировка героев (1.7.0).
 *
 * Раньше был единый комплект лорда (user.equipped = { slot: recipeId }),
 * который усиливал ВЕСЬ отряд. Теперь предмет надевается на конкретного
 * героя: hero.gear = { <slot>: recipeId | null }, где recipeId — ключ ролла
 * в user.equipmentRolls (на один рецепт существует максимум один предмет).
 * Бонусы предмета применяются только к носящему бойцу
 * (applyEquipmentToTeam в server.js).
 *
 * Чистая логика без Express — роуты и боевой пайплайн в server.js.
 */
const { CRAFT_RECIPES, RECIPE_BY_ID } = require('./equipment-data');
const { recipeOf } = require('./equipment-items');

// Слоты — все типы slot из каталога кузницы (weapon/armor/helm/boots/ring),
// единый источник правды — equipment-data.
const GEAR_SLOTS = Object.freeze([...new Set(CRAFT_RECIPES.map((r) => r.slot))]);

function emptyGear() {
  return Object.fromEntries(GEAR_SLOTS.map((slot) => [slot, null]));
}

/**
 * Нормализует hero.gear у всех героев игрока:
 * - форма объекта со всеми слотами (null = пусто);
 * - ссылка валидна: рецепт существует, слот совпадает, предмет есть
 *   в equipmentInventory/equipmentRolls игрока;
 * - один предмет не может быть надет на двух героев — дубль вычищается
 *   (первый носитель по порядку ростера сохраняет предмет).
 */
function ensureHeroGear(user) {
  if (!user || !Array.isArray(user.heroes)) return;
  const inventory = new Set(user.equipmentInventory || []);
  const rolls = user.equipmentRolls || {};
  const taken = new Set();
  for (const hero of user.heroes) {
    if (!hero || typeof hero !== 'object') continue;
    const raw = (hero.gear && typeof hero.gear === 'object') ? hero.gear : {};
    const gear = emptyGear();
    for (const slot of GEAR_SLOTS) {
      const id = raw[slot] || null;
      if (!id) continue;
      // 1.9.71: в hero.gear лежит itemUid экземпляра, рецепт достаём из ролла.
      const recipe = recipeOf(user, id);
      if (!recipe || recipe.slot !== slot) continue;
      if (!inventory.has(id) || !rolls[id]) continue;
      if (taken.has(id)) continue; // дубль между героями — снимаем
      taken.add(id);
      gear[slot] = id;
    }
    hero.gear = gear;
  }
}

/**
 * Одноразовая миграция 1.7.0: комплект лорда расформирован. Сами предметы
 * и так лежат в рюкзаке (equipmentInventory/backpackItems) — user.equipped
 * был лишь ссылками «надето на лорда», поэтому просто обнуляем их.
 * Возвращает true, если миграция только что выполнена.
 */
function migrateLordGearV1(user) {
  if (!user || user.gearMigratedV1) return false;
  user.gearMigratedV1 = true;
  user.equipped = {};
  return true;
}

function findHero(user, heroUid) {
  return (user.heroes || []).find((h) => h && h.uid === heroUid) || null;
}

/**
 * Надеть предмет из рюкзака на героя (слот определяется рецептом).
 * Если слот занят — старый предмет снимается (возвращается в рюкзак,
 * т.к. надетость — только ссылка в hero.gear). Предмет, надетый на
 * другого героя, отклоняется — сначала сними его там.
 */
function equipHeroGear(user, heroUid, itemUid) {
  ensureHeroGear(user);
  if (typeof itemUid !== 'string' || !itemUid) {
    return { ok: false, status: 400, code: 'GEAR_BAD_ITEM', error: 'itemUid обязателен' };
  }
  const recipe = recipeOf(user, itemUid);
  if (!recipe) {
    return { ok: false, status: 400, code: 'GEAR_UNKNOWN_ITEM', error: 'Неизвестный предмет' };
  }
  const hero = findHero(user, heroUid);
  if (!hero) {
    return { ok: false, status: 400, code: 'GEAR_HERO_NOT_FOUND', error: 'Герой не найден' };
  }
  if (!(user.equipmentInventory || []).includes(itemUid) || !user.equipmentRolls?.[itemUid]) {
    return { ok: false, status: 400, code: 'GEAR_ITEM_NOT_OWNED', error: 'Предмет не найден в рюкзаке' };
  }
  const holder = (user.heroes || []).find(
    (h) => h && h.uid !== heroUid && Object.values(h.gear || {}).includes(itemUid),
  );
  if (holder) {
    return {
      ok: false,
      status: 400,
      code: 'GEAR_ITEM_ON_OTHER_HERO',
      error: 'Предмет уже надет на другого героя',
      holderUid: holder.uid,
    };
  }
  const slot = recipe.slot;
  const replaced = hero.gear[slot] || null;
  hero.gear[slot] = itemUid;
  return { ok: true, slot, replaced };
}

/** Снять предмет со слота героя обратно в рюкзак. */
function unequipHeroGear(user, heroUid, slot) {
  ensureHeroGear(user);
  if (!GEAR_SLOTS.includes(slot)) {
    return { ok: false, status: 400, code: 'GEAR_BAD_SLOT', error: 'Неизвестный слот' };
  }
  const hero = findHero(user, heroUid);
  if (!hero) {
    return { ok: false, status: 400, code: 'GEAR_HERO_NOT_FOUND', error: 'Герой не найден' };
  }
  const removed = hero.gear[slot] || null;
  if (!removed) {
    return { ok: false, status: 400, code: 'GEAR_SLOT_EMPTY', error: 'Слот пуст' };
  }
  hero.gear[slot] = null;
  return { ok: true, slot, removed };
}

/** recipeId всех предметов, надетых на героев (для пометки «занято» в рюкзаке). */
function equippedGearItemIds(user) {
  ensureHeroGear(user);
  const out = [];
  for (const hero of user.heroes || []) {
    for (const id of Object.values(hero?.gear || {})) {
      if (id) out.push(id);
    }
  }
  return out;
}

module.exports = {
  GEAR_SLOTS,
  emptyGear,
  ensureHeroGear,
  migrateLordGearV1,
  equipHeroGear,
  unequipHeroGear,
  equippedGearItemIds,
};
