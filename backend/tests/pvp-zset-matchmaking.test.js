// Арена без полного скана игроков (1.8.3).
//
// Раньше и /api/pvp/leaderboard, и подбор соперников строились по снапшоту ВСЕХ
// профилей. С ~117 игроков mget перестал влезать в лимит Upstash, и оба места
// молча схлопывались до in-memory карты инстанса — «список соперников из 2-3
// человек» и почти пустой рейтинг арены. Теперь: ZSET-борт pvp по arenaRating,
// топ читается ztop, соседи — zaround (10 выше / 10 ниже).
//
// Тесты идут без KV → storage работает на in-memory ZSET-фолбэке.
const test = require('node:test');
const assert = require('node:assert/strict');

const storage = require('../storage');
const LB = require('../leaderboards');
const { listPvpOpponents } = require('../pvp-season');

const heroPower = (u) => u.power || 0;

function makePlayer(rating, { power = 1000, points = 0, gender = 'male' } = {}) {
  const id = `guest_r${rating}`;
  return {
    id,
    firstName: `Боец ${rating}`,
    heroes: [{ templateId: 'orc_warrior' }],
    power,
    arenaRating: rating,
    seasonPoints: points,
    seasonPvpWins: 0,
    seasonPvpLosses: 0,
    gender,
  };
}

/** 41 игрок с рейтингами 800..1200 шагом 10; я — ровно в середине (1000). */
function seedLadder() {
  const users = {};
  for (let rating = 800; rating <= 1200; rating += 10) {
    const p = makePlayer(rating);
    users[p.id] = p;
  }
  return users;
}

async function fillBoard(users) {
  await storage.zclearLeaderboard('pvp');
  for (const u of Object.values(users)) {
    await storage.zaddLeaderboard('pvp', u.id, LB.pvpSortScore(u));
  }
}

test('скор борта pvp: рейтинг доминирует, сезонные очки — тай-брейк', () => {
  const a = LB.pvpSortScore(makePlayer(1200, { points: 0 }));
  const b = LB.pvpSortScore(makePlayer(1190, { points: 99_999 }));
  assert.ok(a > b, 'рейтинг важнее очков');
  const c = LB.pvpSortScore(makePlayer(1000, { points: 500 }));
  const d = LB.pvpSortScore(makePlayer(1000, { points: 100 }));
  assert.ok(c > d, 'при равном рейтинге выше тот, у кого больше очков');
});

test('leaderboardScores отдаёт pvp и чистит борт для неподходящих профилей', () => {
  const ok = LB.leaderboardScores(makePlayer(1100), heroPower);
  assert.equal(ok.pvp, LB.pvpSortScore(makePlayer(1100)));
  // Без героев в борт не попадаем (как и в остальных бортах).
  const noHeroes = LB.leaderboardScores({ id: 'guest_x', heroes: [], arenaRating: 1100 }, heroPower);
  assert.equal(noHeroes.pvp, null);
});

test('getPvpNeighbours: ровно 10 выше и 10 ниже по рейтингу, без себя', async () => {
  const users = seedLadder();
  await fillBoard(users);

  const neighbours = await LB.getPvpNeighbours({
    userId: 'guest_r1000', users, storage, before: 10, after: 10,
  });
  assert.ok(neighbours, 'соседи найдены через ZSET');

  const ratings = neighbours.map((u) => u.arenaRating).sort((x, y) => y - x);
  assert.ok(!ratings.includes(1000), 'себя в списке нет');
  const above = ratings.filter((r) => r > 1000);
  const below = ratings.filter((r) => r < 1000);
  assert.equal(above.length, 10, `10 соперников выше, получено ${above.length}`);
  assert.equal(below.length, 10, `10 соперников ниже, получено ${below.length}`);
  // Именно БЛИЖАЙШИЕ соседи, а не случайные из базы.
  assert.deepEqual(above.slice().sort((x, y) => x - y), [1010, 1020, 1030, 1040, 1050, 1060, 1070, 1080, 1090, 1100]);
  assert.deepEqual(below.slice().sort((x, y) => y - x), [990, 980, 970, 960, 950, 940, 930, 920, 910, 900]);
});

test('на краю рейтинга список не пустой (сверху соседей меньше)', async () => {
  const users = seedLadder();
  await fillBoard(users);
  const top = await LB.getPvpNeighbours({ userId: 'guest_r1200', users, storage, before: 10, after: 10 });
  assert.ok(top && top.length >= 10, 'лидер видит соперников снизу');
  assert.ok(top.every((u) => u.arenaRating < 1200));
});

test('пустой борт → null (вызывающий падает на legacy-подбор)', async () => {
  await storage.zclearLeaderboard('pvp');
  const none = await LB.getPvpNeighbours({ userId: 'guest_r1000', users: {}, storage });
  assert.equal(none, null);
});

