// Сезон закрылся — рейтинги обязаны показывать НОВЫЙ сезон, а не хвост старого
// (жалоба владельца 2.0.22: «в новом сезоне неправильно считаются рейтинги»).
//
// Две независимые дыры, обе чинились здесь:
//   1. Арена сбрасывалась мягко. rolloverUserSeason обнуляет рейтинг только при
//      user.seasonId !== season.seasonId, а ensurePvpSeasonUser успевал раньше:
//      он ставил seasonId текущим и пересчитывал рейтинг «половиной отрыва».
//      Ролловер после этого видел совпадение и не трогал ничего — игрок с 3000
//      начинал сезон с 2000 вместо 1000.
//   2. Сезонный сброс ленивый: пока лидер прошлого сезона не зашёл в игру, в
//      его профиле лежит прошлая застройка. Без отметки сезона он держал первое
//      место нового рейтинга городом, которого у него уже нет.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { ensurePvpSeasonUser } = require('../pvp-season');
const { currentGameSeason } = require('../game-season');
const LB = require('../leaderboards');

// Тесты проверяют механику сезонного сброса — эпоху разрешаем явно (с 30.08
// сброс отложен, пока эпоха не разрешена чтением maintenance-блоба — BUG-1/4).
require('../game-season').__setEpochResolvedForTests(true);

const heroPower = () => 500;

function player(extra = {}) {
  return {
    id: 'guest_reset_check',
    heroes: [{ templateId: 'orc_warrior' }],
    castleLevel: 8,
    buildings: { castle: { level: 8 }, market: { level: 6 } },
    arenaRating: 3000,
    seasonPoints: 700,
    ...extra,
  };
}

describe('сброс рейтингов при смене сезона', () => {
  it('арена падает до базы, а не до половины отрыва', () => {
    const u = ensurePvpSeasonUser(player({ seasonId: 'gs_old' }));
    assert.equal(u.arenaRating, 1000, 'мягкий сброс вернулся — ролловер его уже не догонит');
    assert.equal(u.seasonPoints, 0);
    assert.equal(u.seasonPvpWins, 0);
    assert.equal(u.seasonPvpLosses, 0);
  });

  it('повторный вызов в том же сезоне рейтинг не трогает', () => {
    const season = currentGameSeason().seasonId;
    const u = ensurePvpSeasonUser(player({ seasonId: season, arenaRating: 1450, seasonPoints: 120 }));
    assert.equal(u.arenaRating, 1450, 'сброс сработал повторно внутри сезона');
    assert.equal(u.seasonPoints, 120);
  });

  it('игрок прошлого сезона не висит в застройке и на арене', () => {
    const stale = LB.leaderboardScores(player({ gameSeasonId: 'gs_old' }), heroPower);
    assert.equal(stale.prosperity, null, 'прошлосезонная застройка попала в новый рейтинг');
    assert.equal(stale.pvp, null, 'прошлосезонный рейтинг арены попал в новый сезон');
    // Несезонные борта сброса не знают — герои и этажи остаются при игроке.
    assert.ok(stale.power > 0);
    assert.ok(stale.wins != null);
  });

  it('игрок текущего сезона считается как обычно', () => {
    const fresh = LB.leaderboardScores(player({ gameSeasonId: currentGameSeason().seasonId }), heroPower);
    assert.ok(fresh.prosperity > 0);
    assert.ok(fresh.pvp > 0);
  });

  it('профиль без отметки сезона из рейтинга не выбрасывается', () => {
    // Легаси-профили и фикстуры: «не знаем» не повод опустошать доску.
    const legacy = LB.leaderboardScores(player(), heroPower);
    assert.ok(legacy.prosperity > 0);
    assert.ok(legacy.pvp > 0);
  });
});
