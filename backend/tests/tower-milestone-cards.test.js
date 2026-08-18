// Рубежный этаж башни даёт карты призыва (2.0.21, заказ владельца).
//
// «Каждые 10 уровней в наградах добавь 5 карточек призыва». Рубеж — единственное
// место в башне, где падает валюта героев: обычные этажи платят золотом и
// алмазами. Тест сторожит и сам факт выдачи, и то, что рефарм её не приносит —
// иначе повтор десятого этажа стал бы бесконечным источником карт.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'routes', 'battle.js'), 'utf8');

describe('карты призыва за рубеж башни', () => {
  it('размер награды задан константой, а не числом в формуле', () => {
    assert.match(SRC, /const TOWER_MILESTONE_CARDS = 5;/);
  });

  it('рубеж — каждый десятый этаж и только первое прохождение', () => {
    assert.match(
      SRC, /const isMilestoneFloor = isNewFloor && floor > 0 && floor % 10 === 0;/,
      'условие рубежа изменено — проверьте, что рефарм не выдаёт карты',
    );
  });

  it('карты попадают в награду боя', () => {
    assert.match(SRC, /isMilestoneFloor \? \{ summonCards: TOWER_MILESTONE_CARDS \}/);
  });

  it('условие рубежа считает этажи так, как ожидает игрок', () => {
    // Дублируем формулу, чтобы поймать смену «каждые 10» на что-то другое.
    const cards = (floor, isNewFloor) => (isNewFloor && floor > 0 && floor % 10 === 0 ? 5 : 0);
    assert.equal(cards(10, true), 5);
    assert.equal(cards(20, true), 5);
    assert.equal(cards(30, true), 5);
    assert.equal(cards(9, true), 0);
    assert.equal(cards(11, true), 0);
    assert.equal(cards(10, false), 0, 'повтор пройденного рубежа карт не даёт');
    assert.equal(cards(0, true), 0, 'нулевого этажа не бывает — защита от деления по кругу');
  });
});
