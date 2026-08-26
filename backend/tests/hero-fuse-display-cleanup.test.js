/**
 * Витрина Замка при слиянии героев (2026-08-26, дополнение к 2.0.27).
 *
 * Основной фикс (2.0.27, castle-display-slots.test.js) чистит displaySlots от
 * закрытых слотов и мёртвых uid при КАЖДОМ свежем чтении профиля
 * (findUser fresh:true) и перед лимитом в /api/castle/display. Но тёплый
 * serverless-инстанс может отдавать этого же игрока из памяти БЕЗ fresh ещё
 * несколько запросов — если сожжённый в fuseHeroWithSacrifices герой стоял на
 * витрине, его uid провисел бы в displaySlots до следующего свежего чтения.
 *
 * fuseHeroWithSacrifices теперь сразу зовёт ensureDisplaySlots после сжигания
 * героев — этот тест проверяет контракт (порядок вызовов в исходнике) и
 * поведение самой функции на сожжённом uid.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const src = fs.readFileSync(require.resolve('../server.js'), 'utf8');

describe('контракт server.js: fuseHeroWithSacrifices чистит витрину сразу', () => {
  const start = src.indexOf('async function fuseHeroWithSacrifices');
  assert.ok(start >= 0, 'fuseHeroWithSacrifices не найдена');
  const end = src.indexOf('\napp.post(', start);
  const body = src.slice(start, end > start ? end : start + 6000);

  it('ensureDisplaySlots(user) вызывается ПОСЛЕ сожжения героев', () => {
    const burnIdx = body.indexOf('user.heroes = user.heroes.filter((h) => !burnedUids.has(h.uid));');
    assert.ok(burnIdx > 0, 'строка сожжения героев не найдена');
    const ensureIdx = body.indexOf('ensureDisplaySlots(user);', burnIdx);
    assert.ok(ensureIdx > burnIdx, 'ensureDisplaySlots(user) должна идти сразу после сожжения');
  });

  it('вызов стоит ДО начисления звезды', () => {
    const ensureIdx = body.indexOf('ensureDisplaySlots(user);');
    const starIdx = body.indexOf('hero.stars += 1;');
    assert.ok(ensureIdx > 0 && starIdx > ensureIdx, 'порядок операций разъехался');
  });
});

describe('ensureDisplaySlots убирает сожжённого героя с витрины (поведение)', () => {
  // Та же функция, что использует и castle-display-slots.test.js — вытаскиваем
  // её реальное тело из server.js, а не переписываем формулу вручную.
  const marker = 'function ensureDisplaySlots(user) {';
  const start = src.indexOf(marker);
  assert.ok(start >= 0, 'ensureDisplaySlots не найдена в server.js');
  const end = src.indexOf('\n}', start);
  const fnSrc = src.slice(start, end + 2);
  // displaySlotsUnlocked — единственная внешняя зависимость, объявляем рядом.
  const helperSrc = `function displaySlotsUnlocked(user) {
    const lvl = user.castleLevel || 1;
    if (lvl >= 13) return 6;
    if (lvl >= 10) return 5;
    if (lvl >= 7) return 4;
    if (lvl >= 4) return 3;
    return 2;
  }
  const DISPLAY_SLOT_DEFS = [
    { id: 'slot_prod' }, { id: 'slot_int' }, { id: 'slot_agi' },
    { id: 'slot_sta' }, { id: 'slot_def' }, { id: 'slot_str' },
  ];`;
  // eslint-disable-next-line no-new-func
  const ensureDisplaySlots = new Function(`'use strict'; ${helperSrc} ${fnSrc} return ensureDisplaySlots;`)();

  it('сожжённый герой (только что убран из user.heroes) исчезает из displaySlots', () => {
    const user = {
      castleLevel: 13,
      heroes: [{ uid: 'h1' }], // 'burned1' уже отфильтрован — как сразу после сожжения
      displaySlots: { slot_prod: 'h1', slot_int: 'burned1' },
    };
    const changed = ensureDisplaySlots(user);
    assert.equal(changed, true);
    assert.deepEqual(user.displaySlots, { slot_prod: 'h1' });
  });

  it('живой герой не задет — идемпотентно на чистом профиле', () => {
    const user = { castleLevel: 13, heroes: [{ uid: 'h1' }], displaySlots: { slot_prod: 'h1' } };
    const changed = ensureDisplaySlots(user);
    assert.equal(changed, false);
    assert.deepEqual(user.displaySlots, { slot_prod: 'h1' });
  });
});
