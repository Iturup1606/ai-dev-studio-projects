// ZSET-лидерборды: storage-операции (file-mode fallback), скоры/хуки,
// backfill и паритет топ-N ZSET-пути с legacy-строителями.
// Тесты гоняются без KV → storage работает в local fallback (in-memory ZSET).
const test = require('node:test');
const assert = require('node:assert/strict');

const storage = require('../storage');
const LB = require('../leaderboards');

const heroPower = (u) => u.power || 0;

function makeUser(n, overrides = {}) {
  const id = `guest_player${String(n).padStart(8, '0')}`;
  return {
    id,
    firstName: `Игрок ${n}`,
    heroes: [{ templateId: 'orc_warrior' }],
    power: n * 100,
    wins: n * 3,
    winsByMode: { pvp: n * 3 }, // «Чемпионы»/«Афродиты» — по PvP-победам (1.5.8)
    losses: n,
    pveTier: (n * 7) % 11,
    towerFloor: n * 2,
    castleLevel: Math.min(20, 1 + n),
    gender: n % 2 ? 'female' : 'male',
    ...overrides,
  };
}

async function clearBoards() {
  for (const b of LB.LEADERBOARD_BOARDS) {
    await storage.zclearLeaderboard(b);
  }
}

test('storage ZSET: local fallback — zadd/ztop/zscore/zrank/zrem/zcard', async () => {
  await storage.zclearLeaderboard('unit_board');
  await storage.zaddLeaderboard('unit_board', 'u1', 100);
  await storage.zaddLeaderboard('unit_board', 'u2', 300);
  await storage.zaddLeaderboard('unit_board', 'u3', 200);
  // upsert того же member'а перезаписывает скор
  await storage.zaddLeaderboard('unit_board', 'u1', 150);

  const top = await storage.ztopLeaderboard('unit_board', 2);
  assert.deepEqual(top, [
    { member: 'u2', score: 300 },
    { member: 'u3', score: 200 },
  ]);
  assert.equal(await storage.zscoreLeaderboard('unit_board', 'u1'), 150);
  assert.equal(await storage.zrankLeaderboard('unit_board', 'u1'), 2);
  assert.equal(await storage.zrankLeaderboard('unit_board', 'u404'), null);
  assert.equal(await storage.zcardLeaderboard('unit_board'), 3);

  await storage.zremLeaderboard('unit_board', 'u2');
  assert.deepEqual(
    (await storage.ztopLeaderboard('unit_board', 10)).map((r) => r.member),
    ['u3', 'u1'],
  );

  // при равном скоре — member desc (семантика ZREVRANGE)
  await storage.zclearLeaderboard('unit_board');
  await storage.zaddLeaderboard('unit_board', 'ua', 50);
  await storage.zaddLeaderboard('unit_board', 'ub', 50);
  assert.deepEqual(
    (await storage.ztopLeaderboard('unit_board', 10)).map((r) => r.member),
    ['ub', 'ua'],
  );

  await storage.zclearLeaderboard('unit_board');
  assert.equal(await storage.zcardLeaderboard('unit_board'), 0);
});

test('storage ZSET: zremFromAllLeaderboards и deleteUser чистят все борды', async () => {
  await clearBoards();
  const u = makeUser(1);
  await LB.updateUserLeaderboards(u, heroPower, storage);
  for (const b of LB.LEADERBOARD_BOARDS) {
    assert.ok((await storage.zcardLeaderboard(b)) > 0, `борд ${b} должен быть не пуст`);
  }
  await storage.deleteUser(u.id);
  for (const b of LB.LEADERBOARD_BOARDS) {
    assert.equal(await storage.zscoreLeaderboard(b, u.id), null, `${b} очищен от ${u.id}`);
  }
});

