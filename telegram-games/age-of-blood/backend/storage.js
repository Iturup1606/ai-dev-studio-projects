// ============================================================
//  Хранилище прогресса: Vercel KV / Upstash Redis или локальный файл
//  Production (Vercel): только KV — game-data.json не используется.
//  Локально: fallback на backend/game-data.json
// ============================================================
const fs = require('fs');
const path = require('path');

const IS_VERCEL = !!process.env.VERCEL;
const GAME_DATA_KEY = 'age-of-blood:game-data';
const HEALTH_PING_KEY = 'age-of-blood:health-ping';
const LOCAL_DATA_FILE = path.join(__dirname, 'game-data.json');

function getKvCredentials() {
  const url =
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL;
  const token =
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) return { url, token };
  return null;
}

const kvCreds = getKvCredentials();
const useKv = !!kvCreds;

if (IS_VERCEL && !useKv) {
  console.error(
    '❌  Vercel: не заданы KV_REST_API_URL и KV_REST_API_TOKEN (или UPSTASH_REDIS_REST_*). ' +
    'Прогресс игроков НЕ сохранится после cold start. Создайте KV Store в Vercel Dashboard и привяжите к проекту.',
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
  return {
    mode,
    persistent: mode === 'kv' || mode === 'file',
    vercel: IS_VERCEL,
    kvConfigured: useKv,
    gameDataKey: GAME_DATA_KEY,
    localFile: IS_VERCEL ? null : LOCAL_DATA_FILE,
    requiresKvOnVercel: IS_VERCEL,
  };
}

/**
 * Проверка доступности хранилища (для /api/health).
 */
async function pingStorage() {
  const mode = getStorageMode();

  if (useKv) {
    const redis = getRedis();
    const ts = Date.now();
    await redis.set(HEALTH_PING_KEY, String(ts), { ex: 120 });
    const got = await redis.get(HEALTH_PING_KEY);
    return {
      ok: String(got) === String(ts),
      mode: 'kv',
      latencyMs: Date.now() - ts,
    };
  }

  if (IS_VERCEL) {
    return {
      ok: false,
      mode: 'memory-only',
      error: 'KV не настроен — на Vercel прогресс не сохраняется между инвокациями',
    };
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

/**
 * Загружает полный снимок состояния { users, guilds, gameSecurity }.
 * @returns {Promise<{ users?: object, guilds?: object, gameSecurity?: object } | null>}
 */
async function loadGameData() {
  if (useKv) {
    try {
      const redis = getRedis();
      const data = await redis.get(GAME_DATA_KEY);
      if (!data) {
        console.log('💾  KV: данных нет — начинаем с чистого состояния');
        return null;
      }
      if (typeof data === 'string') {
        return JSON.parse(data);
      }
      return data;
    } catch (e) {
      console.error('⚠️  Не удалось загрузить из KV:', e.message);
      throw e;
    }
  }

  if (IS_VERCEL) {
    console.warn('⚠️  Vercel без KV: loadGameData — только пустое состояние');
    return null;
  }

  try {
    if (!fs.existsSync(LOCAL_DATA_FILE)) {
      console.log('💾  game-data.json не найден — начинаем с чистого состояния');
      return null;
    }
    const raw = fs.readFileSync(LOCAL_DATA_FILE, 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    console.error('⚠️  Не удалось загрузить game-data.json:', e.message);
    throw e;
  }
}

/**
 * Сохраняет полный снимок состояния.
 * @param {{ users: object, guilds: object, gameSecurity?: object }} payload
 */
async function saveGameData(payload) {
  const body = {
    ...payload,
    savedAt: Date.now(),
    storageVersion: 1,
  };

  if (useKv) {
    try {
      const redis = getRedis();
      await redis.set(GAME_DATA_KEY, body);
      return { ok: true, mode: 'kv' };
    } catch (e) {
      console.error('⚠️  Не удалось сохранить в KV:', e.message);
      throw e;
    }
  }

  if (IS_VERCEL) {
    const err = new Error('KV_REQUIRED: нельзя сохранять прогресс на Vercel без KV');
    console.error('⚠️ ', err.message);
    throw err;
  }

  try {
    fs.writeFileSync(LOCAL_DATA_FILE, JSON.stringify(body), 'utf8');
    return { ok: true, mode: 'file', path: LOCAL_DATA_FILE };
  } catch (e) {
    console.error('⚠️  Не удалось сохранить game-data.json:', e.message);
    throw e;
  }
}

module.exports = {
  loadGameData,
  saveGameData,
  pingStorage,
  getStorageInfo,
  getStorageMode,
  useKv,
  IS_VERCEL,
  GAME_DATA_KEY,
  LOCAL_DATA_FILE,
};
