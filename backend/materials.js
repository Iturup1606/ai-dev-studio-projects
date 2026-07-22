/**
 * User materials inventory and boss-chest loot rolling.
 */
const {
  MATERIAL_KEYS,
  MATERIALS_BY_RARITY,
  BOSS_CHEST_TYPES,
  BOSS_DROP_RATES,
  MATERIAL_CRAFT_RECIPES,
  defaultMaterialsMap,
} = require('./craft-config');
const { backpackCount, backpackRemoveItem, backpackAddItem } = require('./backpack');

function ensureUserMaterials(user) {
  if (!user.materials || typeof user.materials !== 'object') {
    user.materials = defaultMaterialsMap();
  }
  const { migrateMaterialKeys } = require('./economy-features');
  migrateMaterialKeys(user);
  for (const k of MATERIAL_KEYS) {
    if (user.materials[k] == null) user.materials[k] = 0;
    user.materials[k] = Math.max(0, Math.floor(user.materials[k]));
  }
}

function getMaterialAmount(user, materialId) {
  ensureUserMaterials(user);
  return user.materials[materialId] || 0;
}

function addMaterial(user, materialId, count = 1) {
  ensureUserMaterials(user);
  if (!MATERIAL_KEYS.includes(materialId)) return false;
  user.materials[materialId] = (user.materials[materialId] || 0) + Math.max(0, count);
  return true;
}

function canPayMaterials(user, cost) {
  ensureUserMaterials(user);
  for (const [id, need] of Object.entries(cost || {})) {
    if ((user.materials[id] || 0) < need) return false;
  }
  return true;
}

function payMaterials(user, cost) {
  ensureUserMaterials(user);
  for (const [id, need] of Object.entries(cost || {})) {
    user.materials[id] = Math.max(0, (user.materials[id] || 0) - need);
  }
}

function insufficientMaterialsError(user, cost) {
  ensureUserMaterials(user);
  const missing = [];
  for (const [id, need] of Object.entries(cost || {})) {
    const have = user.materials[id] || 0;
    if (have < need) missing.push(`${id}: ${have}/${need}`);
  }
  return `Не хватает материалов (${missing.join(', ')})`;
}

function pickWeighted(weights) {
  const entries = Object.entries(weights);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let roll = Math.random() * total;
  for (const [key, w] of entries) {
    roll -= w;
    if (roll <= 0) return key;
  }
  return entries[entries.length - 1][0];
}

function pickMaterialByRarity(rarity) {
  const pool = MATERIALS_BY_RARITY[rarity];
  if (!pool?.length) return null;
  return pool[Math.floor(Math.random() * pool.length)];
}

function rollBossChestLoot(chestId) {
  const chest = BOSS_CHEST_TYPES[chestId];
  if (!chest) return [];

  const count = chest.dropCount.min + Math.floor(
    Math.random() * (chest.dropCount.max - chest.dropCount.min + 1),
  );
  const drops = [];
  for (let i = 0; i < count; i++) {
    const rarity = pickWeighted(chest.rarityWeights);
    const materialId = pickMaterialByRarity(rarity);
    if (!materialId) continue;
    const qty = rarity === 'epic' ? 1 + (Math.random() < 0.3 ? 1 : 0)
      : rarity === 'rare' ? 1 + Math.floor(Math.random() * 2)
        : 1 + Math.floor(Math.random() * 3);
    drops.push({ materialId, count: qty });
  }
  return drops;
}

function mergeMaterialDrops(drops) {
  const merged = {};
  for (const d of drops) {
    merged[d.materialId] = (merged[d.materialId] || 0) + d.count;
  }
  return Object.entries(merged).map(([materialId, count]) => ({ materialId, count }));
}

function applyMaterialDrops(user, drops) {
  ensureUserMaterials(user);
  const applied = [];
  for (const { materialId, count } of drops) {
    if (addMaterial(user, materialId, count)) {
      applied.push({ materialId, count });
    }
  }
  return applied;
}

function rollBossChestType(bossTier = 'normal') {
  const rates = BOSS_DROP_RATES[bossTier] || BOSS_DROP_RATES.normal;
  return pickWeighted(rates);
}

function getRecipeById(recipeId) {
  return MATERIAL_CRAFT_RECIPES.find((r) => r.id === recipeId) || null;
}

function isBossChestId(chestId) {
  return !!BOSS_CHEST_TYPES[chestId];
}

function openBossChest(user, chestId) {
  if (!isBossChestId(chestId)) return { ok: false, error: 'Неизвестный сундук босса' };
  const have = backpackCount(user, 'chest', chestId);
  if (have < 1) return { ok: false, error: 'Нет такого сундука в рюкзаке' };

  const rawDrops = rollBossChestLoot(chestId);
  const drops = mergeMaterialDrops(rawDrops);
  backpackRemoveItem(user, 'chest', chestId, 1);
  const materials = applyMaterialDrops(user, drops);
  return { ok: true, chestId, drops: materials };
}

module.exports = {
  ensureUserMaterials,
  getMaterialAmount,
  addMaterial,
  canPayMaterials,
  payMaterials,
  insufficientMaterialsError,
  rollBossChestLoot,
  mergeMaterialDrops,
  applyMaterialDrops,
  rollBossChestType,
  getRecipeById,
  isBossChestId,
  openBossChest,
};
