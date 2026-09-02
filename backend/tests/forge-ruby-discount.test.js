// БАГ 5: скидка кузницы на крафт не работала на Кровавые рубины.
//
// kuznitsaDiscount применялась только к GEAR_FLAT_COST — а тот с 2.0.23 пустой
// для всех редкостей («без ресурсов, только материалы и рубины»). Реальная
// цена ковки — рубины — списывалась ПОЛНОСТЬЮ, и баннер «−12%» врал игроку.
// Теперь скидка действует и на рубины (оба роута ковки), фронт показывает ту
// же цену, что спишет сервер.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { buildingDiscount } = require('../building-bonuses');
const { GEAR_BLOOD_RUBIES } = require('../economy');

test('рубиновая цена легендарки с Кузницей 10 = 1763 (скидка ~11.8%)', () => {
  const discount = buildingDiscount(10);
  const price = Math.max(0, Math.round(GEAR_BLOOD_RUBIES.legendary * (1 - discount)));
  assert.equal(GEAR_BLOOD_RUBIES.legendary, 2000, 'ставка владельца не съехала');
  assert.equal(price, 1763, 'Math.round(2000 * (1 - buildingDiscount(10)))');
});

test('без кузницы (уровень 1) скидки нет — цена полная', () => {
  const price = Math.max(0, Math.round(GEAR_BLOOD_RUBIES.legendary * (1 - buildingDiscount(1))));
  assert.equal(price, 2000);
});

test('оба роута ковки применяют скидку к рубинам (source-check)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(
    src,
    /rubyCost = Math\.max\(0, Math\.round\(\(recipe\.bloodRubies \|\| 0\) \* \(1 - discount\)\)\)/,
    '/api/equipment/craft: рубины со скидкой кузницы',
  );
  assert.match(
    src,
    /rubyCost = Math\.max\(0, Math\.round\(poolRubies\(pool\) \* \(1 - discount\)\)\)/,
    '/api/equipment/craft-random: рубины со скидкой кузницы',
  );
});

test('фронт показывает ту же рубиновую цену, что спишет сервер (source-check)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', 'components', 'ForgeAltar.jsx'), 'utf8');
  assert.match(
    src,
    /Math\.round\(poolRubies\(pool\) \* \(1 - forgeDiscount\(kuznitsaLevel\)\)\)/,
    'ForgeAltar: витрина рубиновой цены со скидкой',
  );
  // Паритет формул: клиентская forgeDiscount зеркалит серверную buildingDiscount
  // (та же пропорция (lvl-1)/(max-1), тот же потолок 25% на 20 уровне).
  const client = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', 'utils', 'forgeDiscount.js'), 'utf8');
  assert.match(client, /BUILDING_MAX_DISCOUNT = 0\.25/);
  assert.match(client, /\(lvl - 1\) \/ \(BUILDING_MAX_LEVEL - 1\)/);
  assert.equal(buildingDiscount(20), 0.25, 'серверный потолок тот же 25%');
  assert.equal(buildingDiscount(1), 0, 'на 1 уровне скидки нет и там, и там');
});
