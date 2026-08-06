/**
 * Special real-shop rewards — epic hero / epic equipment.
 */
const fs = require('fs');
const path = require('path');
const { CRAFT_RECIPES, enrichRecipe } = require('./equipment-data');
const { rollEquipmentItem } = require('./equipment-roll');
const { backpackAddItem } = require('./backpack');
const { newItemUid } = require('./equipment-items');

const heroesConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'shared', 'heroes-config.json'), 'utf8'),
);

const HERO_TEMPLATES = heroesConfig.heroes.map((h) => ({
  id: h.heroId,
  name: h.name,
  maxStars: h.maxStars,
  tier: h.tier,
  rarity: h.rarity || 'common',
  element: h.backendElement,
  base: h.base,
  portrait: h.portrait,
  skills: h.skills || [],
}));

const EPIC_HERO_POOL = HERO_TEMPLATES.filter((h) => h.rarity === 'epic');
const EPIC_EQUIP_POOL = CRAFT_RECIPES.filter((r) => r.rarity === 'epic');

function pickEpicHeroTemplate() {
  if (!EPIC_HERO_POOL.length) return HERO_TEMPLATES[0] || null;
  return EPIC_HERO_POOL[Math.floor(Math.random() * EPIC_HERO_POOL.length)];
}

function pickEpicEquipmentRecipe() {
  if (!EPIC_EQUIP_POOL.length) return null;
  return EPIC_EQUIP_POOL[Math.floor(Math.random() * EPIC_EQUIP_POOL.length)];
}

function grantEpicEquipment(user, normalizeEquipment) {
  if (!normalizeEquipment) return { ok: false, error: 'Equipment handler missing' };
  const recipe = pickEpicEquipmentRecipe();
  if (!recipe) return { ok: false, error: 'Нет эпического снаряжения в каталоге' };

  normalizeEquipment(user);
  // 1.9.71: предмет — экземпляр со своим itemUid, дубли законны.
  const roll = rollEquipmentItem(enrichRecipe(recipe));
  const itemUid = roll.itemUid || newItemUid();
  roll.itemUid = itemUid;
  roll.recipeId = recipe.id;

  const add = backpackAddItem(user, 'equip', itemUid, 1);
  if (!add.ok) return { ok: false, error: add.error || 'Рюкзак полон' };

  user.equipmentRolls[itemUid] = roll;
  user.equipmentInventory.push(itemUid);

  return {
    ok: true,
    itemUid,
    recipeId: recipe.id,
    name: recipe.name,
    slot: recipe.slot,
    rarity: recipe.rarity,
    roll,
  };
}

/** Шаблон героя по heroId — для наград с конкретным героем (лимит-оффер). */
function getHeroTemplateById(heroId) {
  return HERO_TEMPLATES.find((h) => h.id === heroId) || null;
}

module.exports = {
  pickEpicHeroTemplate,
  pickEpicEquipmentRecipe,
  grantEpicEquipment,
  getHeroTemplateById,
  HERO_TEMPLATES,
  EPIC_HERO_POOL,
};
