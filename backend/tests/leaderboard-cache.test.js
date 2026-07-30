// TTL-кэш лидербордов (30 сек, ключ board+limit): повторный запрос внутри TTL
// отдаёт закэшированный ответ без пересчёта, после истечения TTL — пересчитывает.
// Кэш лежит поверх ZSET/legacy-путей и не меняет их (storage без zadd → legacy).
// Плюс контракт: server.js подключил хук updateUserLeaderboards в saveDataToDisk.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  registerLeaderboardRoutes,
  LEADERBOARD_CACHE_TTL_MS,
  leaderboardResponseCache,
} = require('../routes/leaderboard');

function makeUser(id, wins) {
  return {
    id,
    firstName: `Игрок ${id}`,
    heroes: [{ templateId: 'orc_warrior' }],
    wins,
    losses: 0,
    buildings: {},
  };
}

function makeHarness() {
  const users = { u1: makeUser('u1', 5), u2: makeUser('u2', 9) };
  let powerCalls = 0;
  let guildCalls = 0;
  const heroPower = () => { powerCalls += 1; return 100; };
  const routes = {};
  const app = {
    get: (p, h) => { routes[`GET ${p}`] = h; },
    post: (p, h) => { routes[`POST ${p}`] = h; },
  };
  registerLeaderboardRoutes(app, {
    users,
    getGuilds: () => { guildCalls += 1; return {}; },
    heroPower,
    ac: {},
    publicState: (u) => u,
    saveDataToDisk: () => {},
    storage: {}, // без ZSET-функций → getZsetLeaderboard вернёт null → legacy-путь
  });
  const makeRes = () => {
    const res = {
      statusCode: 200,
      body: null,
      status(code) { res.statusCode = code; return res; },
      json(b) { res.body = b; return res; },
    };
    return res;
  };
  return { users, routes, makeRes, powerCalls: () => powerCalls, guildCalls: () => guildCalls };
}

test('повторный запрос внутри TTL отдаёт кэш без пересчёта топа', async () => {
  leaderboardResponseCache.clear();
  const h = makeHarness();
  const res1 = h.makeRes();
  await h.routes['GET /api/leaderboard']({ query: {} }, res1);
  assert.equal(res1.statusCode, 200);
  assert.equal(res1.body.mode, 'power');
  const afterFirst = h.powerCalls();
  assert.ok(afterFirst > 0, 'первый запрос пересчитал топ');

  // Мутация данных НЕ видна внутри TTL — отвечает кэш.
  h.users.u2.wins = 9999;
  const res2 = h.makeRes();
  await h.routes['GET /api/leaderboard']({ query: {} }, res2);
  assert.equal(h.powerCalls(), afterFirst, 'второй запрос — из кэша, пересчёта нет');
  assert.deepEqual(res2.body, res1.body);
});

test('после истечения TTL топ пересчитывается', async () => {
  leaderboardResponseCache.clear();
  const h = makeHarness();
  const res1 = h.makeRes();
  await h.routes['GET /api/leaderboard']({ query: {} }, res1);
  const afterFirst = h.powerCalls();

  // Сдвигаем метку времени записи за пределы TTL — имитация истечения 30 сек.
  for (const entry of leaderboardResponseCache.values()) {
    entry.at -= LEADERBOARD_CACHE_TTL_MS + 1000;
  }
  const res2 = h.makeRes();
  await h.routes['GET /api/leaderboard']({ query: {} }, res2);
  assert.ok(h.powerCalls() > afterFirst, 'после TTL топ пересчитан');
});

test('ключ кэша — (board, limit): другой limit считается отдельно', async () => {
  leaderboardResponseCache.clear();
  const h = makeHarness();
  const res1 = h.makeRes();
  await h.routes['GET /api/leaderboard']({ query: { limit: '10' } }, res1);
  const afterFirst = h.powerCalls();
  const res2 = h.makeRes();
  await h.routes['GET /api/leaderboard']({ query: { limit: '100' } }, res2);
  assert.ok(h.powerCalls() > afterFirst, 'limit=100 не взялся из кэша limit=10');
});

test('гильдейский борт тоже кэшируется', async () => {
  leaderboardResponseCache.clear();
  const h = makeHarness();
  const res1 = h.makeRes();
  await h.routes['GET /api/leaderboard/guilds']({ query: {} }, res1);
  assert.equal(res1.body.mode, 'guilds');
  const afterFirst = h.guildCalls();
  const res2 = h.makeRes();
  await h.routes['GET /api/leaderboard/guilds']({ query: {} }, res2);
  assert.equal(h.guildCalls(), afterFirst, 'повтор — из кэша');
});

test('контракт: saveDataToDisk в server.js пушит метрики в ZSET-лидерборды', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  // \r?\n — на Windows checkout идёт с CRLF (core.autocrlf=true), regex не должен падать.
  assert.match(src, /updateUserLeaderboards,\r?\n\} = require\('\.\/leaderboards'\)/,
    'updateUserLeaderboards должен импортироваться из ./leaderboards');
  // Хук — единая точка в теле сохранения (не обвязка каждого роута). Тело живёт
  // в runSaveDataToDisk: saveDataToDisk — тонкая обёртка над ним (enqueue: true),
  // второй вызывающий — saveRequestUserWithRetry, который кладёт в очередь запроса
  // итог повтора при CAS-конфликте. Хук общий для обоих путей.
  const save = src.slice(src.indexOf('function runSaveDataToDisk'));
  assert.match(save.slice(0, 1500), /updateUserLeaderboards\(u, heroPower, storage\)/,
    'saveDataToDisk должен вызывать updateUserLeaderboards по сохраняемым игрокам (общая сила игрока)');
  assert.match(save.slice(0, 1500), /\.catch\(/,
    'хук best-effort: ошибки гасятся и не блокируют сохранение');
});
