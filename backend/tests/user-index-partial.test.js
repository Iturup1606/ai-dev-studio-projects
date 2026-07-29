// НЕПОЛНЫЙ индекс игроков (регрессия «админка ищет 6 игроков, а в игре 100+»).
//
// rebuildUserIndex вызывался ТОЛЬКО при полностью пустом индексе. Если в
// aob:user:index попала лишь часть id (sadd — best-effort, его ошибки глотались),
// loadAllUsers честно возвращал эти 6 профилей и останавливался: поиск в админке,
// рассылка почты и конкурс видели меньшинство игроков. Теперь индекс периодически
// сверяется со SCAN-ом по aob:user:* и дозаполняется.
//
// Тест гоняется на in-memory «Redis» (как user-index.test.js): @upstash/redis
// подменяется через require.cache ДО require('../storage').
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

process.env.KV_REST_API_URL = process.env.KV_REST_API_URL || 'http://fake-kv.local';
process.env.KV_REST_API_TOKEN = process.env.KV_REST_API_TOKEN || 'fake-token';

const USER_INDEX_KEY = 'aob:user:index';
const USER_KEY_PREFIX = 'aob:user:';

function makeFakeRedis() {
  const data = new Map();
  const sets = new Map();
  return {
    data,
    sets,
    async get(k) { return data.has(k) ? data.get(k) : null; },
    async set(k, v) { data.set(k, String(v)); return 'OK'; },
    async mget(...keys) { return keys.map((k) => (data.has(k) ? data.get(k) : null)); },
    async sadd(k, ...members) {
      if (!sets.has(k)) sets.set(k, new Set());
      const s = sets.get(k);
      let added = 0;
      for (const m of members) if (!s.has(String(m))) { s.add(String(m)); added += 1; }
      return added;
    },
    async smembers(k) { return sets.has(k) ? [...sets.get(k)] : []; },
    async scan(cursor, { match, count } = {}) {
      const prefix = String(match || '*').replace(/\*$/, '');
      const keys = [...data.keys(), ...sets.keys()].filter((k) => k.startsWith(prefix));
      const start = Number(cursor) || 0;
      const slice = keys.slice(start, start + (count || keys.length || 1));
      const next = start + slice.length >= keys.length ? '0' : String(start + slice.length);
      return [next, slice];
    },
  };
}

function freshStorage(redis) {
  const upstashPath = require.resolve('@upstash/redis', { paths: [path.join(__dirname, '..')] });
  require.cache[upstashPath] = {
    id: upstashPath, filename: upstashPath, loaded: true,
    exports: { Redis: function Redis() { return redis; } },
  };
  const storagePath = require.resolve('../storage');
  delete require.cache[storagePath];
  return require('../storage');
}

/** Кладём N профилей в KV, но в индекс — только первые `indexed`. */
function seed(redis, total, indexed) {
  for (let i = 1; i <= total; i += 1) {
    const id = `guest_${100000 + i}`;
    redis.data.set(`${USER_KEY_PREFIX}${id}`, JSON.stringify({ id, firstName: `Лорд${i}` }));
    redis.data.set(`${USER_KEY_PREFIX}${id}:ver`, '1');
    if (i <= indexed) {
      if (!redis.sets.has(USER_INDEX_KEY)) redis.sets.set(USER_INDEX_KEY, new Set());
      redis.sets.get(USER_INDEX_KEY).add(id);
    }
  }
}

test('неполный индекс: loadAllUsers достаёт ВСЕХ игроков, а не только проиндексированных', async () => {
  const redis = makeFakeRedis();
  seed(redis, 100, 6); // 100 профилей в KV, в индексе — лишь 6
  const storage = freshStorage(redis);

  const map = await storage.loadAllUsers();
  const found = Object.keys(map || {}).length;

  assert.equal(found, 100, `должны найтись все 100 профилей, а не ${found}`);
  // Индекс дозаполнен — следующее чтение уже быстрое, без SCAN.
  assert.equal(redis.sets.get(USER_INDEX_KEY).size, 100, 'индекс дозаполнен SCAN-ом');
});

test('полный индекс: результат тот же (сверка ничего не ломает)', async () => {
  const redis = makeFakeRedis();
  seed(redis, 12, 12);
  const storage = freshStorage(redis);

  const map = await storage.loadAllUsers();
  assert.equal(Object.keys(map || {}).length, 12);
});

test('пустой индекс: прежнее самозалечение работает', async () => {
  const redis = makeFakeRedis();
  seed(redis, 8, 0); // индекса нет вовсе
  const storage = freshStorage(redis);

  const map = await storage.loadAllUsers();
  assert.equal(Object.keys(map || {}).length, 8, 'профили подняты SCAN-ом при пустом индексе');
});

test('пустое KV: возвращаем null, чтобы вызывающий упал на in-memory', async () => {
  const redis = makeFakeRedis();
  const storage = freshStorage(redis);

  const map = await storage.loadAllUsers();
  assert.equal(map, null, 'нет профилей → null (а не {}), иначе фолбэк не сработает');
});
