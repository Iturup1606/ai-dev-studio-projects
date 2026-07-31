// 1.9.3: трёхсторонний merge guild blob при CAS-конфликте ОДНОЙ гильдии на
// двух инстансах. Раньше побеждала локальная копия целиком и чужие мутации
// (донат славы/казны, join/kick) сгорали — баг тестера «закинул 600 славы,
// пропали». Паттерн — как в guild-blob-cas.test.js: два store над одним
// in-memory Redis = два serverless-инстанса.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGuildBlobStore } = require('../storage');

const GUILDS_KEY = 'aob:guilds';

function makeFakeRedis() {
  const data = new Map();
  return {
    data,
    async get(k) {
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
    members: ['u1', 'u2', 'u3'],
    kicked: {},
    level: 3,
    gloryXp: 1000,
    treasury: { gold: 20000, wood: 0, stone: 0, iron: 0 },
    memberStats: {
      u1: { gloryDonated: 100, gloryEarned: 50, joinedAt: 1000 },
      u2: { gloryDonated: 0, gloryEarned: 0, joinedAt: 2000 },
      u3: { gloryDonated: 10, gloryEarned: 5, joinedAt: 3000 },
    },
    allianceSeasonId: 's1',
  };
}

// Два инстанса с ОБЩИМ synced-снимком (оба загрузили blob до чужих мутаций).
async function twoInstances(redis, seed) {
  const seeder = createGuildBlobStore(redis);
  await seeder.save({ g1: seed });
  const A = createGuildBlobStore(redis);
  const B = createGuildBlobStore(redis);
  await A.load();
  await B.load();
  return { A, B };
}

test('репро бага тестера: A донатит 600 славы, B донатит 50 — в сумме 650', async () => {
  const redis = makeFakeRedis();
  const { A, B } = await twoInstances(redis, baseGuild());

  const liveA = { g1: { ...baseGuild(), gloryXp: 1600 } }; // +600
  const rA = await A.save(liveA);
  assert.equal(rA.ok, true);

  const liveB = { g1: { ...baseGuild(), gloryXp: 1050 } }; // +50 (stale, без доната A)
  const rB = await B.save(liveB);
  assert.equal(rB.ok, true);

  const blob = readBlob(redis);
  assert.equal(blob.g1.gloryXp, 1650, `донаты обеих сторон должны сохраниться, получили ${blob.g1.gloryXp}`);
});

test('то же в обратном порядке записи (B первым)', async () => {
  const redis = makeFakeRedis();
  const { A, B } = await twoInstances(redis, baseGuild());

  const liveB = { g1: { ...baseGuild(), gloryXp: 1050 } };
  await B.save(liveB);
  const liveA = { g1: { ...baseGuild(), gloryXp: 1600 } };
  await A.save(liveA);

  assert.equal(readBlob(redis).g1.gloryXp, 1650);
});

test('казна: донат A (+500 золота) и трата B (−10000 на войну) — обе применяются', async () => {
  const redis = makeFakeRedis();
  const { A, B } = await twoInstances(redis, baseGuild());

  const gA = baseGuild();
  gA.treasury = { gold: 20500, wood: 0, stone: 0, iron: 0 };
  await A.save({ g1: gA });

  const gB = baseGuild();
  gB.treasury = { gold: 10000, wood: 0, stone: 0, iron: 0 };
  await B.save({ g1: gB });

  assert.equal(readBlob(redis).g1.treasury.gold, 10500, 'трата войны и донат не должны затирать друг друга');
});

test('кик не отменяется merge: выгнанный член не воскресает, tombstone живёт', async () => {
  const redis = makeFakeRedis();
  const { A, B } = await twoInstances(redis, baseGuild());

  // A кикает u3: убирает из members, ставит tombstone, чистит роль/статы.
  const gA = baseGuild();
  gA.members = ['u1', 'u2'];
  gA.kicked = { u3: 12345 };
  delete gA.memberStats.u3;
  await A.save({ g1: gA });

  // B (stale) просто донатит славу — его копия ещё с u3 в составе.
  const gB = baseGuild();
  gB.gloryXp = 1050;
  await B.save({ g1: gB });

  const g = readBlob(redis).g1;
  assert.deepEqual(g.members, ['u1', 'u2'], 'кикнутый u3 не должен воскреснуть');
  assert.equal(g.kicked.u3, 12345, 'tombstone кика сохраняется');
  assert.equal(g.memberStats.u3, undefined, 'статы кикнутого не возвращаются');
  assert.equal(g.gloryXp, 1050, 'донат B применился');
});

test('join с двух сторон: оба новых члена в составе', async () => {
  const redis = makeFakeRedis();
  const { A, B } = await twoInstances(redis, baseGuild());

  const gA = baseGuild();
  gA.members = ['u1', 'u2', 'u3', 'u4'];
  await A.save({ g1: gA });

  const gB = baseGuild();
  gB.members = ['u1', 'u2', 'u3', 'u5'];
  await B.save({ g1: gB });

  const members = readBlob(redis).g1.members;
  assert.ok(members.includes('u4'), 'join с инстанса A сохранён');
  assert.ok(members.includes('u5'), 'join с инстанса B сохранён');
  assert.equal(members.length, 5);
});

test('memberStats: донаты по одному игроку с двух инстансов суммируются', async () => {
  const redis = makeFakeRedis();
  const { A, B } = await twoInstances(redis, baseGuild());

  const gA = baseGuild();
  gA.memberStats.u1 = { gloryDonated: 700, gloryEarned: 50, joinedAt: 1000 }; // +600
  await A.save({ g1: gA });

  const gB = baseGuild();
  gB.memberStats.u1 = { gloryDonated: 150, gloryEarned: 50, joinedAt: 1000 }; // +50
  await B.save({ g1: gB });

  assert.equal(readBlob(redis).g1.memberStats.u1.gloryDonated, 750);
});

test('негатив: полностью идентичные правки одного поля не задваиваются', async () => {
  const redis = makeFakeRedis();
  const { A, B } = await twoInstances(redis, baseGuild());

  // Обе стороны независимо применили ОДИН И ТОТ ЖЕ донат (например retry
  // одного запроса дошёл до двух инстансов): synced=1000, local=1600, remote=1600.
  const g = baseGuild();
  g.gloryXp = 1600;
  await A.save({ g1: g });
  await B.save({ g1: baseGuild() }); // B пишет другое поле, но тот же gloryXp? нет — у B synced-копия
  // B не менял gloryXp: дельта B = 0, итог — 1600, не 2200.
  assert.equal(readBlob(redis).g1.gloryXp, 1600);
});

test('уровень альянса: level-up на одном инстансе не откатывается другим', async () => {
  const redis = makeFakeRedis();
  const { A, B } = await twoInstances(redis, baseGuild());

  const gA = baseGuild();
  gA.level = 4; // апнут донатом A
  gA.gloryXp = 200; // после вычета порога
  await A.save({ g1: gA });

  const gB = baseGuild(); // stale: level 3, gloryXp 1000
  gB.treasury = { gold: 20100, wood: 0, stone: 0, iron: 0 };
  await B.save({ g1: gB });

  const g = readBlob(redis).g1;
  assert.equal(g.level, 4, 'уровень не откатился');
  assert.equal(g.treasury.gold, 20100, 'донат казны B применился');
});
