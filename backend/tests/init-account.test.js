const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { pickInitUserId } = require('../auth/init-account');

const RUT = 'guest_10000001';   // stale local guest cached in the browser
const AFINA = 'guest_10000034'; // real, registered account (carries a guest_ id)

describe('pickInitUserId — account priority on /api/init', () => {
  it('a valid session for a REGISTERED account wins over a stale local guest id', () => {
    const picked = pickInitUserId(RUT, { userId: AFINA }, { registered: true });
    assert.equal(picked, AFINA);
  });

  it('the registered account takes priority (Afina, not Rut)', () => {
    // Exactly the reported scenario: browser cached Rut, session belongs to Afina.
    assert.equal(pickInitUserId(RUT, { userId: AFINA }, { registered: true }), AFINA);
  });

  it('no session token → the cached guest id is used (guests still work)', () => {
    assert.equal(pickInitUserId(RUT, null, null), RUT);
  });

  it('a GUEST session (not registered) never hijacks the requested id', () => {
    // A guest also gets a session token; it must not redirect to another account.
    assert.equal(pickInitUserId(RUT, { userId: AFINA }, { registered: false }), RUT);
    assert.equal(pickInitUserId(RUT, { userId: AFINA }, {}), RUT);
  });

  it('a session pointing at a non-existent user falls back to the body id', () => {
    assert.equal(pickInitUserId(RUT, { userId: AFINA }, null), RUT);
  });

  it('session id equal to the body id is a no-op', () => {
    assert.equal(pickInitUserId(AFINA, { userId: AFINA }, { registered: true }), AFINA);
  });

  it('is a pure selection — returns an id, never merges account objects', () => {
    const body = RUT;
    const sessionUser = { registered: true, gold: 999, heroes: ['x'] };
    const picked = pickInitUserId(body, { userId: AFINA }, sessionUser);
    // Only an id is returned; the account object is untouched (no data transfer).
    assert.equal(typeof picked, 'string');
    assert.equal(picked, AFINA);
    assert.deepEqual(sessionUser, { registered: true, gold: 999, heroes: ['x'] });
  });
});
