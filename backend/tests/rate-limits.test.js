// Лимиты релиза 1.4.7 (владелец одобрил план):
//   /api/init                        — 60/мин ПО IP (гость без сессии, запас ×2 над e2e);
//   /api/battle/combat-report/simulate — 10/мин по userId (тяжёлая симуляция без наград);
//   /api/players/search              — 20/мин по userId (полный скан игроков).
// Поведение проверяем через in-memory fallback (без KV) и middleware-харнесс.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_LIMITS,
  AUTH_LIMITS,
  checkRateLimit,
  authRateLimitMiddleware,
} = require('../anti-cheat/rate-limiter');

test('контракт: значения лимитов из утверждённого плана', () => {
  assert.deepEqual(AUTH_LIMITS['/api/init'], { windowMs: 60_000, max: 60 });
  assert.deepEqual(DEFAULT_LIMITS['/api/battle/combat-report/simulate'], { windowMs: 60_000, max: 10 });
  assert.deepEqual(DEFAULT_LIMITS['/api/players/search'], { windowMs: 60_000, max: 20 });
});

test('combat-report/simulate: 10 запросов проходят, 11-й — 429', async () => {
  const uid = 'rl_test_sim_user';
  for (let i = 0; i < 10; i += 1) {
    const r = await checkRateLimit(uid, '/api/battle/combat-report/simulate', '10.0.0.1');
    assert.equal(r.ok, true, `запрос ${i + 1} должен пройти`);
  }
  const blocked = await checkRateLimit(uid, '/api/battle/combat-report/simulate', '10.0.0.1');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.limit, 10);
  assert.ok(blocked.retryAfterMs >= 1000);
});

test('players/search: 20 запросов проходят, 21-й — 429', async () => {
  const uid = 'rl_test_search_user';
  for (let i = 0; i < 20; i += 1) {
    const r = await checkRateLimit(uid, '/api/players/search', '10.0.0.2');
    assert.equal(r.ok, true, `запрос ${i + 1} должен пройти`);
  }
  const blocked = await checkRateLimit(uid, '/api/players/search', '10.0.0.2');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.limit, 20);
});

// Харнесс res/next в стиле остальных route-тестов.
function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) { res.statusCode = code; return res; },
    json(b) { res.body = b; return res; },
  };
  return res;
}

test('/api/init: 60/мин по IP — без сессии, 61-й запрос отклонён', async () => {
  const mw = authRateLimitMiddleware();
  const req = { path: '/api/init', headers: { 'x-forwarded-for': '10.77.77.77' }, socket: {} };
  let passed = 0;
  for (let i = 0; i < 60; i += 1) {
    const res = makeRes();
    let next = false;
    await mw(req, res, () => { next = true; });
    assert.equal(next, true, `init ${i + 1} должен пройти без 429`);
    passed += 1;
  }
  assert.equal(passed, 60);
  const res = makeRes();
  let next = false;
  await mw(req, res, () => { next = true; });
  assert.equal(next, false);
  assert.equal(res.statusCode, 429);
  assert.equal(res.body.code, 'RATE_LIMITED');
});

test('/api/init: другой IP — отдельный бакет (лимит не общий)', async () => {
  const mw = authRateLimitMiddleware();
  const req = { path: '/api/init', headers: { 'x-forwarded-for': '10.88.88.88' }, socket: {} };
  const res = makeRes();
  let next = false;
  await mw(req, res, () => { next = true; });
  assert.equal(next, true, 'свежий IP не должен наследовать чужой лимит');
});

test('auth-лимиты не затрагивают обычные пути', async () => {
  const mw = authRateLimitMiddleware();
  const req = { path: '/api/battle/pve', headers: { 'x-forwarded-for': '10.99.99.99' }, socket: {} };
  let next = false;
  await mw(req, makeRes(), () => { next = true; });
  assert.equal(next, true, 'путь без правила пропускается');
});
