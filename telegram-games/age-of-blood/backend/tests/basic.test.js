/**
 * Basic backend tests — run: node --test backend/tests/
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const { validateTelegramInitData } = require('../auth/telegram');
const { signSession, verifySession } = require('../auth/session');
const { buildClaimIdempotencyKey, verifyRewardEvent, defaultMapProgress } = require('../token-events');
const { getRewardDef, recordSuccessfulClaim, ensureSolanaUser } = require('../token-economy');

describe('telegram initData validation', () => {
  it('rejects empty initData', () => {
    const r = validateTelegramInitData('', 'bot-token');
    assert.equal(r.ok, false);
  });
});

describe('session tokens', () => {
  it('signs and verifies user session', () => {
    const token = signSession('12345');
    assert.equal(verifySession(token), '12345');
    assert.equal(verifySession('bad.token.here'), null);
  });
});

describe('token economy', () => {
  it('recordSuccessfulClaim does not throw (def bug fixed)', () => {
    const user = { id: 'u1', seasonId: 's1', solana: ensureSolanaUser({}) };
    user.solana.walletAddress = 'addr';
    user.solana.walletVerifiedAt = Date.now();
    user.solana.claimedRewards = {};
    user.solana.dailyClaimTotals = {};
    user.solana.rewardHistory = [];
    user.solana.txHistory = [];
    const entry = recordSuccessfulClaim(user, 'season_daily_login', 5, 'sig123');
    assert.ok(entry.id);
    assert.equal(user.solana.claimedRewards.season_daily_login.count, 1);
  });

  it('buildClaimIdempotencyKey is deterministic per day', () => {
    const user = { id: 'u1', seasonId: 's1' };
    const a = buildClaimIdempotencyKey('season_daily_login', user, {});
    const b = buildClaimIdempotencyKey('season_daily_login', user, {});
    assert.equal(a, b);
  });
});

describe('map progress', () => {
  it('defaultMapProgress unlocks forest only', () => {
    const mp = defaultMapProgress();
    assert.equal(mp.forest, 0);
    assert.equal(mp.desert, -1);
  });
});

describe('reward event verification', () => {
  it('daily login requires today login', () => {
    const user = {
      id: 'u1',
      lastLoginDay: '1999-01-01',
      solana: {},
    };
    const r = verifyRewardEvent(user, 'season_daily_login', {});
    assert.equal(r.ok, false);
  });
});
