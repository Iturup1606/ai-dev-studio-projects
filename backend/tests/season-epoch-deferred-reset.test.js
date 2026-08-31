// БАГ 4: еженедельная активность, счётчики арены и попытки осады «сбрасывались
// сами» после деплоев.
//
// Корень общий с BUG-1: сезон считался по дефолтной эпохе, пока maintenance-
// блоб с betaStartAt не прочитан. Холодный инстанс видел чужой seasonId и:
//  • resetAllianceProgress обнулял guild.activity (шкала «1/90») и заявки
//    помощи — закрыто гейтом в alliance.js (тесты alliance-season-epoch-gate);
//  • initAllianceWorld пересоздавал форты — потраченные попытки осады
//    возвращались к 5/5 — закрыто гейтом ensureAllianceWorldSeason;
//  • ensureUserGameSeason/rolloverUserSeason и ensurePvpSeasonUser сбрасывали
//    игроку застройку, дневные задания и рейтинг арены, а корректный инстанс
//    повторял сброс — закрыто гейтами в этом файле тестов.
const test = require('node:test');
const assert = require('node:assert/strict');

const gameSeason = require('../game-season');
const { ensurePvpSeasonUser } = require('../pvp-season');

const OLD_SEASON = 'gs_definitely_outdated';

test.afterEach(() => gameSeason.__setEpochResolvedForTests(false));

test('эпоха НЕ разрешена → ролловер профиля ОТЛОЖЕН: застройка и сезон целы', () => {
  gameSeason.__setEpochResolvedForTests(false);
  const user = {
    id: 'u_weekly',
    gameSeasonId: OLD_SEASON,
    buildings: { sawmill: { level: 8 } },
    castleLevel: 6,
    resources: { gold: 500_000 },
    seasonArchives: [],
  };
  const result = gameSeason.ensureUserGameSeason(user);
  assert.equal(result.deferred, true, 'ролловер помечен как отложенный');
  assert.equal(result.reset, false, 'сброса нет');
  assert.equal(user.gameSeasonId, OLD_SEASON, 'сезон профиля не переключён');
  assert.equal(user.buildings.sawmill.level, 8, 'застройка не сброшена');
  assert.equal(user.castleLevel, 6);
  assert.equal(user.resources.gold, 500_000, 'накопленные ресурсы не обнулены');
});

test('эпоха разрешена → ролловер профиля работает как раньше', () => {
  gameSeason.__setEpochResolvedForTests(true);
  const user = {
    id: 'u_weekly2',
    gameSeasonId: OLD_SEASON,
    buildings: { sawmill: { level: 8 } },
    castleLevel: 6,
    resources: { gold: 500_000 },
    seasonArchives: [],
  };
  const result = gameSeason.ensureUserGameSeason(user);
  assert.equal(result.reset, true, 'легальный сезонный ролловер прошёл');
  assert.notEqual(user.gameSeasonId, OLD_SEASON, 'сезон переключён');
  assert.equal(user.buildings.sawmill.level, 1, 'застройка сброшена к старту сезона');
});

test('эпоха НЕ разрешена → арена НЕ сбрасывается (рейтинг, очки, победы)', () => {
  gameSeason.__setEpochResolvedForTests(false);
  const user = {
    id: 'u_arena',
    seasonId: OLD_SEASON,
    arenaRating: 2600,
    seasonPoints: 1400,
    seasonPvpWins: 37,
    seasonPvpLosses: 5,
  };
  ensurePvpSeasonUser(user);
  assert.equal(user.seasonId, OLD_SEASON, 'pvp-сезон не переключён — сброс ждёт');
  assert.equal(user.arenaRating, 2600, 'рейтинг не обнулён');
  assert.equal(user.seasonPoints, 1400);
  assert.equal(user.seasonPvpWins, 37, 'счётчик побед арены не сброшен');
});

test('эпоха разрешена → арена сбрасывается к базе, как требует 2.0.22', () => {
  gameSeason.__setEpochResolvedForTests(true);
  const user = {
    id: 'u_arena2',
    seasonId: OLD_SEASON,
    arenaRating: 2600,
    seasonPoints: 1400,
    seasonPvpWins: 37,
    seasonPvpLosses: 5,
  };
  ensurePvpSeasonUser(user);
  assert.notEqual(user.seasonId, OLD_SEASON, 'pvp-сезон переключён');
  assert.equal(user.arenaRating, 1000, 'рейтинг к базе (DEFAULT_RATING)');
  assert.equal(user.seasonPvpWins, 0);
});

test('активность альянса и заявки помощи переживают неразрешённую эпоху', () => {
  // Симптом «шкала 1/90 обнуляется» — guild.activity затиралась вайпом.
  gameSeason.__setEpochResolvedForTests(false);
  const alliance = require('../alliance');
  // Ключ недели — ТЕКУЩИЙ, а не зашитый: недельный ролловер активности
  // (ensureGuildActivity) идёт по календарю и от гейта эпохи не зависит.
  // С захардкоженным '2026-W35' тест был привязан к дате написания и падал
  // в первый же понедельник новой недели.
  const currentWeek = alliance.activityWeekKey();
  const guild = {
    id: 'g_weekly',
    _allianceV2: true,
    allianceSeasonId: OLD_SEASON,
    name: 'Test',
    members: ['u1'],
    memberStats: {},
    level: 3,
    gloryXp: 400,
    treasury: { gold: 1000, wood: 0, stone: 0, iron: 0 },
    activity: { weekKey: currentWeek, stars: 37, target: 90, chestClaimedWeek: '' },
    helpRequests: [{ id: 'h1', userId: 'u1', type: 'building', key: 'constructionQueue' }],
  };
  alliance.ensureAllianceGuild(guild);
  assert.equal(guild.activity.stars, 37, 'звёзды weekly-активности не обнулены');
  assert.equal(guild.activity.weekKey, currentWeek);
  assert.equal(guild.helpRequests.length, 1, 'заявки помощи не исчезли');
});
