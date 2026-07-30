// Зеркало backend/craft-pool.js — «СЛУЧАЙНЫЙ ПРЕДМЕТ — 1 ИЗ 3».
// Фронт считает цену пула сам (чтобы показать её до нажатия), сервер считает
// заново и он же авторитет. Формулы обязаны совпадать: см. craftPool.test.js.

export const RANDOM_CRAFT_SLOTS = ['weapon', 'armor', 'helm', 'boots', 'ring'];
export const RANDOM_CRAFT_RARITIES = ['common', 'rare', 'epic', 'legendary'];

/** Все предметы группы слот+редкость (включая уже скованные). */
export function craftGroup(recipes, slot, rarity) {
  return (recipes || []).filter((r) => r && r.slot === slot && r.rarity === rarity);
}

/** Кандидаты на ковку: группа минус то, что уже лежит в инвентаре. */
export function craftPool(recipes, slot, rarity, ownedIds = []) {
  const owned = new Set(ownedIds || []);
  return craftGroup(recipes, slot, rarity).filter((r) => !owned.has(r.id));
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