test('leaderboardScores: членство в бордах совпадает с фильтрами legacy', async () => {
  const u = makeUser(5);
  const s = LB.leaderboardScores(u, heroPower);
  assert.equal(s.power, 500);
  assert.equal(s.floors, LB.floorSortScore(u));
  assert.equal(s.wins, LB.winsSortScore(u));
  assert.ok(s.prosperity > 0);
  assert.equal(s.aphrodites, LB.winsSortScore(u)); // n=5 — female

  const male = LB.leaderboardScores(makeUser(6), heroPower);
  assert.equal(male.aphrodites, null);

  const noHeroes = LB.leaderboardScores(makeUser(7, { heroes: [] }), heroPower);
  assert.equal(noHeroes.power, null);
  assert.equal(noHeroes.floors, null);
  assert.equal(noHeroes.wins, null);
  assert.ok(noHeroes.prosperity > 0); // prosperity не требует героев

  const testAcc = LB.leaderboardScores(makeUser(8, { id: 'guest_test_00000008' }), heroPower);
  // pvp (1.8.3) — борт арены по arenaRating, те же фильтры членства.
  assert.deepEqual(testAcc, { power: null, floors: null, wins: null, prosperity: null, aphrodites: null, pvp: null });
});

test('updateUserLeaderboards: zadd для членов, zrem для нечленов', async () => {
  await clearBoards();
  const u = makeUser(9);
  await LB.updateUserLeaderboards(u, heroPower, storage);
  assert.equal(await storage.zscoreLeaderboard('power', u.id), 900);
  assert.equal(await storage.zscoreLeaderboard('aphrodites', u.id), LB.winsSortScore(u));

  // потерял героев → вылетел из power/floors/wins/aphrodites
  u.heroes = [];
  await LB.updateUserLeaderboards(u, heroPower, storage);
  assert.equal(await storage.zscoreLeaderboard('power', u.id), null);
  assert.equal(await storage.zscoreLeaderboard('wins', u.id), null);
  assert.ok((await storage.zscoreLeaderboard('prosperity', u.id)) > 0);

  // смена пола → вылетел из aphrodites
  const f = makeUser(11);
  await LB.updateUserLeaderboards(f, heroPower, storage);
  f.gender = 'male';
  await LB.updateUserLeaderboards(f, heroPower, storage);
  assert.equal(await storage.zscoreLeaderboard('aphrodites', f.id), null);
});

test('backfillLeaderboards наполняет ZSET из карты игроков', async () => {
  await clearBoards();
  const users = {};
  for (let n = 1; n <= 10; n++) users[`guest_player${String(n).padStart(8, '0')}`] = makeUser(n);
  users['ghost_noheroes'] = makeUser(99, { id: 'ghost_noheroes', heroes: [] });

  const counts = await LB.backfillLeaderboards(users, heroPower, storage);
  assert.equal(counts.power, 10); // безгероевый не попал
  assert.equal(counts.prosperity, 11); // prosperity не требует героев
  assert.equal(counts.aphrodites, 5); // нечётные n — female
  assert.equal(await storage.zcardLeaderboard('wins'), 10);
});

test('ZSET топ-N совпадает с legacy-строителями на одинаковых данных', async () => {
  await clearBoards();
  const users = {};
  // sawmill level = n → строго различное prosperity (castleLevel упирается в 20)
  for (let n = 1; n <= 20; n++) {
    users[`guest_player${String(n).padStart(8, '0')}`] = makeUser(n, { buildings: { sawmill: { level: n } } });
  }
  await LB.backfillLeaderboards(users, heroPower, storage);

  const limit = 10;
  const cases = [
    ['power', LB.buildPowerLeaderboard(users, heroPower, limit), await LB.getPowerLeaderboard({ users, heroPowerFn: heroPower, storage, limit })],
    ['floors', LB.buildFloorLeaderboard(users, limit), await LB.getFloorLeaderboard({ users, heroPowerFn: heroPower, storage, limit })],
    ['wins', LB.buildWinsLeaderboard(users, limit), await LB.getWinsLeaderboard({ users, heroPowerFn: heroPower, storage, limit })],
    ['prosperity', LB.buildProsperityLeaderboard(users, limit), await LB.getProsperityLeaderboard({ users, heroPowerFn: heroPower, storage, limit })],
    ['aphrodites', LB.buildAphroditesLeaderboard(users, limit), await LB.getAphroditesLeaderboard({ users, heroPowerFn: heroPower, storage, limit })],
  ];
  for (const [board, legacy, zset] of cases) {
    assert.ok(zset, `ZSET-путь ${board} вернул результат`);
    assert.deepEqual(
      zset.map((e) => ({ id: e.id, rank: e.rank })),
      legacy.map((e) => ({ id: e.id, rank: e.rank })),
      `топ-${limit} ${board}: ZSET === legacy`,
    );
    // форма записей тоже совпадает
    assert.deepEqual(zset, legacy, `записи ${board} идентичны`);
  }
});

