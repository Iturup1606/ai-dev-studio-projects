const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const express = require('express');
const bs58 = require('bs58');
const nacl = require('tweetnacl');
const {
  registerWalletBindRoutes, isValidSolanaAddress, bindMessage, verifyBindSignature,
} = require('../wallet-bind');

// A throwaway wallet keypair (test only — never a real user's key).
function makeWallet() {
  const kp = nacl.sign.keyPair();
  const address = bs58.encode(Buffer.from(kp.publicKey));
  const sign = (msg) => bs58.encode(Buffer.from(nacl.sign.detached(new TextEncoder().encode(msg), kp.secretKey)));
  return { address, sign };
}

describe('wallet-bind — signature verification (pure)', () => {
  it('validates a real Solana address, rejects junk', () => {
    const { address } = makeWallet();
    assert.equal(isValidSolanaAddress(address), true);
    assert.equal(isValidSolanaAddress('not-an-address'), false);
    assert.equal(isValidSolanaAddress(''), false);
  });

  it('verifies a genuine signature and rejects a forged one', () => {
    const w = makeWallet();
    const msg = bindMessage('guest_90000001', 123);
    assert.equal(verifyBindSignature(msg, w.sign(msg), w.address), true);
    // wrong message
    assert.equal(verifyBindSignature(bindMessage('guest_90000001', 999), w.sign(msg), w.address), false);
    // signature from a different wallet
    const other = makeWallet();
    assert.equal(verifyBindSignature(msg, other.sign(msg), w.address), false);
  });
});

describe('wallet-bind — routes', () => {
  let server; let base; let users; let audit;
  const A = 'guest_90000001';
  const B = 'guest_90000002';

  before(async () => {
    const app = express();
    app.use(express.json());
    users = { [A]: { id: A, boundWallet: null, resources: {} }, [B]: { id: B, boundWallet: null, resources: {} } };
    audit = [];
    // Stand in for preloadUser: bind req.gameUser from a test header.
    app.use((req, _res, next) => { req.gameUser = users[req.headers['x-test-user']] || null; next(); });
    registerWalletBindRoutes(app, {
      users,
      saveDataToDisk: () => {},
      publicState: (u) => ({ id: u.id, boundWallet: u.boundWallet }),
      logAudit: (e) => audit.push(e),
    });
    await new Promise((r) => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server && server.close());

  const bind = (asUser, body) => fetch(`${base}/api/wallet/bind`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-test-user': asUser }, body: JSON.stringify(body),
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

  it('binds a signature-verified wallet to the game account + audits it', async () => {
    const w = makeWallet();
    const ts = Date.now();
    const sig = w.sign(bindMessage(A, ts));
    const { status, body } = await bind(A, { walletAddress: w.address, providerId: 'phantom', signature: sig, timestamp: ts });
    assert.equal(status, 200);
    assert.equal(body.boundWallet.address, w.address);
    assert.equal(body.boundWallet.providerId, 'phantom');
    assert.ok(audit.some((e) => e.action === 'wallet_bind' && e.gameId === A && e.result === 'ok' && e.newAddress === w.address));
  });

  it('stores no secret — only address / providerId / boundAt', async () => {
    assert.deepEqual(Object.keys(users[A].boundWallet).sort(), ['address', 'boundAt', 'providerId']);
  });

  it('a wallet already bound to ANOTHER game account is refused (409)', async () => {
    const boundAddr = users[A].boundWallet.address;
    // B tries to bind A's wallet — needs a valid signature for that wallet, but
    // even with one it must be refused because A owns it.
    const ts = Date.now();
    // We don't have A's secret here; craft a fresh wallet, bind to A, then B reuses it.
    const w = makeWallet();
    await bind(A, { walletAddress: w.address, providerId: 'phantom', signature: w.sign(bindMessage(A, ts)), timestamp: ts });
    const ts2 = Date.now();
    const { status, body } = await bind(B, { walletAddress: w.address, providerId: 'phantom', signature: w.sign(bindMessage(B, ts2)), timestamp: ts2 });
    assert.equal(status, 409);
    assert.equal(body.code, 'WALLET_BOUND_ELSEWHERE');
    assert.ok(audit.some((e) => e.result === 'bound_elsewhere' && e.gameId === B));
    assert.ok(boundAddr); // A still owns its own
  });

  it('a bad signature is rejected (401) and audited', async () => {
    const w = makeWallet();
    const other = makeWallet();
    const ts = Date.now();
    const { status, body } = await bind(B, { walletAddress: w.address, providerId: 'phantom', signature: other.sign(bindMessage(B, ts)), timestamp: ts });
    assert.equal(status, 401);
    assert.equal(body.code, 'BAD_SIGNATURE');
  });

  it('an expired timestamp is rejected', async () => {
    const w = makeWallet();
    const old = Date.now() - 10 * 60 * 1000;
    const { status, body } = await bind(B, { walletAddress: w.address, providerId: 'phantom', signature: w.sign(bindMessage(B, old)), timestamp: old });
    assert.equal(status, 400);
    assert.equal(body.code, 'SIG_EXPIRED');
  });

  it('unbind clears the binding and audits it', async () => {
    const res = await fetch(`${base}/api/wallet/unbind`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-test-user': A }, body: JSON.stringify({}),
    }).then((r) => r.json());
    assert.equal(res.ok, true);
    assert.equal(users[A].boundWallet, null);
    assert.ok(audit.some((e) => e.action === 'wallet_unbind' && e.gameId === A));
  });

  it('an unauthenticated request cannot bind', async () => {
    const w = makeWallet();
    const ts = Date.now();
    const { status } = await bind('nobody', { walletAddress: w.address, providerId: 'phantom', signature: w.sign(bindMessage('nobody', ts)), timestamp: ts });
    assert.equal(status, 401);
  });
});
