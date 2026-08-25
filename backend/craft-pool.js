/**
 * Кузница: «СЛУЧАЙНЫЙ ПРЕДМЕТ — 1 ИЗ 3».
 *
 * Экран крафта переехал на концепт-макет: игрок выбирает СЛОТ (низ) и РЕДКОСТЬ
 * (слева), видит три предмета этой группы и куёт СЛУЧАЙНЫЙ из них.
 *
 * Цена группы — среднее по пулу (вверх), а не цена конкретного предмета:
 * предмет выпадает равновероятно, значит ожидаемая трата равна среднему.
 * Брать максимум было бы штрафом за случайность, брать минимум — халявой.
 *
 * 1.9.71: раньше уже скованные предметы из пула ИСКЛЮЧАЛИСЬ — предмет был один
 * на рецепт, и повторный крафт запрещался. Теперь экземпляров может быть
 * сколько угодно, поэтому пул всегда равен группе: цена не скачет по мере
 * заполнения коллекции, и «все предметы уже скованы» больше не бывает.
 *
 * Модуль зеркалится во frontend/src/utils/craftPool.js — правки вносить в оба
 * файла (тест craft-pool.test.js сверяет числа на общей фикстуре).
 */

/** Слоты, доступные на экране случайного крафта (порядок = порядок вкладок). */
const RANDOM_CRAFT_SLOTS = ['weapon', 'armor', 'helm', 'boots', 'ring'];

/** Редкости на экране случайного крафта (порядок = порядок кнопок слева). */
const RANDOM_CRAFT_RARITIES = ['common', 'rare', 'epic', 'legendary'];

/** Все предметы группы слот+редкость. */
function craftGroup(recipes, slot, rarity) {
  return (recipes || []).filter((r) => r && r.slot === slot && r.rarity === rarity);
}

/**
 * Кандидаты на ковку — вся группа.
 *
 * Параметр ownedIds сохранён ради совместимости вызовов и намеренно не
 * используется: с 1.9.71 наличие предмета не мешает выковать ещё один.
 */
function craftPool(recipes, slot, rarity, _ownedIds = []) {
  return craftGroup(recipes, slot, rarity);
}

/** Цена ковки случайного предмета из пула — среднее по кандидатам, вверх. */
function poolCost(pool) {
  const items = pool || [];
  if (!items.length) return {};
  const sums = {};
  for (const item of items) {
    for (const [res, amount] of Object.entries(item.cost || {})) {
      sums[res] = (sums[res] || 0) + (Number(amount) || 0);
    }
  }
  const out = {};
  for (const [res, sum] of Object.entries(sums)) {
    out[res] = Math.ceil(sum / items.length);
  }
  return out;
}

/** Материалы для ковки: берём максимум по пулу — иначе можно недоплатить. */
function poolMaterials(pool) {
  const out = {};
  for (const item of pool || []) {
    for (const [mat, amount] of Object.entries(item.materials || {})) {
      out[mat] = Math.max(out[mat] || 0, Number(amount) || 0);
    }
  }
  return out;
}

/**
 * Кровавые рубины за случайную ковку. Цена одинакова у всей редкости
 * (GEAR_BLOOD_RUBIES), поэтому максимум по пулу = цена любого кандидата;
 * максимум, а не среднее, — по тому же правилу, что и материалы: недоплатить
 * за более дорогой исход нельзя.
 */
function poolRubies(pool) {
  let out = 0;
  for (const item of pool || []) out = Math.max(out, Number(item?.bloodRubies) || 0);
  return out;
}

module.exports = {
  RANDOM_CRAFT_SLOTS,
  RANDOM_CRAFT_RARITIES,
  craftGroup,
  craftPool,
  poolCost,
  poolMaterials,
  poolRubies,
};
