// Итоги закрывшегося сезона во вкладке рейтингов (2.0.22).
//
// Просьба владельца: «добавь рейтинги прошлого сезона во вкладку рейтинги, все
// данные из файлов перенеси сюда».
//
// После вайпа живые доски показывают уже новый сезон: очки обнулены, замки
// откатаны, рейтинг арены подтянут к базе. Узнать, кто победил в прошлом,
// игроку неоткуда — поэтому итоговая таблица лежит снимком.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { previousSeasonBoard, previousSeasonBoards, ARCHIVE_DEPTH } = require('../season-archive');
const { rewardForPlace } = require('../rating-rewards');

describe('архив закрывшегося сезона', () => {
  it('обе доски отдают полную глубину', () => {
    for (const board of previousSeasonBoards()) {
      const data = previousSeasonBoard(board);
      assert.ok(data, `доска ${board} пропала`);
      assert.equal(data.depth, ARCHIVE_DEPTH, `у доски ${board} не хватает строк`);
    }
  });

  it('неизвестная доска не выдумывает таблицу', () => {
    assert.equal(previousSeasonBoard('power'), null);
    assert.equal(previousSeasonBoard(''), null);
    assert.equal(previousSeasonBoard(undefined), null);
  });

  it('места идут подряд с первого', () => {
    for (const board of previousSeasonBoards()) {
      const { leaderboard } = previousSeasonBoard(board);
      leaderboard.forEach((row, i) => {
        assert.equal(row.rank, i + 1, `доска ${board}: место ${row.rank} не на своём ряду`);
      });
    }
  });

  /**
   * Показатель обязан убывать вместе с местом. Ровно на этом ловились две
   * строки, которые владелец правил вручную: закреплённые игроки стояли с
   * числом выше, чем у тех, кто над ними.
   */
  it('показатель не растёт вниз по таблице', () => {
    const cases = [['pvp', 'arenaRating'], ['prosperity', 'prosperity']];
    for (const [board, field] of cases) {
      const { leaderboard } = previousSeasonBoard(board);
      for (let i = 1; i < leaderboard.length; i += 1) {
        assert.ok(
          leaderboard[i][field] <= leaderboard[i - 1][field],
          `доска ${board}: ${leaderboard[i].firstName} (${leaderboard[i][field]}) стоит ниже `
          + `${leaderboard[i - 1].firstName} (${leaderboard[i - 1][field]}), а число у него больше`,
        );
      }
    }
  });

  it('правки владельца на месте', () => {
    const arena = previousSeasonBoard('pvp').leaderboard;
    assert.equal(arena[4].firstName, 'asiAevoLelaD');
    assert.equal(arena[4].arenaRating, 2200, 'пятое место арены не 2.2K');

    const building = previousSeasonBoard('prosperity').leaderboard;
    assert.equal(building[3].firstName, 'asiAevoLelaD');
    assert.equal(building[3].prosperity, 152400, 'четвёртое место стройки не 152.4K');
  });

  /**
   * Своей копии таблицы призов у архива нет: награды приходят из
   * rating-rewards.js — того же модуля, по которому призы уходят игрокам.
   * Копия разъехалась бы с выдачей на первой же правке призовых.
   */
  it('награды берутся из живой таблицы призов, а не из копии', () => {
    for (const board of previousSeasonBoards()) {
      const { leaderboard } = previousSeasonBoard(board);
      for (const row of leaderboard) {
        const expected = rewardForPlace(board, row.rank);
        assert.equal(row.prize.crystals, expected.crystals,
          `доска ${board}, место ${row.rank}: алмазы разошлись с таблицей призов`);
        assert.deepEqual(row.prize.cards, expected.cards || {},
          `доска ${board}, место ${row.rank}: карты разошлись с таблицей призов`);
        assert.equal(row.prize.summonCards, expected.summonCards || 0);
      }
    }
  });

  it('у первых мест — карты, у первого места стройки мифическая', () => {
    const building = previousSeasonBoard('prosperity').leaderboard;
    assert.equal(building[0].prize.cards.mythic, 1);
    assert.equal(building[0].prize.crystals, 20000);

    const arena = previousSeasonBoard('pvp').leaderboard;
    assert.equal(arena[0].prize.cards.mythic, 1);
    assert.equal(arena[0].prize.crystals, 15000);
  });

  it('строки несут те же поля, что и живые доски — экран читает их одинаково', () => {
    const arena = previousSeasonBoard('pvp').leaderboard[0];
    assert.ok(arena.firstName && arena.id && arena.rank);
    assert.equal(typeof arena.arenaRating, 'number', 'экран берёт метрику арены из arenaRating');

    const building = previousSeasonBoard('prosperity').leaderboard[0];
    assert.equal(typeof building.prosperity, 'number', 'экран берёт метрику стройки из prosperity');
  });

  it('идентификаторы строк не выдают себя за игровые аккаунты', () => {
    for (const board of previousSeasonBoards()) {
      for (const row of previousSeasonBoard(board).leaderboard) {
        assert.match(row.id, /^arch:/, 'архивная строка притворяется живым профилем');
      }
    }
  });

  it('имена не потерялись — в обеих досках только непустые', () => {
    for (const board of previousSeasonBoards()) {
      for (const row of previousSeasonBoard(board).leaderboard) {
        assert.ok(String(row.firstName || '').trim().length > 0,
          `доска ${board}: пустое имя на месте ${row.rank}`);
      }
    }
  });
});
