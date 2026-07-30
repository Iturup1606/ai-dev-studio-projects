// Чанкованное чтение всех игроков (1.8.3).
//
// Прод-инцидент: loadAllUsers делал ОДИН mget по всем профилям. Профиль активного
// игрока ~85 КБ, у Upstash жёсткий лимит 10 МБ на запрос — на ~117 игроках чтение
// начало падать с «ERR max request size exceeded», и ВСЕ потребители (арена,
// друзья, рейтинги, админка, рассылка) молча откатывались на in-memory карту
// serverless-инстанса: 2-3 игрока вместо 250.
//
// Контракт: читаем чанками, ни один игрок не теряется, сбой отдельного чанка не
// обнуляет остальных и честно помечается в метаданных.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

process.env.KV_REST_API_URL = process.env.KV_REST_API_URL || 'http://fake-kv.local';
process.env.KV_REST_API_TOKEN = process.env.KV_REST_API_TOKEN || 'fake-token';

function makeFakeRedis({ mgetLimit = Infinity, failKeysMatching = null } = {}) {
  const data = new Map();
  const sets = new Map();
  const mgetCalls = [];
  return {
    data,
    sets,
    mgetCalls,
    async get(k) { return data.has(k) ? data.get(k) : null; },
    async set(k, v) { data.set(k, String(v)); return 'OK'; },
    async del(...keys) { let n = 0; for (const k of keys) { if (data.delete(k)) n += 1; if (sets.delete(k)) n += 1; } return n; },
    async mget(...keys) {
      mgetCalls.push(keys.length);
      // Эмуляция лимита Upstash: слишком большой батч падает целиком.
      if (keys.length > mgetLimit) {
        const err = new Error('ERR max request size exceeded. Limit: 10485760 bytes, Actual: 21406067 bytes');
        throw err;
      }
      if (failKeysMatching && keys.some((k) => failKeysMatching.test(k))) {
        throw new Error('ERR max request size exceeded (chunk)');
      }
      return keys.map((k) => (data.has(k) ? data.get(k) : null));
    },
    async sadd(k, ...members) {
      if (!sets.has(k)) sets.set(k, new Set());
      const s = sets.get(k);
      let added = 0;
      for (const m of members) if (!s.has(String(m))) { s.add(String(m)); added += 1; }
      return added;
    },
    async smembers(k) { return sets.has(k) ? [...sets.get(k)] : []; },
    async srem(k, ...members) { const s = sets.get(k); if (!s) return 0; let n = 0; for (const m of members) if (s.delete(String(m))) n += 1; return n; },
    async incr(k) { const n = (parseInt(data.get(k) ?? '0', 10) || 0) + 1; data.set(k, String(n)); return n; },
    async scan(cursor, { match, count } = {}) {
      const prefix = String(match || '*').replace(/\*$/, '');
      const keys = [...data.keys(), ...sets.keys()].filter((k) => k.startsWith(prefix));
      const start = Number(cursor) || 0;
      const slice = keys.slice(start, start + (count || keys.length || 1));
      const next = start + slice.length >= keys.length ? '0' : String(start + slice.length);
      return [next, slice];
    },
    async eval() { return 1; },
  };
}

function freshStorage(redis, env = {}) {
  const upstashPath = require.resolve('@upstash/redis', { paths: [path.join(__dirname, '..')] });
  require.cache[upstashPath] = {
    id: upstashPath, filename: upstashPath, loaded: true,
    exports: { Redis: function Redis() { return redis; } },
  };
  const prev = {};
  for (const [k, v] of Object.entries(env)) { prev[k] = process.env[k]; process.env[k] = v; }
  const storagePath = require.resolve('../storage');
  delete require.cache[storagePath];
  const storage = require('../storage');
  storage.__restoreEnv = () => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  };
  return storage;
}

function seed(redis, count, { prefix = 'guest_1000' } = {}) {
  const ids = [];
  for (let i = 0; i < count; i += 1) {
    const id = `${prefix}${String(i).padStart(4, '0')}`;
    ids.push(id);
    redis.data.set(`aob:user:${id}`, JSON.stringify({ id, heroes: [], resources: {} }));
    redis.data.set(`aob:user:${id}:ver`, '1');
    if (!redis.sets.has('aob:user:index')) redis.sets.set('aob:user:index', new Set());
    redis.sets.get('aob:user:index').add(id);
  }
  return ids;
}

