// saveUserCas: пропуск записи при точном совпадении хеша с последней успешной
// записью (см. storage.js, PROFILE_HASH_EXCLUDED_KEYS/computeProfileHash).
//
// Контракт:
//  - профиль без изменений между двумя saveUser() → ВТОРОЙ вызов не пишет в KV;
//  - любое изменение любого поля → запись происходит как обычно;
//  - профиль без _profileHash (старый, до этой фичи, или после сбоя вычисления
//    хеша) → пишет как обычно, версия/CAS не трогается ранним выходом.
//
// Тесты гоняются на in-memory «Redis», как в user-index.test.js: @upstash/redis
// подменяется через require.cache ДО require('../storage').
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

process.env.KV_REST_API_URL = process.env.KV_REST_API_URL || 'http://fake-kv.local';
process.env.KV_REST_API_TOKEN = process.env.KV_REST_API_TOKEN || 'fake-token';

function makeFakeRedis() {
  const data = new Map();
  let evalCalls = 0;
  const redis = {
    data,
    get evalCalls() { return evalCalls; },
    async get(k) {
      return data.has(k) ? data.get(k) : null;
    },
    async set(k, v) {
      data.set(k, String(v));
      return 'OK';
    },
    // Та же Lua-семантика CAS-скрипта saveUserCas, что и в user-index.test.js —
    // считаем реальные попытки записи, чтобы проверить «0 записей» точно.
    async eval(script, keys, args) {
      evalCalls += 1;
      const [dataKey, verKey, indexKey] = keys;
      const [expected, payload, userId] = args;
      const current = parseInt(data.get(verKey) ?? '0', 10) || 0;
      if (current !== Number(expected)) return 0;
      data.set(dataKey, payload);
      data.set(verKey, String(Number(expected) + 1));
      if (indexKey && /SADD/i.test(String(script))) { /* индекс не проверяем в этих тестах */ }
      return 1;
    },
  };
  return redis;
}

function freshStorage(redis) {
  const upstashPath = require.resolve('@upstash/redis', { paths: [path.join(__dirname, '..')] });
  require.cache[upstashPath] = {
    id: upstashPath,
    filename: upstashPath,
    loaded: true,
    exports: { Redis: function Redis() { return redis; } },
  };
  const storagePath = require.resolve('../storage');
  delete require.cache[storagePath];
  return require('../storage');
}

function baseProfile(id) {
  return {
    id,
    firstName: 'Герой',
    lastUpdate: Date.now(),
    createdAt: Date.now(),
    resources: { gold: 100, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0 },
    heroes: [],
    mailbox: [],
    _storageVersion: 0,
  };
}

test('профиль без изменений: второй saveUser НЕ пишет в KV', async () => {
  const redis = makeFakeRedis();
  const storage = freshStorage(redis);
  const user = baseProfile('guest_20000001');

  const first = await storage.saveUser(user.id, user);
  assert.equal(first.ok, true);
  assert.equal(first.mode, 'kv-per-player');
  assert.equal(redis.evalCalls, 1, 'первая запись — реальная попытка CAS');
  assert.ok(user._profileHash, 'хеш последней записи закэширован на профиле');
  const versionAfterFirst = user._storageVersion;

  const second = await storage.saveUser(user.id, user);
  assert.equal(second.ok, true);
  assert.equal(second.mode, 'skip-unchanged', 'ничего не изменилось — запись пропущена');
  assert.equal(redis.evalCalls, 1, 'второй вызов НЕ добавил попытку записи в KV');
  assert.equal(user._storageVersion, versionAfterFirst, 'версия CAS не тронута ранним выходом');
});

test('профиль с изменением любого поля: запись происходит', async () => {
  const redis = makeFakeRedis();
  const storage = freshStorage(redis);
  const user = baseProfile('guest_20000002');

  await storage.saveUser(user.id, user);
  assert.equal(redis.evalCalls, 1);
  const versionAfterFirst = user._storageVersion;

  // Меняем ОДНО поле — этого достаточно, раз хеш считается по всему профилю.
  user.resources.gold += 1;
  const second = await storage.saveUser(user.id, user);
  assert.equal(second.ok, true);
  assert.equal(second.mode, 'kv-per-player', 'изменение поля — запись НЕ пропущена');
  assert.equal(redis.evalCalls, 2, 'вторая попытка записи реально дошла до KV');
  assert.equal(user._storageVersion, versionAfterFirst + 1, 'версия CAS выросла');

  const stored = JSON.parse(redis.data.get(`aob:user:${user.id}`));
  assert.equal(stored.resources.gold, 101, 'изменённое значение реально записано');
});

test('нет предыдущего хеша (профиль до этой фичи) — пишет как обычно, не пропускает', async () => {
  const redis = makeFakeRedis();
  const storage = freshStorage(redis);
  const user = baseProfile('guest_20000003');
  // Никакого _profileHash на профиле нет — имитация старой записи.
  delete user._profileHash;

  const res = await storage.saveUser(user.id, user);
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'kv-per-player', 'без предыдущего хеша ранний выход не срабатывает');
  assert.equal(redis.evalCalls, 1);
});

test('несовпадающий (испорченный) хеш — тоже не пропускает, пишет заново', async () => {
  const redis = makeFakeRedis();
  const storage = freshStorage(redis);
  const user = baseProfile('guest_20000004');

  await storage.saveUser(user.id, user);
  assert.equal(redis.evalCalls, 1);

  // Профиль не менялся, но хеш «испорчен» (например, рассинхрон после ручной
  // правки в памяти) — любое сомнение обязано разрешаться в пользу записи.
  user._profileHash = 'deadbeef';
  const res = await storage.saveUser(user.id, user);
  assert.equal(res.mode, 'kv-per-player', 'несовпадение хеша не пропускает запись');
  assert.equal(redis.evalCalls, 2);
});
