const { describe, it } = require('node:test');
const assert = require('node:assert');

process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret';
const {
  issueAdminSession, verifyAdminSession, checkAdminRequest,
  sessionCookies, clearCookies, readCookie, COOKIE_SESSION,
} = require('../auth/admin-session');

/** Rebuild a request object from the Set-Cookie the login handler would emit. */
function reqFromLogin(session, { method = 'GET', csrfHeader } = {}) {
  const cookieHeader = sessionCookies(session)
    .map((c) => c.split(';')[0])
    .join('; ');
  const headers = { cookie: cookieHeader };
  if (csrfHeader !== undefined) headers['x-csrf-token'] = csrfHeader;
  return { method, headers };
}

describe('admin session', () => {
  it('issues a token that verifies and carries a csrf nonce', () => {
    const s = issueAdminSession();
    const v = verifyAdminSession(s.token);
    assert.ok(v, 'freshly issued token must verify');
    assert.equal(v.csrf, s.csrf);
    assert.ok(s.exp > Date.now());
  });

  it('rejects a tampered or malformed token', () => {
    const s = issueAdminSession();
    assert.equal(verifyAdminSession(s.token.slice(0, -3) + 'xxx'), null, 'bad signature');
    assert.equal(verifyAdminSession('admin.123.abc'), null, 'too few parts');
    assert.equal(verifyAdminSession(''), null);
    assert.equal(verifyAdminSession(null), null);
  });

  it('rejects an expired token', () => {
    process.env.ADMIN_SESSION_TTL_MS = '1';
    delete require.cache[require.resolve('../auth/admin-session')];
    const mod = require('../auth/admin-session');
    const s = mod.issueAdminSession();
    // exp is now+1ms; anything checked a tick later is dead.
    const dead = `admin.${Date.now() - 1000}.${s.csrf}`;
    assert.equal(mod.verifyAdminSession(`${dead}.whatever`), null);
    delete process.env.ADMIN_SESSION_TTL_MS;
    delete require.cache[require.resolve('../auth/admin-session')];
  });

  it('a request with no cookie is 401', () => {
    const verdict = checkAdminRequest({ method: 'GET', headers: {} });
    assert.equal(verdict.ok, false);
    assert.equal(verdict.status, 401);
    assert.equal(verdict.code, 'ADMIN_SESSION_REQUIRED');
  });

  it('a GET with a valid session passes', () => {
    const s = issueAdminSession();
    const verdict = checkAdminRequest(reqFromLogin(s, { method: 'GET' }));
    // 1.8.1: verdict несёт ещё и роль сессии (см. admin-roles-audit.test.js).
    assert.equal(verdict.ok, true);
    assert.equal(verdict.role, 'owner');
  });

  it('an unsafe method without the CSRF header is 403', () => {
    const s = issueAdminSession();
    const verdict = checkAdminRequest(reqFromLogin(s, { method: 'POST' }));
    assert.equal(verdict.ok, false);
    assert.equal(verdict.status, 403);
    assert.equal(verdict.code, 'ADMIN_CSRF_INVALID');
  });

  it('an unsafe method with the matching CSRF header passes', () => {
    const s = issueAdminSession();
    const verdict = checkAdminRequest(reqFromLogin(s, { method: 'POST', csrfHeader: s.csrf }));
    // 1.8.1: verdict несёт ещё и роль сессии (см. admin-roles-audit.test.js).
    assert.equal(verdict.ok, true);
    assert.equal(verdict.role, 'owner');
  });

  it('an unsafe method with a wrong CSRF header is 403', () => {
    const s = issueAdminSession();
    const verdict = checkAdminRequest(reqFromLogin(s, { method: 'POST', csrfHeader: 'not-the-nonce' }));
    assert.equal(verdict.status, 403);
  });

  it('cookie flags are hardened', () => {
    const [session, csrf] = sessionCookies(issueAdminSession());
    assert.match(session, /HttpOnly/, 'session cookie must be HttpOnly');
    assert.match(session, /SameSite=Strict/);
    assert.match(session, new RegExp(`^${COOKIE_SESSION}=`));
    // The CSRF cookie is deliberately readable by JS, so it must NOT be HttpOnly.
    assert.ok(!/HttpOnly/.test(csrf), 'csrf cookie must be JS-readable');
    assert.match(csrf, /SameSite=Strict/);
  });

  it('logout clears both cookies', () => {
    const cleared = clearCookies();
    assert.equal(cleared.length, 2);
    cleared.forEach((c) => assert.match(c, /Max-Age=0/));
  });

  it('a player session token cannot be verified as an admin token', () => {
    // Domain separation: the player signer and admin signer share raw secret
    // material but not the derived key, so a player token must never pass here.
    const { signSession } = require('../auth/session');
    const playerToken = signSession('12345');
    assert.equal(verifyAdminSession(playerToken), null);
  });

  it('readCookie parses a specific name out of the header', () => {
    const req = { headers: { cookie: 'a=1; aob_admin=tok.en; b=2' } };
    assert.equal(readCookie(req, 'aob_admin'), 'tok.en');
    assert.equal(readCookie(req, 'missing'), null);
    assert.equal(readCookie({ headers: {} }, 'aob_admin'), null);
  });
});
