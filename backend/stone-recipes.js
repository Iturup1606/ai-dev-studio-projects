/**
 * Крафт камней заточки (2.0.16).
 *
 * Камни нельзя выбить напрямую — их собирают из материалов, которые и так
 * падают в игре. Так у трофеев с боссов и глубоких этажей появляется второе
 * применение, а у игрока — способ подготовиться к рискованной заточке заранее,
 * а не надеяться на дроп в нужный момент.
 *
 * Цена разведена намеренно: «Багровый жребий» собирается из редких материалов
 * и нужен часто, «Печать зарока» требует эпических трофеев и остаётся редкой —
 * она страхует верхние уровни, где откат в ноль дороже всего.
 */

const STONE_RECIPES = [
  {
    id: 'crimson_lot',
    output: 'crimson_lot',
    count: 1,
    nameKey: 'material.name.crimson_lot',
    descKey: 'material.desc.crimson_lot',
    icon: '🎲',
    rarity: 'epic',
    // Кровь и руны: жребий читают по крови, а руна задаёт вопрос судьбе.
    cost: { blood_crystal: 6, rune_shard: 4, silver_shard: 3 },
  },
  {
    id: 'oath_seal',
    output: 'oath_seal',
    count: 1,
    nameKey: 'material.name.oath_seal',
    descKey: 'material.desc.oath_seal',
    icon: '🛡️',
    rarity: 'legendary',
    // Зарок скрепляют печатью, сердцем и чешуёй. Закалочные ядра сюда НЕ
    // входят намеренно: они и так уходят на саму заточку, и рецепт забирал бы
    // ресурс у механики, ради которой камень делается.
    cost: { ancient_seal: 3, boss_heart: 2, dragon_shard: 2 },
  },
];

const STONE_RECIPE_BY_ID = Object.fromEntries(STONE_RECIPES.map((r) => [r.id, r]));

function stoneRecipe(id) {
  return STONE_RECIPE_BY_ID[String(id || '')] || null;
}

/** Хватает ли материалов на рецепт. */
function canCraftStone(user, recipe) {
  if (!recipe) return false;
  return Object.entries(recipe.cost)
    .every(([mat, need]) => (user?.materials?.[mat] || 0) >= need);
}

/** Чего именно не хватает — для понятной ошибки, а не «нет материалов». */
function missingForStone(user, recipe) {
  if (!recipe) return [];
  return Object.entries(recipe.cost)
    .filter(([mat, need]) => (user?.materials?.[mat] || 0) < need)
    .map(([mat, need]) => ({ material: mat, need, have: user?.materials?.[mat] || 0 }));
}

module.exports = {
  STONE_RECIPES,
  stoneRecipe,
  canCraftStone,
  missingForStone,
};
