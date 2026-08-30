// Аудит 1-12: snapshotOf(guilds) раньше сериализовал весь blob ДВАЖДЫ на
// каждую успешную запись (startSnapshot в начале save + syncedJson после
// eval), хотя между ними нет await и состояние то же. Фикс: syncedJson
// переиспользует снимок старта; в conflict-ветке снимок пересчитывается
// только для свежесобранного merged.
// Run: node --test tests/guild-blob-snapshot.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGuildBlobStore } = require('../storage');

const GUILDS_KEY = 'aob:guilds';

function makeFakeRedis() {
  const data = new Map();
  return {
    data,
    evalCalls: 0,
    async get(k) {
      return data.has(k) ? data.get(k) : null;
    },
    async set(k, v) {
      data.set(k, v);
      return 'OK';
    },
    async eval(_script, keys, args) {
      this.evalCalls += 1;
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

// Считает, сколько раз JSON.stringify вызван именно с объектом гильдии
// (по ссылке) — это и есть проходы snapshotOf по этой гильдии.
function countStringifyOf(target, fn) {
  const realStringify = JSON.stringify;
  let calls = 0;
  JSON.stringify = (v, ...rest) => {
    if (v === target) calls += 1;
    return realStringify(v, ...rest);
  };
  return Promise.resolve()
    .then(fn)
    .then((r) => ({ result: r, calls }))
    .finally(() => { JSON.stringify = realStringify; });
}

test('успешная запись сериализует гильдию один раз, а не дважды', async () => {
  const redis = makeFakeRedis();
  const store = createGuildBlobStore(redis);
  await store.load();
  const g1 = baseGuild();
  const { result, calls } = await countStringifyOf(g1, () => store.save({ g1 }));
  assert.equal(result.ok, true);
  assert.equal(calls, 1, 'снимок старта переиспользован для syncedJson — повторного stringify нет');
});

test('без мутаций stringify не вызывается повторно для записи (гейт unchanged)', async () => {
  const redis = makeFakeRedis();
  const store = createGuildBlobStore(redis);
  const g1 = baseGuild();
  await store.save({ g1 }); // synced
  const live = JSON.parse(JSON.stringify(baseGuild())); // «живая» копия инстанса
  const evalBefore = redis.evalCalls;
  const { result, calls } = await countStringifyOf(live, () => store.save({ g1: live }));
  assert.equal(result.unchanged, true, 'без мутаций запись пропускается');
  assert.equal(calls, 1, 'stringify — один, для dirty-гейта; повторной сериализации ради syncedJson нет');
  assert.equal(redis.evalCalls, evalBefore, 'в KV не писали');
});

test('с мутацией снимок обновляется: гейт видит diff, blob пишется, synced соответствует записанному', async () => {
  const redis = makeFakeRedis();
  const store = createGuildBlobStore(redis);
  const g1 = baseGuild();
  await store.save({ g1 });
  const live = JSON.parse(JSON.stringify(baseGuild()));
  live.gloryXp = 1500; // локальная мутация
  const { result, calls } = await countStringifyOf(live, () => store.save({ g1: live }));
  assert.equal(result.ok, true);
  assert.notEqual(result.unchanged, true, 'мутация записана, а не проглочена гейтом');
  assert.ok(calls >= 1, 'мутация сериализована — снимок обновлён');
  const blob = JSON.parse(redis.data.get(GUILDS_KEY));
  assert.equal(blob.g1.gloryXp, 1500, 'в KV лежит новое значение');
  // syncedJson соответствует ЗАПИСАННОМУ: повторный save без новых мутаций
  // снова пропускается гейтом (а не пишет тот же blob ещё раз).
  const r = await store.save({ g1: live });
  assert.equal(r.unchanged, true);
});

test('conflict-ветка: merged переснимается, чужая и своя правки обе в KV', async () => {
  const redis = makeFakeRedis();
  const seeder = createGuildBlobStore(redis);
  await seeder.save({ g1: baseGuild() });
  const A = createGuildBlobStore(redis);
  const B = createGuildBlobStore(redis);
  await A.load();
  await B.load();
  // A пишет первым → B получит CAS-конфликт и пойдёт в merge.
  const gA = baseGuild();
  gA.treasury = { gold: 25000, wood: 0, stone: 0, iron: 0 };
  await A.save({ g1: gA });
  const gB = baseGuild();
  gB.gloryXp = 1700;
  const r = await B.save({ g1: gB });
  assert.equal(r.ok, true, 'merge после конфликта записал blob');
  const blob = JSON.parse(redis.data.get(GUILDS_KEY));
  assert.equal(blob.g1.treasury.gold, 25000, 'правка A на месте');
  // Правая B (дельта gloryXp против synced) тоже применилась.
  assert.ok(blob.g1.gloryXp >= 1700, 'правка B не потеряна в merge');
});
