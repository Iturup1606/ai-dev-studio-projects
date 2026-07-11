/**
 * Server-authoritative battle sessions — preview creates, commit consumes.
 */

const crypto = require('crypto');
const { ensureSecurityProfile, pruneExpiredSessions } = require('./security-profile');
const storage = require('../storage');

const SESSION_TTL_MS = 45 * 60 * 1000; // 30–60 минут, как просили
const CONSUMED_TTL_MS = 45 * 60 * 1000; // держим достаточно долго, чтобы избежать "двойного клика" как invalid
const KV_WRITE_TIMEOUT_MS = 5000;

let redisClient = null;
function getRedis() {
  if (!storage.useKv) return null;
  if (redisClient) return redisClient;
  try {
    const { Redis } = require('@upstash/redis');
    const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) return null;
    redisClient = new Redis({ url, token });
  } catch {
    redisClient = null;
  }
  return redisClient;
}

function pveKvKey(userId, battleId) {
  return `aob:battleSession:pve:${userId}:${battleId}`;
}

function pvpKvKey(userId, pvpSessionId) {
  return `aob:battleSession:pvp:${userId}:${pvpSessionId}`;
}

async function kvGet(key) {
  const redis = getRedis();
  if (!redis) return null;
  const data = await redis.get(key);
  if (!data) return null;
  return typeof data === 'string' ? JSON.parse(data) : data;
}

async function kvSet(key, value, ttlMs) {
  const redis = getRedis();
  if (!redis) return;
  const ex = Math.ceil(ttlMs / 1000);
  await Promise.race([
    redis.set(key, value, { ex }),
    new Promise((_, reject) => setTimeout(() => {
      const error = new Error('battle session KV write timed out');
      error.code = 'BATTLE_SESSION_KV_TIMEOUT';
      reject(error);
    }, KV_WRITE_TIMEOUT_MS)),
  ]);
}

async function kvDel(key) {
  const redis = getRedis();
  if (!redis) return;
  await redis.del(key);
}

async function kvConsume(key, consumedTtlMs) {
  const redis = getRedis();
  if (!redis) return null;
  const result = await redis.eval(
    `local raw = redis.call('GET', KEYS[1])
     if not raw then return {0, 'missing'} end
     local session = cjson.decode(raw)
     if session.consumed then return {0, 'consumed'} end
     local now = tonumber(ARGV[1])
     if tonumber(session.expiresAt or 0) < now then
       redis.call('DEL', KEYS[1])
       return {0, 'expired'}
     end
     session.consumed = true
     session.consumedAt = now
     local encoded = cjson.encode(session)
     redis.call('SET', KEYS[1], encoded, 'EX', ARGV[2])
     return {1, encoded}`,
    [key],
    [String(Date.now()), String(Math.ceil(consumedTtlMs / 1000))],
  );
  const ok = Array.isArray(result) && Number(result[0]) === 1;
  if (!ok) return { ok: false, reason: Array.isArray(result) ? String(result[1]) : 'missing' };
  const payload = result[1];
  return { ok: true, session: typeof payload === 'string' ? JSON.parse(payload) : payload };
}

function makeBattleId() {
  return `btl_${crypto.randomBytes(10).toString('hex')}`;
}

function makePvpSessionId() {
  return `pvp_${crypto.randomBytes(10).toString('hex')}`;
}

async function createPveBattleSession(user, ctx) {
  pruneExpiredSessions(user);
  const s = ensureSecurityProfile(user);
  const battleId = makeBattleId();
  const seed = crypto.randomBytes(8).toString('hex');
  const session = {
    battleId,
    seed,
    type: ctx.type || 'pve',
    floor: ctx.floor ?? null,
    worldIdx: ctx.worldIdx ?? null,
    stageIdx: ctx.stageIdx ?? null,
    waveNum: ctx.waveNum ?? null,
    isBoss: !!ctx.isBoss,
    difficulty: ctx.difficulty,
    slotKey: ctx.slotKey ?? null,
    resType: ctx.resType ?? null,
    slotIndex: ctx.slotIndex ?? null,
    createdAt: Date.now(),
    expiresAt: Date.now() + SESSION_TTL_MS,
    consumed: false,
  };
  s.battleSessions[battleId] = session;
  // В KV, чтобы серверless-инстансы не теряли сессию между preview и fight.
  try {
    await kvSet(pveKvKey(user.id, battleId), session, SESSION_TTL_MS);
  } catch (error) {
    // The profile save below remains the durable fallback for this session.
    // Do not let a stalled optional KV mirror hold the battle screen forever.
    console.warn(`[battle-session] KV mirror skipped user=${user.id} code=${error.code || 'KV_WRITE_FAILED'}`);
  }
  return session;
}

async function getPveBattleSession(user, battleId) {
  pruneExpiredSessions(user);
  const s = ensureSecurityProfile(user);
  const inMemory = s.battleSessions[battleId] || null;
  if (inMemory) return inMemory;

  // KV fallback
  const session = await kvGet(pveKvKey(user.id, battleId));
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    await kvDel(pveKvKey(user.id, battleId));
    return null;
  }
  return session;
}

