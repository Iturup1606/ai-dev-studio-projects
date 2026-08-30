// Гонка /api/guild/join: остаточный риск двойного вступления одного игрока.
// Per-user KV-lock закрывает основной случай, но запрос может жить дольше
// 30с TTL лока: второй join (другой инстанс) проходит по свежему профилю,
// первый ловит STORAGE_CONFLICT на save — и до фикса отвечал 503, УЖЕ добавив
// игрока в members своей гильдии (запись blob могла пройти) → «призрак»
// числится в двух кланах.
// Фикс: withConflictRetry + includes-гард + откат членства прошлой попытки,
// если после save/retry профиль указывает на другую гильдию.
//
// Харнес: два express-приложения = два serverless-инстанса. Профили игрока
// раздельные (своя in-memory копия на инстанс), «KV» — общий объект с версией;
// saveDataToDisk эмулирует CAS: stale-копия → STORAGE_CONFLICT + перезагрузка.
// Гильдии — общий объект (blob merge вне scope теста).
// Run: node --test tests/guild-join-race.test.js
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const alliance = require('../alliance');
const { registerGuildRoutes } = require('../routes/guild');
const { createConflictRetry } = require('../save-retry');

function listen(app) {
  return new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
}

function post(base, path, body) {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
}

function mkGuild(id, ownerId) {
  return alliance.ensureAllianceGuild({
    id, name: `Guild ${id}`, ownerId, members: [ownerId],
    level: 1, gloryXp: 0, buildings: {}, tech: {}, treasury: {},
    createdAt: Date.now(),
  });
}

// «KV»: одна общая версия профиля u1 на оба инстанса. Версия — в самом
// профиле (_v), как _storageVersion в проде: перечитанная копия несёт её с
// собой, иначе каждый retry снова ловил бы конфликт.
function makeKv() {
  return {
    profile: { id: 'u1', firstName: 'Racer', guildId: null, resources: {}, lordLevel: 5, _v: 0 },
  };
}

// CAS-save для конкретного инстанса: его in-memory копия несёт _v — версию,
// на которой она снята с KV. Stale → конфликт + перезагрузка свежей копии
// (побочный эффект prod saveDataToDisk).
function makeCasSave(users, kv, hooks = {}) {
  return async (id) => {
    if (id !== 'u1' || !users.u1) return;
    await (hooks.beforeCheck && hooks.beforeCheck());
    const u = users.u1;
    if (u._v !== kv.profile._v) {
      users.u1 = JSON.parse(JSON.stringify(kv.profile));
      const err = new Error('version conflict');
      err.code = 'STORAGE_CONFLICT';
      err.userId = 'u1';
      throw err;
    }
    kv.profile = JSON.parse(JSON.stringify(u));
    kv.profile._v += 1;
    u._v = kv.profile._v;
  };
}

function makeInstance({ users, guilds, kv, saveHooks }) {
  const storage = {
    loadUser: async () => JSON.parse(JSON.stringify(kv.profile)),
  };
  const withConflictRetry = createConflictRetry({
    users, storage, migratePlayerProfile: () => {},
  });
  const app = express();
  app.use(express.json());
  registerGuildRoutes(app, {
    users,
    guilds,
    heroPower: () => 100,
    publicState: (u) => ({ id: u.id }),
    saveDataToDisk: makeCasSave(users, kv, saveHooks),
    respondPersistError: (res, e) => res.status(503).json({ error: String(e?.message || e) }),
    withConflictRetry,
    withIdempotentResult: async (_u, _r, fn) => fn(null, () => {}),
    findUser: async (id) => users[id] || null,
    ac: { chargeResources: () => ({ ok: true }) },
  });
  return app;
}

