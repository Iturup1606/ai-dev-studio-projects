// БАГ 8 (продолжение): урон по территориям терялся ЧАСТИЧНО.
//
// Корень: merge при CAS-конфликте собирал _allianceWorld из local+remote и
// писал в KV, но живой module-level мир инстанса (alliance.js) объединённый
// результат НЕ принимал — reconcileLiveGuilds его пропускал (в liveGuilds
// мира нет). Следующее ЧИСТОЕ сохранение того же инстанса писало мир без
// чужих изменений — merge был, а через сохранение-два чужой урон откатывался.
//
// Фикс: reconcileLiveGuilds принимает merged _allianceWorld в живой мир
// (а если тот за время записи мутировал локально — вливает дельтой, а не
// затирает). Здесь — воспроизведение на двух store над in-memory Redis.
const test = require('node:test');
const assert = require('node:assert/strict');

const { createGuildBlobStore } = require('../storage');
const alliance = require('../alliance');

const GUILDS_KEY = 'aob:guilds';
const GUILDS_VER_KEY = 'aob:guilds:ver';
const FORT = 'blood_crossroads';

function makeFakeRedis() {
  const data = new Map();
  return {
    data,
    async get(k) { return data.has(k) ? data.get(k) : null; },
    async set(k, v) { data.set(k, v); return 'OK'; },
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

const clone = (x) => JSON.parse(JSON.stringify(x));
const fortOf = (world, id) => world.forts.find((f) => f.id === id);
const blobFort = (redis, id) => fortOf(JSON.parse(redis.data.get(GUILDS_KEY))._allianceWorld, id);

test('merge-запись: живой мир принимает чужой урон, чистое сохранение его не затирает', async () => {
  const redis = makeFakeRedis();
  alliance.loadAllianceWorld(null);
  const base = clone(alliance.exportAllianceWorld());

  // v1: базовый мир в KV (инстанс A синхронизирован с ним).
  const A = createGuildBlobStore(redis);
  await A.save({ _allianceWorld: base });
  const B = createGuildBlobStore(redis);
  await B.load();

  // Инстанс A: атака — урон 500 по форту в ЖИВОМ module-мире.
  const g = alliance.ensureAllianceGuild({ id: 'ally_a', name: 'A', ownerId: 'u1', members: ['u1'] });
  const start = alliance.startFortAttack(g, FORT, 'u1');
  assert.equal(start.ok, true, start.error);
  alliance.applyFortDamage(FORT, 'ally_a', 'u1', 500, { successful: true });

  // Инстанс B записывает урон ДРУГОГО альянса первым (v2), до сохранения A.
  const remoteWorld = clone(base);
  const rf = fortOf(remoteWorld, FORT);
  rf.contributions.ally_b = { hpDamage: 300, successfulAssaults: 1 };
  rf.garrisonHp -= 300;
  await B.save({ _allianceWorld: remoteWorld });

  // A сохраняет stale-мир → конфликт → merge: в KV дельты ОБОИХ инстансов.
  const r1 = await A.save({ _allianceWorld: alliance.exportAllianceWorld() }, { liveGuilds: {} });
  assert.equal(r1.ok, true);
  assert.equal(blobFort(redis, FORT).contributions.ally_b.hpDamage, 300, 'урон B в KV после merge');
  assert.ok(blobFort(redis, FORT).contributions.ally_a.hpDamage > 0, 'урон A в KV после merge');

  // ГЛАВНОЕ: живой module-мир инстанса A принял объединённый результат.
  // До фикса здесь ally_b отсутствовал — и следующее сохранение его затирало.
  const liveFort = fortOf(alliance.exportAllianceWorld(), FORT);
  assert.equal(liveFort.contributions.ally_b?.hpDamage, 300,
    'живой мир принял чужой урон после merge-записи');
  assert.equal(liveFort.garrisonHp, blobFort(redis, FORT).garrisonHp,
    'HP форта в живом мире совпадает с записанным в KV');

  // Следующее ЧИСТОЕ сохранение того же инстанса чужой урон НЕ откатывает.
  const r2 = await A.save({ _allianceWorld: alliance.exportAllianceWorld() }, { liveGuilds: {} });
  assert.equal(r2.ok, true);
  assert.equal(blobFort(redis, FORT).contributions.ally_b.hpDamage, 300,
    'чистое сохранение после merge не откатило чужой урон');
});

test('adopt не затирает локальную мутацию, случившуюся за время записи', async () => {
  const redis = makeFakeRedis();
  alliance.loadAllianceWorld(null);
  const base = clone(alliance.exportAllianceWorld());

  const A = createGuildBlobStore(redis);
  await A.save({ _allianceWorld: base });
  const B = createGuildBlobStore(redis);
  await B.load();

  // B пишет урон 300 первым (v2).
  const remoteWorld = clone(base);
  fortOf(remoteWorld, FORT).contributions.ally_b = { hpDamage: 300, successfulAssaults: 1 };
  fortOf(remoteWorld, FORT).garrisonHp -= 300;
  await B.save({ _allianceWorld: remoteWorld });

  // A стартует сохранение со СВОИМ уроном 500, а «во время записи» в живом мире
  // проходит вторая локальная атака (ещё 200) — adopt обязан слить всё.
  const g = alliance.ensureAllianceGuild({ id: 'ally_a', name: 'A', ownerId: 'u1', members: ['u1'] });
  alliance.startFortAttack(g, FORT, 'u1');
  alliance.applyFortDamage(FORT, 'ally_a', 'u1', 500, { successful: true });
  const p = A.save({ _allianceWorld: clone(alliance.exportAllianceWorld()) }, { liveGuilds: {} });
  alliance.startFortAttack(g, FORT, 'u1');
  alliance.applyFortDamage(FORT, 'ally_a', 'u1', 200, { successful: true });
  await p;

  const liveFort = fortOf(alliance.exportAllianceWorld(), FORT);
  assert.equal(liveFort.contributions.ally_b?.hpDamage, 300, 'чужой урон принят');
  assert.equal(liveFort.contributions.ally_a?.hpDamage, 700, 'локальные атаки за время записи не потеряны');
});
