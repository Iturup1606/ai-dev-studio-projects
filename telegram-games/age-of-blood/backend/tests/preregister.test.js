/**
 * Preregister validation tests — run: node --test backend/tests/preregister.test.js
 */
const { describe, it, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const {
  validatePreregisterInput,
  normalizeEmail,
  normalizeTelegram,
  formatAdminEmail,
  formatUserEmail,
  generateInviteCode,
  ensureInviteCode,
  maskEmailForLog,
  sendPreregEmails,
  getPreregEnv,
  checkIpRateLimit,
} = require('../preregister');

describe('preregister email', () => {
  it('normalizes and validates email', () => {
    const r = normalizeEmail('  User@Example.COM  ');
    assert.equal(r.value, 'user@example.com');
  });

  it('rejects invalid email', () => {
    assert.ok(normalizeEmail('not-an-email').error);
    assert.ok(normalizeEmail('<script>@x.com').error);
  });
});

describe('preregister telegram', () => {
  it('normalizes telegram with @', () => {
    const r = normalizeTelegram('@MyUser_123');
    assert.equal(r.value, '@myuser_123');
  });

  it('rejects urls in telegram field', () => {
    assert.ok(normalizeTelegram('https://t.me/user').error);
    assert.ok(normalizeTelegram('t.me/spam').error);
  });

  it('rejects too short username', () => {
    assert.ok(normalizeTelegram('@ab').error);
  });
});

describe('preregister validatePreregisterInput', () => {
  it('requires email or telegram', () => {
    const r = validatePreregisterInput({ consent: true });
    assert.equal(r.error, 'Укажите email или Telegram');
  });

  it('requires consent', () => {
    const r = validatePreregisterInput({ email: 'a@b.com' });
    assert.equal(r.error, 'Необходимо согласие на обработку данных');
  });

  it('accepts email only', () => {
    const r = validatePreregisterInput({
      email: 'player@mail.com',
      consent: true,
      language: 'ru',
      source: 'age-of-blood-landing',
    });
    assert.equal(r.data.email, 'player@mail.com');
    assert.equal(r.data.telegram, null);
  });

  it('honeypot returns silent success flag', () => {
    const r = validatePreregisterInput({
      email: 'bot@spam.com',
      consent: true,
      website: 'filled',
    });
    assert.equal(r.honeypot, true);
  });
});

describe('preregister invite code', () => {
  it('generates AOB prefix code', () => {
    const code = generateInviteCode();
    assert.match(code, /^AOB-[A-F0-9]{8}$/);
  });

  it('ensureInviteCode adds code when missing', () => {
    const entry = { id: 'prereg_test' };
    const code = ensureInviteCode(entry);
    assert.match(code, /^AOB-/);
    assert.equal(entry.inviteCode, code);
  });
});

describe('preregister user email', () => {
  it('formats user email with invite and game link', () => {
    const { subject, text } = formatUserEmail(
      { inviteCode: 'AOB-ABCDEF01' },
      'https://ageofblood.net'
    );
    assert.match(subject, /Age of Blood/);
    assert.match(text, /AOB-ABCDEF01/);
    assert.match(text, /https:\/\/ageofblood.net/);
  });
});

describe('preregister admin email', () => {
  it('formats email body with invite code', () => {
    const { subject, text } = formatAdminEmail({
      id: 'prereg_1',
      inviteCode: 'AOB-12345678',
      email: 'user@example.com',
      telegram: '@player',
      language: 'ru',
      source: 'age-of-blood-landing',
      createdAt: '2026-07-10T12:00:00.000Z',
    });
    assert.match(subject, /бета-тест/);
    assert.match(text, /user@example.com/);
    assert.match(text, /@player/);
    assert.match(text, /AOB-12345678/);
  });
});

describe('preregister env masking', () => {
  it('masks admin email for logs', () => {
    assert.equal(maskEmailForLog('fortuna280613@gmail.com'), 'fo***13@gmail.com');
  });

  it('reads PREREG_ADMIN_EMAIL from env', () => {
    const prev = process.env.PREREG_ADMIN_EMAIL;
    process.env.PREREG_ADMIN_EMAIL = 'fortuna280613@gmail.com';
    assert.equal(getPreregEnv().adminEmail, 'fortuna280613@gmail.com');
    if (prev === undefined) delete process.env.PREREG_ADMIN_EMAIL;
    else process.env.PREREG_ADMIN_EMAIL = prev;
  });
});

describe('preregister sendPreregEmails', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it('sends two separate Resend requests for user and admin', async () => {
    const prevKey = process.env.RESEND_API_KEY;
    const prevFrom = process.env.PREREG_FROM_EMAIL;
    const prevAdmin = process.env.PREREG_ADMIN_EMAIL;
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.PREREG_FROM_EMAIL = 'Age of Blood <noreply@mail.ageofblood.net>';
    process.env.PREREG_ADMIN_EMAIL = 'fortuna280613@gmail.com';

    const calls = [];
    mock.method(global, 'fetch', async (url, opts) => {
      calls.push({ url, body: JSON.parse(opts.body) });
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ id: `email_${calls.length}` }),
      };
    });

    const entry = {
      id: 'prereg_test',
      email: 'player@example.com',
      inviteCode: 'AOB-TEST1234',
      language: 'ru',
      source: 'age-of-blood-landing',
      createdAt: new Date().toISOString(),
    };

    const result = await sendPreregEmails(entry);

    assert.equal(calls.length, 2);
    assert.equal(calls[0].body.to[0], 'player@example.com');
    assert.equal(calls[1].body.to[0], 'fortuna280613@gmail.com');
    assert.notEqual(calls[0].body.to[0], calls[1].body.to[0]);
    assert.equal(result.userEmailSent, true);
    assert.equal(result.adminEmailSent, true);
    assert.equal(result.userEmailId, 'email_1');
    assert.equal(result.adminEmailId, 'email_2');

    if (prevKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevKey;
    if (prevFrom === undefined) delete process.env.PREREG_FROM_EMAIL;
    else process.env.PREREG_FROM_EMAIL = prevFrom;
    if (prevAdmin === undefined) delete process.env.PREREG_ADMIN_EMAIL;
    else process.env.PREREG_ADMIN_EMAIL = prevAdmin;
  });
});

describe('preregister rate limit', () => {
  it('blocks after max requests', () => {
    const ip = 'test-ip-123';
    for (let i = 0; i < 5; i += 1) {
      assert.equal(checkIpRateLimit(ip, { max: 5 }).ok, true);
    }
    assert.equal(checkIpRateLimit(ip, { max: 5 }).ok, false);
  });
});