async function consumePveBattleSession(user, battleId) {
  const atomic = await kvConsume(pveKvKey(user.id, battleId), CONSUMED_TTL_MS);
  if (atomic) {
    if (!atomic.ok) {
      if (atomic.reason === 'consumed') return { ok: false, error: 'Этот бой уже завершён', code: 'BATTLE_ALREADY_PLAYED' };
      if (atomic.reason === 'expired') return { ok: false, error: 'Сессия боя истекла', code: 'BATTLE_SESSION_EXPIRED' };
      return { ok: false, error: 'Сессия боя не найдена или истекла — обновите превью', code: 'BATTLE_SESSION_INVALID' };
    }
    const s = ensureSecurityProfile(user);
    s.battleSessions[battleId] = atomic.session;
    return { ok: true, session: atomic.session };
  }

  const session = await getPveBattleSession(user, battleId);
  if (!session) return { ok: false, error: 'Сессия боя не найдена или истекла — обновите превью', code: 'BATTLE_SESSION_INVALID' };
  if (session.consumed) return { ok: false, error: 'Этот бой уже завершён', code: 'BATTLE_ALREADY_PLAYED' };
  if (Date.now() > session.expiresAt) {
    const s = ensureSecurityProfile(user);
    delete s.battleSessions[battleId];
    await kvDel(pveKvKey(user.id, battleId));
    return { ok: false, error: 'Сессия боя истекла', code: 'BATTLE_SESSION_EXPIRED' };
  }

  session.consumed = true;
  session.consumedAt = Date.now();

  // Подкладываем в память (если доступно), чтобы anti-cheat логика и прочие проверки не ломались.
  const s = ensureSecurityProfile(user);
  s.battleSessions[battleId] = session;

  await kvSet(pveKvKey(user.id, battleId), session, CONSUMED_TTL_MS);
  return { ok: true, session };
}

async function createPvpSession(user, opponentPreview) {
  pruneExpiredSessions(user);
  const s = ensureSecurityProfile(user);
  const pvpSessionId = makePvpSessionId();
  const seed = crypto.randomBytes(8).toString('hex');
  const session = {
    pvpSessionId,
    seed,
    opponentId: opponentPreview.opponentId || null,
    opponentName: opponentPreview.opponentName,
    opponentRating: opponentPreview.opponentRating ?? null,
    userRating: opponentPreview.userRating ?? null,
    power: opponentPreview.power,
    createdAt: Date.now(),
    expiresAt: Date.now() + SESSION_TTL_MS,
    consumed: false,
  };
  s.pvpSessions[pvpSessionId] = session;
  await kvSet(pvpKvKey(user.id, pvpSessionId), session, SESSION_TTL_MS);
  return session;
}

async function consumePvpSession(user, pvpSessionId) {
  const atomic = await kvConsume(pvpKvKey(user.id, pvpSessionId), CONSUMED_TTL_MS);
  if (atomic) {
    if (!atomic.ok) {
      if (atomic.reason === 'consumed') return { ok: false, error: 'Этот PvP-бой уже проведён', code: 'PVP_ALREADY_PLAYED' };
      if (atomic.reason === 'expired') return { ok: false, error: 'PvP-сессия истекла', code: 'PVP_SESSION_EXPIRED' };
      return { ok: false, error: 'PvP-сессия не найдена — обновите превью арены', code: 'PVP_SESSION_INVALID' };
    }
    const s = ensureSecurityProfile(user);
    s.pvpSessions[pvpSessionId] = atomic.session;
    return { ok: true, session: atomic.session };
  }

  pruneExpiredSessions(user);
  const s = ensureSecurityProfile(user);
  let session = s.pvpSessions[pvpSessionId];
  if (!session) {
    session = await kvGet(pvpKvKey(user.id, pvpSessionId));
  }

  if (!session) return { ok: false, error: 'PvP-сессия не найдена — обновите превью арены', code: 'PVP_SESSION_INVALID' };
  if (session.consumed) return { ok: false, error: 'Этот PvP-бой уже проведён', code: 'PVP_ALREADY_PLAYED' };
  if (Date.now() > session.expiresAt) {
    delete s.pvpSessions[pvpSessionId];
    await kvDel(pvpKvKey(user.id, pvpSessionId));
    return { ok: false, error: 'PvP-сессия истекла', code: 'PVP_SESSION_EXPIRED' };
  }
  session.consumed = true;
  session.consumedAt = Date.now();
  s.pvpSessions[pvpSessionId] = session;
  await kvSet(pvpKvKey(user.id, pvpSessionId), session, CONSUMED_TTL_MS);
  return { ok: true, session };
}

module.exports = {
  SESSION_TTL_MS,
  createPveBattleSession,
  getPveBattleSession,
  consumePveBattleSession,
  createPvpSession,
  consumePvpSession,
  makeBattleId,
  makePvpSessionId,
};
