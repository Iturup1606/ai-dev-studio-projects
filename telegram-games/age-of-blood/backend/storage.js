// ============================================================
//  Хранилище: per-player KV keys (production) или game-data.json (local)
// ============================================================
const fs = require('fs');
const path = require('path');

const IS_VERCEL = !!process.env.VERCEL;
const GAME_DATA_KEY = 'age-of-blood:game-data';
const USER_KEY_PREFIX = 'aob:user:';
const GUILDS_KEY = 'aob:guilds';
const SECURITY_KEY = 'aob:security';
const HEALTH_PING_KEY = 'age-of-blood:health-ping';
const LOCAL_DATA_FILE = path.join(__dirname, 'game-data.json');

function getKvCredentials() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) return { url, token };
  return null;
}

const kvCreds = getKvCredentials();
const useKv = !!kvCreds;

if (IS_VERCEL && !useKv) {
  console.warn(
    '⚠️  Vercel: не заданы KV_REST_API_URL и KV_REST_API_TOKEN. Прогресс не сохранится после cold start.',
  );
}

let redisClient = null;
function getRedis() {
  if (!useKv) return null;
  if (!redisClient) {
    const { Redis } = require('@upstash/redis');
    redisClient = new Redis(kvCreds);
  }
  return redisClient;
}

function getStorageMode() {
  if (useKv) return 'kv';
  if (IS_VERCEL) return 'memory-only';
  return 'file';
}

function getStorageInfo() {
  const mode = getStorageMode();
  const vercel = !!process.env.VERCEL;
  return {
    mode,
    persistent: mode === 'kv' || mode === 'file',
    vercel,
    kvConfigured: useKv,
    perPlayerKeys: useKv,
    gameDataKey: GAME_DATA_KEY,
    localFile: IS_VERCEL ? null : LOCAL_DATA_FILE,
    requiresKvOnVercel: IS_VERCEL,
  };
}

