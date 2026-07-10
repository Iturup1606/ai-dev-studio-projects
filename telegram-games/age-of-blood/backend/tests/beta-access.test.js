const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const {
  createInvite,
  reserveInvite,
  consumeInvite,
  claimWallet,
  publicBetaStatus,
} = require('../beta-access');
const { buildChallenge } = require('../beta-routes');

const localFile = path.join(__dirname, '..', 'beta-access-data.json');

after(() => {
  try { fs.unlinkSync(localFile); } catch { /* already clean */ }
});

describe('closed beta access', () => {
  it('reserves and consumes an invite exactly once', async () => {
    const { code, record } = await createInvite({ applicationId: 'prereg_test', approvedBy: 'tester' });
    const first = await reserveInvite(code, 'user_one');
    assert.equal(first.ok, true);
    assert.equal(first.record.id, record.id);

    const otherUser = await reserveInvite(code, 'user_two');
    assert.equal(otherUser.ok, false);
    assert.equal(await consumeInvite(record.codeHash, 'user_one'), true);
    assert.equal((await reserveInvite(code, 'user_one')).ok, false);
  });

  it('prevents one wallet from being linked to two accounts', async () => {
    assert.equal((await claimWallet('wallet-address-one', 'user_one')).ok, true);
    const duplicate = await claimWallet('wallet-address-one', 'user_two');
    assert.equal(duplicate.ok, false);
    assert.equal(duplicate.code, 'WALLET_ALREADY_LINKED');
  });

  it('builds a devnet-only, non-transaction challenge', () => {
    const message = buildChallenge({
      userId: 'user_one',
      inviteCodeId: 'invite_one',
      walletAddress: 'wallet-address-one',
      nonce: 'nonce',
      issuedAt: '2026-07-10T00:00:00.000Z',
    });
    assert.match(message, /network: devnet/);
    assert.match(message, /does not transfer SOL or BLOOD/);
  });

  it('returns only public beta profile fields', () => {
    assert.deepEqual(publicBetaStatus({ betaAccess: true, walletVerified: true, walletNetwork: 'devnet' }), {
      betaAccess: true,
      inviteVerified: false,
      inviteCodeId: null,
      walletAddress: null,
      walletVerified: true,
      walletNetwork: 'devnet',
      approvedAt: null,
      approvedBy: null,
      linkedAt: null,
    });
  });
});
