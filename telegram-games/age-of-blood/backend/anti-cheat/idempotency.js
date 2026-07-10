/**
 * Idempotency keys — prevent double claim of rewards, battles, tokens.
 */

const crypto = require('crypto');
const { ensureSecurityProfile } = require('./security-profile');

const CLAIM_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days

function makeRequestId() {
  return crypto.randomBytes(12).toString('hex');
}

function claimKey(type, id) {
  return `${type}:${id}`;
}

function pruneOldClaims(user) {
  const s = ensureSecurityProfile(user);
  const cutoff = Date.now() - CLAIM_TTL_MS;
  for (const [k, v] of Object.entries(s.claims)) {
    if (v.at < cutoff) delete s.claims[k];
  }
}

/**
 * @returns {{ ok: true, requestId: string } | { ok: false, error: string }}
 */
function assertNotClaimed(user, type, id, meta = {}) {
  pruneOldClaims(user);
  const s = ensureSecurityProfile(user);
  const key = claimKey(type, id);
  if (s.claims[key]) {
    return { ok: false, error: 'Награда уже получена', code: 'ALREADY_CLAIMED', key };
  }
  return { ok: true, key };
}

function recordClaim(user, type, id, meta = {}) {
  const s = ensureSecurityProfile(user);
  const key = claimKey(type, id);
  const requestId = meta.requestId || makeRequestId();
  s.claims[key] = {
    type,
    id,
    at: Date.now(),
    requestId,
    transactionId: meta.transactionId || null,
    ...meta,
  };
  return requestId;
}

function wasClaimed(user, type, id) {
  pruneOldClaims(user);
  const s = ensureSecurityProfile(user);
  return !!s.claims[claimKey(type, id)];
}

function releaseClaim(user, type, id) {
  const s = ensureSecurityProfile(user);
  const key = claimKey(type, id);
  if (!s.claims[key]) return false;
  delete s.claims[key];
  return true;
}

module.exports = {
  makeRequestId,
  claimKey,
  assertNotClaimed,
  recordClaim,
  releaseClaim,
  wasClaimed,
};