async function pingStorage() {
  const mode = getStorageMode();
  if (useKv) {
    const redis = getRedis();
    const ts = Date.now();
    await redis.set(HEALTH_PING_KEY, String(ts), { ex: 120 });
    const got = await redis.get(HEALTH_PING_KEY);
    return { ok: String(got) === String(ts), mode: 'kv', latencyMs: Date.now() - ts };
  }
  if (IS_VERCEL) {
    return { ok: false, mode: 'memory-only', error: 'KV не настроен' };
  }
  try {
    const dir = path.dirname(LOCAL_DATA_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const testFile = path.join(dir, '.storage-ping');
    fs.writeFileSync(testFile, String(Date.now()), 'utf8');
    fs.unlinkSync(testFile);
    return { ok: true, mode: 'file', path: LOCAL_DATA_FILE };
  } catch (e) {
    return { ok: false, mode: 'file', error: e.message };
  }
}

function userKey(userId) {
  return `${USER_KEY_PREFIX}${userId}`;
}

/** Legacy monolith load — used for migration and local file mode */
async function loadGameData() {
  if (useKv) {
    try {
      const redis = getRedis();
      const data = await redis.get(GAME_DATA_KEY);
      if (!data) return null;
      return typeof data === 'string' ? JSON.parse(data) : data;
    } catch (e) {
      console.error('⚠️  loadGameData KV:', e.message);
      throw e;
    }
  }
  if (IS_VERCEL) return null;
  try {
    if (!fs.existsSync(LOCAL_DATA_FILE)) return null;
    return JSON.parse(fs.readFileSync(LOCAL_DATA_FILE, 'utf8'));
  } catch (e) {
    console.error('⚠️  loadGameData file:', e.message);
    throw e;
  }
}

/** Per-player load (KV) */
async function loadUser(userId) {
  if (!useKv || !userId) return null;
  try {
    const redis = getRedis();
    const data = await redis.get(userKey(userId));
    if (!data) return null;
    return typeof data === 'string' ? JSON.parse(data) : data;
  } catch (e) {
    console.error(`⚠️  loadUser ${userId}:`, e.message);
    return null;
  }
}

async function saveUser(userId, userData) {
  if (!useKv || !userId) return { ok: false, mode: 'skip' };
  try {
    const redis = getRedis();
    await redis.set(userKey(userId), { ...userData, _savedAt: Date.now() });
    return { ok: true, mode: 'kv-per-user' };
  } catch (e) {
    console.error(`⚠️  saveUser ${userId}:`, e.message);
    throw e;
  }
}

async function loadGuildsBlob() {
  if (!useKv) return null;
  try {
    const redis = getRedis();
    const data = await redis.get(GUILDS_KEY);
    if (!data) return null;
    return typeof data === 'string' ? JSON.parse(data) : data;
  } catch (e) {
    console.error('⚠️  loadGuildsBlob:', e.message);
    return null;
  }
}

async function saveGuildsBlob(guilds) {
  if (!useKv) return { ok: false };
  const redis = getRedis();
  await redis.set(GUILDS_KEY, { ...guilds, _savedAt: Date.now() });
  return { ok: true };
}

async function loadSecurityBlob() {
  if (!useKv) return null;
  try {
    const redis = getRedis();
    const data = await redis.get(SECURITY_KEY);
    if (!data) return null;
    return typeof data === 'string' ? JSON.parse(data) : data;
  } catch (e) {
    console.error('⚠️  loadSecurityBlob:', e.message);
    return null;
  }
}

async function saveSecurityBlob(gameSecurity) {
  if (!useKv) return { ok: false };
  const redis = getRedis();
  await redis.set(SECURITY_KEY, { ...gameSecurity, _savedAt: Date.now() });
  return { ok: true };
}

/**
 * Migrate legacy monolith blob → per-player keys (one-time on KV startup).
 */
async function migrateMonolithToPerPlayer(users) {
  if (!useKv || !users) return false;
  const redis = getRedis();
  const flag = await redis.get('aob:migrated_per_player');
  if (flag) return false;

  const ids = Object.keys(users);
  console.log(`💾  KV migration: writing ${ids.length} users to per-player keys…`);
  await Promise.all(ids.map((id) => saveUser(id, users[id])));
  await redis.set('aob:migrated_per_player', '1');
  return true;
}

/**
 * Save full snapshot — local file OR per-player KV writes.
 */
async function saveGameData(payload) {
  const body = { ...payload, savedAt: Date.now(), storageVersion: 2 };

  if (useKv) {
    try {
      const { users, guilds, gameSecurity } = body;
      const saves = [];
      if (users) {
        for (const [id, u] of Object.entries(users)) {
          saves.push(saveUser(id, u));
        }
      }
      if (guilds) saves.push(saveGuildsBlob(guilds));
      if (gameSecurity) saves.push(saveSecurityBlob(gameSecurity));
      await Promise.all(saves);
      return { ok: true, mode: 'kv-per-player', userCount: Object.keys(users || {}).length };
    } catch (e) {
      console.error('⚠️  saveGameData KV per-player:', e.message);
      throw e;
    }
  }

  if (IS_VERCEL) {
    throw new Error('KV_REQUIRED: нельзя сохранять на Vercel без KV');
  }

  try {
    fs.writeFileSync(LOCAL_DATA_FILE, JSON.stringify(body), 'utf8');
    return { ok: true, mode: 'file', path: LOCAL_DATA_FILE };
  } catch (e) {
    console.error('⚠️  saveGameData file:', e.message);
    throw e;
  }
}

/**
 * Load all users for cold start — KV: try monolith first (migrate), else empty.
 */
async function loadAllUsersForStartup() {
  const monolith = await loadGameData();
  if (monolith?.users) {
    if (useKv) await migrateMonolithToPerPlayer(monolith.users);
    return {
      users: monolith.users,
      guilds: monolith.guilds || {},
      gameSecurity: monolith.gameSecurity || null,
    };
  }

  if (useKv) {
    const [guilds, gameSecurity] = await Promise.all([loadGuildsBlob(), loadSecurityBlob()]);
    return { users: {}, guilds: guilds || {}, gameSecurity: gameSecurity || null };
  }

  return null;
}

module.exports = {
  loadGameData,
  saveGameData,
  loadUser,
  saveUser,
  loadAllUsersForStartup,
  migrateMonolithToPerPlayer,
  pingStorage,
  getStorageInfo,
  getStorageMode,
  useKv,
  IS_VERCEL,
  GAME_DATA_KEY,
  LOCAL_DATA_FILE,
};
