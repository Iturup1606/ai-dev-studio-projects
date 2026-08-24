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

test('легендарка = 3.2M дерева/камня/железа, БЕЗ золота (2.0.22)', () => {
  // Золото из ковки убрано (решение владельца): оно кормит прокачку героев.
  assert.deepEqual(RECIPE_BY_ID.doom_blade.cost, {
    wood: 3200000, stone: 3200000, iron: 3200000, crystals: 3000,
  });
  for (const rarity of ['common', 'rare', 'epic', 'legendary']) {
    assert.equal(GEAR_FLAT_COST[rarity].gold, undefined, `${rarity}: золото должно быть убрано`);
  }
  assert.ok(GEAR_FLAT_COST.common.wood < GEAR_FLAT_COST.rare.wood);
  assert.ok(GEAR_FLAT_COST.rare.wood < GEAR_FLAT_COST.epic.wood);
  assert.ok(GEAR_FLAT_COST.epic.wood < GEAR_FLAT_COST.legendary.wood);
});

test('сердце босса в каждом рецепте: 1/3/5/8, осколков босса нет (2.0.22)', () => {
  // Сердце босса — единственный общий материал; осколки мирового босса из
  // рецептов убраны (решение владельца).
  const need = { common: 1, uncommon: 2, rare: 3, epic: 5, legendary: 8 };
  for (const r of CRAFT_RECIPES) {
    assert.ok(Object.keys(r.materials || {}).length > 0, `${r.id}: рецепт без материалов`);
    assert.equal(r.materials.world_boss_shard, undefined, `${r.id}: осколок босса должен быть убран`);
    assert.equal(r.materials.boss_heart, need[r.rarity], `${r.id}: сердец должно быть ${need[r.rarity]}`);
  }
});

test('у легендарки три РАЗНЫХ именных эпических материала', () => {
  const EPIC = ['dark_relic', 'dragon_shard', 'ancient_seal', 'crimson_lot'];
  for (const r of CRAFT_RECIPES.filter((x) => x.rarity === 'legendary')) {
    const named = Object.keys(r.materials).filter((m) => EPIC.includes(m));
    assert.equal(named.length, 3, `${r.id}: должно быть 3 именных материала, а не ${named.length}`);
  }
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
