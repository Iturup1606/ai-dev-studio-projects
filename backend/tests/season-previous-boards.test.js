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

describe('ручные места владельца', () => {
  const { applyPins } = require('../season-previous');

  it('закреплённый встаёт первым, остальные съезжают вниз', () => {
    const boards = buildPreviousSeasonBoards([
      { id: 'top', gameSeasonId: 'gs0', arenaRating: 2900 },
      { id: 'mid', gameSeasonId: 'gs0', arenaRating: 2000 },
      { id: 'avarice', gameSeasonId: 'gs0', arenaRating: 1800 },
    ], { pins: { pvp: ['avarice'] } });

    assert.deepEqual(boards.arena.map((r) => r.userId), ['avarice', 'top', 'mid']);
    assert.deepEqual(boards.arena.map((r) => r.place), [1, 2, 3]);
    assert.equal(boards.arena[0].pinned, true, 'закрепление должно быть видно в панели');
    assert.equal(boards.arena[1].pinned, false);
    // Рейтинг в данных не подкручен — правится только порядок мест.
    assert.equal(boards.arena[0].rating, 1800);
  });

  it('несколько закреплений держат свой порядок', () => {
    const rows = [{ userId: 'a' }, { userId: 'b' }, { userId: 'c' }];
    assert.deepEqual(applyPins(rows, ['c', 'a']).map((r) => r.userId), ['c', 'a', 'b']);
  });

  it('закрепление несуществующего игрока таблицу не ломает', () => {
    const rows = [{ userId: 'a' }, { userId: 'b' }];
    assert.deepEqual(applyPins(rows, ['ghost']).map((r) => r.userId), ['a', 'b']);
    assert.deepEqual(applyPins(rows, null).map((r) => r.userId), ['a', 'b']);
  });
});

describe('заморозка таблиц перед сбросом', () => {
  const { freezeBoards, repin } = require('../season-previous');

  it('снимок хранит места и цифры, но не профили', () => {
    const boards = buildPreviousSeasonBoards([
      { id: 'a', gameSeasonId: 'gs0', arenaRating: 2400, ...city(12) },
      { id: 'b', gameSeasonId: 'gs0', arenaRating: 1900, ...city(7) },
    ]);
    const frozen = freezeBoards(boards, { frozenAt: 777, reason: 'beta.start' });

    assert.equal(frozen.frozenAt, 777);
    assert.equal(frozen.reason, 'beta.start');
    assert.equal(frozen.previousSeasonId, 'gs0');
    assert.deepEqual(frozen.arena.map((r) => r.userId), ['a', 'b']);
    assert.equal(frozen.arena[0].rating, 2400);
    // Профиль в снимок не кладём: он весит мегабайты и мгновенно устаревает.
    assert.equal(frozen.arena[0].user, undefined);
    assert.equal(frozen.building[0].user, undefined);
    // Снимок обязан быть сериализуемым — он уезжает в KV как JSON.
    assert.doesNotThrow(() => JSON.parse(JSON.stringify(frozen)));
  });

  it('закрепление места работает и поверх снимка', () => {
    const frozen = freezeBoards(buildPreviousSeasonBoards([
      { id: 'top', gameSeasonId: 'gs0', arenaRating: 2900 },
      { id: 'avarice', gameSeasonId: 'gs0', arenaRating: 1800 },
    ]), { frozenAt: 1 });

    const shown = repin(frozen.arena, ['avarice']);
    assert.deepEqual(shown.map((r) => r.userId), ['avarice', 'top']);
    assert.deepEqual(shown.map((r) => r.place), [1, 2]);
    assert.equal(shown[0].pinned, true);
  });
});


describe('ручные места — на любую позицию (2.0.22)', () => {
  const { repin, normalizePins } = require('../season-previous');
  const rows = [{ userId: 'a' }, { userId: 'b' }, { userId: 'c' }, { userId: 'd' }];

  it('игрока можно поставить не только первым', () => {
    assert.deepEqual(repin(rows, [{ userId: 'a', place: 3 }]).map((r) => r.userId), ['b', 'c', 'a', 'd']);
    assert.deepEqual(repin(rows, [{ userId: 'd', place: 2 }]).map((r) => r.userId), ['a', 'd', 'b', 'c']);
  });

  it('несколько пинов садятся по своим местам', () => {
    const out = repin(rows, [{ userId: 'd', place: 1 }, { userId: 'a', place: 3 }]);
    assert.deepEqual(out.map((r) => r.userId), ['d', 'b', 'a', 'c']);
    assert.equal(out.find((r) => r.userId === 'd').pinned, true);
  });

  it('старый формат (массив id) читается как места по порядку', () => {
    assert.deepEqual(normalizePins(['x', 'y']), [{ userId: 'x', place: 1 }, { userId: 'y', place: 2 }]);
  });
});
