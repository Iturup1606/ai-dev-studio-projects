const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const storage = require('./storage');

const INVITE_PREFIX = 'aob:beta:invite:';
const WALLET_PREFIX = 'aob:beta:wallet:';
const LOCAL_FILE = path.join(__dirname, 'beta-access-data.json');
const INVITE_RE = /^AOB-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

function isClosedBetaEnabled() {
  return process.env.CLOSED_BETA_ENABLED === '1';
}

function getRedis() {
  if (!storage.useKv) return null;
  const { Redis } = require('@upstash/redis');
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? new Redis({ url, token }) : null;
}

function hashValue(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

function normalizeInviteCode(value) {
  return String(value || '').trim().toUpperCase().replace(/\s+/g, '');
}

function createInviteCode() {
  const chars = crypto.randomBytes(9).toString('base64url').toUpperCase().replace(/[^A-Z0-9]/g, 'X').slice(0, 12);
  return `AOB-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

function loadLocal() {
  try {
    if (fs.existsSync(LOCAL_FILE)) return JSON.parse(fs.readFileSync(LOCAL_FILE, 'utf8'));
  } catch { /* local fallback starts empty */ }
  return { invites: {}, wallets: {} };
}

function saveLocal(data) {
  fs.writeFileSync(LOCAL_FILE, JSON.stringify(data, null, 2), 'utf8');
}

async function saveInvite(record) {
  const redis = getRedis();
  if (redis) {
    await redis.set(INVITE_PREFIX + record.codeHash, JSON.stringify(record));
    return;
  }
  const local = loadLocal();
  local.invites[record.codeHash] = record;
  saveLocal(local);
}

async function createInvite({ applicationId, approvedBy }) {
  const code = createInviteCode();
  const codeHash = hashValue(code);
  const record = {
    id: `invite_${crypto.randomUUID()}`,
    codeHash,
    applicationId,
    status: 'approved',
    approvedAt: new Date().toISOString(),
    approvedBy: String(approvedBy || 'admin').slice(0, 80),
    claimedBy: null,
    claimedAt: null,
    usedAt: null,
  };
  await saveInvite(record);
  return { code, record };
}

async function readInvite(code) {
  const normalized = normalizeInviteCode(code);
  if (!INVITE_RE.test(normalized)) return null;
  const codeHash = hashValue(normalized);
  const redis = getRedis();
  if (redis) {
    const value = await redis.get(INVITE_PREFIX + codeHash);
    return value ? (typeof value === 'string' ? JSON.parse(value) : value) : null;
  }
  return loadLocal().invites[codeHash] || null;
}

async function reserveInvite(code, userId) {
  const normalized = normalizeInviteCode(code);
  if (!INVITE_RE.test(normalized)) return { ok: false, code: 'INVITE_INVALID' };
  const codeHash = hashValue(normalized);
  const redis = getRedis();
  if (redis) {
    const key = INVITE_PREFIX + codeHash;
    const result = await redis.eval(
      `local raw = redis.call('GET', KEYS[1])
if not raw then return {'missing'} end
local row = cjson.decode(raw)
if row.status == 'used' then return {'used'} end
if row.claimedBy and row.claimedBy ~= ARGV[1] then return {'claimed'} end
row.claimedBy = ARGV[1]
row.claimedAt = row.claimedAt or ARGV[2]
row.status = 'reserved'
redis.call('SET', KEYS[1], cjson.encode(row))
return {'ok', cjson.encode(row)}`,
      [key],
      [String(userId), new Date().toISOString()],
    );
    if (result?.[0] !== 'ok') return { ok: false, code: 'INVITE_INVALID' };
    return { ok: true, record: JSON.parse(result[1]) };
  }
  const local = loadLocal();
  const row = local.invites[codeHash];
  if (!row || row.status === 'used' || (row.claimedBy && row.claimedBy !== userId)) {
    return { ok: false, code: 'INVITE_INVALID' };
  }
  row.claimedBy = userId;
  row.claimedAt ||= new Date().toISOString();
  row.status = 'reserved';
  saveLocal(local);
  return { ok: true, record: row };
}

async function consumeInvite(codeHash, userId) {
  const redis = getRedis();
  if (redis) {
    const key = INVITE_PREFIX + codeHash;
    const result = await redis.eval(
      `local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local row = cjson.decode(raw)
if row.claimedBy ~= ARGV[1] or row.status == 'used' then return 0 end
row.status = 'used'
row.usedAt = ARGV[2]
redis.call('SET', KEYS[1], cjson.encode(row))
return 1`,
      [key],
      [String(userId), new Date().toISOString()],
    );
    return Number(result) === 1;
  }
  const local = loadLocal();
  const row = local.invites[codeHash];
  if (!row || row.claimedBy !== userId || row.status === 'used') return false;
  row.status = 'used';
  row.usedAt = new Date().toISOString();
  saveLocal(local);
  return true;
}

async function claimWallet(walletAddress, userId) {
  const walletHash = hashValue(walletAddress);
  const redis = getRedis();
  if (redis) {
    const key = WALLET_PREFIX + walletHash;
    const owner = await redis.get(key);
    if (owner && String(owner) !== String(userId)) return { ok: false, code: 'WALLET_ALREADY_LINKED' };
    if (!owner) {
      const created = await redis.set(key, String(userId), { nx: true });
      if (!created) {
        const current = await redis.get(key);
        if (String(current) !== String(userId)) return { ok: false, code: 'WALLET_ALREADY_LINKED' };
      }
    }
    return { ok: true };
  }
  const local = loadLocal();
  const owner = local.wallets[walletHash];
  if (owner && owner !== userId) return { ok: false, code: 'WALLET_ALREADY_LINKED' };
  local.wallets[walletHash] = userId;
  saveLocal(local);
  return { ok: true };
}

function publicBetaStatus(user) {
  return {
    betaAccess: !!user?.betaAccess,
    inviteVerified: !!user?.inviteCodeId,
    inviteCodeId: user?.inviteCodeId || null,
    walletAddress: user?.walletAddress || user?.solana?.walletAddress || null,
    walletVerified: !!user?.walletVerified,
    walletNetwork: user?.walletNetwork || 'devnet',
    approvedAt: user?.approvedAt || null,
    approvedBy: user?.approvedBy || null,
    linkedAt: user?.linkedAt || null,
  };
}

module.exports = {
  createInvite,
  readInvite,
  reserveInvite,
  consumeInvite,
  claimWallet,
  publicBetaStatus,
  normalizeInviteCode,
  isClosedBetaEnabled,
};
