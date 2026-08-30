// Гонка consume боевой сессии и fail-closed при деградации KV
// (anti-cheat/battle-sessions.js):
// (a) два параллельных consume одного battleId через мок-redis с синхронным
//     Lua — ровно один ok:true, второй BATTLE_ALREADY_PLAYED;
// (b) eval бросает в KV-режиме → consume fail-closed
//     (BATTLE_SESSION_STORE_UNAVAILABLE → 503 на роуте), сессия не выдаётся,
//     ключ в KV не тронут;
// (c) file/memory режим (redis null) — прежнее поведение consume работает.
const test = require('node:test');
const assert = require('node:assert/strict');
const storage = require('../storage');
const {
  createPveBattleSession,
  consumePveBattleSession,
  createPvpSession,
  consumePvpSession,
} = require('../anti-cheat/battle-sessions');
const { registerBattleRoutes } = require('../routes/battle');

// Мок-redis, исполняющий Lua consume СИНХРОННО — как настоящий Redis, где
// скрипт атомарен и между GET и SET внутри eval никто не вклинивается.
function makeFakeRedis() {
  const store = new Map();
  return {
    store,
    calls: { get: 0, set: 0, del: 0, eval: 0 },
    async get(key) { this.calls.get += 1; return store.has(key) ? store.get(key) : null; },
    async set(key, value) { this.calls.set += 1; store.set(key, typeof value === 'string' ? value : JSON.stringify(value)); },
    async del(key) { this.calls.del += 1; store.delete(key); },
    async eval(_script, [key], [nowMs]) {
      this.calls.eval += 1;
      const raw = store.get(key);
      if (!raw) return [0, 'missing'];
      const session = JSON.parse(raw);
      if (session.consumed) return [0, 'consumed'];
      const now = Number(nowMs);
      if (Number(session.expiresAt || 0) < now) { store.delete(key); return [0, 'expired']; }
      session.consumed = true;
      session.consumedAt = now;
      const encoded = JSON.stringify(session);
      store.set(key, encoded);
      return [1, encoded];
    },
  };
}

// Мок-redis с падающим eval (деградация Upstash): get/set/del работают.
// Паттерн — как в rate-limits-2-1.test.js.
function makeBrokenEvalRedis() {
  const store = new Map();
  return {
    store,
    calls: { set: 0, del: 0, eval: 0 },
    async get(key) { return store.has(key) ? store.get(key) : null; },
    async set(key, value) { this.calls.set += 1; store.set(key, typeof value === 'string' ? value : JSON.stringify(value)); },
    async del(key) { this.calls.del += 1; store.delete(key); },
    async eval() { this.calls.eval += 1; throw new Error('upstash degraded'); },
  };
}

function withRedis(fake, fn) {
  const original = storage.getRedis;
  storage.getRedis = () => fake;
  return Promise.resolve()
    .then(fn)
    .finally(() => { storage.getRedis = original; });
}

// --- (a) гонка consume: Lua атомарен, награда выдаётся один раз ---

test('гонка: два параллельных consume одного battleId — ровно один ok, второй BATTLE_ALREADY_PLAYED', async () => {
  await withRedis(makeFakeRedis(), async () => {
    const user = { id: 'race_user_pve' };
    const session = await createPveBattleSession(user, { type: 'pve', floor: 1, isBoss: false, difficulty: 'normal' });

    const results = await Promise.all([
      consumePveBattleSession(user, session.battleId),
      consumePveBattleSession(user, session.battleId),
    ]);

    const oks = results.filter((r) => r.ok);
    const fails = results.filter((r) => !r.ok);
    assert.equal(oks.length, 1, `ровно один consume обязан победить, получено: ${JSON.stringify(results)}`);
    assert.equal(fails.length, 1);
    assert.equal(fails[0].code, 'BATTLE_ALREADY_PLAYED');
  });
});

test('гонка: два параллельных consume одного pvpSessionId — ровно один ok, второй PVP_ALREADY_PLAYED', async () => {
  await withRedis(makeFakeRedis(), async () => {
    const user = { id: 'race_user_pvp' };
    const session = await createPvpSession(user, {
      opponentId: null, opponentName: 'Бот', opponentRating: 1000, userRating: 1000, power: 100,
    });

    const results = await Promise.all([
      consumePvpSession(user, session.pvpSessionId),
      consumePvpSession(user, session.pvpSessionId),
    ]);

    const oks = results.filter((r) => r.ok);
    const fails = results.filter((r) => !r.ok);
    assert.equal(oks.length, 1, `ровно один consume обязан победить, получено: ${JSON.stringify(results)}`);
    assert.equal(fails.length, 1);
    assert.equal(fails[0].code, 'PVP_ALREADY_PLAYED');
  });
});

// --- (b) деградация KV: fail-closed, без отката на неатомарный GET→SET ---

