/**
 * Крафт камней заточки (2.0.16).
 *
 * Камни меняют шанс попытки и цену провала, поэтому добываются не дропом, а
 * сборкой из материалов: игрок может подготовиться к рискованной заточке
 * заранее. Здесь стережём, что рецепты собираются из СУЩЕСТВУЮЩИХ материалов
 * (иначе крафт невозможен в принципе) и что сервер не отдаёт камень бесплатно.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { STONE_RECIPES, stoneRecipe, canCraftStone, missingForStone } = require('../stone-recipes');
const { MATERIALS, publicCraftConfig } = require('../craft-config');
const { FORGE_STONES } = require('../gear-forging');

test('рецепты собираются только из материалов, которые есть в игре', () => {
  for (const recipe of STONE_RECIPES) {
    assert.ok(MATERIALS[recipe.output], `${recipe.id}: нет такого материала на выходе`);
    for (const mat of Object.keys(recipe.cost)) {
      assert.ok(MATERIALS[mat], `${recipe.id}: неизвестный материал в цене — ${mat}`);
    }
    assert.ok(Object.keys(recipe.cost).length >= 2, `${recipe.id}: слишком простой рецепт`);
  }
});

test('каждый камень заточки можно собрать', () => {
  // Иначе механика есть, а получить камень нельзя — ровно та ловушка, из-за
  // которой свойство «крит» на предметах годами было пустышкой.
  for (const stoneId of Object.keys(FORGE_STONES)) {
    assert.ok(stoneRecipe(stoneId), `${stoneId}: нет рецепта сборки`);
  }
});

test('нехватка материалов считается по каждому, а не общим «мало»', () => {
  const recipe = stoneRecipe('crimson_lot');
  const poor = { materials: { blood_crystal: 1 } };
  assert.equal(canCraftStone(poor, recipe), false);
  const missing = missingForStone(poor, recipe);
  assert.ok(missing.length >= 2, 'список нехватки пуст или неполон');
  for (const m of missing) {
    assert.ok(m.material && m.need > m.have, 'в списке нехватки строка без чисел');
  }
  const rich = { materials: Object.fromEntries(Object.entries(recipe.cost).map(([k, v]) => [k, v])) };
  assert.equal(canCraftStone(rich, recipe), true);
  assert.deepEqual(missingForStone(rich, recipe), []);
});

test('рецепты уезжают на клиент и роут списывает материалы', () => {
  assert.ok(publicCraftConfig().stoneRecipes?.length, 'интерфейс не получит рецепты');
  const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'craft.js'), 'utf8');
  const route = src.slice(src.indexOf("app.post('/api/craft/stone'"));
  const body = route.slice(0, route.indexOf('\n  });'));
  assert.match(body, /canCraftStone\(/, 'роут не проверяет материалы');
  assert.match(body, /payMaterials\(user, recipe\.cost\)/, 'роут не списывает материалы');
  assert.match(body, /applyResourceChange/, 'камень не начисляется через учёт ресурсов');
});

test('закалочные ядра не уходят в рецепты камней', () => {
  // Решение владельца: ядра — валюта самой заточки. Если камень требует ядра,
  // он отнимает ресурс у механики, ради которой его и собирают.
  const { TEMPER_MATERIAL } = require('../gear-forging');
  for (const recipe of STONE_RECIPES) {
    assert.ok(!(TEMPER_MATERIAL in recipe.cost),
      `${recipe.id}: в рецепте закалочные ядра — они нужны для заточки`);
  }
});
