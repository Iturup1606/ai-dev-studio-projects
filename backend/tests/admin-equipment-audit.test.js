// Аудит экипировки после конвертации v2→v3: считаем распределения, а не средние.
//
// Повод: у Токаря мощь просела без единого мифика, подозрение на конвертацию
// 1.9.1. Пересчёт «чем предмет был до миграции» невозможен (старые props
// затёрты), поэтому единственный способ отличить «испорченные вещи» от «сменилась
// шкала у всех» — сравнить когорты. Средние тут врут: они совпадут и при длинном
// хвосте плохих роллов у конвертированных, поэтому тест закрепляет медиану,
// квартили и худшие случаи.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { distribution, percentile, rollsOf } = require('../admin-equipment');

describe('распределение, а не среднее', () => {
  it('медиана и квартили считаются по всей выборке', () => {
    const d = distribution([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    assert.equal(d.count, 10);
    assert.equal(d.median, 55);
    assert.equal(d.q1, 33);
    assert.equal(d.q3, 78);
    assert.equal(d.min, 10);
    assert.equal(d.max, 100);
  });

  it('одинаковое среднее при разном хвосте ловится квартилями', () => {
    // Две выборки с ОДИНАКОВЫМ средним (55), но у второй длинный хвост снизу.
    const even = distribution([50, 52, 54, 56, 58, 60]);
    const tailed = distribution([5, 10, 70, 72, 74, 99]);
    assert.equal(even.mean, tailed.mean, 'средние специально совпадают');
    assert.notEqual(even.median, tailed.median);
    assert.ok(tailed.q1 < even.q1, 'нижний квартиль обязан показать хвост');
    assert.ok(tailed.worst5[0] < even.worst5[0], 'худшие случаи видны отдельно');
  });

  it('пустая когорта не роняет расчёт', () => {
    assert.deepEqual(distribution([]), { count: 0 });
    assert.equal(percentile([], 0.5), null);
  });
});

describe('сбор роллов из профиля', () => {
  it('находит роллы и в equipmentRolls, и в gear героя', () => {
    const user = {
      equipmentRolls: {
        a: { itemUid: 'a', v: 3, migratedFrom: 2, power: 100, recipeId: 'sword' },
        b: { itemUid: 'b', v: 3, power: 120, recipeId: 'sword' },
      },
      heroes: [{ gear: { weapon: { roll: { itemUid: 'c', v: 3, power: 90, recipeId: 'ring' } } } }],
    };
    const rolls = rollsOf(user);
    assert.equal(rolls.length, 3);
    assert.equal(rolls.filter((r) => r.migratedFrom != null).length, 1);
    assert.deepEqual(rolls.map((r) => r.source).sort(), ['gear', 'rolls', 'rolls']);
  });

  it('пустой и битый профиль не роняют сбор', () => {
    assert.deepEqual(rollsOf(null), []);
    assert.deepEqual(rollsOf({ equipmentRolls: null, heroes: [{ gear: null }, null] }), []);
  });
});

describe('контракт роутов аудита', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'admin-equipment.js'), 'utf8');

  it('оба роута за adminAuth', () => {
    const routes = src.match(/app\.get\('\/api\/admin\/equipment[^']*',\s*(\w+)/g) || [];
    assert.equal(routes.length, 2, 'ожидаем ровно два роута аудита');
    for (const r of routes) assert.match(r, /adminAuth/, `роут без adminAuth: ${r}`);
  });

  it('модуль только читает — ни сохранений, ни мутаций профиля', () => {
    assert.doesNotMatch(src, /saveDataToDisk|saveUser|storage\.save/, 'аудит обязан быть read-only');
    assert.doesNotMatch(src, /app\.(post|put|delete|patch)\(/, 'мутирующих роутов в модуле быть не должно');
  });

  it('путь аудита не объявлен публичным', () => {
    const mw = fs.readFileSync(path.join(__dirname, '..', 'auth', 'middleware.js'), 'utf8');
    const publicBlock = mw.slice(mw.indexOf('PUBLIC_API_PATHS'), mw.indexOf(']);', mw.indexOf('PUBLIC_API_PATHS')));
    assert.doesNotMatch(publicBlock, /equipment\/audit/);
  });

  it('сырые профили наружу не отдаются', () => {
    // В ответ уходят агрегаты и обезличенные поля; заворачивать весь профиль
    // (res.json({ user })) на админском роуте нельзя — это утечка чужих данных
    // в логи и в браузер оператора.
    assert.doesNotMatch(src, /res\.json\(\{\s*user\b/);
    assert.doesNotMatch(src, /heroes:\s*user\.heroes/);
  });
});