test('eval падает в KV-режиме: PvE consume fail-closed, сессия не выдаётся, ключ не тронут', async () => {
  const fake = makeBrokenEvalRedis();
  await withRedis(fake, async () => {
    const user = { id: 'race_failclosed_pve' };
    const session = await createPveBattleSession(user, { type: 'pve', floor: 1, isBoss: false, difficulty: 'normal' });
    const key = `aob:battleSession:pve:${user.id}:${session.battleId}`;
    const before = fake.store.get(key);
    assert.ok(before, 'сессия записана в KV при создании');

    const r = await consumePveBattleSession(user, session.battleId);

    assert.equal(r.ok, false);
    assert.equal(r.code, 'BATTLE_SESSION_STORE_UNAVAILABLE', 'fail-closed код, маппится в 503');
    assert.equal(fake.store.get(key), before, 'ключ в KV не изменён — сессия не сгорела');
    assert.equal(user.security.battleSessions[session.battleId].consumed, false, 'in-memory копия не поглощена');

    // Повторная попытка — тоже fail-closed: неатомарный fallback не включается.
    const retry = await consumePveBattleSession(user, session.battleId);
    assert.equal(retry.ok, false);
    assert.equal(retry.code, 'BATTLE_SESSION_STORE_UNAVAILABLE');
    assert.equal(fake.store.get(key), before, 'ключ по-прежнему не тронут');
  });
});

test('eval падает в KV-режиме: PvP consume fail-closed, сессия не выдаётся, ключ не тронут', async () => {
  const fake = makeBrokenEvalRedis();
  await withRedis(fake, async () => {
    const user = { id: 'race_failclosed_pvp' };
    const session = await createPvpSession(user, {
      opponentId: null, opponentName: 'Бот', opponentRating: 1000, userRating: 1000, power: 100,
    });
    const key = `aob:battleSession:pvp:${user.id}:${session.pvpSessionId}`;
    const before = fake.store.get(key);
    assert.ok(before, 'сессия записана в KV при создании');

    const r = await consumePvpSession(user, session.pvpSessionId);

    assert.equal(r.ok, false);
    assert.equal(r.code, 'BATTLE_SESSION_STORE_UNAVAILABLE');
    assert.equal(fake.store.get(key), before, 'ключ в KV не изменён');
    assert.equal(user.security.pvpSessions[session.pvpSessionId].consumed, false, 'in-memory копия не поглощена');
  });
});

test('/api/battle/pve: деградация KV → 503 BATTLE_SESSION_STORE_UNAVAILABLE, бой не стартует, сессия жива', async () => {
  const fake = makeBrokenEvalRedis();
  await withRedis(fake, async () => {
    const user = { id: 'race_route_user', lordLevel: 6, pveTier: 0, wins: 0, losses: 0 };
    const session = await createPveBattleSession(user, { type: 'pve', floor: 1, isBoss: false, difficulty: 'normal' });

    const routes = {};
    const app = {
      get: (p, h) => { routes[`GET ${p}`] = h; },
      post: (p, h) => { routes[`POST ${p}`] = h; },
    };
    registerBattleRoutes(app, {
      users: { [user.id]: user },
      ac: {
        assertActionAllowed: () => ({ ok: true }),
        consumePveBattleSession: (u, battleId) => consumePveBattleSession(u, battleId),
      },
      requireServerBattleTeam: () => ({ ok: true }),
    });

    const req = { body: { userId: user.id, battleId: session.battleId, floor: 1 }, securityContext: {} };
    const res = {
      statusCode: 200,
      body: null,
      status(code) { res.statusCode = code; return res; },
      json(b) { res.body = b; return res; },
    };
    await routes['POST /api/battle/pve'](req, res);

    assert.equal(res.statusCode, 503, `ожидали 503, получено ${res.statusCode}: ${JSON.stringify(res.body)}`);
    assert.equal(res.body.code, 'BATTLE_SESSION_STORE_UNAVAILABLE');
    assert.equal(user.security.battleSessions[session.battleId].consumed, false, 'сессия не сгорела — игрок повторит');
  });
});

// --- (c) file/memory режим (redis null): прежнее поведение consume ---

test('file/memory режим: create/consume работают, повторный consume — BATTLE_ALREADY_PLAYED', async () => {
  await withRedis(null, async () => {
    const user = { id: 'race_memory_user' };
    const session = await createPveBattleSession(user, { type: 'pve', floor: 1, isBoss: false, difficulty: 'normal' });

    const first = await consumePveBattleSession(user, session.battleId);
    assert.equal(first.ok, true, 'первый consume обязан пройти по неатомарному пути');
    assert.equal(first.session.battleId, session.battleId);

    const second = await consumePveBattleSession(user, session.battleId);
    assert.equal(second.ok, false);
    assert.equal(second.code, 'BATTLE_ALREADY_PLAYED');
  });
});
