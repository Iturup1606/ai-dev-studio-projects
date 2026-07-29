// 1.7.0 (решение владельца): шмотки были недоступны — крафт удешевлён.
//   - материалы рецептов на ~30–40% дешевле (GEAR_MATERIAL_REQ);
//   - до эпика включительно алмазы за крафт не берём (common/rare/epic — 0💎);
//   - легендарки — максимум 3000💎 за шмот (GEAR_CRYSTAL_CAP).
// Цены считает только сервер (economy.js → equipment-data.js), клиент цену
// не дублирует — тесты бьют по единому источнику.
const test = require('node:test');
const assert = require('node:assert/strict');
const { CRAFT_RECIPES, RECIPE_BY_ID } = require('../equipment-data');
const { GEAR_MATERIAL_REQ, GEAR_CRYSTAL_CAP } = require('../economy');

test('рецепты common/rare/epic не требуют алмазов', () => {
  for (const r of CRAFT_RECIPES) {
    if (r.rarity === 'legendary') continue;
    assert.ok(!r.cost.crystals, `${r.id} (${r.rarity}): алмазов в цене быть не должно, есть ${r.cost.crystals}`);
  }
  // Точечно: epic-меч без алмазов.
  assert.equal(RECIPE_BY_ID.chaos_axe.cost.crystals, undefined);
  assert.equal(RECIPE_BY_ID.steel_blade.cost.crystals, undefined);
});

test('легендарки стоят не дороже 3000💎 за шмот', () => {
  assert.equal(GEAR_CRYSTAL_CAP, 3000);
  const legendaries = CRAFT_RECIPES.filter((r) => r.rarity === 'legendary');
  assert.ok(legendaries.length > 0, 'легендарные рецепты есть');
  for (const r of legendaries) {
    assert.ok(r.cost.crystals > 0, `${r.id}: у легендарки цена в алмазах должна остаться`);
    assert.ok(r.cost.crystals <= GEAR_CRYSTAL_CAP, `${r.id}: ${r.cost.crystals}💎 > капа ${GEAR_CRYSTAL_CAP}💎`);
  }
});

test('материалы рецептов удешевлены на ~30–40%', () => {
  // rare: эссенция 4→3, серебро 2→1.
  assert.deepEqual(GEAR_MATERIAL_REQ.rare, { magic_essence: 3, silver_shard: 1 });
  // epic: эссенция 6→4, осколок дракона 2→1, реликвия 1→1.
  assert.deepEqual(GEAR_MATERIAL_REQ.epic, { magic_essence: 4, dragon_shard: 1, dark_relic: 1 });
  // legendary: осколок 4→3, сердце босса 2→1, печать 1→1.
  assert.deepEqual(GEAR_MATERIAL_REQ.legendary, { dragon_shard: 3, boss_heart: 1, ancient_seal: 1 });
  // Рецепты несут те же материалы (единая таблица по редкости).
  assert.deepEqual(RECIPE_BY_ID.chaos_axe.materials, GEAR_MATERIAL_REQ.epic);
  assert.deepEqual(RECIPE_BY_ID.doom_blade.materials, GEAR_MATERIAL_REQ.legendary);
  // common — по-прежнему без материалов.
  assert.deepEqual(RECIPE_BY_ID.iron_sword.materials, {});
});

test('мягкая стоимость (дерево/камень/золото/железо) на месте — крафт не стал бесплатным', () => {
  const rare = RECIPE_BY_ID.steel_blade.cost;
  assert.ok(rare.wood > 0 && rare.stone > 0 && rare.gold > 0, 'у rare остаются мягкие ресурсы');
  const epic = RECIPE_BY_ID.chaos_axe.cost;
  assert.ok(epic.iron > 0, 'у epic остаётся железо');
  const legendary = RECIPE_BY_ID.doom_blade.cost;
  assert.ok(legendary.iron > 0 && legendary.gold > 0, 'у legendary остаются мягкие ресурсы');
});