test('тестовые аккаунты и профили без героев в соседи не попадают', async () => {
  const users = seedLadder();
  users.guest_test_dummy = { id: 'guest_test_dummy', heroes: [{ templateId: 'x' }], arenaRating: 1005, power: 1000 };
  users.guest_r1015 = { id: 'guest_r1015', heroes: [], arenaRating: 1015, power: 1000 }; // без героев
  await fillBoard(users);
  // Борт пополняем напрямую, минуя eligible-фильтр, чтобы проверить фильтр ЧТЕНИЯ.
  await storage.zaddLeaderboard('pvp', 'guest_test_dummy', LB.pvpSortScore(users.guest_test_dummy));
  await storage.zaddLeaderboard('pvp', 'guest_r1015', LB.pvpSortScore(users.guest_r1015));

  const neighbours = await LB.getPvpNeighbours({ userId: 'guest_r1000', users, storage, before: 10, after: 10 });
  const ids = neighbours.map((u) => u.id);
  assert.ok(!ids.includes('guest_test_dummy'), 'тестовый аккаунт отфильтрован');
  assert.ok(!ids.includes('guest_r1015'), 'профиль без героев отфильтрован');
});

test('пул из соседей ZSET даёт listPvpOpponents те же 10↑/10↓, что полный снапшот', async () => {
  const users = seedLadder();
  await fillBoard(users);
  const me = users.guest_r1000;

  // Как в server.js: пул = я + соседи из ZSET, профили всех игроков не читаем.
  const neighbours = await LB.getPvpNeighbours({ userId: me.id, users, storage, before: 25, after: 25 });
  const pool = { [me.id]: me };
  for (const u of neighbours) pool[u.id] = u;

  const viaZset = listPvpOpponents(me.id, pool, heroPower, { limit: 20 });
  const viaFullScan = listPvpOpponents(me.id, users, heroPower, { limit: 20 });

  assert.equal(viaZset.opponents.length, 20, 'полные 20 соперников');
  assert.deepEqual(
    viaZset.opponents.map((o) => o.opponentRating),
    viaFullScan.opponents.map((o) => o.opponentRating),
    'состав и порядок совпадают с полным сканом',
  );
});

// Регрессия прода: борт pvp появился уже с 3 member'ами (успели сохраниться
// игроки до первого чтения), backfill при условии `zcard===0` не запустился, и
// рейтинг арены отдавал 3 записи вместо 50. Отметка «борт мигрирован» лечит это
// для ЛЮБОГО нового борта.
test('новый борт с горстью member: backfill всё равно запускается (по отметке)', async () => {
  const users = seedLadder();
  await storage.zclearLeaderboard('pvp');
  // Борт «частично живой»: 3 игрока попали в него обычными сохранениями.
  const ids = Object.keys(users).slice(0, 3);
  for (const id of ids) await storage.zaddLeaderboard('pvp', id, LB.pvpSortScore(users[id]));
  assert.equal(await storage.zcardLeaderboard('pvp'), 3);

  let backfillCalls = 0;
  const board = await LB.getPvpLeaderboardZset({
    users,
    loadAllUsers: async () => { backfillCalls += 1; return users; },
    heroPowerFn: heroPower,
    storage,
    limit: 50,
  });
  assert.equal(backfillCalls, 1, 'миграция запустилась, хотя борт не был пустым');
  assert.equal(board.length, 41, 'в рейтинге вся лестница, а не 3 игрока');
  assert.equal(await storage.zcardLeaderboard('pvp'), 41);

  // Повторное чтение уже НЕ мигрирует (отметка стоит).
  const again = await LB.getPvpLeaderboardZset({
    users, loadAllUsers: async () => { backfillCalls += 1; return users; },
    heroPowerFn: heroPower, storage, limit: 50,
  });
  assert.equal(backfillCalls, 1, 'второй раз снапшот не читается');
  assert.equal(again.length, 41);
});

test('ZSET-топ арены совпадает по составу с legacy-строителем', async () => {
  const users = seedLadder();
  await fillBoard(users);
  const fromZset = await LB.getPvpLeaderboardZset({
    users, loadAllUsers: async () => users, heroPowerFn: heroPower, storage, limit: 10,
  });
  assert.ok(fromZset, 'борт прочитан');
  assert.deepEqual(
    fromZset.map((r) => r.id),
    Object.values(users).sort((a, b) => b.arenaRating - a.arenaRating).slice(0, 10).map((u) => u.id),
  );
  // Форма записи не разъехалась с legacy: те же поля. frame — рамка портрета,
  // добавлена осознанно (ui(rating): рамки в рейтингах, equippedFrame → борт).
  assert.deepEqual(Object.keys(fromZset[0]).sort(), [
    'arenaRating', 'firstName', 'frame', 'id', 'lordAvatarTemplateId', 'losses', 'power', 'rank', 'seasonPoints', 'wins',
  ]);
});
