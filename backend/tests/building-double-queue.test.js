// БАГ 2: одно здание можно было поставить в ДВА строительных слота сразу.
// Оба апгрейда целили в один уровень (12→13), второй завершался no-op
// (13→13), а ресурсы сгорали при старте. Теперь повторный старт — 409
// BUILDING_ALREADY_UPGRADING, ресурсы не списываются. То же для замка.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerBuildingRoutes } = require('../routes/buildings');
const { createConflictRetry } = require('../save-retry');
const { createRequestReplay } = require('../request-replay');

const USER_ID = 'u1';
const RICH = 1_000_000_000;

function freshUser() {
  return {
    id: USER_ID,
    castleLevel: 5,
    buildings: { sawmill: { level: 1 }, iron_mine: { level: 1 } },
    resources: { wood: RICH, stone: RICH, iron: RICH, crystals: RICH },
    constructionQueue: null,
    constructionQueue2: null,
    constructionQueue3: null,
  };
}

function makeHarness() {
  const users = { [USER_ID]: freshUser() };
  const withConflictRetry = createConflictRetry({
    users,
    storage: { loadUser: async () => freshUser() },
    migratePlayerProfile: () => {},
  });
  const withIdempotentResult = createRequestReplay({
    withConflictRetry,
    publicState: (u) => u,
  });

  const routes = {};
  const app = { post: (path, handler) => { routes[path] = handler; } };
  registerBuildingRoutes(app, {
    users,
    guilds: {},
    ac: {
      chargeResources: (user, cost) => {
        for (const [k, v] of Object.entries(cost)) {
          if ((user.resources[k] || 0) < v) return { ok: false, error: 'not enough' };
        }
        for (const [k, v] of Object.entries(cost)) user.resources[k] -= v;
        return { ok: true };
      },
    },
    publicState: (u) => u,
    saveDataToDisk: async () => ({ ok: true }),
    withConflictRetry,
    withIdempotentResult,
    applyPassiveIncome: () => {},
    BUILDINGS_META: { sawmill: { resource: 'stone' }, iron_mine: { resource: 'wood' } },
    MAX_BUILDING_LEVEL: 20,
    MAX_CASTLE_LEVEL: 20,
    getResourceAmount: (u, k) => u.resources[k] || 0,
    notEnoughRes: (k, need, have) => `not enough ${k}: ${have}/${need}`,
    upgradeCost: () => 100,
    buildingUpgradeDuration: () => 60,
    castleUpgradeCost: () => 100,
    castleUpgradeDuration: () => 60,
    getResearchEffect: () => 0,
    freeConstructionSlot: (u) => (!u.constructionQueue ? 'constructionQueue'
      : (!u.constructionQueue2 ? 'constructionQueue2'
        : (!u.constructionQueue3 ? 'constructionQueue3' : null))),
    activeConstructionQueues: () => [],
    autoClaimConstruction: () => null,
    autoClaimResearch: () => null,
    requiredCastleLevelForBuilding: () => 2,
    castleGateError: () => ({ error: 'castle gate' }),
    speedupCost: () => 5,
    ensureCastleTreasury: (u) => (u.treasury ||= { points: 0, woodToday: 0, stoneToday: 0 }),
    donateTreasuryPoints: () => 1,
    CASTLE_DONATE_MIN: 10,
    CASTLE_DONATE_DAILY_CAP: 100000,
    normalizeResourceKey: (k) => k,
    addLordXpServer: () => {},
    publicCastleTreasury: (u) => u.treasury,
  });

  const makeRes = () => {
    const res = {
      statusCode: 200,
      body: null,
      status(code) { res.statusCode = code; return res; },
      json(b) { res.body = b; return res; },
    };
    return res;
  };
  const post = async (path, body) => {
    const res = makeRes();
    // Свежий requestId на каждый вызов — иначе replay-кэш отдаст первый ответ.
    await routes[path]({ body, securityContext: { requestId: `req_${Math.random()}` } }, res);
    return res;
  };
  return { users, post };
}

test('здание уже в очереди — повторный старт 409, ресурсы НЕ списаны', async () => {
  const h = makeHarness();
  const first = await h.post('/api/building/upgrade', { userId: USER_ID, building: 'sawmill' });
  assert.equal(first.statusCode, 200, 'первый апгрейд запущен (слот 1)');
  assert.ok(h.users[USER_ID].constructionQueue, 'очередь стоит в первом слоте');
  const stoneAfterFirst = h.users[USER_ID].resources.stone;

  const second = await h.post('/api/building/upgrade', { userId: USER_ID, building: 'sawmill' });
  assert.equal(second.statusCode, 409);
  assert.equal(second.body.code, 'BUILDING_ALREADY_UPGRADING');
  assert.equal(h.users[USER_ID].resources.stone, stoneAfterFirst, 'за повторный старт не списано');
  assert.equal(h.users[USER_ID].constructionQueue2, null, 'второй слот не занят дубликатом');
});

test('ДРУГОЕ здание в свободный слот по-прежнему стартует', async () => {
  const h = makeHarness();
  await h.post('/api/building/upgrade', { userId: USER_ID, building: 'sawmill' });
  const other = await h.post('/api/building/upgrade', { userId: USER_ID, building: 'iron_mine' });
  assert.equal(other.statusCode, 200, 'iron_mine встаёт во второй слот');
  assert.equal(h.users[USER_ID].constructionQueue2?.key, 'iron_mine');
});

test('замок уже в очереди — повторный старт 409, ресурсы НЕ списаны', async () => {
  const h = makeHarness();
  const first = await h.post('/api/castle/upgrade', { userId: USER_ID });
  assert.equal(first.statusCode, 200);
  const ironAfterFirst = h.users[USER_ID].resources.iron;

  const second = await h.post('/api/castle/upgrade', { userId: USER_ID });
  assert.equal(second.statusCode, 409);
  assert.equal(second.body.code, 'BUILDING_ALREADY_UPGRADING');
  assert.equal(h.users[USER_ID].resources.iron, ironAfterFirst, 'за повторный старт не списано');
});
