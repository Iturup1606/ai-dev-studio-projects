const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { registerAccountRoutes } = require('../auth/accounts');
const { signSession, sessionVersionOf } = require('../auth/session');

// reset-password never checks the OLD password (only the emailed code), so a dummy
// hash string is enough — avoids extra scrypt work in setup.
const DUMMY_HASH = 'scrypt$0000$0000';

function makeServer() {
  const users = {};
  const app = express();
  app.use(express.json());
  // Stand-in for authMiddleware + preloadUser: bind req.gameUser from a header.
  app.use((req, _res, next) => {
    const u = users[req.headers['x-test-user']] || null;
    req.gameUser = u;
    if (u) req.authenticatedUserId = u.id;
    next();
  });
  registerAccountRoutes(app, {
    users,
    ensureUser: (id, profile = {}) => {
      users[id] = users[id] || { id, resources: {}, heroes: [], ...profile };
      return users[id];
    },
    ensureStarterHeroes: () => {},
    publicState: (u) => ({ id: u.id, registered: !!u.registered, email: u.email || null }),
    signSession,
    saveDataToDisk: () => {},
    storage: { useKv: false },
  });
  return { app, users };
}

describe('auth accounts — logout / migration / reset', () => {
  let server; let base; let users;
  const realLog = console.log;
  before(async () => {
    // issueVerificationCode logs the email code to stdout; on Windows the node:test
    // runner multiplexes stdout with its result IPC and heavy interleaved logging can
    // corrupt the pipe ("Unable to deserialize cloned data"). Silence it for this file.
    console.log = () => {};
    const made = makeServer();
    users = made.users;
    await new Promise((r) => { server = made.app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise((r) => { console.log = realLog; return server ? server.close(r) : r(); }));

  const post = (path, body, asUser) => fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(asUser ? { 'x-test-user': asUser } : {}) },
    body: JSON.stringify(body || {}),
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

  it('logout bumps sessionVersion (revokes the current + all tokens)', async () => {
    users.guest_lo = { id: 'guest_lo', sessionVersion: 0, resources: {} };
    const { status, body } = await post('/api/auth/logout', {}, 'guest_lo');
    assert.equal(status, 200);
    assert.equal(body.ok, true);
    assert.equal(sessionVersionOf(users.guest_lo), 1);
  });

  it('logout without a session is 401', async () => {
    const { status } = await post('/api/auth/logout', {});
    assert.equal(status, 401);
  });

  it('attach-credentials migrates a guest → email/password, same id, progress kept', async () => {
    users.guest_mig = { id: 'guest_mig', resources: { gold: 500 }, heroes: ['h1'] };
    const { status, body } = await post('/api/auth/attach-credentials', { email: 'Mig@Example.com', password: 'secret1' }, 'guest_mig');
    assert.equal(status, 200);
    assert.equal(body.pendingVerification, true);
    const u = users.guest_mig;
    assert.equal(u.id, 'guest_mig');            // SAME id — no new account
    assert.equal(u.registered, true);
    assert.equal(u.emailVerified, false);        // must still verify the email
    assert.equal(u.emailLower, 'mig@example.com');
    assert.ok(u.passwordHash);
    assert.deepEqual(u.resources, { gold: 500 }); // progress untouched
    assert.deepEqual(u.heroes, ['h1']);
  });

  it('attach-credentials refuses an already-registered account', async () => {
    users.guest_reg = { id: 'guest_reg', registered: true, resources: {} };
    const { status, body } = await post('/api/auth/attach-credentials', { email: 'x@y.com', password: 'secret1' }, 'guest_reg');
    assert.equal(status, 409);
    assert.equal(body.code, 'ALREADY_REGISTERED');
  });

  it('attach-credentials refuses an email already used by another account', async () => {
    users.guest_owner = { id: 'guest_owner', registered: true, emailLower: 'taken@z.com' };
    users.guest_new = { id: 'guest_new', resources: {} };
    const { status } = await post('/api/auth/attach-credentials', { email: 'taken@z.com', password: 'secret1' }, 'guest_new');
    assert.equal(status, 409);
    assert.equal(users.guest_new.registered, undefined); // untouched
  });

  it('request-reset never reveals whether the email exists', async () => {
    const { status, body } = await post('/api/auth/request-reset', { email: 'nobody@nowhere.com' });
    assert.equal(status, 200);
    assert.equal(body.ok, true);
  });

  it('full forgot-password flow: request-reset → reset-password revokes old tokens', async () => {
    users.guest_pw = {
      id: 'guest_pw', registered: true, emailVerified: true,
      email: 'pw@example.com', emailLower: 'pw@example.com',
      passwordHash: DUMMY_HASH, sessionVersion: 2, resources: {},
    };
    const req = await post('/api/auth/request-reset', { email: 'pw@example.com' });
    assert.equal(req.status, 200);
    assert.ok(req.body.devCode, 'dev code exposed outside production');

    const before = users.guest_pw.passwordHash;
    const reset = await post('/api/auth/reset-password', {
      email: 'pw@example.com', code: req.body.devCode, newPassword: 'brandnew1',
    });
    assert.equal(reset.status, 200);
    assert.ok(reset.body.sessionToken);
    assert.equal(reset.body.userId, 'guest_pw');
    assert.notEqual(users.guest_pw.passwordHash, before); // password changed
    assert.equal(sessionVersionOf(users.guest_pw), 3);    // 2 → 3, old tokens dead
    assert.equal(users.guest_pw.emailCodeHash, undefined); // code consumed
  });

  it('reset-password with a wrong code is rejected', async () => {
    users.guest_pw2 = {
      id: 'guest_pw2', registered: true, emailVerified: true,
      email: 'pw2@example.com', emailLower: 'pw2@example.com',
      passwordHash: DUMMY_HASH, resources: {},
    };
    await post('/api/auth/request-reset', { email: 'pw2@example.com' });
    const reset = await post('/api/auth/reset-password', {
      email: 'pw2@example.com', code: '000000', newPassword: 'brandnew1',
    });
    assert.ok(reset.status === 400 || reset.status === 429);
  });
});
