// Лимиты задачи 2-1 аудита:
//   /api/real-shop/orders/stars   — 5/мин (создание Stars-инвойса);
//   /api/real-shop/simulate       — 10/мин;
//   /api/real-shop/reconcile      — 3/мин (RPC-скан подписей на вызов);
//   /api/world-chat/send          — 20/мин, /api/dm/send — 30/мин (кросс-инстансовый
//     анти-спам поверх per-instance cooldown в routes/social.js);
//   /api/auth/request-reset, /api/auth/reset-password — 10/час по IP;
//   /api/exchange/swap|card — 10/мин, /api/equipment/sell — 20/мин,
//   /api/castle/treasury/claim — 5/мин.
// Плюс бонус: Redis-путь обязан идти атомарным Lua (INCR + PEXPIRE), а не
// отдельными командами INCR/EXPIRE.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const storage = require('../storage');
const {
  DEFAULT_LIMITS,
  AUTH_LIMITS,
  INCR_WINDOW_LUA,
  checkRateLimit,
  authRateLimitMiddleware,
} = require('../anti-cheat/rate-limiter');

test('контракт: значения лимитов задачи 2-1', () => {
  assert.deepEqual(DEFAULT_LIMITS['/api/real-shop/orders/stars'], { windowMs: 60_000, max: 5 });
  assert.deepEqual(DEFAULT_LIMITS['/api/real-shop/simulate'], { windowMs: 60_000, max: 10 });
  assert.deepEqual(DEFAULT_LIMITS['/api/real-shop/reconcile'], { windowMs: 60_000, max: 3 });
  assert.deepEqual(DEFAULT_LIMITS['/api/world-chat/send'], { windowMs: 60_000, max: 20 });
  assert.deepEqual(DEFAULT_LIMITS['/api/dm/send'], { windowMs: 60_000, max: 30 });
  assert.deepEqual(DEFAULT_LIMITS['/api/exchange/swap'], { windowMs: 60_000, max: 10 });
  assert.deepEqual(DEFAULT_LIMITS['/api/exchange/card'], { windowMs: 60_000, max: 10 });
  assert.deepEqual(DEFAULT_LIMITS['/api/equipment/sell'], { windowMs: 60_000, max: 20 });
  assert.deepEqual(DEFAULT_LIMITS['/api/castle/treasury/claim'], { windowMs: 60_000, max: 5 });
  assert.deepEqual(AUTH_LIMITS['/api/auth/request-reset'], { windowMs: 3_600_000, max: 10 });
  assert.deepEqual(AUTH_LIMITS['/api/auth/reset-password'], { windowMs: 3_600_000, max: 10 });
});

// Мёртвое правило (лимит на несуществующий роут) хуже отсутствия лимита:
// проверяем, что каждый новый ключ реально зарегистрирован в источниках.
test('контракт: все лимиты привязаны к зарегистрированным роутам', () => {
  const backendDir = path.join(__dirname, '..');
  const files = [
    ...fs.readdirSync(backendDir).filter((f) => f.endsWith('.js')).map((f) => path.join(backendDir, f)),
    ...fs.readdirSync(path.join(backendDir, 'routes')).filter((f) => f.endsWith('.js')).map((f) => path.join(backendDir, 'routes', f)),
    ...fs.readdirSync(path.join(backendDir, 'auth')).filter((f) => f.endsWith('.js')).map((f) => path.join(backendDir, 'auth', f)),
  ];
  const sources = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  // Старые правила не проверяем: '/api/battle/waves' — мёртвое правило, оставшееся
  // до этой задачи (роут не зарегистрирован), чистка вне скоупа 2-1.
  const limited = [
    '/api/real-shop/orders/stars',
    '/api/real-shop/simulate',
    '/api/real-shop/reconcile',
    '/api/world-chat/send',
    '/api/dm/send',
    '/api/exchange/swap',
    '/api/exchange/card',
    '/api/equipment/sell',
    '/api/castle/treasury/claim',
    '/api/auth/request-reset',
    '/api/auth/reset-password',
  ];
  for (const route of limited) {
    assert.ok(
      sources.includes(`'${route}'`),
      `лимит ${route} не привязан ни к одному зарегистрированному роуту`,
    );
  }
});

// N запросов проходят, N+1-й — 429 (in-memory fallback, уникальный userId на тест).
async function assertLimit(pathKey, max, uid) {
  for (let i = 0; i < max; i += 1) {
    const r = await checkRateLimit(uid, pathKey, '10.20.0.1');
    assert.equal(r.ok, true, `${pathKey}: запрос ${i + 1} должен пройти`);
  }
  const blocked = await checkRateLimit(uid, pathKey, '10.20.0.1');
  assert.equal(blocked.ok, false, `${pathKey}: ${max + 1}-й запрос должен быть отклонён`);
  assert.equal(blocked.limit, max);
  assert.ok(blocked.retryAfterMs >= 1000);
}

test('orders/stars: 5 проходят, 6-й — 429', () => assertLimit('/api/real-shop/orders/stars', 5, 'rl21_stars'));
test('real-shop/simulate: 10 проходят, 11-й — 429', () => assertLimit('/api/real-shop/simulate', 10, 'rl21_sim'));
test('real-shop/reconcile: 3 проходят, 4-й — 429', () => assertLimit('/api/real-shop/reconcile', 3, 'rl21_reconcile'));
test('world-chat/send: 20 проходят, 21-й — 429', () => assertLimit('/api/world-chat/send', 20, 'rl21_world'));
test('dm/send: 30 проходят, 31-й — 429', () => assertLimit('/api/dm/send', 30, 'rl21_dm'));
test('exchange/swap: 10 проходят, 11-й — 429', () => assertLimit('/api/exchange/swap', 10, 'rl21_swap'));
test('exchange/card: 10 проходят, 11-й — 429', () => assertLimit('/api/exchange/card', 10, 'rl21_card'));
test('equipment/sell: 20 проходят, 21-й — 429', () => assertLimit('/api/equipment/sell', 20, 'rl21_sell'));
test('castle/treasury/claim: 5 проходят, 6-й — 429', () => assertLimit('/api/castle/treasury/claim', 5, 'rl21_treasury'));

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

