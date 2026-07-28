// 1.6.0: /api/battle/pvp-preview с ?opponentId= читал соперника только из
// in-memory users, хотя список соперников строится по KV. На serverless
// выбранной цели в памяти не было → превью всегда 400 PVP_OPPONENT_NOT_ALLOWED.
// Теперь роут сначала догружает профиль через findUser (KV).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { registerBattleRoutes } = require('../routes/battle');

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    headersSent: false,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; this.headersSent = true; return this; },
  };
}

function makeApp() {
  const routes = {};
  return {
    routes,
    get(path, ...handlers) { routes[`GET ${path}`] = handlers[handlers.length - 1]; },
    post(path, ...handlers) { routes[`POST ${path}`] = handlers[handlers.length - 1]; },
  };
}

const HERO = { name: 'Герой', templateId: 't1', level: 10, stars: 3 };

function makeDeps(kvStore, findUserCalls) {
  // in-memory users — только атакующий; соперник «живёт в KV».
  const users = {
    me: { id: 'me', firstName: 'Я', lordLevel: 10, arenaRating: 1000, heroes: [HERO] },
  };
  return {
    users,
    ac: {
      assertActionAllowed: () => ({ ok: true }),
      sameOpponentCooldownLeft: () => 0,
      createPvpSession: async () => ({ pvpSessionId: 'sess_1', expiresAt: Date.now() + 60000 }),
    },
    publicState: (u) => ({ id: u.id }),
    saveDataToDisk: () => Promise.resolve(),
    respondPersistError: (res) => res.status(503).json({ error: 'x' }),
    withIdempotentResult: async () => ({ status: 500, body: {} }),
    applyPassiveIncome: () => {},
    // Превью читает ТОЛЬКО in-memory users — как обёртка в server.js.
    pickPvpOpponent: () => null,
    previewPvpOpponent: (userId, wanted) => {
      const opp = users[wanted];
      if (!opp || opp.id === userId || !(opp.heroes || []).length) return null;
      return { opponentId: opp.id, opponentName: opp.firstName, opponentRating: opp.arenaRating };
    },
    ensurePvpSeasonUser: (u) => u,
    // findUser догружает профиль из «KV» в память — как в server.js.
    findUser: async (id) => {
      findUserCalls.push(id);
      if (users[id]) return users[id];
      const fresh = kvStore[id] || null;
      if (fresh) users[id] = fresh;
      return fresh;
    },
  };
}

describe('/api/battle/pvp-preview — соперник из KV', () => {
  it('соперник не в памяти → превью работает (догрузка через findUser)', async () => {
    const app = makeApp();
    const kvStore = { opp: { id: 'opp', firstName: 'Враг', arenaRating: 1040, heroes: [HERO] } };
    const findUserCalls = [];
    registerBattleRoutes(app, makeDeps(kvStore, findUserCalls));

    const handler = app.routes['GET /api/battle/pvp-preview/:userId'];
    const res = mockRes();
    await handler({ params: { userId: 'me' }, query: { opponentId: 'opp' } }, res);

    assert.deepEqual(findUserCalls, ['opp'], 'соперник догружается через findUser');
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.opponentId, 'opp');
    assert.equal(res.body.pvpSessionId, 'sess_1');
  });

  it('соперника нет и в KV → 400 PVP_OPPONENT_NOT_ALLOWED', async () => {
    const app = makeApp();
    const findUserCalls = [];
    registerBattleRoutes(app, makeDeps({}, findUserCalls));

    const handler = app.routes['GET /api/battle/pvp-preview/:userId'];
    const res = mockRes();
    await handler({ params: { userId: 'me' }, query: { opponentId: 'ghost' } }, res);

    assert.deepEqual(findUserCalls, ['ghost']);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.code, 'PVP_OPPONENT_NOT_ALLOWED');
  });

  it('ошибка KV при догрузке → 503 STORAGE_UNAVAILABLE (guardAsync), не падение процесса', async () => {
    const app = makeApp();
    const users = { me: { id: 'me', firstName: 'Я', lordLevel: 10, arenaRating: 1000, heroes: [HERO] } };
    const deps = makeDeps({}, []);
    deps.users = users;
    deps.findUser = async () => { throw new Error('STORAGE_LOAD_FAILED'); };
    registerBattleRoutes(app, deps);

    const handler = app.routes['GET /api/battle/pvp-preview/:userId'];
    const res = mockRes();
    await handler({ params: { userId: 'me' }, query: { opponentId: 'opp' } }, res);

    assert.equal(res.statusCode, 503);
    assert.equal(res.body.code, 'STORAGE_UNAVAILABLE');
  });
});
