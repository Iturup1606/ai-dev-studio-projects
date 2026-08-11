const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

// Fallback-список ботовых токенов в createAuthFromInit (preview: prod+dev боты).
// middleware кэширует токены при require — для каждой конфигурации грузим заново.

const MAIN_TOKEN = 'main-bot-token-for-tests';
const DEV_TOKEN = 'dev-bot-token-for-tests';

const TG_USER = { id: 123456789, first_name: 'Test', username: 'tester' };

function signInitData(token, { user = TG_USER, authDate = Math.floor(Date.now() / 1000) } = {}) {
  const params = new URLSearchParams();
  params.set('auth_date', String(authDate));
  params.set('query_id', 'AAHdV6IoAAAAAJ1Xoih0CKWH');
  params.set('user', JSON.stringify(user));
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

function loadMiddleware({ main, dev } = {}) {
  if (main == null) delete process.env.TELEGRAM_BOT_TOKEN;
  else process.env.TELEGRAM_BOT_TOKEN = main;
  if (dev == null) delete process.env.TELEGRAM_BOT_TOKEN_DEV;
  else process.env.TELEGRAM_BOT_TOKEN_DEV = dev;
  const mwPath = require.resolve('../auth/middleware');
  delete require.cache[mwPath];
  return require(mwPath);
}

const savedEnv = {
  main: process.env.TELEGRAM_BOT_TOKEN,
  dev: process.env.TELEGRAM_BOT_TOKEN_DEV,
};
after(() => {
  if (savedEnv.main == null) delete process.env.TELEGRAM_BOT_TOKEN;
  else process.env.TELEGRAM_BOT_TOKEN = savedEnv.main;
  if (savedEnv.dev == null) delete process.env.TELEGRAM_BOT_TOKEN_DEV;
  else process.env.TELEGRAM_BOT_TOKEN_DEV = savedEnv.dev;
});

describe('createAuthFromInit — fallback BOT_TOKENS', () => {
  it('preview (оба токена): initData, подписанный DEV-токеном, валидируется', () => {
    const { createAuthFromInit } = loadMiddleware({ main: MAIN_TOKEN, dev: DEV_TOKEN });
    const auth = createAuthFromInit(signInitData(DEV_TOKEN));
    assert.equal(auth.ok, true);
    assert.equal(auth.userId, String(TG_USER.id));
    assert.equal(auth.profile.username, TG_USER.username);
    assert.ok(auth.sessionToken);
  });

  it('preview (оба токена): initData, подписанный боевым токеном, валидируется', () => {
    const { createAuthFromInit } = loadMiddleware({ main: MAIN_TOKEN, dev: DEV_TOKEN });
    const auth = createAuthFromInit(signInitData(MAIN_TOKEN));
    assert.equal(auth.ok, true);
    assert.equal(auth.userId, String(TG_USER.id));
  });

  it('истёкший initData отдаёт expired сразу, а не после перебора подписей', () => {
    const { createAuthFromInit } = loadMiddleware({ main: MAIN_TOKEN, dev: DEV_TOKEN });
    const stale = signInitData(DEV_TOKEN, { authDate: Math.floor(Date.now() / 1000) - 2 * 86400 });
    const auth = createAuthFromInit(stale);
    assert.equal(auth.ok, false);
    assert.equal(auth.error, 'initData expired');
  });

  it('initData без hash отдаёт ошибку сразу', () => {
    const { createAuthFromInit } = loadMiddleware({ main: MAIN_TOKEN, dev: DEV_TOKEN });
    const auth = createAuthFromInit('auth_date=123&user=%7B%7D');
    assert.equal(auth.ok, false);
    assert.equal(auth.error, 'initData has no hash');
  });

  it('подпись чужим токеном не проходит даже с fallback-списком', () => {
    const { createAuthFromInit } = loadMiddleware({ main: MAIN_TOKEN, dev: DEV_TOKEN });
    const auth = createAuthFromInit(signInitData('some-other-token'));
    assert.equal(auth.ok, false);
    assert.equal(auth.error, 'invalid initData signature');
  });

  it('prod (только TELEGRAM_BOT_TOKEN): поведение не меняется', () => {
    const { createAuthFromInit } = loadMiddleware({ main: MAIN_TOKEN });
    assert.equal(createAuthFromInit(signInitData(MAIN_TOKEN)).ok, true);
    const devAuth = createAuthFromInit(signInitData(DEV_TOKEN));
    assert.equal(devAuth.ok, false);
    assert.equal(devAuth.error, 'invalid initData signature');
  });

  it('без токенов — понятная ошибка конфигурации', () => {
    const { createAuthFromInit } = loadMiddleware({});
    const auth = createAuthFromInit(signInitData(DEV_TOKEN));
    assert.equal(auth.ok, false);
    assert.equal(auth.error, 'TELEGRAM_BOT_TOKEN not configured');
  });
});
