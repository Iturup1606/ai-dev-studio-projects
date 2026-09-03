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

/**
 * Pity-таймер эпик-редкости (вариант A, порог N=12): убирает «нулевые недели»
 * в дропе эпик-материалов, не трогая базовые веса и соотношение 1/1/1 внутри
 * эпик-пула. Счётчик — user.epicMatPity { sinceEpic } — живёт в профиле и
 * переживает сезонный ролловер (rolloverUserSeason мутирует поля поимённо,
 * материалы в resetPolicy.preserved — см. game-season.js).
 *
 * Ходит только по ЭПИК-ELIGIBLE сундукам: всем боссовым (в их weights есть
 * epic) и золотому обычному. wood/iron обычные сундуки эпик не роллят —
 * счётчик не трогают ни инкрементом, ни сбросом. У обычного сундука тик
 * происходит только когда 20%-гейт материала пройден (пустое открытие gold
 * счётчик не двигает — гарантия считается по «материальным» открытиям).
 */
const EPIC_PITY_MAX = 12;

/** Ленивая инициализация (§17): у старых профилей поля нет — трактуем как 0. */
function ensureEpicMatPity(user) {
  if (!user.epicMatPity || typeof user.epicMatPity !== 'object') {
    user.epicMatPity = { sinceEpic: 0 };
  }
  user.epicMatPity.sinceEpic = Math.max(0, Math.floor(Number(user.epicMatPity.sinceEpic) || 0));
  return user.epicMatPity;
}

/**
 * Редкость с учётом pity: если sinceEpic >= N-1 — принудительный epic и сброс;
 * иначе обычный pickWeighted, инкремент при не-эпике / сброс при эпике.
 * Вызывать ТОЛЬКО для эпик-eligible сундуков (в weights есть ключ epic).
 */
function rollRarityWithPity(user, weights) {
  const pity = ensureEpicMatPity(user);
  let rarity;
  if (pity.sinceEpic >= EPIC_PITY_MAX - 1) {
    rarity = 'epic'; // гарантия: N-й сундук без эпика — принудительный эпик
  } else {
    rarity = pickWeighted(weights);
  }
  if (rarity === 'epic') pity.sinceEpic = 0;
  else pity.sinceEpic += 1;
  return rarity;
}

/**
 * Добыча боссового сундука — ОДИН материал стопкой (2.0.27, решение владельца:
 * «не все материалы должны падать, а один материал»).
 *
 * Раньше сундук бросал dropCount РАЗНЫХ материалов: по одному-двум каждого.
 * Получался размазанный набор, из которого ни на что не хватало, — а рецепты
 * ковки просят десятки штук ОДНОГО вида. Теперь редкость и материал
 * выбираются один раз, а весь объём сундука уходит в него: приход виден
 * сразу и приближает конкретный предмет.
 *
 * Объём сохранён прежним (dropCount), чтобы ценность сундука не поехала —
 * изменилась только его форма.
 */
function rollBossChestLoot(chestId, user = null) {
  const chest = BOSS_CHEST_TYPES[chestId];
  if (!chest) return [];

  // С user — редкость через pity-таймер (у боссовых сундуков epic в weights
  // есть всегда, все они eligible). Без user — бит-в-бит прежнее поведение
  // (прямые вызовы из тестов и Монте-Карло-аудитов не меняются).
  const rarity = user ? rollRarityWithPity(user, chest.rarityWeights) : pickWeighted(chest.rarityWeights);
  const materialId = pickMaterialByRarity(rarity);
  if (!materialId) return [];

  const count = chest.dropCount.min + Math.floor(
    Math.random() * (chest.dropCount.max - chest.dropCount.min + 1),
  );
  return [{ materialId, count }];
}

/**
 * Шанс материала из ОБЫЧНОГО сундука (2.0.27, решение владельца: «в обычные
 * сундуки добавь материалы с вероятностью 20 процентов»).
 *
 * До этого материалы приходили только из боссовых сундуков и заданий, и между
 * боссами добыча стояла. Двадцать процентов — добавка, а не второй источник:
 * сундук по-прежнему про ресурсы, материал в нём приятная редкость.
 *
 * Редкость привязана к классу сундука, иначе деревянный сыпал бы эпик наравне
 * с золотым и обесценивал боссов.
 */
const PLAIN_CHEST_MATERIAL_CHANCE = 0.20;
const PLAIN_CHEST_RARITY = {
  wood: { common: 1 },
  iron: { common: 0.7, rare: 0.3 },
  gold: { rare: 0.7, epic: 0.3 },
};

/** @returns {{materialId:string,count:number}|null} null — в этот раз не повезло. */
function rollPlainChestMaterial(chestId, rng = Math.random, user = null) {
  const weights = PLAIN_CHEST_RARITY[chestId];
  if (!weights) return null;
  if (rng() >= PLAIN_CHEST_MATERIAL_CHANCE) return null;
  // Pity — только у gold (единственного обычного сундука с epic в weights);
  // wood/iron счётчик не трогают. Без user — прежнее поведение.
  const rarity = (user && weights.epic) ? rollRarityWithPity(user, weights) : pickWeighted(weights);
  const materialId = pickMaterialByRarity(rarity);
  if (!materialId) return null;
  // Эпик — строго по одному: он и с боссов идёт штучно.
  const count = rarity === 'epic' ? 1 : 1 + Math.floor(rng() * 2);
  return { materialId, count };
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

  const rawDrops = rollBossChestLoot(chestId, user);
  const drops = mergeMaterialDrops(rawDrops);
  backpackRemoveItem(user, 'chest', chestId, 1);
  const materials = applyMaterialDrops(user, drops);
  return { ok: true, chestId, drops: materials };
}

/**
 * Открыть НЕСКОЛЬКО боссовых сундуков за раз (2.0.28).
 *
 * Жалоба игрока: «boss chest u cant open all». Клиент умеет слать количество
 * с 1.9.70 («сундуки босса тоже открываются пачкой»), а серверная ветка его
 * молча игнорировала и вскрывала ровно один — игрок с двумя десятками сундуков
 * жал кнопку двадцать раз.
 *
 * Броски идут ПОШТУЧНО: у каждого сундука свой материал и своё количество,
 * иначе пачка выродилась бы в один умноженный дроп и потеряла разнообразие.
 * Складываем уже в конце — mergeMaterialDrops сводит одинаковые в одну строку.
 *
 * @returns {{ok:true, chestId:string, opened:number, drops:Array}|{ok:false, error:string}}
 */
function openBossChests(user, chestId, count = 1) {
  if (!isBossChestId(chestId)) return { ok: false, error: 'Неизвестный сундук босса' };
  const have = backpackCount(user, 'chest', chestId);
  if (have < 1) return { ok: false, error: 'Нет такого сундука в рюкзаке' };

  const toOpen = Math.max(1, Math.min(Math.floor(Number(count) || 1), have));
  const raw = [];
  for (let i = 0; i < toOpen; i += 1) raw.push(...rollBossChestLoot(chestId, user));

  backpackRemoveItem(user, 'chest', chestId, toOpen);
  const materials = applyMaterialDrops(user, mergeMaterialDrops(raw));
  return { ok: true, chestId, opened: toOpen, drops: materials };
}

module.exports = {
  openBossChests,
  rollPlainChestMaterial,
  PLAIN_CHEST_MATERIAL_CHANCE,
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
  rollRarityWithPity,
  ensureEpicMatPity,
  EPIC_PITY_MAX,
};
