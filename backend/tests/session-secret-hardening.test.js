// Аудит 2-3 / 2-4: hardening секрета сессий и верификационных кодов в логах.
//
// 2-3: секрет подписи — ТОЛЬКО SESSION_SECRET. Фолбэк на TELEGRAM_BOT_TOKEN
// убран (токен бота ходит в Bot API и не должен быть ключом подписи). В
// production без SESSION_SECRET модуль не подписывает / сервер не стартует;
// локально — dev-фолбэк с предупреждением.
//
// 2-4: в production верификационный код в логи не пишется — только факт
// отправки/сбоя. В dev код логируется с пометкой [auth-dev].
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const SESSION_PATH = require.resolve('../auth/session');
const ADMIN_PATH = require.resolve('../auth/admin-session');
const ACCOUNTS_PATH = require.resolve('../auth/accounts');

// dev-фолбэк предупреждает через console.warn — глушим на весь файл.
const realWarn = console.warn;
const warnings = [];
console.warn = (m) => { warnings.push(String(m)); };

after(() => {
  console.warn = realWarn;
  delete require.cache[SESSION_PATH];
  delete require.cache[ADMIN_PATH];
  delete require.cache[ACCOUNTS_PATH];
});

function fresh(path) {
  delete require.cache[path];
  return require(path);
}

/** Временно выставить env на время fn; undefined в patch = удалить переменную. */
async function withEnv(patch, fn) {
  const saved = {};
  for (const k of Object.keys(patch)) saved[k] = process.env[k];
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const k of Object.keys(patch)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

describe('session secret hardening (аудит 2-3)', () => {
  it('production без SESSION_SECRET: session.js не подписывает и не проверяет, bot token не спасает', async () => {
    await withEnv({ NODE_ENV: 'production', SESSION_SECRET: undefined, TELEGRAM_BOT_TOKEN: 'bot-token-x' }, async () => {
      const session = fresh(SESSION_PATH);
      assert.throws(() => session.signSession('u1'), /SESSION_SECRET/);
      assert.throws(() => session.verifySession(`u1.${Date.now() + 3600_000}.sig`), /SESSION_SECRET/);
    });
  });

  it('production без SESSION_SECRET: admin-session.js не загружается — сервер не стартует', async () => {
    await withEnv({ NODE_ENV: 'production', SESSION_SECRET: undefined, TELEGRAM_BOT_TOKEN: 'bot-token-x' }, async () => {
      assert.throws(() => fresh(ADMIN_PATH), /SESSION_SECRET/);
    });
  });

  it('вне production без SESSION_SECRET — dev-фолбэк с предупреждением, подпись работает', async () => {
    warnings.length = 0;
    await withEnv({ NODE_ENV: undefined, SESSION_SECRET: undefined, TELEGRAM_BOT_TOKEN: undefined }, async () => {
      const session = fresh(SESSION_PATH);
      const token = session.signSession('u1', 1);
      assert.equal(session.verifySession(token).userId, 'u1');
      const admin = fresh(ADMIN_PATH);
      const s = admin.issueAdminSession();
      assert.ok(admin.verifyAdminSession(s.token));
    });
    assert.ok(
      warnings.some((w) => w.includes('SESSION_SECRET')),
      'dev-фолбэк обязан предупреждать, что SESSION_SECRET не задан',
    );
  });

  it('bot token не участвует в подписи: токен, подписанный TELEGRAM_BOT_TOKEN, не проходит', async () => {
    await withEnv({ NODE_ENV: undefined, SESSION_SECRET: undefined, TELEGRAM_BOT_TOKEN: 'bot-token-x' }, async () => {
      const session = fresh(SESSION_PATH);
      const exp = Date.now() + 3600_000;
      const payload = `u1.0.${exp}`;
      const sig = crypto.createHmac('sha256', 'bot-token-x').update(payload).digest('base64url');
      assert.equal(session.verifySession(`${payload}.${sig}`), null);
    });
  });

  it('с SESSION_SECRET подпись работает и в production (session + admin)', async () => {
    await withEnv({ NODE_ENV: 'production', SESSION_SECRET: 's'.repeat(40) }, async () => {
      const session = fresh(SESSION_PATH);
      const token = session.signSession('u1', 2);
      assert.equal(session.verifySession(token).ver, 2);
      const admin = fresh(ADMIN_PATH);
      const s = admin.issueAdminSession();
      assert.ok(admin.verifyAdminSession(s.token));
    });
  });

  it('env-guard getSessionSecret игнорирует TELEGRAM_BOT_TOKEN', async () => {
    const { getSessionSecret } = require('../env-guard');
    await withEnv({ SESSION_SECRET: undefined, TELEGRAM_BOT_TOKEN: 'bot-token-x' }, async () => {
      assert.equal(getSessionSecret(), '', 'bot token больше не засчитывается за session secret');
    });
    await withEnv({ SESSION_SECRET: 'real-secret', TELEGRAM_BOT_TOKEN: 'bot-token-x' }, async () => {
      assert.equal(getSessionSecret(), 'real-secret');
    });
  });
});

describe('verification code logging (аудит 2-4)', () => {
  const realLog = console.log;

  async function captureLogs(fn) {
    const logs = [];
    console.log = (m) => { logs.push(String(m)); };
    try {
      await fn();
    } finally {
      console.log = realLog;
    }
    return logs;
  }

  it('production: код НЕ попадает в логи — только факт сбоя доставки', async () => {
    let code;
    const logs = await captureLogs(async () => {
      await withEnv({ NODE_ENV: 'production', RESEND_API_KEY: undefined }, async () => {
        const { issueVerificationCode } = fresh(ACCOUNTS_PATH);
        code = await issueVerificationCode({ email: 'prod@example.com' });
      });
    });
    assert.match(code, /^\d{6}$/);
    assert.ok(logs.length > 0, 'факт сбоя доставки должен логироваться');
    assert.ok(logs.some((l) => l.includes('NOT sent')), 'залогирован факт сбоя, без кода');
    for (const line of logs) {
      assert.ok(!line.includes(code), `код утёк в production-лог: ${line}`);
    }
  });

  it('dev: код логируется с пометкой [auth-dev] — локально регистрацию можно пройти', async () => {
    let code;
    const logs = await captureLogs(async () => {
      await withEnv({ NODE_ENV: undefined, RESEND_API_KEY: undefined }, async () => {
        const { issueVerificationCode } = fresh(ACCOUNTS_PATH);
        code = await issueVerificationCode({ email: 'dev@example.com' });
      });
    });
    assert.ok(
      logs.some((l) => l.includes('[auth-dev]') && l.includes(code)),
      'в dev код должен быть в логе с пометкой [auth-dev]',
    );
  });
});
