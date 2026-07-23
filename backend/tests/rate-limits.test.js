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
  rateLimitMiddleware,
  authRateLimitMiddleware,
} = require('../anti-cheat/rate-limiter');

test('контракт: значения лимитов из утверждённого плана', () => {
  assert.deepEqual(AUTH_LIMITS['/api/init'], { windowMs: 60_000, max: 60 });
  assert.deepEqual(DEFAULT_LIMITS['/api/battle/combat-report/simulate'], { windowMs: 60_000, max: 10 });
  assert.deepEqual(DEFAULT_LIMITS['/api/players/search'], { windowMs: 60_000, max: 20 });
  // 1.5.2: buy-energy — трата кристаллов; pvp-preview — KV-сессия + сохранение на вызов.
  assert.deepEqual(DEFAULT_LIMITS['/api/battle/buy-energy'], { windowMs: 60_000, max: 10 });
  assert.deepEqual(DEFAULT_LIMITS['/api/battle/pvp-preview/:userId'], { windowMs: 60_000, max: 30 });
});

test('buy-energy: 10 запросов проходят, 11-й — 429', async () => {
  const uid = 'rl_test_buy_energy_user';
  for (let i = 0; i < 10; i += 1) {
    const r = await checkRateLimit(uid, '/api/battle/buy-energy', '10.4.4.1');
    assert.equal(r.ok, true, `запрос ${i + 1} должен пройти`);
  }
  const blocked = await checkRateLimit(uid, '/api/battle/buy-energy', '10.4.4.1');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.limit, 10);
  assert.ok(blocked.retryAfterMs >= 1000);
});

test('pvp-preview: путь с :userId матчится по паттерну, 30 проходят, 31-й — 429', async () => {
  const uid = 'rl_test_pvp_preview_user';
  for (let i = 0; i < 30; i += 1) {
    const r = await checkRateLimit(uid, `/api/battle/pvp-preview/${uid}`, '10.4.4.2');
    assert.equal(r.ok, true, `preview ${i + 1} должен пройти`);
  }
  const blocked = await checkRateLimit(uid, `/api/battle/pvp-preview/${uid}`, '10.4.4.2');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.limit, 30);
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

// 1.5.2: /api/admin/login без лимита позволял брутфорсить ADMIN_API_KEY —
// 5 попыток в минуту по IP, 6-я отклоняется.
test('/api/admin/login: 5 попыток проходят, 6-я — 429', async () => {
  const mw = authRateLimitMiddleware();
  const req = { path: '/api/admin/login', headers: { 'x-forwarded-for': '10.55.55.55' }, socket: {} };
  for (let i = 0; i < 5; i += 1) {
    let next = false;
    await mw(req, makeRes(), () => { next = true; });
    assert.equal(next, true, `login ${i + 1} должен пройти без 429`);
  }
  const res = makeRes();
  let next = false;
  await mw(req, res, () => { next = true; });
  assert.equal(next, false);
  assert.equal(res.statusCode, 429);
  assert.equal(res.body.code, 'RATE_LIMITED');
});

// Контракт: лимит применён route-level в anti-cheat/index.js — роут
// регистрируется раньше глобального authRateLimitMiddleware и без своего
// middleware остался бы без тротлинга.
test('контракт: /api/admin/login монтирует authRateLimitMiddleware route-level', () => {
  const src = require('node:fs').readFileSync(require.resolve('../anti-cheat/index.js'), 'utf8');
  assert.match(
    src,
    /app\.post\('\/api\/admin\/login', authRateLimitMiddleware\(\),/,
    'роут /api/admin/login должен монтировать authRateLimitMiddleware()',
  );
});

// Регрессия 1.4.9: правило '/api/real-shop/orders/:orderId/confirm' раньше никогда
// не матчилось — lookup был точным, а реальный путь содержит конкретный orderId.
test('orders/:orderId/confirm: правило матчится по паттерну, 10 проходят, 11-й — 429', async () => {
  const uid = 'rl_test_confirm_user';
  const limit = DEFAULT_LIMITS['/api/real-shop/orders/:orderId/confirm'].max;
  for (let i = 0; i < limit; i += 1) {
    const r = await checkRateLimit(uid, '/api/real-shop/orders/ord_123/confirm', '10.1.1.1');
    assert.equal(r.ok, true, `confirm ${i + 1} должен пройти`);
  }
  const blocked = await checkRateLimit(uid, '/api/real-shop/orders/ord_123/confirm', '10.1.1.1');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.limit, limit);
});

test('orders/:orderId/confirm: разные orderId делят один бакет (нормализация пути)', async () => {
  const uid = 'rl_test_confirm_multi';
  const limit = DEFAULT_LIMITS['/api/real-shop/orders/:orderId/confirm'].max;
  for (let i = 0; i < limit; i += 1) {
    const r = await checkRateLimit(uid, `/api/real-shop/orders/ord_a${i}/confirm`, '10.1.1.2');
    assert.equal(r.ok, true, `confirm ord_a${i} должен пройти`);
  }
  const blocked = await checkRateLimit(uid, '/api/real-shop/orders/ord_b0/confirm', '10.1.1.2');
  assert.equal(blocked.ok, false, 'новый orderId не должен давать свежий бакет');
});

// Регрессия 1.4.9: IP в ключе per-user бакета позволял обходить лимит ротацией IP.
test('per-user бакет не зависит от IP (ротация IP не обходит лимит)', async () => {
  const uid = 'rl_test_ip_rotation';
  const limit = DEFAULT_LIMITS['/api/token/claim'].max; // 5/мин
  for (let i = 0; i < limit; i += 1) {
    const r = await checkRateLimit(uid, '/api/token/claim', `10.2.2.${i}`);
    assert.equal(r.ok, true, `запрос ${i + 1} должен пройти`);
  }
  const blocked = await checkRateLimit(uid, '/api/token/claim', '10.9.9.9');
  assert.equal(blocked.ok, false, 'свежий IP не должен давать свежий бакет');
});

test('middleware: 429 после N на конкретном пути /orders/ord_777/confirm', async () => {
  const mw = rateLimitMiddleware();
  const limit = DEFAULT_LIMITS['/api/real-shop/orders/:orderId/confirm'].max;
  const req = {
    path: '/api/real-shop/orders/ord_777/confirm',
    headers: { 'x-forwarded-for': '10.3.3.3' },
    socket: {},
    authenticatedUserId: 'rl_test_confirm_mw',
  };
  for (let i = 0; i < limit; i += 1) {
    let next = false;
    await mw(req, makeRes(), () => { next = true; });
    assert.equal(next, true, `confirm ${i + 1} должен пройти без 429`);
  }
  const res = makeRes();
  let next = false;
  await mw(req, res, () => { next = true; });
  assert.equal(next, false);
  assert.equal(res.statusCode, 429);
  assert.equal(res.body.code, 'RATE_LIMITED');
});
