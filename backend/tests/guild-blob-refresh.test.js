// Сквозное чтение guild blob — фикс «действия откатываются после reload»
// (прод, 28.08): read-only инстанс отдавал blob со своего cold start.
// Проверяем refreshGuildsBlob: перечитка из KV с dirty-гейтом.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGuildBlobStore, refreshGuildsBlob } = require('../storage');

const GUILDS_KEY = 'aob:guilds';

function makeFakeRedis() {
  const data = new Map();
  return {
    data,
    gets: 0,
    async get(k) {
      this.gets += 1;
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

function readBlob(redis) {
  const raw = redis.data.get(GUILDS_KEY);
  return raw ? JSON.parse(raw) : null;
}

function baseGuild() {
  return {
    id: 'g1',
    members: ['u1', 'u2'],
    level: 3,
    gloryXp: 1000,
    treasury: { gold: 20000, wood: 0, stone: 0, iron: 0 },
    allianceSeasonId: 's1',
  };
}

async function twoInstances(redis, seed) {
  const seeder = createGuildBlobStore(redis);
  await seeder.save({ g1: seed });
  const A = createGuildBlobStore(redis);
  const B = createGuildBlobStore(redis);
  await A.load();
  await B.load();
  const liveA = { g1: JSON.parse(JSON.stringify(seed)) };
  const liveB = { g1: JSON.parse(JSON.stringify(seed)) };
  return { A, B, liveA, liveB };
}

test('read-after-write через разные инстансы: B видит донат A после refresh', async () => {
  const redis = makeFakeRedis();
  const { A, B, liveB } = await twoInstances(redis, baseGuild());

  // A (другой инстанс) принял донат +5000 и записал blob.
  const gA = baseGuild();
  gA.treasury = { gold: 25000, wood: 0, stone: 0, iron: 0 };
  await A.save({ g1: gA });

  // B — read-only тёплый инстанс: без refresh его память старая.
  assert.equal(liveB.g1.treasury.gold, 20000);
  const r = await refreshGuildsBlob(liveB, { force: true, store: B });
  assert.equal(r.ok, true);
  assert.equal(r.mode, 'refreshed');
  assert.equal(liveB.g1.treasury.gold, 25000, 'свежая казна из KV видна после refresh');
});

test('identity живого объекта сохраняется: ссылка на гильдию не подменяется', async () => {
  const redis = makeFakeRedis();
  const { A, B, liveB } = await twoInstances(redis, baseGuild());

  const gA = baseGuild();
  gA.gloryXp = 1700;
  await A.save({ g1: gA });

  const refBefore = liveB.g1;
  await refreshGuildsBlob(liveB, { force: true, store: B });
  assert.equal(liveB.g1, refBefore, 'объект тот же — запросы в полёте не осиротеют');
  assert.equal(liveB.g1.gloryXp, 1700, 'содержимое влито свежее');
});

test('локально мутированная гильдия НЕ затирается refresh (dirty-гейт)', async () => {
  const redis = makeFakeRedis();
  const { A, B, liveB } = await twoInstances(redis, baseGuild());

  const gA = baseGuild();
  gA.treasury = { gold: 25000, wood: 0, stone: 0, iron: 0 };
  await A.save({ g1: gA });

  // У B несохранённая локальная мутация (донат в полёте): refresh не должен
  // её стереть — иначе потеряли бы то, что игрок только что сделал.
  liveB.g1.treasury = { gold: 21000, wood: 0, stone: 0, iron: 0 };
  await refreshGuildsBlob(liveB, { force: true, store: B });
  assert.equal(liveB.g1.treasury.gold, 21000, 'локальная мутация пережила refresh');
});

test('троттл: повторный refresh в окне не ходит в KV', async () => {
  const redis = makeFakeRedis();
  const { A, B, liveB } = await twoInstances(redis, baseGuild());

  // Контролируемое время: module-level метка refresh общая на процесс.
  // t ставим в будущее — тогда первая проверка гарантированно вне окна
  // независимо от того, какой refresh отработал в тестах выше.
  let t = Date.now() + 120_000;
  const now = () => t;
  const first = await refreshGuildsBlob(liveB, { throttleMs: 60000, store: B, now });
  // Версия blob не менялась с B.load() — payload не тянется (аудит 1-11).
  assert.equal(first.mode, 'unchanged');
  const getsAfterFirst = redis.gets;
  t += 1000; // +1с — внутри окна 60с
  const second = await refreshGuildsBlob(liveB, { throttleMs: 60000, store: B, now });
  assert.equal(second.mode, 'throttled');
  assert.equal(redis.gets, getsAfterFirst, 'в окне троттла KV не читается');
  // Форс пробивает троттл (путь после собственной мутации): версия та же —
  // достаточно одного дешёвого GET :ver, payload по-прежнему не нужен.
  const forced = await refreshGuildsBlob(liveB, { force: true, throttleMs: 60000, store: B, now });
  assert.equal(forced.mode, 'unchanged');
  assert.equal(redis.gets, getsAfterFirst + 1, 'форс-refresh без смены версии — один GET :ver');
  // А вот когда другой инстанс записал blob, форс-refresh тянет payload.
  const gA = baseGuild();
  gA.gloryXp = 1800;
  await A.save({ g1: gA });
  const afterWrite = await refreshGuildsBlob(liveB, { force: true, throttleMs: 60000, store: B, now });
  assert.equal(afterWrite.mode, 'refreshed');
  assert.equal(liveB.g1.gloryXp, 1800, 'свежая запись другого инстанса подтянута');
});

test('служебные ключи blob (`_`-префикс) refresh не трогает', async () => {
  const redis = makeFakeRedis();
  const { A, B, liveB } = await twoInstances(redis, baseGuild());

  const gA = baseGuild();
  await A.save({ g1: gA, _allianceWorld: { seasonId: 's1', forts: [1, 2] } });

  liveB._allianceWorld = { seasonId: 'local' };
  await refreshGuildsBlob(liveB, { force: true, store: B });
  assert.deepEqual(liveB._allianceWorld, { seasonId: 'local' }, '_allianceWorld остался локальным');
});

test('гильдия, удалённая в KV, вымывается из памяти при refresh', async () => {
  const redis = makeFakeRedis();
  const { B, liveB } = await twoInstances(redis, baseGuild());

  // Удалили гильдию напрямую из KV (другой инстанс расформировал клан).
  // Версию бампаем, как это сделала бы честная CAS-запись: refresh сверяет
  // :ver первой (аудит 1-11) и без её смены payload не перечитывает.
  const blob = readBlob(redis);
  delete blob.g1;
  redis.data.set(GUILDS_KEY, JSON.stringify(blob));
  const verKey = 'aob:guilds:ver';
  redis.data.set(verKey, String((parseInt(redis.data.get(verKey) ?? '0', 10) || 0) + 1));

  await refreshGuildsBlob(liveB, { force: true, store: B });
  assert.equal(liveB.g1, undefined, 'расформированная гильдия исчезла из памяти');
});
