// Зеркало backend/craft-pool.js — «СЛУЧАЙНЫЙ ПРЕДМЕТ — 1 ИЗ 3».
// Фронт считает цену пула сам (чтобы показать её до нажатия), сервер считает
// заново и он же авторитет. Формулы обязаны совпадать: см. craftPool.test.js.

export const RANDOM_CRAFT_SLOTS = ['weapon', 'armor', 'helm', 'boots', 'ring'];
export const RANDOM_CRAFT_RARITIES = ['common', 'rare', 'epic', 'legendary'];

/** Все предметы группы слот+редкость. */
export function craftGroup(recipes, slot, rarity) {
  return (recipes || []).filter((r) => r && r.slot === slot && r.rarity === rarity);
}

/**
 * Кандидаты на ковку — вся группа (1.9.71: наличие предмета больше не мешает
 * выковать ещё один). ownedIds принимается ради совместимости вызовов.
 */
export function craftPool(recipes, slot, rarity, _ownedIds = []) {
  return craftGroup(recipes, slot, rarity);
}

/** Цена ковки случайного предмета из пула — среднее по кандидатам, вверх. */
export function poolCost(pool) {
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

/** Материалы для ковки: максимум по пулу. */
export function poolMaterials(pool) {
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
export function poolRubies(pool) {
  let out = 0;
  for (const item of pool || []) out = Math.max(out, Number(item?.bloodRubies) || 0);
  return out;
}