test('/api/auth/request-reset: 10/час по IP, 11-й — 429', async () => {
  const mw = authRateLimitMiddleware();
  const req = { path: '/api/auth/request-reset', headers: { 'x-forwarded-for': '10.21.21.21' }, socket: {} };
  for (let i = 0; i < 10; i += 1) {
    let next = false;
    await mw(req, makeRes(), () => { next = true; });
    assert.equal(next, true, `request-reset ${i + 1} должен пройти без 429`);
  }
  const res = makeRes();
  let next = false;
  await mw(req, res, () => { next = true; });
  assert.equal(next, false);
  assert.equal(res.statusCode, 429);
  assert.equal(res.body.code, 'RATE_LIMITED');
  // Окно часовое — retryAfter обязан это отражать, а не предлагать минуту.
  assert.ok(res.body.retryAfterMs > 60_000);
});

test('/api/auth/reset-password: 10/час по IP, 11-й — 429', async () => {
  const mw = authRateLimitMiddleware();
  const req = { path: '/api/auth/reset-password', headers: { 'x-forwarded-for': '10.22.22.22' }, socket: {} };
  for (let i = 0; i < 10; i += 1) {
    let next = false;
    await mw(req, makeRes(), () => { next = true; });
    assert.equal(next, true, `reset-password ${i + 1} должен пройти без 429`);
  }
  const res = makeRes();
  let next = false;
  await mw(req, res, () => { next = true; });
  assert.equal(next, false);
  assert.equal(res.statusCode, 429);
});

// ── Бонус: атомарный Lua вместо INCR + EXPIRE двумя командами ──

// Минимальный Redis-double: исполняет семантику Lua-скрипта и падает на
// устаревших двухкомандных вызовах — тест доказывает, что код их не делает.
function makeFakeRedis() {
  const store = new Map(); // key -> { count, expiresAt }
  const calls = { eval: 0, incr: 0, expire: 0, ttl: 0 };
  return {
    calls,
    async eval(script, keys, args) {
      calls.eval += 1;
      assert.equal(script, INCR_WINDOW_LUA, 'ожидается именно атомарный скрипт окна');
      const key = keys[0];
      const windowMs = Number(args[0]);
      const now = Date.now();
      let entry = store.get(key);
      if (!entry || now >= entry.expiresAt) {
        entry = { count: 0, expiresAt: now + windowMs };
        store.set(key, entry);
      }
      entry.count += 1;
      return entry.count;
    },
    async incr() {
      calls.incr += 1;
      throw new Error('голый INCR запрещён: лимит обязан идти атомарным Lua');
    },
    async expire() {
      calls.expire += 1;
      throw new Error('голый EXPIRE запрещён: TTL выставляется внутри Lua');
    },
    async ttl(key) {
      calls.ttl += 1;
      const entry = store.get(key);
      if (!entry) return -2;
      return Math.max(1, Math.ceil((entry.expiresAt - Date.now()) / 1000));
    },
  };
}

test('Redis-путь атомарен: Lua eval, отдельные INCR/EXPIRE не вызываются', async () => {
  const fake = makeFakeRedis();
  const original = storage.getRedis;
  storage.getRedis = () => fake;
  try {
    const uid = 'rl21_lua_user';
    const limit = DEFAULT_LIMITS['/api/real-shop/reconcile'].max; // 3/мин
    for (let i = 0; i < limit; i += 1) {
      const r = await checkRateLimit(uid, '/api/real-shop/reconcile', '10.30.0.1');
      assert.equal(r.ok, true, `запрос ${i + 1} должен пройти через KV-бакет`);
    }
    const blocked = await checkRateLimit(uid, '/api/real-shop/reconcile', '10.30.0.1');
    assert.equal(blocked.ok, false, `${limit + 1}-й запрос обязан упираться в KV-лимит`);
    assert.equal(blocked.limit, limit);
    assert.equal(fake.calls.incr, 0, 'двухкомандный INCR не должен использоваться');
    assert.equal(fake.calls.expire, 0, 'двухкомандный EXPIRE не должен использоваться');
    assert.ok(fake.calls.eval >= limit + 1, 'каждый запрос — один атомарный eval');
    assert.ok(fake.calls.ttl >= 1, 'retryAfter читается через TTL того же ключа');
  } finally {
    storage.getRedis = original;
  }
});

test('Lua-скрипт: TTL выставляется только на первом запросе окна (PEXPIRE NX)', () => {
  assert.match(INCR_WINDOW_LUA, /INCR/);
  assert.match(INCR_WINDOW_LUA, /PEXPIRE/);
  assert.match(INCR_WINDOW_LUA, /'NX'/);
  assert.match(INCR_WINDOW_LUA, /count == 1/);
});

test('Redis-путь: ошибка eval откатывается на in-memory, а не роняет запрос', async () => {
  const original = storage.getRedis;
  storage.getRedis = () => ({
    async eval() { throw new Error('redis down'); },
  });
  try {
    const r = await checkRateLimit('rl21_fallback_user', '/api/real-shop/orders/stars', '10.31.0.1');
    assert.equal(r.ok, true, 'при недоступном Redis лимит работает в памяти');
  } finally {
    storage.getRedis = original;
  }
});
