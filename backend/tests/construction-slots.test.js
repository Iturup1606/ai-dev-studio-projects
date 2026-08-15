/**
 * Слоты стройки (2.0.9).
 *
 * Баг владельца: «купил третьего строителя, но не даёт его отправить строить».
 * Считалось КОЛИЧЕСТВО слотов — 1 + (замок ≥ 5) + (куплен третий) — и у игрока
 * с замком ниже пятого купленный слот молча подменял собой второй: он платил за
 * третьего строителя, получал два слота вместо трёх, а `freeConstructionSlot`
 * при занятом первом отдавал `constructionQueue2`, которого у него нет.
 *
 * Слоты независимы: первый есть всегда, второй открывает уровень замка, третий
 * — покупка, и купленный обязан работать сразу.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  openConstructionSlots,
  maxConstructionSlots,
  freeConstructionSlot,
  SECOND_SLOT_CASTLE_LEVEL,
} = require('../economy-features');

const player = (over = {}) => ({ castleLevel: 1, thirdBuildSlot: false, ...over });

test('новичок строит одним слотом', () => {
  const u = player();
  assert.deepEqual(openConstructionSlots(u), ['constructionQueue']);
  assert.equal(maxConstructionSlots(u), 1);
  assert.equal(freeConstructionSlot(u), 'constructionQueue');
});

test('второй слот открывает уровень замка', () => {
  const u = player({ castleLevel: SECOND_SLOT_CASTLE_LEVEL });
  assert.deepEqual(openConstructionSlots(u), ['constructionQueue', 'constructionQueue2']);
  u.constructionQueue = { type: 'building' };
  assert.equal(freeConstructionSlot(u), 'constructionQueue2');
});

test('КУПЛЕННЫЙ третий работает и при низком замке — это и был баг', () => {
  const u = player({ thirdBuildSlot: true });
  // Второго ещё нет (замок 1), но купленный обязан быть доступен.
  assert.deepEqual(openConstructionSlots(u), ['constructionQueue', 'constructionQueue3']);
  assert.equal(maxConstructionSlots(u), 2);

  u.constructionQueue = { type: 'building' };
  // Раньше здесь возвращался 'constructionQueue2' — слот, которого у игрока нет.
  assert.equal(freeConstructionSlot(u), 'constructionQueue3');

  u.constructionQueue3 = { type: 'building' };
  assert.equal(freeConstructionSlot(u), null, 'обе стройки идут — свободных нет');
});

test('замок 5 плюс покупка дают все три слота', () => {
  const u = player({ castleLevel: 7, thirdBuildSlot: true });
  assert.equal(maxConstructionSlots(u), 3);
  u.constructionQueue = { type: 'castle' };
  assert.equal(freeConstructionSlot(u), 'constructionQueue2');
  u.constructionQueue2 = { type: 'building' };
  assert.equal(freeConstructionSlot(u), 'constructionQueue3');
});

test('свободным считается ровно тот слот, который пуст', () => {
  // Дыра в середине: первый занят, второй свободен, третий занят.
  const u = player({ castleLevel: 9, thirdBuildSlot: true });
  u.constructionQueue = { type: 'building' };
  u.constructionQueue3 = { type: 'building' };
  assert.equal(freeConstructionSlot(u), 'constructionQueue2');
});
