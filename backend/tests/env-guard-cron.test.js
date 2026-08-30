// CRON_SECRET обязателен в production (env-guard): без него сервер не
// стартует — иначе cron-роут /api/cron/world-boss-day был бы открыт для
// любого, и смену суток с разбором рейтинга дёргал бы кто угодно.
const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const { assertProductionEnv } = require('../env-guard');

const ENV_KEYS = [
  'NODE_ENV', 'SESSION_SECRET', 'CRON_SECRET',
  'AUTH_ALLOW_GUEST', 'TELEGRAM_BOT_TOKEN', 'VERCEL', 'REAL_SHOP_ENABLED',
];

const savedEnv = {};
for (const key of ENV_KEYS) savedEnv[key] = process.env[key];

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

function validProdEnv() {
  process.env.NODE_ENV = 'production';
  process.env.SESSION_SECRET = 'x'.repeat(48);
  process.env.AUTH_ALLOW_GUEST = '1';
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.VERCEL;
  delete process.env.REAL_SHOP_ENABLED;
}

/** assertProductionEnv с подменёнными exit/console — проверяем решение, а не умираем. */
function runGuard() {
  const exits = [];
  const errors = [];
  const origExit = process.exit;
  const origError = console.error;
  const origWarn = console.warn;
  process.exit = (code) => { exits.push(code); };
  console.error = (msg) => { errors.push(String(msg)); };
  console.warn = () => {};
  try {
    return { result: assertProductionEnv(), exits, errors };
  } finally {
    process.exit = origExit;
    console.error = origError;
    console.warn = origWarn;
  }
}

describe('env-guard: CRON_SECRET в production', () => {
  it('без CRON_SECRET сервер не стартует', () => {
    validProdEnv();
    delete process.env.CRON_SECRET;
    const { exits, errors } = runGuard();
    assert.deepEqual(exits, [1], 'production без CRON_SECRET обязан падать');
    assert.ok(
      errors.some((m) => m.includes('CRON_SECRET')),
      'причина падения не названа',
    );
  });

  it('с CRON_SECRET production-чек проходит', () => {
    validProdEnv();
    process.env.CRON_SECRET = 'cron-secret-for-tests';
    const { result, exits } = runGuard();
    assert.deepEqual(exits, [], 'не должно быть попытки exit');
    assert.equal(result.ok, true);
    assert.equal(result.mode, 'production');
  });

  it('вне production CRON_SECRET не требуется', () => {
    validProdEnv();
    process.env.NODE_ENV = 'development';
    delete process.env.CRON_SECRET;
    const { result, exits } = runGuard();
    assert.deepEqual(exits, []);
    assert.equal(result.mode, 'development');
  });
});
