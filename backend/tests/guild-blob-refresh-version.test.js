// Аудит 1-11: refreshGuildsBlob раньше читал ВЕСЬ guild blob (сотни КБ)
// каждые 12с на каждом инстансе — ради ответа «ничего не изменилось».
// Фикс: сначала дешёвый GET ключа версии (:ver); payload тянется, только
// когда версия сменилась. При этом loadVersion НЕ двигает локальную версию
// стора: version и syncedJson меняются только вместе (load/save), иначе CAS
// в save прошёл бы со старой базой merge и затёр чужие изменения.
// Run: node --test tests/guild-blob-refresh-version.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGuildBlobStore, refreshGuildsBlob } = require('../storage');

const GUILDS_KEY = 'aob:guilds';
const GUILDS_VER_KEY = 'aob:guilds:ver';

function makeFakeRedis() {
  const data = new Map();
  const getsByKey = new Map();
  return {
    data,
    getsByKey,
    async get(k) {
      getsByKey.set(k, (getsByKey.get(k) || 0) + 1);
      return data.has(k) ? data.get(k) : null;
    },
    async set(k, v) {
      data.set(k, v);
      return 'OK';
    },
    async eval(_script, keys, args) {
      const [dataKey, verKey] = keys;
      const [expected, payload] = args;
      const current = parseInt(data.get(verKey) ?? '0', 10) || 0;
      if (current !== Number(expected)) return 0;
      data.set(dataKey, payload);
      data.set(verKey, String(Number(expected) + 1));
      return 1;
    },
  };
}

function baseGuild() {
  return {
    id: 'g1',
    members: ['u1', 'u2'],
    level: 3,
    gloryXp: 1000,
    treasury: { gold: 20000, wood: 0, stone: 0, iron: 0 },
  };
}

async function seeded(redis) {
  const seeder = createGuildBlobStore(redis);
  await seeder.save({ g1: baseGuild() });
  const B = createGuildBlobStore(redis);
  await B.load();
  const liveB = { g1: JSON.parse(JSON.stringify(baseGuild())) };
  // Счётчики чтений после сидирования — меряем только сам refresh.
  redis.getsByKey.clear();
  return { B, liveB };
}

test('версия не изменилась — payload не читается, только один GET :ver', async () => {
  const redis = makeFakeRedis();
  const { B, liveB } = await seeded(redis);
  const r = await refreshGuildsBlob(liveB, { force: true, store: B });
  assert.equal(r.ok, true);
  assert.equal(r.mode, 'unchanged');
  assert.equal(redis.getsByKey.get(GUILDS_VER_KEY) || 0, 1, 'прочитан ключ версии');
  assert.equal(redis.getsByKey.get(GUILDS_KEY) || 0, 0, 'payload blob НЕ читался');
});

test('версия изменилась — payload перечитан и влит в живую карту', async () => {
  const redis = makeFakeRedis();
  const { B, liveB } = await seeded(redis);
  // Другой инстанс записал blob (версия выросла).
  const A = createGuildBlobStore(redis);
  await A.load();
  const gA = baseGuild();
  gA.treasury = { gold: 25000, wood: 0, stone: 0, iron: 0 };
  await A.save({ g1: gA });
  redis.getsByKey.clear();

  const r = await refreshGuildsBlob(liveB, { force: true, store: B });
  assert.equal(r.mode, 'refreshed');
  assert.ok((redis.getsByKey.get(GUILDS_KEY) || 0) >= 1, 'payload прочитан после смены версии');
  assert.equal(liveB.g1.treasury.gold, 25000, 'свежие данные влиты в живую карту');
});

test('loadVersion только читает: версия и synced-снимок стора не меняются', async () => {
  const redis = makeFakeRedis();
  const { B, liveB } = await seeded(redis);
  const versionBefore = B.getVersion();
  const syncedBefore = B.getSyncedJson();
  const r = await refreshGuildsBlob(liveB, { force: true, store: B });
  assert.equal(r.mode, 'unchanged');
  assert.equal(B.getVersion(), versionBefore, 'версия стора не сдвинулась');
  assert.equal(B.getSyncedJson(), syncedBefore, 'synced-снимок — тот же объект');
});

test('file-mode/без KV: refresh — no-op (режим skip)', async () => {
  // store не передан, useKv=false в тестовом окружении → прежний no-op.
  const r = await refreshGuildsBlob({ g1: baseGuild() }, { force: true });
  assert.equal(r.ok, false);
  assert.equal(r.mode, 'skip');
});
