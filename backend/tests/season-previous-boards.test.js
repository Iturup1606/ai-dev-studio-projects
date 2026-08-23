// Таблицы «на момент закрытия сезона» — по ним владелец раздаёт награды.
//
// Панель первой версии считала их только из архивов и без castleLevel. Обе
// ошибки били по одному и тому же: лидер застройки avarice с 162к очков в
// таблице выглядел неправильно — часть игроков вообще отсутствовала (архив
// появляется лишь у зашедших после сброса), а у остальных не считался замок,
// самое дорогое здание (40 145 очков из 184 000 максимума).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { buildPreviousSeasonBoards, toPublicRow, boardRows } = require('../season-previous');
const { currentGameSeason } = require('../game-season');
const { calcProsperity } = require('../buildings-progression');

const CURRENT = currentGameSeason().seasonId;
const city = (level) => ({
  castleLevel: level,
  buildings: {
    akademiya: { level }, kuznitsa: { level }, arena: { level }, shop: { level },
    market: { level }, sawmill: { level }, quarry: { level },
    iron_mine: { level }, gold_mine: { level },
  },
});

describe('таблицы закрытия сезона', () => {
  it('берёт и тех, кто ещё не заходил после сброса', () => {
    const boards = buildPreviousSeasonBoards([
      // Зашёл после закрытия — состояние в архиве, профиль уже обнулён.
      {
        id: 'returned',
        gameSeasonId: CURRENT,
        castleLevel: 1,
        seasonArchives: [{ seasonId: 'gs0', createdAt: 111, progress: { ...city(18), arenaRating: 2600 } }],
      },
      // Не заходил — снимок прошлого сезона лежит прямо в профиле.
      { id: 'sleeping', gameSeasonId: 'gs0', ...city(20), arenaRating: 2900 },
      // Уже играет в новом сезоне и архива не имеет — в таблицу закрытия не идёт.
      { id: 'newcomer', gameSeasonId: CURRENT, ...city(4), arenaRating: 1200 },
    ]);

    assert.deepEqual(boards.building.map((r) => r.userId), ['sleeping', 'returned']);
    assert.deepEqual(boards.arena.map((r) => r.userId), ['sleeping', 'returned']);
    assert.equal(boards.withArchive, 1);
    assert.equal(boards.fromLiveProfile, 1);
    assert.equal(boards.previousSeasonId, 'gs0');
  });

  it('замок входит в очки застройки', () => {
    const boards = buildPreviousSeasonBoards([{ id: 'avarice', gameSeasonId: 'gs0', ...city(20) }]);
    const row = boards.building[0];
    assert.equal(row.prosperity, calcProsperity(city(20)), 'очки разошлись с игровой формулой');
    // Без замка получалось заметно меньше — именно так таблица и занижала всех.
    assert.ok(row.prosperity > calcProsperity({ buildings: city(20).buildings }));
  });

  it('места проставлены и профиль наружу не утекает', () => {
    const boards = buildPreviousSeasonBoards([
      { id: 'low', gameSeasonId: 'gs0', ...city(5) },
      { id: 'high', gameSeasonId: 'gs0', ...city(15) },
    ]);
    assert.deepEqual(boards.building.map((r) => r.place), [1, 2]);
    assert.equal(boards.building[0].userId, 'high');
    assert.ok(boards.building[0].user, 'раздаче наград нужен сам профиль');
    assert.equal(toPublicRow(boards.building[0]).user, undefined, 'профиль уехал в панель целиком');
  });

  it('доска рейтинга сопоставлена с таблицей', () => {
    const boards = buildPreviousSeasonBoards([{ id: 'x', gameSeasonId: 'gs0', ...city(9), arenaRating: 1700 }]);
    assert.equal(boardRows(boards, 'prosperity'), boards.building);
    assert.equal(boardRows(boards, 'pvp'), boards.arena);
    assert.equal(boardRows(boards, 'power'), null);
  });
});
