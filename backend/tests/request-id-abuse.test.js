// Фикс requestId-replay (аудит безопасности 2026-07-22).
// Дыра: клиентский x-request-id с дешёвого роута делал списание no-op на
// любом другом (ключ resource_charge был глобальным по юзеру), а на роутах
// зданий same-route replay ставил вторую постройку бесплатно.
// Фикс: ключ дедупа скоуплен по actionType, x-request-id валидируется,
// роуты зданий под withIdempotentResult, /api/profile/nick загейтован.
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargeResources } = require('../anti-cheat/resource-ledger');
const { sanitizeRequestId } = require('../anti-cheat');
const { canRestoreLordName } = require('../lord-name');
const { registerBuildingRoutes } = require('../routes/buildings');
const { createConflictRetry } = require('../save-retry');
const { createRequestReplay } = require('../request-replay');

// ── 1. Кросс-роутное переиспользование requestId больше не даёт no-op списание ──

test('abuse: один requestId на разных actionType — оба списания честные', () => {
  const user = { id: 'u1', resources: { crystals: 1000, stone: 1000 } };

  // «Дешёвый» роут: легальное списание с requestId R.
  const cheap = chargeResources(user, { stone: 10 }, { actionType: 'building_upgrade', requestId: 'R-abuse' });
  assert.equal(cheap.ok, true);
  assert.equal(user.resources.stone, 990);

  // Тот же R на «дорогом» роуте: раньше — no-op списание (бесплатная выдача),
  // теперь — честное списание, т.к. ключ скоуплен по actionType.
  const expensive = chargeResources(user, { crystals: 500 }, { actionType: 'season_pass_buy', requestId: 'R-abuse' });
  assert.equal(expensive.ok, true);
  assert.equal(expensive.idempotentReplay, undefined, 'другой actionType — не replay');
  assert.equal(user.resources.crystals, 500);
});

test('легитимный ретрай: тот же requestId и тот же actionType — дедуп работает', () => {
  const user = { id: 'u1', resources: { crystals: 1000 } };
  const first = chargeResources(user, { crystals: 100 }, { actionType: 'building_speedup', requestId: 'R-retry' });
  const retry = chargeResources(user, { crystals: 100 }, { actionType: 'building_speedup', requestId: 'R-retry' });
  assert.equal(first.ok, true);
  assert.equal(retry.idempotentReplay, true);
  assert.equal(user.resources.crystals, 900, 'ретрай не списал дважды');
});

// ── 2. Валидация клиентского x-request-id ──

test('sanitizeRequestId: валидный id проходит, мусор заменяется серверным', () => {
  assert.equal(sanitizeRequestId('abc-DEF_123'), 'abc-DEF_123');
  for (const bad of ['', 'a'.repeat(65), 'id with spaces', 'id;DROP', '../../etc', 123, null, undefined, {}]) {
    const out = sanitizeRequestId(bad);
    assert.notEqual(out, bad, `${String(bad)} не должен проходить`);
    assert.match(out, /^[A-Za-z0-9_-]{1,64}$/, 'серверный id в безопасной форме');
  }
});

// ── 3. building/upgrade: same-route replay не ставит вторую постройку ──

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

test('building/upgrade replay: вторая постройка бесплатно невозможна', async () => {
  const users = { [USER_ID]: freshUser() };
  let charges = 0;
  const storage = { async loadUser() { return freshUser(); } };
  const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile: () => {} });
  const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState: (u) => u });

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
        charges += 1;
        return { ok: true };
      },
    },
    publicState: (u) => u,
    saveDataToDisk: async () => ({ ok: true }),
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

  const makeReq = () => ({
    body: { userId: USER_ID, building: 'sawmill' },
    securityContext: { requestId: 'R-build' },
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

  // Первый запрос: постройка встала, ресурсы списаны.
  const res1 = makeRes();
  await routes['/api/building/upgrade'](makeReq(), res1);
  assert.equal(res1.statusCode, 200);
  assert.ok(users[USER_ID].constructionQueue, 'очередь создана');
  assert.equal(charges, 1);

  // Ответ «потерялся», клиент повторяет с тем же requestId: кэш, без мутаций.
  const res2 = makeRes();
  await routes['/api/building/upgrade'](makeReq(), res2);
  assert.equal(res2.statusCode, 200);
  assert.equal(users[USER_ID].constructionQueue2, null, 'второй постройки нет');
  assert.equal(charges, 1, 'повторного списания нет');
});

// ── 4. /api/profile/nick: бесплатно только на свежем аккаунте ──

test('canRestoreLordName: плейсхолдеры и автогенерат — можно, настоящий ник — нельзя', () => {
  assert.equal(canRestoreLordName({ firstName: '' }), true);
  assert.equal(canRestoreLordName({ firstName: 'Лорд' }), true);
  assert.equal(canRestoreLordName({ firstName: 'hero' }), true);
  assert.equal(canRestoreLordName({ firstName: 'Лорд AB12' }), true, 'автогенерат из id');
  assert.equal(canRestoreLordName({}), true);
  assert.equal(canRestoreLordName({ firstName: 'Вархан' }), false);
  assert.equal(canRestoreLordName({ firstName: 'Лорд Тени' }), false, 'осмысленный ник, не автогенерат');
});