test('250 игроков читаются чанками — ни один не потерян, батчи в пределах размера чанка', async () => {
  // mgetLimit=40: любой батч больше настроенного чанка падает, как настоящий Upstash.
  const redis = makeFakeRedis({ mgetLimit: 40 });
  const ids = seed(redis, 250);
  const storage = freshStorage(redis, { AOB_USERS_MGET_CHUNK: '40' });
  try {
    const map = await storage.loadAllUsers();
    assert.ok(map, 'снапшот собран, а не null');
    assert.equal(Object.keys(map).length, 250, 'все 250 игроков на месте');
    for (const id of ids) assert.ok(map[id], `игрок ${id} есть в выборке`);

    // Один mget на весь список (250 ключей) не делался — иначе Upstash упал бы.
    assert.ok(redis.mgetCalls.length >= 7, `ожидали ≥7 батчей, было ${redis.mgetCalls.length}`);
    assert.ok(Math.max(...redis.mgetCalls) <= 40, `батч не больше чанка, максимум был ${Math.max(...redis.mgetCalls)}`);

    const meta = storage.getAllUsersMeta();
    assert.equal(meta.loaded, 250);
    assert.equal(meta.indexed, 250);
    assert.equal(meta.failedChunks, 0);
    assert.equal(meta.complete, true);
  } finally {
    storage.__restoreEnv();
  }
});

test('размер чанка настраивается через AOB_USERS_MGET_CHUNK', async () => {
  const redis = makeFakeRedis({ mgetLimit: 10 });
  seed(redis, 35);
  const storage = freshStorage(redis, { AOB_USERS_MGET_CHUNK: '10' });
  try {
    const map = await storage.loadAllUsers();
    assert.equal(Object.keys(map).length, 35);
    assert.equal(Math.max(...redis.mgetCalls), 10);
    assert.equal(redis.mgetCalls.length, 4, '35 игроков = 4 батча по ≤10');
  } finally {
    storage.__restoreEnv();
  }
});

test('сбой ОДНОГО чанка не теряет остальных игроков и помечается в метаданных', async () => {
  // Падает батч, в который попал конкретный игрок.
  const redis = makeFakeRedis({ failKeysMatching: /guest_10000007$/ });
  seed(redis, 30);
  const storage = freshStorage(redis, { AOB_USERS_MGET_CHUNK: '10' });
  try {
    const map = await storage.loadAllUsers();
    assert.ok(map, 'остальные игроки прочитаны, а не null на всю выборку');
    const loaded = Object.keys(map).length;
    assert.equal(loaded, 20, 'потерян ровно упавший батч из 10, остальные 20 на месте');

    const meta = storage.getAllUsersMeta();
    assert.equal(meta.failedChunks, 1);
    assert.equal(meta.indexed, 30);
    assert.equal(meta.loaded, 20);
    assert.equal(meta.complete, false, 'выборка честно помечена неполной');
  } finally {
    storage.__restoreEnv();
  }
});

test('SCAN-сверка индекса ходит под KV-замком: второй проход в интервале не запускается', async () => {
  const redis = makeFakeRedis();
  seed(redis, 3);
  const storage = freshStorage(redis);
  try {
    // Первый вызов: индекс непустой, сверка ещё не проводилась → берёт замок.
    await storage.loadAllUsers();
    const lock = await redis.get('aob:lock:user-index-verify');
    assert.ok(lock, 'замок сверки взят и лежит вне пространства aob:user:*');

    // Ключ замка не должен попасть в индекс игроков как фантомный id.
    const ids = await redis.smembers('aob:user:index');
    assert.equal(ids.length, 3, `в индексе только игроки, а не служебные ключи: ${ids.join(',')}`);
    assert.ok(!ids.some((id) => id.includes('verify')), 'ключ замка не считается игроком');
  } finally {
    storage.__restoreEnv();
  }
});
