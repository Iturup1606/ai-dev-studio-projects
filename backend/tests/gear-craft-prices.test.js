// Цены крафта снаряжения (1.9.0, решение владельца).
//
// Было: база × множитель редкости × «тир внутри слота» + материалы боссовых
// сундуков. Из-за тира три легендарки одной линии стоили по-разному, и вторая
// выходила дороже первой — игроки жаловались именно на это. Плюс клиентский
// фолбэк-каталог хранил ещё дореформенные 37–49 тыс.💎 и показывал их в UI.
//
// Стало: ПЛОСКАЯ цена по редкости, одинаковая для всех предметов редкости и
// не зависящая от того, сколько уже сковано. Материалы из крафта убраны.
// Цену считает только сервер (economy.js → equipment-data.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { CRAFT_RECIPES, RECIPE_BY_ID } = require('../equipment-data');
const { GEAR_FLAT_COST, GEAR_CRYSTAL_CAP, gearCraftCost } = require('../economy');

test('рецепты common/rare/epic не требуют алмазов', () => {
  for (const r of CRAFT_RECIPES) {
    if (r.rarity === 'legendary') continue;
    assert.ok(!r.cost.crystals, `${r.id} (${r.rarity}): алмазов в цене быть не должно, есть ${r.cost.crystals}`);
  }
});

test('легендарка стоит ровно 3000💎 — и первая, и вторая, и пятая', () => {
  assert.equal(GEAR_CRYSTAL_CAP, 3000);
  const legendaries = CRAFT_RECIPES.filter((r) => r.rarity === 'legendary');
  assert.ok(legendaries.length >= 15, 'легендарные рецепты есть');
  for (const r of legendaries) {
    assert.equal(r.cost.crystals, 3000, `${r.id}: алмазы должны быть фиксированы`);
  }
});

test('внутри редкости цена одна на всех — «тиров» больше нет', () => {
  for (const rarity of ['common', 'rare', 'epic', 'legendary']) {
    const costs = new Set(
      CRAFT_RECIPES.filter((r) => r.rarity === rarity).map((r) => JSON.stringify(r.cost)),
    );
    assert.equal(costs.size, 1, `${rarity}: должна быть ровно одна цена, найдено ${costs.size}`);
  }
});

test('позиция предмета в линии слота на цену не влияет', () => {
  const leg = CRAFT_RECIPES.find((r) => r.rarity === 'legendary');
  assert.deepEqual(gearCraftCost(leg, 0), gearCraftCost(leg, 2), 'tierIndex не должен менять цену');
});

test('легендарка = 3.2M каждого ресурса, эпик дешевле, common самый дешёвый', () => {
  assert.deepEqual(RECIPE_BY_ID.doom_blade.cost, {
    wood: 3200000, stone: 3200000, gold: 3200000, iron: 3200000, crystals: 3000,
  });
  assert.equal(GEAR_FLAT_COST.epic.gold, 1400000);
  assert.equal(GEAR_FLAT_COST.common.gold, 200000);
  assert.ok(GEAR_FLAT_COST.common.gold < GEAR_FLAT_COST.rare.gold);
  assert.ok(GEAR_FLAT_COST.rare.gold < GEAR_FLAT_COST.epic.gold);
  assert.ok(GEAR_FLAT_COST.epic.gold < GEAR_FLAT_COST.legendary.gold);
});

test('материалы из крафта снаряжения убраны совсем', () => {
  for (const r of CRAFT_RECIPES) {
    assert.deepEqual(r.materials, {}, `${r.id}: материалов быть не должно`);
  }
});

test('клиентский фолбэк-каталог совпадает с серверными ценами и цветами', () => {
  // Именно рассинхрон этого файла показывал игрокам 37–49 тыс.💎 за легендарку.
  const local = JSON.parse(fs.readFileSync(
    path.join(__dirname, '..', '..', 'frontend', 'src', 'data', 'equipment.json'), 'utf8',
  ));
  assert.equal(local.length, CRAFT_RECIPES.length);
  for (const item of local) {
    const server = RECIPE_BY_ID[item.id];
    assert.ok(server, `${item.id}: есть на сервере`);
    assert.deepEqual(item.cost, server.cost, `${item.id}: цена клиента разошлась с сервером`);
    assert.equal(item.color, server.color, `${item.id}: цвет клиента разошёлся с сервером`);
  }
});
