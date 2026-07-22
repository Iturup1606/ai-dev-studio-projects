const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { signSession, verifySession, sessionVersionOf, sessionRejection } = require('../auth/session');

describe('session versioning + revocation', () => {
  it('signs and verifies a versioned token, returning {userId, ver}', () => {
    const token = signSession('guest_10000034', 3);
    const res = verifySession(token);
    assert.equal(res.userId, 'guest_10000034');
    assert.equal(res.ver, 3);
  });

  it('a token with no version defaults to version 0', () => {
    const res = verifySession(signSession('guest_10000034'));
    assert.equal(res.ver, 0);
  });

  it('sessionVersionOf treats missing / zero / negative as 0', () => {
    assert.equal(sessionVersionOf(null), 0);
    assert.equal(sessionVersionOf({}), 0);
    assert.equal(sessionVersionOf({ sessionVersion: 0 }), 0);
    assert.equal(sessionVersionOf({ sessionVersion: -5 }), 0);
    assert.equal(sessionVersionOf({ sessionVersion: 4 }), 4);
  });

  it('a legacy (unversioned) token still verifies and counts as version 0', () => {
    // Reproduce the OLD 3-part format: userId.exp.sig with HMAC over userId.exp.
    const crypto = require('crypto');
    const SECRET = process.env.SESSION_SECRET || process.env.TELEGRAM_BOT_TOKEN
      || 'dev-session-secret-change-in-production';
    const exp = Date.now() + 3600_000;
    const payload = `guest_10000034.${exp}`;
    const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
    const legacy = `${payload}.${sig}`;
    const res = verifySession(legacy);
    assert.equal(res.userId, 'guest_10000034');
    assert.equal(res.ver, 0); // grandfathered — no mass logout on deploy
  });

  it('a tampered token is rejected', () => {
    const token = signSession('guest_10000034', 1);
    const parts = token.split('.');
    parts[0] = 'guest_99999999'; // swap the user id, keep the old signature
    assert.equal(verifySession(parts.join('.')), null);
  });

  it('an expired token is rejected', () => {
    const crypto = require('crypto');
    const SECRET = process.env.SESSION_SECRET || process.env.TELEGRAM_BOT_TOKEN
      || 'dev-session-secret-change-in-production';
    const exp = Date.now() - 1000; // already expired
    const payload = `guest_10000034.1.${exp}`;
    const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
    assert.equal(verifySession(`${payload}.${sig}`), null);
  });

  it('bumping sessionVersion makes older tokens no longer match (revocation)', () => {
    // Device A logs in at version 0.
    const tokenA = verifySession(signSession('guest_10000034', 0));
    // Password change bumps the account to version 1 and re-issues for device B.
    const user = { sessionVersion: 1 };
    const tokenB = verifySession(signSession('guest_10000034', sessionVersionOf(user)));
    // The server compares the token's ver against the account's current version.
    assert.notEqual(tokenA.ver, sessionVersionOf(user)); // A is revoked (0 !== 1)
    assert.equal(tokenB.ver, sessionVersionOf(user));    // B stays valid (1 === 1)
  });
});

describe('sessionRejection — request gate', () => {
  it('ignores non-session requests (guests/path ids are not gated here)', () => {
    assert.equal(sessionRejection(undefined, undefined, null), null);
    assert.equal(sessionRejection('path', 0, null), null);
  });

  it('a session for a missing account → ACCOUNT_NOT_FOUND (deleted, never resurrected)', () => {
    assert.equal(sessionRejection('session', 0, null), 'ACCOUNT_NOT_FOUND');
  });

  it('a session whose version is behind the account → SESSION_REVOKED', () => {
    assert.equal(sessionRejection('session', 0, { sessionVersion: 1 }), 'SESSION_REVOKED');
  });

  it('a current session for an existing account passes', () => {
    assert.equal(sessionRejection('session', 1, { sessionVersion: 1 }), null);
    assert.equal(sessionRejection('session', 0, { sessionVersion: 0 }), null);
    assert.equal(sessionRejection('session', 0, {}), null); // legacy token, v0 account
  });
});