test('ZSET чтение: ленивый backfill через loadAllUsers при пустом борте', async () => {
  await clearBoards();
  const users = {};
  for (let n = 1; n <= 5; n++) users[`guest_player${String(n).padStart(8, '0')}`] = makeUser(n);

  let loadCalls = 0;
  const loadAllUsers = async () => { loadCalls += 1; return users; };
  const top = await LB.getPowerLeaderboard({
    users: {}, // in-memory пуст — гидрация идёт через backfill+users из loadAllUsers
    loadAllUsers,
    heroPowerFn: heroPower,
    storage,
    limit: 3,
  });
  assert.equal(loadCalls, 1, 'backfill вызвал loadAllUsers один раз');
  assert.equal(top.length, 3);
  assert.equal(top[0].id, 'guest_player00000005');

  // второй вызов — борт уже наполнен, полный скан не нужен
  const again = await LB.getPowerLeaderboard({ users, loadAllUsers, heroPowerFn: heroPower, storage, limit: 3 });
  assert.equal(loadCalls, 1);
  assert.equal(again.length, 3);
});

test('ZSET чтение: «призрак» без записи игрока отбрасывается', async () => {
  await clearBoards();
  const users = {};
  for (let n = 1; n <= 3; n++) users[`guest_player${String(n).padStart(8, '0')}`] = makeUser(n);
  await LB.backfillLeaderboards(users, heroPower, storage);
  // удалённый аккаунт остался в ZSET (записи игрока нет ни в users, ни в loadUser)
  await storage.zaddLeaderboard('power', 'guest_player00000099', 999999);

  const top = await LB.getPowerLeaderboard({ users, heroPowerFn: heroPower, storage, limit: 10 });
  assert.equal(top.length, 3);
  assert.ok(!top.some((e) => e.id === 'guest_player00000099'));
  assert.equal(top[0].id, 'guest_player00000003');
});

test('ZSET чтение: fallback на legacy при недоступном ZSET', async () => {
  await clearBoards();
  const users = { a: makeUser(1, { id: 'guest_player00000001' }) };

  // нет storage → null (вызывающий использует legacy-строитель)
  assert.equal(await LB.getPowerLeaderboard({ users, heroPowerFn: heroPower, storage: null, limit: 10 }), null);
  // storage есть, но игроков нет → backfill пуст → null
  assert.equal(await LB.getPowerLeaderboard({ users: {}, heroPowerFn: heroPower, storage, limit: 10 }), null);
});

test('ZSET чтение: дрейф скора в ZSET лечится пересортировкой по свежим записям', async () => {
  await clearBoards();
  const users = {};
  for (let n = 1; n <= 4; n++) users[`guest_player${String(n).padStart(8, '0')}`] = makeUser(n);
  await LB.backfillLeaderboards(users, heroPower, storage);
  // игрок 1 прокачался, но ZSET ещё не обновлён (хук server.js ещё не подключён)
  users['guest_player00000001'].power = 100000;

  const top = await LB.getPowerLeaderboard({ users, heroPowerFn: heroPower, storage, limit: 4 });
  assert.equal(top[0].id, 'guest_player00000001', 'свежая запись игрока важнее устаревшего скора ZSET');
  assert.equal(top[0].power, 100000);
});
