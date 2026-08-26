const crypto = require('crypto');
const storage = require('../storage');

function getRedis() {
  return storage.getRedis();
}

function safeKeyPart(value) {
  return String(value || '').replace(/[^a-zA-Z0-9:_-]/g, '_').slice(0, 180);
}

function distributedClaimKey(scope, userId, claimId) {
  return `aob:claim:${safeKeyPart(scope)}:${safeKeyPart(userId)}:${safeKeyPart(claimId)}`;
}

async function reserveDistributedClaim(scope, userId, claimId, { ttlSec = 90 * 24 * 60 * 60 } = {}) {
  const redis = getRedis();
  if (!redis) return { ok: true, mode: 'local', token: null };
  const key = distributedClaimKey(scope, userId, claimId);
  const token = crypto.randomBytes(16).toString('hex');
  const result = await redis.set(key, token, { nx: true, ex: Math.max(60, Math.floor(ttlSec)) });
  if (result !== 'OK') return { ok: false, code: 'ALREADY_CLAIMED', error: 'Награда уже обрабатывается или получена', key };
  return { ok: true, mode: 'kv', key, token };
}

async function releaseDistributedClaim(reservation) {
  if (!reservation?.key || !reservation?.token) return;
  const redis = getRedis();
  if (!redis) return;
  await redis.eval(
    `if redis.call('GET', KEYS[1]) == ARGV[1] then
       return redis.call('DEL', KEYS[1])
     end
     return 0`,
    [reservation.key],
    [reservation.token],
  );
}

module.exports = {
  distributedClaimKey,
  reserveDistributedClaim,
  releaseDistributedClaim,
};
