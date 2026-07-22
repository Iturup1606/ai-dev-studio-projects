// Интеграционный тест роутов зданий: апгрейд переживает STORAGE_CONFLICT
// благодаря серверному retry, а при постоянном конфликте клиент получает
// честный 503 без фантомного списания ресурсов.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerBuildingRoutes } = require('../routes/buildings');
const { createConflictRetry } = require('../save-retry');
const { StorageConflictError } = require('../storage');

const USER_ID = 'u1';
const RICH = 1_000_000_000;

function freshUser() {
  return {
    id: USER_ID,
    castleLevel: 5,
    buildings: { sawmill: { level: 1 } },
    resources: { wood: RICH, stone: RICH, iron: RICH, crystals: RICH },
    constructionQueue: null,
    constructionQueue2: null,
  };
}

function makeHarness({ conflictTimes, genericError = false }) {
  const users = { [USER_ID]: freshUser() };
  let saves = 0;

  const storage = {
    async loadUser() {
      // «KV» всегда отдаёт состояние ДО апгрейда — конфликт означает, что
      // наша запись не прошла, а параллельный инстанс ничего не менял.
      return freshUser();
    },
  };

  async function saveDataToDisk() {
    saves += 1;
    if (genericError) throw new Error('KV down');
    if (saves <= conflictTimes) throw new StorageConflictError(USER_ID, 1, 2);
    return { ok: true };
  }

  const withConflictRetry = createConflictRetry({
    users,
    storage,
    migratePlayerProfile: () => {},
  });
  const { createRequestReplay } = require('../request-replay');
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
    saveDataToDisk,
    withConflictRetry,
    withIdempotentResult,
    applyPassiveIncome: () => {},
    BUILDINGS_META: { sawmill: { resource: 'stone' } },
    MAX_BUILDING_LEVEL: 20,
    MAX_CASTLE_LEVEL: 20,
    getResourceAmount: (u, k) => u.resources[k] || 0,
    notEnoughRes: (k, need, have) => `not enough ${k}: ${have}/${need}`,
    upgradeCost: () => 100,
    buildingUpgradeDuration: () => 60,
    castleUpgradeCost: () => 100,
    castleUpgradeDuration: () => 60,
    getResearchEffect: () => 0,
    freeConstructionSlot: (u) => (!u.constructionQueue ? 'constructionQueue' : (!u.constructionQueue2 ? 'constructionQueue2' : null)),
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

  const makeReq = () => ({ body: { userId: USER_ID, building: 'sawmill' }, securityContext: {} });
  const makeRes = () => {
    const res = {
      statusCode: 200,
      body: null,
      status(code) { res.statusCode = code; return res; },
      json(b) { res.body = b; return res; },
    };
    return res;
  };

  return { users, routes, makeReq, makeRes, saves: () => saves };
}

test('апгрейд здания сохраняется после одного STORAGE_CONFLICT (retry)', async () => {
  const h = makeHarness({ conflictTimes: 1 });
  const res = h.makeRes();
  await h.routes['/api/building/upgrade'](h.makeReq(), res);

  assert.equal(res.statusCode, 200);
  const user = h.users[USER_ID];
  // Слот занят апгрейдом до 2 уровня.
  assert.ok(user.constructionQueue, 'очередь строительства создана');
  assert.equal(user.constructionQueue.key, 'sawmill');
  assert.equal(user.constructionQueue.targetLevel, 2);
  // Ресурсы списаны РОВНО один раз по реальной цене прогрессии (не дважды из-за retry).
  const BP = require('../buildings-progression');
  const cost = BP.upgradeCostFor('sawmill', 2);
  for (const [resKey, amount] of Object.entries(cost)) {
    assert.equal(user.resources[resKey], RICH - amount, `${resKey} списан один раз`);
  }
  // Сохранение вызвано дважды: 1 конфликт + 1 успех.
  assert.equal(h.saves(), 2);
});

test('постоянный конфликт: честный 503, фантомного списания нет', async () => {
  const h = makeHarness({ conflictTimes: Infinity });
  const res = h.makeRes();
  await h.routes['/api/building/upgrade'](h.makeReq(), res);

  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'STORAGE_CONFLICT');
  const user = h.users[USER_ID];
  // Память перечитана из «KV»: ни очереди, ни списаний.
  assert.equal(user.constructionQueue, null);
  assert.equal(user.resources.stone, RICH);
  assert.equal(user.resources.iron, RICH);
});

test('ошибка сохранения (не конфликт): 503 PERSISTENCE_FAILED', async () => {
  const h = makeHarness({ conflictTimes: 0, genericError: true });
  const res = h.makeRes();
  await h.routes['/api/building/upgrade'](h.makeReq(), res);

  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'PERSISTENCE_FAILED');
});
