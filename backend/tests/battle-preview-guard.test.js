// guardAsync на боевых preview-роутах: деградация KV превращается в честный
// 503, а не в зависший навсегда запрос (Express 4 не ловит async-ошибки —
// до обёртки игрок смотрел на вечную «атака грузится»).
const test = require('node:test');
const assert = require('node:assert/strict');
const storage = require('../storage');
const { createPveBattleSession } = require('../anti-cheat/battle-sessions');
const { registerBattleRoutes } = require('../routes/battle');

function withRedis(fake, fn) {
  const original = storage.getRedis;
  storage.getRedis = () => fake;
  return Promise.resolve()
    .then(fn)
    .finally(() => { storage.getRedis = original; });
}

// KV полностью мёртв: любой set падает (деградация Upstash).
const deadRedis = {
  async get() { return null; },
  async set() { throw new Error('upstash degraded'); },
  async del() { throw new Error('upstash degraded'); },
  async eval() { throw new Error('upstash degraded'); },
};

function makeApp() {
  const routes = {};
  return {
    routes,
    get: (p, h) => { routes[`GET ${p}`] = h; },
    post: (p, h) => { routes[`POST ${p}`] = h; },
  };
}

function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    headersSent: false,
    status(code) { res.statusCode = code; return res; },
    json(b) { res.body = b; res.headersSent = true; return res; },
  };
  return res;
}

const previewDeps = (user) => ({
  users: { [user.id]: user },
  ac: {
    assertActionAllowed: () => ({ ok: true }),
    createPveBattleSession: (u, ctx) => createPveBattleSession(u, ctx),
  },
  pveDifficulty: () => 'normal',
  avgBattleTeamLevel: () => 1,
  buildPveEnemies: () => [],
  enemyPreviewFromTeam: () => [],
  battleBackgroundTheme: () => 'blood-arena',
  chestDropChance: () => 0,
  chestTypeForFloor: () => null,
});

test('pve-preview: KV мёртв → 503 STORAGE_UNAVAILABLE, а не зависший запрос', async () => {
  await withRedis(deadRedis, async () => {
    const user = { id: 'preview_guard_user', lordLevel: 1, pveTier: 0 };
    const app = makeApp();
    registerBattleRoutes(app, previewDeps(user));

    const res = makeRes();
    // Если обёртки нет — этот await никогда не завершится (тест упадёт по таймауту).
    await app.routes['POST /api/battle/pve-preview'](
      { body: { userId: user.id, floor: 1 }, securityContext: {} },
      res,
    );

    assert.equal(res.statusCode, 503, `ожидали 503, получено ${res.statusCode}: ${JSON.stringify(res.body)}`);
    assert.equal(res.body.code, 'STORAGE_UNAVAILABLE');
  });
});

test('pve-preview: KV жив → 200 с battleId (успешный путь не изменился)', async () => {
  const store = new Map();
  const okRedis = {
    async get(k) { return store.get(k) ?? null; },
    async set(k, v) { store.set(k, typeof v === 'string' ? v : JSON.stringify(v)); },
    async del(k) { store.delete(k); },
    async eval() { throw new Error('not used here'); },
  };
  await withRedis(okRedis, async () => {
    const user = { id: 'preview_ok_user', lordLevel: 1, pveTier: 0 };
    const app = makeApp();
    registerBattleRoutes(app, previewDeps(user));

    const res = makeRes();
    await app.routes['POST /api/battle/pve-preview'](
      { body: { userId: user.id, floor: 1 }, securityContext: {} },
      res,
    );

    assert.equal(res.statusCode, 200, `ожидали 200, получено ${res.statusCode}: ${JSON.stringify(res.body)}`);
    assert.ok(res.body.battleId, 'battleId выдан');
  });
});

test('pvp-opponents: сбой в listPvpOpponents → 503, а не зависший запрос', async () => {
  const user = { id: 'opponents_guard_user', lordLevel: 10 };
  const app = makeApp();
  registerBattleRoutes(app, {
    users: { [user.id]: user },
    ac: { assertActionAllowed: () => ({ ok: true }) },
    listPvpOpponents: async () => { throw new Error('upstash degraded'); },
  });

  const res = makeRes();
  await app.routes['GET /api/battle/pvp-opponents/:userId'](
    { params: { userId: user.id }, query: {}, securityContext: {} },
    res,
  );

  assert.equal(res.statusCode, 503, `ожидали 503, получено ${res.statusCode}: ${JSON.stringify(res.body)}`);
  assert.equal(res.body.code, 'STORAGE_UNAVAILABLE');
});
