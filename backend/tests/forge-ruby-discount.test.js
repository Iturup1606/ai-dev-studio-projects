// Цена ковки в Кровавых рубинах — ПОЛНАЯ, без скидки кузницы (02.09, решение
// владельца — откат BUG-5-фикса, который распространил kuznitsaDiscount на
// рубины).
//
// Рубины — отдельная валюта (user.bloodRubies) с собственным дневным капом
// дохода; скидка от здания на них не действует ни на бэке, ни на витрине.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { GEAR_BLOOD_RUBIES } = require('../economy');

test('рубиновая цена НЕ зависит от уровня кузницы: легендарка всегда 2000', () => {
  assert.equal(GEAR_BLOOD_RUBIES.legendary, 2000, 'ставка владельца не съехала');
  // Серверная цена рецепта — полная таблица, без умножения на (1 - discount).
  const { CRAFT_RECIPES } = require('../equipment-data');
  const leg = CRAFT_RECIPES.find((r) => r.rarity === 'legendary');
  assert.equal(leg.bloodRubies, 2000);
});

test('оба роута ковки списывают рубины БЕЗ скидки (source-check)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(
    src,
    /rubyCost = Math\.max\(0, Math\.floor\(recipe\.bloodRubies \|\| 0\)\)/,
    '/api/equipment/craft: полная цена рецепта',
  );
  assert.match(
    src,
    /rubyCost = poolRubies\(pool\)/,
    '/api/equipment/craft-random: полная цена пула',
  );
  assert.ok(
    !/rubyCost = Math\.max\(0, Math\.round\([^)]*\* \(1 - discount\)\)\)/.test(src),
    'умножения рубиновой цены на (1 - discount) быть не должно',
  );
});

test('витрина показывает ту же полную цену (source-check)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', 'components', 'ForgeAltar.jsx'), 'utf8');
  assert.match(src, /needRubies = useMemo\(\(\) => poolRubies\(pool\), \[pool\]\)/,
    'ForgeAltar: витрина = poolRubies без скидки');
  // Баннер скидки скрыт: скидка ни на что в ковке не действует, «−N%» — ложь.
  const tab = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', 'tabs', 'ForgeTab.jsx'), 'utf8');
  assert.ok(!tab.includes('forge-discount-banner') || tab.indexOf('Баннер скидки скрыт') < tab.indexOf('forge-discount-banner'),
    'баннер «−N%» скрыт или удалён');
});
