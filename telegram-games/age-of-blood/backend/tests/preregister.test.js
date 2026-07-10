/**
 * Preregister validation tests — run: node --test backend/tests/preregister.test.js
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  validatePreregisterInput,
  normalizeEmail,
  normalizeTelegram,
  formatAdminEmail,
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

describe('preregister admin email', () => {
  it('formats email body', () => {
    const { subject, text } = formatAdminEmail({
      email: 'user@example.com',
      telegram: '@player',
      language: 'ru',
      createdAt: '2026-07-10T12:00:00.000Z',
    });
    assert.match(subject, /бета-тест/);
    assert.match(text, /user@example.com/);
    assert.match(text, /@player/);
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