describe('join race — параллельное вступление одного игрока в две гильдии', () => {
  it('конфликт версии на save: retry видит чужое вступление, призрак откачан — игрок ровно в одной гильдии', async () => {
    const kv = makeKv();
    const guilds = { g1: mkGuild('g1', 'owner1'), g2: mkGuild('g2', 'owner2') };
    // Инстанс A: своя копия профиля (v0). Инстанс B: своя (v0).
    const usersA = { u1: { ...JSON.parse(JSON.stringify(kv.profile)), _v: 0 } };
    const usersB = { u1: { ...JSON.parse(JSON.stringify(kv.profile)), _v: 0 } };

    // A стартует первым и доходит до save; его save ЖДЁТ, пока B завершит
    // вступление в g2 (истёкший TTL лока: B работает по своей свежей копии).
    let bDone;
    const bDoneP = new Promise((r) => { bDone = r; });
    let aSaveCalls = 0;
    const appA = makeInstance({
      users: usersA, guilds, kv,
      saveHooks: {
        beforeCheck: async () => {
          aSaveCalls += 1;
          if (aSaveCalls === 1) await bDoneP; // первая попытка A — после save B
        },
      },
    });
    const appB = makeInstance({ users: usersB, guilds, kv, saveHooks: {} });

    const serverA = await listen(appA);
    const serverB = await listen(appB);
    const baseA = `http://127.0.0.1:${serverA.address().port}`;
    const baseB = `http://127.0.0.1:${serverB.address().port}`;
    try {
      const reqA = post(baseA, '/api/guild/join', { userId: 'u1', guildId: 'g1' });
      // B успевает целиком: валидируется по своей копии (guildId=null),
      // вступает в g2, пишет v1 в «KV».
      const resB = await post(baseB, '/api/guild/join', { userId: 'u1', guildId: 'g2' });
      assert.equal(resB.status, 200, `B: ${JSON.stringify(resB.body).slice(0, 200)}`);
      bDone();
      const resA = await reqA;

      assert.equal(resA.status, 400, 'retry A увидел членство в g2 → already in guild');
      assert.equal(resA.body.error, 'already in guild');
      assert.equal(kv.profile.guildId, 'g2', 'в KV — вступление B');
      assert.equal(usersA.u1.guildId, 'g2', 'профиль A перечитан свежим');
      assert.ok(!guilds.g1.members.includes('u1'), 'призрак A выкачан из members g1');
      assert.equal(guilds.g1.memberRoles.u1, undefined, 'роль-призрак в g1 снята');
      assert.equal(guilds.g1.memberStats.u1, undefined, 'memberStats-призрак в g1 снят');
      assert.ok(guilds.g2.members.includes('u1'), 'членство B в g2 на месте');
      const inG1 = guilds.g1.members.filter((m) => m === 'u1').length;
      const inG2 = guilds.g2.members.filter((m) => m === 'u1').length;
      assert.equal(inG1 + inG2, 1, 'игрок числится ровно в одной гильдии');
    } finally {
      serverA.close();
      serverB.close();
    }
  });

  it('конфликт без чужого вступления: retry доводит вступление до конца, дубля в members нет', async () => {
    const kv = makeKv();
    const guilds = { g1: mkGuild('g1', 'owner1') };
    const usersA = { u1: { ...JSON.parse(JSON.stringify(kv.profile)), _v: 0 } };

    // Первая попытка: «чужая запись» просто подняла версию KV (без смены
    // guildId) → конфликт; retry на перечитанном профиле (guildId=null)
    // обязан завершить вступление успехом.
    let calls = 0;
    const appA = makeInstance({
      users: usersA, guilds, kv,
      saveHooks: {
        beforeCheck: async () => {
          calls += 1;
          if (calls === 1) kv.profile._v += 1; // версия уехала без смены профиля
        },
      },
    });
    const serverA = await listen(appA);
    const baseA = `http://127.0.0.1:${serverA.address().port}`;
    try {
      const res = await post(baseA, '/api/guild/join', { userId: 'u1', guildId: 'g1' });
      assert.equal(res.status, 200, `A: ${JSON.stringify(res.body).slice(0, 200)}`);
      assert.equal(kv.profile.guildId, 'g1', 'вступление записано после retry');
      const count = guilds.g1.members.filter((m) => m === 'u1').length;
      assert.equal(count, 1, 'includes-гард: дубля в members нет');
      assert.equal(guilds.g1.memberRoles.u1, 'recruit');
      assert.ok(guilds.g1.memberStats.u1?.joinedAt);
    } finally {
      serverA.close();
    }
  });
});
