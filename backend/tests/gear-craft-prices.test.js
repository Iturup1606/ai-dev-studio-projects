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

test('крафт снаряжения снова тратит материалы, включая осколки босса', () => {
  // 2.0.22 (решение владельца): материалы вернулись в ковку — до этого добыча с
  // боссов не расходовалась НИГДЕ и копилась мёртвым грузом. Осколки мирового
  // босса входят в эпик и легендарку: у босса появился смысл помимо рейтинга.
  for (const r of CRAFT_RECIPES) {
    assert.ok(Object.keys(r.materials || {}).length > 0, `${r.id}: рецепт без материалов`);
  }
  const epic = CRAFT_RECIPES.find((r) => r.rarity === 'epic');
  const legendary = CRAFT_RECIPES.find((r) => r.rarity === 'legendary');
  assert.ok(epic.materials.world_boss_shard > 0, 'эпик без осколков мирового босса');
  assert.ok(legendary.materials.world_boss_shard > 0, 'легендарка без осколков мирового босса');
});

test('шанс ковки: 95/82/72/65 и +10% от камня верной руки', () => {
  const { gearCraftChance, LUCK_STONE_BONUS } = require('../economy');
  assert.equal(gearCraftChance({ rarity: 'common' }), 0.95);
  assert.equal(gearCraftChance({ rarity: 'rare' }), 0.82);
  assert.equal(gearCraftChance({ rarity: 'epic' }), 0.72);
  assert.equal(gearCraftChance({ rarity: 'legendary' }), 0.65);
  assert.equal(LUCK_STONE_BONUS, 0.10);
  // Камень кладётся ОДИН за попытку: два не складываются в 20%, иначе
  // легендарка доводится до гарантии и редкость перестаёт что-то значить.
  assert.equal(gearCraftChance({ rarity: 'legendary' }, { luckStones: 1 }), 0.75);
  assert.equal(gearCraftChance({ rarity: 'legendary' }, { luckStones: 5 }), 0.75);
  // Потолок 99%: даже обычная ковка остаётся риском.
  assert.equal(gearCraftChance({ rarity: 'common' }, { luckStones: 1 }), 0.99);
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
