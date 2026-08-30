// Релиз 1.4.5: guild blob — CAS-запись с merge при конфликте + KV-дедуп
// сундука альянса (SET NX, переживает cold start и гонки инстансов).
// Тесты гоняют createGuildBlobStore на in-memory «Redis»: два store над одним
// хранилищем моделируют два serverless-инстанса.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGuildBlobStore, createChestSpawnClaim } = require('../storage');

const GUILDS_KEY = 'aob:guilds';
const GUILDS_VER_KEY = 'aob:guilds:ver';

function makeFakeRedis() {
  const data = new Map();
  return {
    data,
    async get(k) {
      return data.has(k) ? data.get(k) : null;
    },
    async set(k, v, opts = {}) {
      if (opts.nx && data.has(k)) return null;
      data.set(k, v);
      return 'OK';
    },
    // Реализация ровно той Lua-семантики, что использует CAS-скрипт blob'а.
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

test('save → load: blob записан с версией, load возвращает те же данные', async () => {
  const redis = makeFakeRedis();
  const store = createGuildBlobStore(redis);

  const r = await store.save({ g1: { id: 'g1', members: ['u1'], chests: [] } });
  assert.equal(r.ok, true);
  assert.equal(r.version, 1);
  assert.equal(redis.data.get(GUILDS_VER_KEY), '1');

  const loaded = await store.load();
  assert.deepEqual(loaded.g1.members, ['u1']);
  assert.ok(loaded._savedAt, 'служебное поле сохраняется');
});

test('конфликт: гильдия, созданная другим инстансом, не теряется при записи', async () => {
  const redis = makeFakeRedis();
  const A = createGuildBlobStore(redis); // «инстанс A»
  const B = createGuildBlobStore(redis); // «инстанс B»
  await A.load();
  await B.load();

  // B создаёт две гильдии (v1).
  await B.save({
    g1: { id: 'g1', members: ['u1'] },
    g2: { id: 'g2', members: ['u2'] },
  });

  // A ничего не знает о записи B (stale) и сохраняет свою мутацию g1.
  const r = await A.save({ g1: { id: 'g1', members: ['u1', 'u3'] } });
  assert.equal(r.ok, true, 'CAS после merge должен пройти');

  const blob = readBlob(redis);
  assert.deepEqual(blob.g1.members, ['u1', 'u3'], 'мутация A применена');
  assert.deepEqual(blob.g2.members, ['u2'], 'гильдия, созданная B, не потеряна');
});

test('конфликт: локально НЕ тронутая гильдия берётся из свежей remote-версии', async () => {
  const redis = makeFakeRedis();
  const A = createGuildBlobStore(redis);
  const B = createGuildBlobStore(redis);

  // Общая база v1: g1 и g2.
  await A.save({
    g1: { id: 'g1', gloryXp: 0 },
    g2: { id: 'g2', gloryXp: 0 },
  });
  await B.load(); // B синхронизирован на v1

  // A меняет только g1 (v2).
  await A.save({
    g1: { id: 'g1', gloryXp: 500 },
    g2: { id: 'g2', gloryXp: 0 },
  });

  // B (stale v1) меняет только g2 → конфликт → merge.
  const r = await B.save({
    g1: { id: 'g1', gloryXp: 0 },
    g2: { id: 'g2', gloryXp: 777 },
  });
  assert.equal(r.ok, true);

  const blob = readBlob(redis);
  assert.equal(blob.g1.gloryXp, 500, 'g1 — свежая версия A, B её не трогал');
  assert.equal(blob.g2.gloryXp, 777, 'g2 — мутация B');
});

test('анти-клобер: stale-инстанс НЕ затирает свежую гильдию чистым сохранением после merge', async () => {
  // Баг: B делает merge (узнаёт про свежий g1 в syncedJson, но не в guildsRef),
  // затем ЧИСТОЕ сохранение из stale-guildsRef затирало свежий g1 старьём
  // (донат/слава откатывались). reconcile liveGuilds синхронизирует карту.
  const redis = makeFakeRedis();
  const A = createGuildBlobStore(redis);
  const B = createGuildBlobStore(redis);

  await A.save({ g1: { id: 'g1', gloryXp: 0 }, g2: { id: 'g2', x: 0 } });
  const BLive = { g1: { id: 'g1', gloryXp: 0 }, g2: { id: 'g2', x: 0 } }; // «guildsRef» инстанса B
  await B.load(); // B синхронизирован на v1

  // A донатит g1 → v2 (KV: g1.gloryXp = 500).
  await A.save({ g1: { id: 'g1', gloryXp: 500 }, g2: { id: 'g2', x: 0 } });

  // B (stale) меняет только g2 (мутация in-place в своей карте) → конфликт → merge.
  BLive.g2.x = 1;
  const r1 = await B.save({ g1: BLive.g1, g2: BLive.g2 }, { liveGuilds: BLive });
  assert.equal(r1.ok, true);
  assert.equal(BLive.g1.gloryXp, 500, 'reconcile: liveGuilds.g1 подтянут до свежего KV (B её не менял)');

  // B делает ЧИСТОЕ сохранение из своей карты — донат A НЕ должен затереться.
  const r2 = await B.save({ ...BLive }, { liveGuilds: BLive });
  assert.equal(r2.ok, true);
  const blob = readBlob(redis);
  assert.equal(blob.g1.gloryXp, 500, 'донат не затёрт последующим сохранением stale-инстанса');
  assert.equal(blob.g2.x, 1, 'мутация B сохранена');
});

test('reconcile НЕ трогает гильдию, мутированную локально во время записи (гонка)', async () => {
  const redis = makeFakeRedis();
  const A = createGuildBlobStore(redis);
  const B = createGuildBlobStore(redis);
  await A.save({ g1: { id: 'g1', gloryXp: 0 } });
  const BLive = { g1: { id: 'g1', gloryXp: 0 } };
  await B.load();
  await A.save({ g1: { id: 'g1', gloryXp: 500 } }); // remote v2

  // Стартуем сохранение B со снимком gloryXp:0, но во время merge BLive.g1
  // «мутируется» до 999 (другой запрос) — reconcile НЕ должен откатить его.
  const sent = { g1: { id: 'g1', gloryXp: 0 } };
  const p = B.save(sent, { liveGuilds: BLive });
  BLive.g1.gloryXp = 999; // локальная мутация после старта записи
  await p;
  assert.equal(BLive.g1.gloryXp, 999, 'более новая локальная мутация не затёрта reconcile');
});

test('конфликт: локальное удаление гильдии побеждает, если remote её не менял', async () => {
  const redis = makeFakeRedis();
  const A = createGuildBlobStore(redis);
  const B = createGuildBlobStore(redis);

  await A.save({ g1: { id: 'g1' }, g2: { id: 'g2' } });
  await B.load();

  // A трогает g1 (v2), g2 не меняется.
  await A.save({ g1: { id: 'g1', touched: true }, g2: { id: 'g2' } });

  // B (stale v1) расформировывает g2 → конфликт → merge: g2 удалена,
  // т.к. remote-версия g2 не отличается от той, что видел B.
  const r = await B.save({ g1: { id: 'g1' } });
  assert.equal(r.ok, true);

  const blob = readBlob(redis);
  assert.equal(blob.g2, undefined, 'расформированная гильдия не воскресает');
  assert.equal(blob.g1.touched, true, 'мутация A сохранена');
});

test('постоянный конфликт: retry исчерпывается, ok:false без исключения', async () => {
  const redis = makeFakeRedis();
  const store = createGuildBlobStore(redis);
  let evalCalls = 0;
  const origEval = redis.eval.bind(redis);
  // «Другой инстанс» успевает записать перед каждой нашей попыткой.
  redis.eval = async (...args) => {
    evalCalls += 1;
    return 0;
  };
  const r = await store.save({ g1: { id: 'g1' } }, { retries: 2 });
  assert.equal(r.ok, false);
  assert.equal(r.conflict, true);
  assert.equal(evalCalls, 3, '1 попытка + 2 retry');
  redis.eval = origEval;
});

// ── Дедуп-ключ сундука альянса (SET NX) ──

test('claimChestSpawnKey: первый claim успешен, повтор — alreadyExists', async () => {
  const redis = makeFakeRedis();
  const claim = createChestSpawnClaim(redis);

  const first = await claim('legendary_summon:req1:0');
  assert.deepEqual(first, { ok: true, claimed: true });

  const second = await claim('legendary_summon:req1:0');
  assert.equal(second.claimed, false);
  assert.equal(second.alreadyExists, true);

  // Другой requestId / другой пулл — независимые ключи.
  const other = await claim('legendary_summon:req1:1');
  assert.equal(other.claimed, true);
});

test('claimChestSpawnKey: сбой KV — деградация до claimed (best-effort)', async () => {
  const brokenRedis = {
    async set() { throw new Error('KV down'); },
  };
  const claim = createChestSpawnClaim(brokenRedis);
  const r = await claim('legendary_summon:req2:0');
  assert.equal(r.claimed, true, 'не блокируем спавн при недоступном KV');
  assert.equal(r.degraded, true);
});

test('контракт server.js: сундук за tier-5 спавнится через KV-дедуп', () => {
  const src = require('node:fs').readFileSync(require.resolve('../server.js'), 'utf8');
  assert.match(src, /storage\.claimGuildChestSpawn\(chestKey\)/);
  assert.match(src, /if \(claim\.claimed\) \{/);
});

// Релиз 1.4.9: полный провал записи guild blob больше не тонет в warning —
// saveGameData бросает GUILD_BLOB_SAVE_FAILED, чтобы persistMiddleware
// ответил честным 503 (иначе босс/форты в KV устаревали молча).
// Аудит 30.08: blob пишется ПЕРВЫМ, до профилей — иначе сохранённый профиль
// с replay-кэшем превращал упавшую запись blob'а в фейковый 200 «донат прошёл».
test('saveGameData эскалирует провал записи guild blob в ошибку', () => {
  const src = require('node:fs').readFileSync(require.resolve('../storage.js'), 'utf8');
  assert.match(src, /GUILD_BLOB_SAVE_FAILED/);
  const blobIdx = src.indexOf('await saveGuildsBlob(guilds');
  const usersIdx = src.indexOf('saves.push(saveUser(id, u))');
  assert.ok(blobIdx > 0 && usersIdx > 0, 'обе записи должны быть в saveGameData');
  assert.ok(blobIdx < usersIdx, 'гильд-блоб обязан сохраняться ДО профилей игроков');
});
