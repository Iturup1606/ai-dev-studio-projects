// loadUser раньше делал ДВА последовательных GET (профиль, потом версию) —
// два round-trip в Upstash на каждый findUser, а он зовётся на большинстве
// запросов (§18). Wave 4: один MGET на оба ключа.
//
// Здесь фейковый redis считает команды: проверяем, что чтение идёт одним
// mget и ни одного get, и что версия по-прежнему поднимается в
// _storageVersion (CAS-контракт, терять её нельзя).
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const STORAGE_PATH = require.resolve('../storage');

function makeRedis() {
  const kv = new Map();
  const calls = [];
  return {
    kv,
    calls,
    countOf: (name) => calls.filter((c) => c === name).length,
    async get(key) { calls.push('get'); return kv.has(key) ? kv.get(key) : null; },
    async mget(...keys) { calls.push('mget'); return keys.map((k) => (kv.has(k) ? kv.get(k) : null)); },
    async set(key, value) { calls.push('set'); kv.set(key, value); return 'OK'; },
  };
}

function freshStorage(redis) {
  const upstashPath = require.resolve('@upstash/redis', { paths: [path.join(__dirname, '..')] });
  require.cache[upstashPath] = {
    id: upstashPath, filename: upstashPath, loaded: true,
    exports: { Redis: function Redis() { return redis; } },
  };
  process.env.KV_REST_API_URL = 'https://fake.upstash.io';
  process.env.KV_REST_API_TOKEN = 'fake-token';
  delete require.cache[STORAGE_PATH];
  return require(STORAGE_PATH);
}

describe('loadUser — профиль и версия одним MGET', () => {
  let redis; let storage;
  beforeEach(() => {
    redis = makeRedis();
    storage = freshStorage(redis);
  });

  it('читает оба ключа одним mget, без последовательных get', async () => {
    redis.kv.set('aob:user:guest_1', JSON.stringify({ id: 'guest_1', lordLevel: 7 }));
    redis.kv.set('aob:user:guest_1:ver', '42');

    const user = await storage.loadUser('guest_1');

    assert.equal(user.lordLevel, 7);
    assert.equal(redis.countOf('mget'), 1, 'один round-trip на оба ключа');
    assert.equal(redis.countOf('get'), 0, 'последовательных GET больше нет');
  });

  it('версия из KV попадает в _storageVersion (CAS-контракт не сломан)', async () => {
    redis.kv.set('aob:user:guest_2', { id: 'guest_2', gold: 100 });
    redis.kv.set('aob:user:guest_2:ver', 17);

    const user = await storage.loadUser('guest_2');
    assert.equal(user._storageVersion, 17);
  });

  it('без ключа версии берёт _storageVersion из самого профиля', async () => {
    redis.kv.set('aob:user:guest_3', { id: 'guest_3', _storageVersion: 5 });

    const user = await storage.loadUser('guest_3');
    assert.equal(user._storageVersion, 5);
  });

  it('нет профиля — null, и это тоже один mget', async () => {
    const user = await storage.loadUser('guest_missing');
    assert.equal(user, null);
    assert.equal(redis.countOf('mget'), 1);
    assert.equal(redis.countOf('get'), 0);
  });
});
