// ============================================================
//  Хранилище: per-player KV keys (production) или game-data.json (local)
// ============================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const IS_VERCEL = !!process.env.VERCEL;
const GAME_DATA_KEY = 'age-of-blood:game-data';
const USER_KEY_PREFIX = 'aob:user:';
const USER_INDEX_KEY = 'aob:user:index';
const USER_LOCK_PREFIX = 'aob:lock:user:';
const USERNAME_INDEX_PREFIX = 'aob:username:';
const EMAIL_INDEX_PREFIX = 'aob:email:';
const TG_START_PHOTO_FILE_ID_KEY = 'aob:tg:start-photo-file-id';
const GUILDS_KEY = 'aob:guilds';
const GUILDS_VER_KEY = 'aob:guilds:ver';
const GUILD_CHEST_SPAWN_PREFIX = 'aob:guild:chestspawn:';
const SECURITY_KEY = 'aob:security';
const MARKET_KEY = 'aob:market';
const MARKET_VER_KEY = 'aob:market:ver';
const SHOP_ORDER_KEY_PREFIX = 'aob:shop:order:';
const HEALTH_PING_KEY = 'age-of-blood:health-ping';
// AOB_LOCAL_DATA_FILE — override пути локального сейва (тесты/временные инстансы),
// чтобы не трогать боевой game-data.json.
const LOCAL_DATA_FILE = process.env.AOB_LOCAL_DATA_FILE || path.join(__dirname, 'game-data.json');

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
    // enableAutoPipelining defaults to true and silently wraps every command (not
    // just explicit .pipeline() calls) in Pipeline.exec(), which does res.map() on
    // the raw HTTP response with no shape check — a non-array response throws
    // "res.map is not a function" instead of a readable error. Disabled here.
    redisClient = new Redis({ ...kvCreds, enableAutoPipelining: false });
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

function userVersionKey(userId) {
  return `${USER_KEY_PREFIX}${userId}:ver`;
}

function userLockKey(userId) {
  return `${USER_LOCK_PREFIX}${userId}`;
}

async function acquireUserLock(userId, token, { ttlMs = 30000, waitMs = 5000 } = {}) {
  if (!useKv || !userId || !token) return { ok: true, mode: 'local' };
  const redis = getRedis();
  const deadline = Date.now() + waitMs;
  do {
    const result = await redis.set(userLockKey(userId), token, { nx: true, px: ttlMs });
    if (result === 'OK') return { ok: true, mode: 'kv-lock' };
    if (Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, 60 + Math.floor(Math.random() * 40)));
  } while (Date.now() < deadline);
  return { ok: false, mode: 'kv-lock', code: 'USER_BUSY' };
}

async function releaseUserLock(userId, token) {
  if (!useKv || !userId || !token) return true;
  const redis = getRedis();
  const released = await redis.eval(
    `if redis.call('GET', KEYS[1]) == ARGV[1] then
       return redis.call('DEL', KEYS[1])
     end
     return 0`,
    [userLockKey(userId)],
    [token],
  );
  return Number(released) === 1;
}

class StorageConflictError extends Error {
  constructor(userId, expected, actual) {
    super(`Storage conflict for ${userId}: expected v${expected}, got v${actual}`);
    this.code = 'STORAGE_CONFLICT';
    this.userId = userId;
    this.expectedVersion = expected;
    this.actualVersion = actual;
  }
}

function parseStorageVersion(value) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

async function readUserVersion(userId) {
  if (!useKv || !userId) return 0;
  try {
    const redis = getRedis();
    const ver = await redis.get(userVersionKey(userId));
    return parseStorageVersion(ver);
  } catch {
    return 0;
  }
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
    const raw = fs.readFileSync(LOCAL_DATA_FILE, 'utf8');
    try {
      return JSON.parse(raw);
    } catch (parseErr) {
      /**
       * Спасательный разбор: если после валидного документа лежит мусор
       * (хвост более длинной прошлой записи — см. saveGameData), читаем ПЕРВЫЙ
       * документ и продолжаем работать. Без этого один такой файл полностью
       * блокирует сервер: прогресс не читается и не сохраняется, а починить
       * его можно только руками.
       *
       * Спасённые данные тут же перезаписываются атомарно — файл чинится сам.
       */
      const salvaged = parseFirstJsonDocument(raw);
      if (!salvaged) throw parseErr;
      console.error('⚠️  loadGameData: файл содержал хвост после JSON — прочитан первый документ и файл починен');
      try {
        const tmpFile = `${LOCAL_DATA_FILE}.tmp`;
        fs.writeFileSync(tmpFile, JSON.stringify(salvaged), 'utf8');
        fs.renameSync(tmpFile, LOCAL_DATA_FILE);
      } catch { /* починка — best-effort, данные уже спасены в памяти */ }
      return salvaged;
    }
  } catch (e) {
    console.error('⚠️  loadGameData file:', e.message);
    throw e;
  }
}

/**
 * Первый цельный JSON-объект из строки — для спасения файла, к которому
 * прилип хвост от прошлой записи.
 *
 * Идём по закрывающим скобкам с конца документа и пробуем разобрать префикс:
 * первый успешный разбор и есть полное сохранение. Дороже, чем JSON.parse, но
 * вызывается только на уже сломанном файле — то есть раз в жизни.
 */
function parseFirstJsonDocument(raw) {
  if (typeof raw !== 'string' || !raw.startsWith('{')) return null;
  for (let i = raw.length - 1; i > 1; i -= 1) {
    if (raw[i] !== '}') continue;
    try {
      const obj = JSON.parse(raw.slice(0, i + 1));
      // Сохранение обязано содержать игроков — иначе это не тот документ.
      if (obj && typeof obj === 'object' && obj.users) return obj;
    } catch { /* не тот срез — идём левее */ }
  }
  return null;
}

/** Per-player load (KV) */
async function loadUser(userId) {
  if (!useKv || !userId) return null;
  try {
    const redis = getRedis();
    // Профиль и его версия — одним MGET: два последовательных GET — это два
    // round-trip на каждый findUser, а он зовётся на большинстве запросов.
    const [data, ver] = await redis.mget(userKey(userId), userVersionKey(userId));
    if (!data) return null;
    const user = typeof data === 'string' ? JSON.parse(data) : data;
    user._storageVersion = parseStorageVersion(ver ?? user._storageVersion);
    return user;
  } catch (e) {
    console.error(`⚠️  loadUser ${userId}:`, e.message);
    throw e;
  }
}

// Небольшой in-process кэш собранной карты игроков — чтобы всплеск запросов
// лидерборда не дёргал smembers+mget на каждый запрос. Маркер валидности —
// allUsersCacheAt: кэшированное «пусто» тоже валидно (null = нет KV-игроков).
const ALL_USERS_CACHE_TTL_MS = 25000;
let allUsersCache = null;
let allUsersCacheAt = 0;
// Полнота последней выборки — для честного признака «данные неполные» в админке.
let allUsersMeta = null;
// Сверка индекса игроков со SCAN-ом. С 1.6.x SADD в индекс идёт ВНУТРИ Lua-скрипта
// CAS-записи (см. saveUserCas), поэтому индекс больше не разъезжается для новых
// сохранений и частая сверка стала мусорной: при 10k игроков это 40 round-trip
// SCAN-а каждые 5 минут В КАЖДОМ serverless-инстансе. Раз в час, и под KV-замком —
// чтобы проход делал один инстанс, а не все разом.
const INDEX_VERIFY_INTERVAL_MS = 60 * 60 * 1000;
// ВНЕ пространства aob:user:* — иначе SCAN по профилям (rebuildUserIndex) принял
// бы сам ключ замка за игрока и записал в индекс фантомный id.
const INDEX_VERIFY_LOCK_KEY = 'aob:lock:user-index-verify';
let lastIndexVerifyAt = 0;

// Профиль активного игрока — десятки килобайт (сейчас в среднем ~85 КБ), а у
// Upstash жёсткий лимит 10 МБ на запрос/ответ. Один mget по всем профилям пробил
// его на ~117 игроках: с 2026-07-27 loadAllUsers падал с «ERR max request size
// exceeded» на КАЖДОМ холодном вызове, и все потребители (арена, друзья,
// рейтинги, админка, рассылка) молча откатывались на in-memory карту инстанса.
// Читаем чанками: размер батча настраивается, дефолт держит батч в пределах
// нескольких МБ даже когда профили распухнут.
// 20, а не 40: на проде батч из 40 профилей ТОПОВЫХ игроков (~300 КБ каждый)
// сам пробивал лимит 10 МБ. Плюс дробление чанка при отказе (см. mgetUsersChunked)
// — размер подстраивается под фактические профили, а не под средний.
const ALL_USERS_CHUNK_SIZE = Math.max(
  1,
  Math.min(200, Number(process.env.AOB_USERS_MGET_CHUNK) || 20),
);
// Параллелизм чанков: 3 запроса в полёте — компромисс между задержкой и тем,
// чтобы не выгребать rate-limit Upstash одним всплеском.
const ALL_USERS_CHUNK_CONCURRENCY = 3;
// Слияние с legacy-монолитом (`age-of-blood:game-data`) в loadAllUsers — это
// ещё одно чтение блоба ЦЕЛИКОМ, которое при текущей базе тоже не влезает в
// лимит и всегда падало в глушилку. Per-player ключи авторитетны с 1.6.x, так
// что в горячем пути монолит больше не читаем. Включить для разовой миграции:
// AOB_MERGE_MONOLITH_USERS=1.
const MERGE_MONOLITH_IN_LOAD_ALL = process.env.AOB_MERGE_MONOLITH_USERS === '1';

function invalidateAllUsersCache() {
  allUsersCache = null;
  allUsersCacheAt = 0;
}

// Потолок прохода SCAN при перестройке индекса: 100 страниц × 500 ключей —
// до ~25k профилей (user-key + :ver на каждого) за одно самозалечение.
const USER_INDEX_REBUILD_MAX_PAGES = 100;

/**
 * Самозалечение индекса игроков: bounded SCAN по aob:user:* (без :ver и самого
 * индекса) + SADD найденных id обратно. Нужен, когда профили в KV есть, а индекс
 * пуст/утрачен (см. loadAllUsers). Возвращает найденные id (при сбое — что успели).
 */
async function rebuildUserIndex(redis) {
  const ids = [];
  try {
    let cursor = 0;
    let pages = 0;
    let truncated = false;
    do {
      const [next, keys] = await redis.scan(cursor, { match: `${USER_KEY_PREFIX}*`, count: 500 });
      cursor = Number(next) || 0;
      pages += 1;
      for (const k of keys || []) {
        const key = String(k);
        if (key === USER_INDEX_KEY || !key.startsWith(USER_KEY_PREFIX)) continue;
        const id = key.slice(USER_KEY_PREFIX.length);
        if (!id || id.endsWith(':ver')) continue;
        // Служебные ключи в этом пространстве (`aob:user:index`, любые `...:sub`)
        // не должны попадать в индекс как «игроки»: id игрока двоеточий не содержит.
        if (id.includes(':')) continue;
        ids.push(id);
      }
      if (cursor !== 0 && pages >= USER_INDEX_REBUILD_MAX_PAGES) truncated = true;
    } while (cursor !== 0 && pages < USER_INDEX_REBUILD_MAX_PAGES);
    if (ids.length > 0) {
      await redis.sadd(USER_INDEX_KEY, ...ids);
      console.log(`💾  user index rebuild: восстановлено ${ids.length} id SCAN-ом по ${USER_KEY_PREFIX}*`);
    }
    // Потолок страниц достигнут — индекс восстановлен НЕПОЛНЫМ. Раньше это
    // обрезалось молча, и админка/рассылка снова показывали «часть игроков»
    // без единого сигнала. Кричим в лог отдельным тегом.
    if (truncated) {
      console.error('[user-index][scan-truncated]', JSON.stringify({
        pages,
        maxPages: USER_INDEX_REBUILD_MAX_PAGES,
        foundIds: ids.length,
        hint: 'индекс игроков восстановлен НЕПОЛНЫМ — поднимите USER_INDEX_REBUILD_MAX_PAGES или чините индекс адресно',
      }));
    }
  } catch (e) {
    console.error('⚠️  rebuildUserIndex:', e.message);
  }
  return ids;
}

/**
 * Замок на сверку индекса: SCAN по всем профилям должен делать ОДИН инстанс за
 * интервал, иначе каждый холодный старт запускает свой полный проход.
 * Без KV (локально) замок не нужен — процесс один.
 */
async function acquireIndexVerifyLock(redis) {
  if (!redis) return true;
  try {
    const ttlSec = Math.ceil(INDEX_VERIFY_INTERVAL_MS / 1000);
    const res = await redis.set(INDEX_VERIFY_LOCK_KEY, String(Date.now()), { nx: true, ex: ttlSec });
    return res === 'OK' || res === true;
  } catch {
    return false; // KV недоступен — сверку просто пропускаем
  }
}

/**
 * mget чанками: один запрос по всем профилям не влезает в лимит Upstash (10 МБ).
 * Возвращает массив сырых значений в порядке переданных id. Ошибка ОДНОГО чанка
 * не должна терять остальных игроков — она логируется, значения чанка = null,
 * и вызывающий видит, что выборка неполная.
 */
async function mgetUsersChunked(redis, ids) {
  const out = new Array(ids.length).fill(null);
  const chunks = [];
  for (let i = 0; i < ids.length; i += ALL_USERS_CHUNK_SIZE) {
    chunks.push({ start: i, ids: ids.slice(i, i + ALL_USERS_CHUNK_SIZE) });
  }
  let failedChunks = 0;
  let requests = 0;

  // Профили сильно неравномерны: у топовых игроков ~300 КБ против ~85 КБ в
  // среднем, поэтому фиксированный размер чанка нельзя подобрать заранее — батч
  // из 40 «жирных» профилей (а гидрация топа собирает именно их) снова пробивает
  // лимит 10 МБ. Дробим чанк пополам на КАЖДОМ отказе, до одного ключа: размер
  // подстраивается сам и не зависит от того, кто попал в выборку.
  const readChunk = async (start, chunkIds) => {
    requests += 1;
    try {
      const raw = await redis.mget(...chunkIds.map((id) => userKey(id)));
      (raw || []).forEach((value, j) => { out[start + j] = value ?? null; });
    } catch (e) {
      if (chunkIds.length > 1) {
        const mid = Math.ceil(chunkIds.length / 2);
        await readChunk(start, chunkIds.slice(0, mid));
        await readChunk(start + mid, chunkIds.slice(mid));
        return;
      }
      // Один профиль не влезает в лимит — это уже про размер профиля, не про батч.
      failedChunks += 1;
      console.error('[load-all-users][oversized-profile]', JSON.stringify({
        userId: chunkIds[0], error: e.message,
      }));
    }
  };

  for (let i = 0; i < chunks.length; i += ALL_USERS_CHUNK_CONCURRENCY) {
    const batch = chunks.slice(i, i + ALL_USERS_CHUNK_CONCURRENCY);
    await Promise.all(batch.map(({ start, ids: chunkIds }) => readChunk(start, chunkIds)));
  }
  return { values: out, failedChunks, chunkCount: chunks.length, requests };
}

/**
 * Загрузить всех игроков (KV): smembers индекса → mget по userKey.
 * Локально/без KV возвращает null (вызывающий использует in-memory users).
 *
 * Если индекс пуст, сначала самозалечение: профили могли быть записаны мимо
 * индекса (раньше sadd шёл отдельным best-effort запросом после CAS-записи и его
 * ошибки глотались; флаг миграции монолита ставился даже при провале индексной
 * записи; wipe-all удаляет индекс). Пустой индекс при живых профилях — это
 * «рассылка нашла 7 получателей»: {} truthy, фолбэк на in-memory не срабатывал.
 * Когда и SCAN никого не нашёл — возвращаем null (а не {}), чтобы вызывающий
 * честно упал обратно на in-memory карту.
 */
/**
 * @param {{ fresh?: boolean }} [opts] fresh:true — мимо кэша, всегда свежий
 *   снимок из KV. Нужен МАССОВЫМ операциям админки (сезонный вайп, старт беты):
 *   они пишут профили обратно с CAS по `_storageVersion` из снимка, а
 *   кэшированный снимок может отставать на ALL_USERS_CACHE_TTL_MS. Тогда у всех,
 *   кто успел сохраниться за это время, версия не сходится, CAS отклоняет
 *   запись — и операция «проходит», не изменив ровно тех, кто в этот момент
 *   играл. Владелец, жмущий вайп из своей же сессии, попадал в это всегда.
 */
async function loadAllUsers(opts = {}) {
  if (!useKv) return null;
  const now = Date.now();
  if (!opts.fresh && allUsersCacheAt !== 0 && now - allUsersCacheAt < ALL_USERS_CACHE_TTL_MS) {
    return allUsersCache;
  }
  const redis = getRedis();
  let ids = await redis.smembers(USER_INDEX_KEY);
  if (!ids || ids.length === 0) {
    ids = await rebuildUserIndex(redis);
  } else if (now - lastIndexVerifyAt > INDEX_VERIFY_INTERVAL_MS) {
    // Индекс может быть НЕПОЛНЫМ, а не пустым: часть профилей писалась мимо него
    // (до 1.6.x sadd был best-effort и его ошибки глотались). Тогда админка и
    // рассылка видели «6 игроков из 100+». Сверяем редко и под замком: проход
    // делает один инстанс, rebuildUserIndex сам дозаписывает найденное в индекс.
    lastIndexVerifyAt = now;
    try {
      if (await acquireIndexVerifyLock(redis)) {
        const scanned = await rebuildUserIndex(redis);
        if (scanned && scanned.length > ids.length) {
          ids = [...new Set([...ids, ...scanned])];
        }
      }
    } catch { /* SCAN недоступен — работаем по индексу */ }
  }
  ids = ids || [];
  const { values, failedChunks, chunkCount } = ids.length
    ? await mgetUsersChunked(redis, ids)
    : { values: [], failedChunks: 0, chunkCount: 0 };
  const map = {};
  ids.forEach((id, i) => {
    const data = values[i];
    if (data == null) return;
    map[id] = typeof data === 'string' ? JSON.parse(data) : data;
  });
  // Монолит (legacy-реестр времён до per-player) читаем ТОЛЬКО по флагу: это
  // чтение блоба целиком, оно не влезает в лимит Upstash при живой базе. Нужен
  // для разовой миграции игроков, которые не сохранялись с эпохи per-player.
  if (MERGE_MONOLITH_IN_LOAD_ALL) {
    try {
      const mono = await loadGameData();
      const monoUsers = mono?.users || {};
      const missing = [];
      for (const [id, u] of Object.entries(monoUsers)) {
        if (!id || !u?.id) continue;
        if (!map[id]) { map[id] = u; missing.push(id); }
      }
      if (missing.length) {
        try { await redis.sadd(USER_INDEX_KEY, ...missing); } catch { /* best-effort */ }
        console.log(`💾  loadAllUsers: +${missing.length} id из монолита (индекс дозаполнен)`);
      }
    } catch { /* монолит недоступен/отсутствует — работаем по индексу */ }
  }
  const loaded = Object.keys(map).length;
  allUsersMeta = {
    at: now,
    indexed: ids.length,
    loaded,
    chunkCount,
    failedChunks,
    // Выборка полная, только если ни один чанк не отвалился и все id прочитались.
    complete: failedChunks === 0 && loaded === ids.length,
  };
  if (failedChunks > 0) {
    console.error('[load-all-users][partial]', JSON.stringify(allUsersMeta));
  }
  if (!loaded) {
    allUsersCache = null;
    allUsersCacheAt = now;
    return null;
  }
  allUsersCache = map;
  allUsersCacheAt = now;
  return map;
}

/**
 * Метаданные последней выборки loadAllUsers: сколько id в индексе, сколько
 * профилей реально прочиталось, был ли сбой чанка. Нужны админке, чтобы честно
 * показать «данные неполные» вместо молча укороченного списка.
 */
function getAllUsersMeta() {
  return allUsersMeta ? { ...allUsersMeta } : null;
}

// Поля самого механизма записи (версия CAS, таймстемпы, хеш прошлой записи) —
// не состояние игрока. Их нельзя включать в хеш «изменился ли профиль»: они
// стемпятся заново на КАЖДОЙ записи, и хеш никогда не совпал бы с прошлым,
// даже если игрок не сделал ни одного реального действия за это время.
const PROFILE_HASH_EXCLUDED_KEYS = ['_storageVersion', '_savedAt', 'updatedAt', '_profileHash'];

/**
 * Хеш ПОЛНОГО сериализованного профиля (то же самое содержимое, что уходит в
 * KV, за вычетом полей самого механизма записи выше) — не выборка отдельных
 * полей, чтобы исключить риск «поле изменилось, а в хеш не попало». sha256,
 * а не дешёвый rolling-hash (как у _cardHash в player-cards.js): здесь на
 * кону реальный прогресс игрока, а не витринная карточка — коллизия здесь
 * означала бы молча потерянную запись.
 */
function computeProfileHash(userData) {
  const clone = { ...userData };
  for (const key of PROFILE_HASH_EXCLUDED_KEYS) delete clone[key];
  return crypto.createHash('sha256').update(JSON.stringify(clone)).digest('hex');
}

async function saveUserCas(userId, userData) {
  if (!useKv || !userId) return { ok: false, mode: 'skip' };

  // Ранний выход «ничего не изменилось» — ТОЛЬКО при точном совпадении с
  // хешем последней успешной записи. Нет хеша, ошибка при его вычислении —
  // падаем через try/catch и пишем как обычно: любое сомнение разрешается
  // в пользу записи, не в пользу экономии.
  if (userData._profileHash) {
    try {
      if (computeProfileHash(userData) === userData._profileHash) {
        return { ok: true, mode: 'skip-unchanged', version: userData._storageVersion ?? 0 };
      }
    } catch (e) {
      console.error(`⚠️  saveUserCas hash-check ${userId}:`, e.message);
    }
  }

  const redis = getRedis();
  const expected = userData._storageVersion ?? 0;
  const nextVersion = expected + 1;
  const savedAt = Date.now();
  // Хеш нового содержимого — от того же userData, что реально уходит в
  // payload ниже (до простановки version/timestamp/hash-полей), чтобы
  // следующий вызов сравнивал с этим же содержимым один в один. Не смогли
  // посчитать — просто не обновляем кэш хеша, сама запись это не блокирует.
  let nextHash = null;
  try {
    nextHash = computeProfileHash(userData);
  } catch (e) {
    console.error(`⚠️  saveUserCas hash-compute ${userId}:`, e.message);
  }
  const payload = {
    ...userData,
    _storageVersion: nextVersion,
    _savedAt: savedAt,
    updatedAt: savedAt,
    _profileHash: nextHash || undefined,
  };
  const payloadStr = JSON.stringify(payload);

  // SADD в индекс всех игроков — ВНУТРИ того же Lua-скрипта: раньше индекс
  // писался отдельным best-effort запросом после CAS, его ошибки глотались, и
  // профиль оказывался сохранён, но невидим для loadAllUsers (рассылка, конкурс
  // «Кровавый Призыв», админ-статистика) до следующего удачного сохранения.
  const saved = await redis.eval(
    `local verKey = KEYS[2]
local dataKey = KEYS[1]
local indexKey = KEYS[3]
local expected = tonumber(ARGV[1])
local payload = ARGV[2]
local current = tonumber(redis.call('GET', verKey) or '0')
if current ~= expected then return 0 end
redis.call('SET', dataKey, payload)
redis.call('SET', verKey, tostring(expected + 1))
redis.call('SADD', indexKey, ARGV[3])
return 1`,
    [userKey(userId), userVersionKey(userId), USER_INDEX_KEY],
    [String(expected), payloadStr, String(userId)],
  );

  if (Number(saved) === 1) {
    userData._storageVersion = nextVersion;
    userData._savedAt = payload._savedAt;
    userData.updatedAt = savedAt;
    if (nextHash) userData._profileHash = nextHash;
    return { ok: true, mode: 'kv-per-player', version: nextVersion };
  }

  // Never retry by merely adopting the newer version: that would overwrite
  // concurrent progress with this stale snapshot. The caller must reload/replay.
  throw new StorageConflictError(userId, expected, await readUserVersion(userId));
}

async function saveUser(userId, userData) {
  if (!useKv || !userId) return { ok: false, mode: 'skip' };
  try {
    if (userData._storageVersion == null) {
      userData._storageVersion = await readUserVersion(userId);
    }
    return await saveUserCas(userId, userData);
  } catch (e) {
    console.error(`⚠️  saveUser ${userId}:`, e.message);
    throw e;
  }
}

// ── Guild blob: CAS-запись с merge при конфликте ──
// Раньше blob писался целиком (last-write-wins): параллельные запросы разных
// инстансов затирали чужие гильдии (напр. созданный альянс пропадал при любом
// чужом сохранении). Теперь запись — Lua CAS по версии (как saveUserCas), а при
// конфликте blob перечитывается и мержится ПО-ГИЛЬДИИ: локально изменённые
// гильдии важнее (этот инстанс применял мутации), не тронутые локально — берём
// свежие из KV, созданные другими инстансами — не теряем, локально удалённые —
// удаляем, если remote их не менял.
// Остаточный риск (осознанно, без переархитектуры хранилища): параллельные
// мутации ОДНОЙ гильдии разными инстансами — last-write-wins на уровне целой
// гильдии; in-memory карта гильдий инстанса не узнаёт о чужих изменениях до
// cold start. Полный фикс — per-guild ключи, это отдельная задача.
const GUILD_CAS_LUA = `local dataKey = KEYS[1]
local verKey = KEYS[2]
local expected = tonumber(ARGV[1])
local payload = ARGV[2]
local current = tonumber(redis.call('GET', verKey) or '0')
if current ~= expected then return 0 end
redis.call('SET', dataKey, payload)
redis.call('SET', verKey, tostring(expected + 1))
return 1`;

// 1.8.1: deep-merge activeWar при конфликте ОДНОЙ гильдии на двух инстансах.
// Война — shared-объект в blob обеих воюющих гильдий: по-гильдейный
// last-write-wins затирал свежий урон старой in-memory копией другого
// serverless-инстанса. Ленивый require — storage.js загружается раньше
// alliance-war.js (а alliance.js сам тянет storage), прямой require наверху
// дал бы циклическую зависимость с неполными exports.
function mergeGuildWarStates(localGuild, remoteGuild) {
  try {
    if (!localGuild?.activeWar || !remoteGuild?.activeWar) return localGuild;
    const { mergeWarState } = require('./alliance-war');
    return { ...localGuild, activeWar: mergeWarState(localGuild.activeWar, remoteGuild.activeWar) };
  } catch (e) {
    console.error('⚠️  mergeGuildWarStates:', e.message);
    return localGuild; // деградация до прежнего last-write-wins
  }
}

// ── Трёхсторонний merge полей гильдии (1.9.3) ──
// До этого при CAS-конфликте ОДНОЙ гильдии на двух инстансах побеждала
// локальная копия ЦЕЛИКОМ (глубоко мержилась только война): чужой донат
// славы/казны, join/kick, апгрейд здания затирались stale-памятью соседнего
// инстанса (баг тестера: «закинул 600 славы — пропали»). Теперь поля мержатся
// по трём версиям (local / remote / synced-снимок на старт записи).
//
// Правила по полям:
//   members         — set-merge: добавления (join) обеих сторон сохраняем,
//                     удаления (кик/выход) обеих сторон уважаем. Union без
//                     удалений воскрешал бы кикнутых — недопустимо.
//   kicked          — map-merge: tombstone живёт, пока одна из сторон его
//                     не сняла осознанно (rejoin чистит запись).
//   gloryXp         — дельта-счётчик: remote + (local − synced), clamp ≥0.
//                     Не чисто монотонен (level-up тратит XP), но дельта
//                     корректна и для траты: обе стороны видят оба эффекта.
//   level           — max (уровни внутри сезона только растут).
//   treasury.*      — дельта-счётчик по ресурсу: донат и трата (война,
//                     апгрейды) не монотонны, дельта покрывает оба знака.
//   memberStats.*   — per-uid map-merge; gloryDonated/gloryEarned — дельта,
//                     joinedAt — min.
//   memberRoles     — per-uid map-merge, скаляр (последний изменивший).
//   buildings/tech  — per-key max (уровни только растут внутри сезона).
//   applications    — set-merge по userId (accept/decline — удаления).
//   chests          — merge по id, claimedBy — union (клейм не откатывается).
//   helpRequests    — merge по id, clicks — max.
//   chat/warHistory — merge по id (append-only), капы как у продюсеров.
//   activity        — внутри одной weekKey stars — дельта; сменилась неделя —
//                     свежая сторона целиком.
//   boss            — hp/defeatedCount — дельта, level — max, остальное скаляр.
//   activeWar       — mergeWarState (существующий глубокий merge войны).
//   прочие скаляры  — изменившаяся сторона важнее; обе изменили — локальная.
//   сезон           — allianceSeasonId разошлись → прогресс берём у remote
//                     (свежая KV-версия), чтобы старый сезон не воскрес.

function twSame(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function mergeScalarThreeWay(l, r, s) {
  if (twSame(l, s)) return r;
  if (twSame(r, s)) return l;
  return l; // обе стороны меняли — локальная (прежнее поведение)
}

function deltaCounter(l, r, s) {
  const d = (Number(l) || 0) - (Number(s) || 0);
  return Math.max(0, (Number(r) || 0) + d);
}

// Set-merge массива примитивов: удаления обеих сторон уважаем, добавления
// обеих сторон сохраняем. Порядок — remote, локальные добавления в конец.
function mergeSetThreeWay(lArr, rArr, sArr) {
  const l = new Set(lArr || []);
  const s = new Set(sArr || []);
  const out = [];
  const seen = new Set();
  for (const v of rArr || []) {
    if (s.has(v) && !l.has(v)) continue; // удалён локально (кик/выход)
    if (!seen.has(v)) { out.push(v); seen.add(v); }
  }
  for (const v of lArr || []) {
    if (!seen.has(v) && !s.has(v)) { out.push(v); seen.add(v); } // добавлен локально
  }
  return out;
}

// Map-merge по ключам: ключ, удалённый любой стороной, выпадает; живые ключи
// мержатся valueMerge(local, remote, synced, key).
function mergeMapThreeWay(lObj, rObj, sObj, valueMerge) {
  const l = lObj || {};
  const r = rObj || {};
  const s = sObj || {};
  const out = {};
  const keys = new Set([...Object.keys(s), ...Object.keys(l), ...Object.keys(r)]);
  for (const k of keys) {
    const inL = Object.prototype.hasOwnProperty.call(l, k);
    const inR = Object.prototype.hasOwnProperty.call(r, k);
    const inS = Object.prototype.hasOwnProperty.call(s, k);
    if (inL && inR) out[k] = valueMerge(l[k], r[k], s[k], k);
    else if (inL && !inS) out[k] = l[k]; // добавлен локально
    else if (inR && !inS) out[k] = r[k]; // добавлен remote
    // inS && (!inL || !inR) — удалён одной из сторон: уважаем удаление
  }
  return out;
}

// Merge списков с id: удалённые любой стороной выпадают, совпадающие id
// мержатся itemMerge(localItem, remoteItem).
function mergeListById(lArr, rArr, sArr, keyOf, itemMerge = null) {
  const sIds = new Set((sArr || []).map(keyOf));
  const lMap = new Map((lArr || []).map((x) => [keyOf(x), x]));
  const out = [];
  const seen = new Set();
  for (const item of rArr || []) {
    const id = keyOf(item);
    if (sIds.has(id) && !lMap.has(id)) continue; // удалён локально
    const lItem = lMap.get(id);
    out.push(lItem && itemMerge ? itemMerge(lItem, item) : item);
    seen.add(id);
  }
  for (const item of lArr || []) {
    const id = keyOf(item);
    if (!seen.has(id) && !sIds.has(id)) out.push(item); // добавлен локально
  }
  return out;
}

function mergeMemberStats(l, r, s) {
  const sb = s || {};
  return {
    ...(mergeScalarThreeWay(l, r, s) === l ? l : r),
    gloryDonated: deltaCounter(l.gloryDonated, r.gloryDonated, sb.gloryDonated),
    gloryEarned: deltaCounter(l.gloryEarned, r.gloryEarned, sb.gloryEarned),
    joinedAt: Math.min(Number(l.joinedAt) || Infinity, Number(r.joinedAt) || Infinity) === Infinity
      ? (l.joinedAt ?? r.joinedAt)
      : Math.min(Number(l.joinedAt) || Infinity, Number(r.joinedAt) || Infinity),
  };
}

function mergeGuildBoss(l, r, s) {
  if (!l || !r) return mergeScalarThreeWay(l, r, s);
  const sb = s || {};
  const out = { ...r };
  for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
    // Поля, отсутствующие в локальной копии, не трогаем: «ключа нет» ≠ «0».
    // Иначе урезанная копия босса (стаб { level: 1 } из старого
    // resetAllianceProgress) затирала hp/maxHp/damageLog убитого босса —
    // прогресс рейда сгорал при слиянии (кейс Dominion, ролловер 23.08).
    if (!(k in l)) { out[k] = r[k]; continue; }
    if (k === 'level') out[k] = Math.max(Number(l[k]) || 0, Number(r[k]) || 0);
    else if (k === 'hp' || k === 'defeatedCount') {
      // Рост против synced — это ЗАМЕНА значения (респавн, пересчёт maxHp,
      // инкремент убийства), а не дельта. Два инстанса, применившие одну и ту
      // же замену (оба заспавнили/отскейлили одного босса), с deltaCounter
      // складывали hp вдвое: 80k→28.9M на двух инстансах давало 57.8M
      // (hp > maxHp, «неубиваемый» снова). Совпавшую замену применяем один раз.
      // Уменьшения hp (атаки) всегда идут дельтой — они компонуются корректно.
      const grew = (Number(l[k]) || 0) > (Number(sb[k]) || 0);
      out[k] = (grew && twSame(l[k], r[k])) ? l[k] : deltaCounter(l[k], r[k], sb[k]);
    }
    else if (k === 'damageLog') {
      // Урон участников копится, как hp: атаки, принятые двумя инстансами от
      // РАЗНЫХ игроков, обязаны сложиться. Скалярный merge отдавал победу
      // локальной стороне — записи remote сгорали, а по damageLog считаются
      // kill-награды и частичная выплата (недоплата рейда).
      out[k] = mergeMapThreeWay(l[k], r[k], sb[k], deltaCounter);
    }
    else out[k] = mergeScalarThreeWay(l[k], r[k], sb[k]);
  }
  return out;
}

function mergeGuildActivity(l, r, s) {
  if (!l || !r) return mergeScalarThreeWay(l, r, s);
  const sameWeek = l.weekKey && l.weekKey === r.weekKey && l.weekKey === s?.weekKey;
  if (!sameWeek) {
    // Недели разные — берём СВЕЖУЮ weekKey, а не «локальную при обеих
    // изменённых»: при параллельном ролловере недели на двух инстансах
    // mergeScalarThreeWay отдавал победу локальной (могла быть СТАРОЙ неделей),
    // и звёзды свежей недели сгорали — шкала X/90 «проседала».
    if (l.weekKey && r.weekKey && l.weekKey !== r.weekKey) {
      return String(l.weekKey) > String(r.weekKey) ? l : r;
    }
    return mergeScalarThreeWay(l, r, s);
  }
  return {
    ...r,
    stars: deltaCounter(l.stars, r.stars, s.stars),
    chestClaimedWeek: mergeScalarThreeWay(l.chestClaimedWeek, r.chestClaimedWeek, s.chestClaimedWeek),
    // Клеймы сундуков недели — union: параллельные клеймы РАЗНЫХ порогов на
    // двух инстансах оба действительны. Копия только с remote теряла локальный
    // клейм — и тот же сундук забирался дважды.
    chestsClaimed: [...new Set([...(r.chestsClaimed || []), ...(l.chestsClaimed || [])])],
  };
}

function mergeChest(l, r) {
  return { ...r, claimedBy: [...new Set([...(r.claimedBy || []), ...(l.claimedBy || [])])] };
}

function mergeHelpRequest(l, r) {
  return { ...r, clicks: Math.max(Number(l.clicks) || 0, Number(r.clicks) || 0) };
}

/**
 * Мировой босс в blob'е гильдий (1.9.17).
 *
 * БАГ, из-за которого это появилось: игрок видел РАЗНЫЙ общий урон и разные
 * места в рейтинге с телефона и с ПК. Состояние события лежит под ключом
 * `_worldBoss` и до сих пор шло через общий merge гильдий, где неизвестные поля
 * разрешаются mergeScalarThreeWay — то есть `current` целиком забирала одна
 * сторона, а урон, нанесённый через другой serverless-инстанс, просто исчезал.
 *
 * Здесь состояние сливается по смыслу каждого поля:
 *  • damage/best — по игрокам: урон копится (дельта), лучший удар — максимум;
 *  • attacks — максимум: потраченную попытку нельзя «вернуть» слиянием;
 *  • purchased — дельта, как damage: каждая покупка доп. попытки ОПЛАЧЕНА
 *    алмазами, потерять её слиянием = забрать деньги и не дать товар;
 *  • claimed/rankClaimed — объединение: выданную награду нельзя развыдать;
 *  • closed — «или»: закрытые сутки не открываются обратно;
 *  • hp — пересчитывается из maxHp и суммарного урона, а не мержится: это
 *    производное значение, и любое его слияние разошлось бы с damage.
 */
function mergeWorldBossDay(l, r, s) {
  // Одной из сторон нет (холодный старт инстанса, первое чтение) — берём ту,
  // что есть: mergeScalarThreeWay здесь мог бы вернуть undefined и обнулить
  // событие целиком.
  if (!l || typeof l !== 'object') return (r && typeof r === 'object') ? r : mergeScalarThreeWay(l, r, s);
  if (!r || typeof r !== 'object') return l;
  // Разные сутки — берём свежие (там уже новый босс), сливать нечего.
  if (l.date && r.date && l.date !== r.date) return mergeScalarThreeWay(l, r, s);
  const dayDate = r.date || l.date;
  // База слияния обязана быть ТОЙ ЖЕ даты. Synced-копия со вчерашней датой
  // (инстанс проспал ролловер: троттл refresh'а на полуночи, замороженный
  // serverless-инстанс, ошибка чтения KV под catch) ломала слияние ВСЕГО дня:
  // игроки из базы, которых нет в свежих локальных сутках, считались
  // «удалёнными» (mergeMapThreeWay уважает удаление) — дневной урон схлопывался
  // до горстки записей, а у оставшихся резался дельтой против ВЧЕРАШНИХ
  // значений (прод, 29.08: «было 1.6M урона, стало 400K»). База чужой даты
  // эквивалентна отсутствию базы: всё локальное в новых сутках — новая дельта.
  const sb = (s && typeof s === 'object' && !(s.date && dayDate && s.date !== dayDate)) ? s : {};
  const out = { ...r };

  out.damage = mergeMapThreeWay(l.damage, r.damage, sb.damage, (lv, rv, sv, uid) => {
    const merged = deltaCounter(lv, rv, sv);
    // Урон внутри суток append-only: слияние НИКОГДА не должно опускать
    // значение ниже remote. Кламп — страховка от любого рассинхрона базы,
    // предупреждение — чтобы просадка была видна в логах, а не в жалобах.
    if (merged < (Number(rv) || 0)) {
      console.warn('[world-boss][merge][damage-decreased]', JSON.stringify({
        date: dayDate, userId: uid, remote: Number(rv) || 0, merged,
        syncedDate: s?.date || null,
      }));
    }
    return Math.max(Number(rv) || 0, merged);
  });
  out.best = mergeMapThreeWay(l.best, r.best, sb.best,
    (lv, rv) => Math.max(Number(lv) || 0, Number(rv) || 0));
  out.attacks = mergeMapThreeWay(l.attacks, r.attacks, sb.attacks, (lv, rv, sv) => {
    if (lv && typeof lv === 'object' && rv && typeof rv === 'object') {
      // Счётчики по окнам { windowKey: использовано } — ДЕЛЬТА с клампом
      // «не ниже remote» (аудит 04.09): MAX терял встречные атаки одного
      // игрока с двух инстансов (1+1 → 1: «попытка не засчиталась» и врущий
      // индикатор). Дубль одной и той же атаки ретраем режет Lua-дедуп по
      // requestId, поэтому складывать здесь безопасно.
      return mergeMapThreeWay(lv, rv, sv, (a, b, c) => Math.max(Number(b) || 0, deltaCounter(a, b, c)));
    }
    return Math.max(Number(lv) || 0, Number(rv) || 0);
  });
  out.claimed = mergeMapThreeWay(l.claimed, r.claimed, sb.claimed,
    (lv, rv) => [...new Set([...(rv || []), ...(lv || [])])]);
  // Купленные за алмазы попытки — оплаченный товар, слияние не должно его
  // терять. Дельта: два инстанса могут честно провести по РАЗНОЙ покупке
  // одного игрока (каждая оплачена), и обе обязаны зачесться (§20: инкремент).
  // Побочка — зеркало одной покупки может сложиться в два (известный минор,
  // кламп PURCHASABLE_ATTACKS на чтении); обратное (потерянная оплата) хуже.
  out.purchased = mergeMapThreeWay(l.purchased, r.purchased, sb.purchased, deltaCounter);
  // Журнал requestId атак (дедуп в Lua): значения равны по смыслу, любая
  // сторона годится — дубль здесь безвреден, потеря — нет.
  out.attackRequests = mergeMapThreeWay(l.attackRequests, r.attackRequests, sb.attackRequests,
    (lv, rv) => (rv !== undefined ? rv : lv));
  out.rankClaimed = mergeMapThreeWay(l.rankClaimed, r.rankClaimed, sb.rankClaimed,
    (lv, rv) => !!(lv || rv));
  out.closed = !!(l.closed || r.closed);
  // Рейтинг фиксируется при закрытии суток. Раньше здесь просто брали непустой
  // снимок — и урон, доехавший ПОЗЖЕ (другой инстанс дописал свою порцию уже
  // после закрытия), в итоговый список не попадал: игрок бил босса, его урон
  // был в damage, а в рейтинге его не было. Это и есть жалоба «показывает не
  // всех». Поэтому после слияния список ПЕРЕСОБИРАЕТСЯ из общей карты урона.
  if (out.closed) {
    const merged = Object.entries(out.damage || {})
      .filter(([, dmg]) => Number(dmg) > 0)
      // Тот же тай-брейк, что в world-boss.js (byDamageRank): рейтинг обязан
      // собираться одинаково на любом инстансе — иначе равные по урону строки
      // тасуются между устройствами и после merge.
      .sort((a, b) => {
        const d = Number(b[1]) - Number(a[1]);
        return d !== 0 ? d : String(a[0]).localeCompare(String(b[0]));
      })
      .map(([userId, damage], i) => ({ userId, damage: Number(damage) || 0, rank: i + 1 }));
    out.ranking = merged.length ? merged : ((r.ranking && r.ranking.length) ? r.ranking : (l.ranking || null));
  } else {
    out.ranking = (r.ranking && r.ranking.length) ? r.ranking : (l.ranking || null);
  }
  // Чемпион — ПЕРВАЯ строка пересобранного рейтинга: если rebuild сменил
  // вершину (добор позднего урона), прежний championId обязан смениться,
  // а не остаться от старого снимка.
  out.championId = out.closed ? (out.ranking?.[0]?.userId || r.championId || l.championId || null) : null;

  // Монотонные счётчики капа DoT — та же трёхсторонняя дельта, что у damage:
  // локальная ещё не записанная порция не теряется при слиянии.
  out.dotTicksCapped = deltaCounter(l.dotTicksCapped, r.dotTicksCapped, sb.dotTicksCapped);
  out.dotTicksTotal = deltaCounter(l.dotTicksTotal, r.dotTicksTotal, sb.dotTicksTotal);

  const maxHp = Math.max(Number(l.maxHp) || 0, Number(r.maxHp) || 0);
  const totalDamage = Object.values(out.damage || {}).reduce((sum, v) => sum + (Number(v) || 0), 0);
  out.maxHp = maxHp;
  out.hp = Math.max(0, maxHp - totalDamage);
  return out;
}

function mergeWorldBoss(l, r, s) {
  if (!l || typeof l !== 'object') return (r && typeof r === 'object') ? r : mergeScalarThreeWay(l, r, s);
  if (!r || typeof r !== 'object') return l;
  const sb = s || {};
  return {
    ...r,
    current: mergeWorldBossDay(l.current, r.current, sb.current),
    previous: mergeWorldBossDay(l.previous, r.previous, sb.previous),
    championId: mergeScalarThreeWay(l.championId, r.championId, sb.championId),
  };
}

/**
 * Мир осад (_allianceWorld) — merge по фортам (аудит 30.08).
 *
 * Раньше мир падал в default-ветку mergeScalarThreeWay: refreshFortState
 * «грязнит» копию на чтении (щиты, реген защитников) → обе стороны «изменились»
 * → побеждала ЛОКАЛЬНАЯ протухшая, и чужой захват форта с потраченными
 * попытками осады откатывался. Семантика полей — как у гильдий: накопления
 * (урон, вклады, штурмы) — дельта, замены (владелец, гарнизон, щит) — по
 * последнему событию.
 */
function mergeFortState(l, r, s) {
  if (!l || typeof l !== 'object') return r;
  const sb = s || {};
  const out = { ...r };
  // HP гарнизона и счётчик штурмов — дельта: урон двух инстансов складывается.
  out.garrisonHp = deltaCounter(l.garrisonHp, r.garrisonHp, sb.garrisonHp);
  out.assaultCount = deltaCounter(l.assaultCount, r.assaultCount, sb.assaultCount);
  out.garrisonMaxHp = Math.max(Number(l.garrisonMaxHp) || 0, Number(r.garrisonMaxHp) || 0);
  if (l.rosterMaxHp || r.rosterMaxHp) {
    out.rosterMaxHp = Math.max(Number(l.rosterMaxHp) || 0, Number(r.rosterMaxHp) || 0);
  }
  // Вклады в осаду по игрокам — дельта. Значение — ОБЪЕКТ
  // { hpDamage, successfulAssaults }: голый deltaCounter приводил его к
  // Number(obj)=NaN→0, и общий вклад альянса, бившего форт с ДВУХ инстансов,
  // обнулялся (БАГ 8: «урон частично теряется» — HP форта снижен, а вклад 0).
  out.contributions = mergeMapThreeWay(l.contributions, r.contributions, sb.contributions, (lv, rv, sv) => {
    if (lv && typeof lv === 'object' && rv && typeof rv === 'object') {
      return {
        hpDamage: deltaCounter(lv.hpDamage, rv.hpDamage, sv?.hpDamage),
        successfulAssaults: deltaCounter(lv.successfulAssaults, rv.successfulAssaults, sv?.successfulAssaults),
      };
    }
    return deltaCounter(lv, rv, sv); // числовая легаси-форма
  });
  // Владелец/гарнизон/щит — ЗАМЕНА по последнему захвату, а не дельта.
  const capL = Number(l.lastCapture?.at) || 0;
  const capR = Number(r.lastCapture?.at) || 0;
  if (capL > capR) {
    for (const k of ['ownerAllianceId', 'lastCapture', 'lastSuccessfulAllianceId', 'defense', 'defenseChangedAt', 'shieldEndsAt', 'siegeStartedAt']) {
      out[k] = l[k];
    }
  }
  // Попытки осады по игрокам: count — ОСТАТОК (реген до максимума считается
  // на лету). Один игрок не может честно потратить попытки на двух инстансах
  // дважды: берём МЕНЬШИЙ остаток (больше потрачено), при равенстве — более
  // ранний regenAt (реген раньше = тоже «больше потрачено»).
  out.attackerAttempts = mergeMapThreeWay(l.attackerAttempts, r.attackerAttempts, sb.attackerAttempts, (lv, rv) => {
    if (!lv || typeof lv !== 'object') return rv;
    if (!rv || typeof rv !== 'object') return lv;
    const lc = Number.isFinite(lv.count) ? lv.count : Infinity;
    const rc = Number.isFinite(rv.count) ? rv.count : Infinity;
    if (lc !== rc) return lc < rc ? lv : rv;
    return (Number(lv.regenAt) || Infinity) <= (Number(rv.regenAt) || Infinity) ? lv : rv;
  });
  // Журналы идемпотентности CAS-retry — union по requestId (как claimed гильдий).
  out.processedSiege = mergeMapThreeWay(l.processedSiege, r.processedSiege, sb.processedSiege,
    (lv, rv) => (rv !== undefined ? rv : lv));
  out.processedDamage = mergeMapThreeWay(l.processedDamage, r.processedDamage, sb.processedDamage,
    (lv, rv) => (rv !== undefined ? rv : lv));
  return out;
}

function mergeAllianceWorld(l, r, s) {
  if (!l || !r || typeof l !== 'object' || typeof r !== 'object') return mergeScalarThreeWay(l, r, s);
  const sb = s || {};
  const out = { ...r };
  out.seasonId = mergeScalarThreeWay(l.seasonId, r.seasonId, sb.seasonId);
  out.updatedAt = Math.max(Number(l.updatedAt) || 0, Number(r.updatedAt) || 0);
  const lForts = new Map((Array.isArray(l.forts) ? l.forts : []).map((f) => [f?.id, f]).filter(([id]) => id));
  const sForts = new Map((Array.isArray(sb.forts) ? sb.forts : []).map((f) => [f?.id, f]).filter(([id]) => id));
  const merged = (Array.isArray(r.forts) ? r.forts : []).map((rf) => mergeFortState(lForts.get(rf?.id), rf, sForts.get(rf?.id)));
  for (const [id, lf] of lForts) {
    if (!merged.some((f) => f?.id === id)) merged.push(lf);
  }
  out.forts = merged;
  // Лимит владения (2 обычных + трон): merge собирает владельцев по фортам
  // независимо — инстанс A захватил f2, инстанс B захватил f3, и у альянса
  // стало 3 обычных замка («3 территории без центральной»). Старейшие сверх
  // лимита отпускаем (самозалечивание, §17.3).
  try { require('./alliance').enforceWorldHoldingsCaps(out); } catch { /* merge не должен падать из-за лечилки */ }
  return out;
}

function mergeGuildStates(localGuild, remoteGuild, syncedGuild, key = null) {
  // Мировой босс — служебный ключ blob'а, а не гильдия: у него свой merge,
  // иначе урон с другого инстанса терялся целиком (см. mergeWorldBoss).
  if (key === '_worldBoss') return mergeWorldBoss(localGuild, remoteGuild, syncedGuild);
  // Мир осад — merge по фортам, а не скаляр (см. mergeAllianceWorld).
  if (key === '_allianceWorld') return mergeAllianceWorld(localGuild, remoteGuild, syncedGuild);
  // Не-объекты (служебные ключи blob'а) — прежняя деградация: локальная важнее.
  if (!localGuild || !remoteGuild || typeof localGuild !== 'object' || typeof remoteGuild !== 'object'
    || Array.isArray(localGuild) || Array.isArray(remoteGuild)) {
    return mergeGuildWarStates(localGuild, remoteGuild);
  }
  const l = localGuild;
  const r = remoteGuild;
  const s = syncedGuild || {};
  // Разошлись сезоны — прогресс берём у стороны ТЕКУЩЕГО сезона, а не слепо у
  // remote: remote может быть копией инстанса с неразрешённой эпохой (сброс у
  // него отложен навсегда), и тогда merge воскрешал СТАРЫЙ сезон со старой
  // казной, а следующее касание ensureAllianceGuild вайпил её снова —
  // пинг-понг обнулений, пока жив хоть один такой инстанс.
  let progressSrc = null;
  if (s.allianceSeasonId && l.allianceSeasonId !== r.allianceSeasonId) {
    const currentSeasonId = require('./game-season').currentGameSeason().seasonId;
    if (r.allianceSeasonId === currentSeasonId) progressSrc = r;
    else if (l.allianceSeasonId === currentSeasonId) progressSrc = l;
    else progressSrc = r; // обе стороны вне текущего сезона — прежнее поведение
  }
  const out = { ...r };
  const keys = new Set([...Object.keys(l), ...Object.keys(r)]);
  for (const k of keys) {
    switch (k) {
      case 'members':
        out[k] = mergeSetThreeWay(l[k], r[k], s[k]);
        break;
      case 'kicked':
      case 'memberRoles':
        out[k] = mergeMapThreeWay(l[k], r[k], s[k], mergeScalarThreeWay);
        break;
      case 'treasury':
        out[k] = mergeMapThreeWay(l[k], r[k], s[k], deltaCounter);
        break;
      case 'gloryXp':
        out[k] = deltaCounter(l[k], r[k], s[k]);
        break;
      case 'level':
        out[k] = Math.max(Number(l[k]) || 0, Number(r[k]) || 0);
        break;
      case 'buildings':
      case 'tech':
        out[k] = mergeMapThreeWay(l[k], r[k], s[k],
          (lv, rv) => Math.max(Number(lv) || 0, Number(rv) || 0));
        break;
      case 'memberStats':
        out[k] = mergeMapThreeWay(l[k], r[k], s[k], mergeMemberStats);
        break;
      case 'applications':
        out[k] = mergeListById(l[k], r[k], s[k], (x) => x?.userId ?? x);
        break;
      case 'chests':
        out[k] = mergeListById(l[k], r[k], s[k], (x) => x?.id, mergeChest);
        break;
      case 'helpRequests':
        out[k] = mergeListById(l[k], r[k], s[k], (x) => x?.id, mergeHelpRequest);
        break;
      case 'chat':
        out[k] = mergeListById(l[k], r[k], s[k], (x) => x?.id).slice(-100);
        break;
      case 'warHistory':
        out[k] = mergeListById(l[k], r[k], s[k], (x) => x?.id).slice(-10);
        break;
      case 'activity':
        out[k] = mergeGuildActivity(l[k], r[k], s[k]);
        break;
      case 'boss':
        out[k] = mergeGuildBoss(l[k], r[k], s[k]);
        break;
      case 'activeWar':
        try {
          // Третьим аргументом — synced-снапшот войны: damage/damageByUser
          // мержатся трёхсторонней дельтой (параллельные бои двух инстансов
          // складываются), а не max'ом, который терял чужой урон.
          out[k] = (l[k] && r[k])
            ? require('./alliance-war').mergeWarState(l[k], r[k], s[k])
            : mergeScalarThreeWay(l[k], r[k], s[k]);
        } catch {
          out[k] = l[k];
        }
        break;
      default:
        out[k] = progressSrc ? progressSrc[k] : mergeScalarThreeWay(l[k], r[k], s[k]);
    }
  }
  if (progressSrc) {
    // Прогресс-сезонные поля — у remote (см. выше), но локальные донаты
    // текущего сезона всё равно не должны сгореть: сезонная граница и так
    // их обнуляет через resetAllianceProgress.
    for (const k of ['level', 'gloryXp', 'buildings', 'tech', 'treasury', 'boss', 'activity']) {
      out[k] = progressSrc[k];
    }
  }
  return out;
}

function createGuildBlobStore(redis, { dataKey = GUILDS_KEY, verKey = GUILDS_VER_KEY } = {}) {
  let version = 0;
  let syncedJson = {}; // key → JSON-снимок при последней синхронизации с KV

  function snapshotOf(obj) {
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) {
      if (k === '_savedAt') continue; // служебное поле, обновляется при каждой записи
      // stringify упал (например циклическая структура — баг в данных):
      // писать null в merge-снимок нельзя — merge по битому снимку может
      // затирать гильдию. Падаем громко: save() → честный 503 клиенту.
      try {
        out[k] = JSON.stringify(v);
      } catch (e) {
        console.error('⚠️  guild blob: не удалось сериализовать гильдию для merge-снимка', { guildId: k, error: e.message });
        throw new Error(`GUILD_SNAPSHOT_FAILED:${k}`);
      }
    }
    return out;
  }

  async function load() {
    const [data, ver] = await Promise.all([redis.get(dataKey), redis.get(verKey)]);
    version = parseStorageVersion(ver);
    const parsed = data ? (typeof data === 'string' ? JSON.parse(data) : data) : null;
    syncedJson = snapshotOf(parsed || {});
    return parsed;
  }

  // Дешёвое чтение ТОЛЬКО версии blob (аудит 1-11): refresh сверяет её первой
  // и не тянет весь payload (сотни КБ), пока blob реально не изменился.
  // Намеренно НЕ обновляет локальное `version`: версия и syncedJson меняются
  // только вместе (load/save) — иначе CAS в save прошёл бы со старой базой
  // merge и затёр бы чужие изменения без конфликта.
  async function loadVersion() {
    return parseStorageVersion(await redis.get(verKey));
  }

  // После записи blob'а синхронизируем ЖИВУЮ карту гильдий (liveGuilds ===
  // guildsRef инстанса) со свежими данными из KV. Без этого stale-гильдия
  // оставалась в памяти инстанса и при следующем ЧИСТОМ сохранении (без CAS-
  // конфликта) затирала свежий KV старьём — донат/слава/уровень откатывались.
  // Гонка исключена: подтягиваем remote-версию гильдии ТОЛЬКО если её in-memory
  // JSON всё ещё равен снимку на момент старта записи (не мутирована другим
  // запросом с тех пор) — иначе более новую мутацию не трогаем.
  function reconcileLiveGuilds(liveGuilds, persisted, startSnapshot) {
    // _allianceWorld живёт НЕ в liveGuilds, а module-level в alliance.js и в
    // payload попадает по ссылке. После merge-записи (CAS-конфликт) объединённый
    // результат обязан вернуться в ЖИВОЙ мир: иначе следующее ЧИСТОЕ сохранение
    // этого инстанса запишет мир без чужих изменений, которые merge только что
    // сохранил, — урон по фортам откатывался частично (БАГ 8, прод).
    if (persisted?._allianceWorld) {
      try {
        const alliance = require('./alliance');
        const live = alliance.getAllianceWorld();
        const persistedJson = JSON.stringify(persisted._allianceWorld);
        const liveJson = JSON.stringify(live);
        if (liveJson !== persistedJson) {
          const startJson = startSnapshot?._allianceWorld;
          // Мир мутировал локально за время записи (параллельная атака на этом
          // же инстансе) — не затираем её, а вливаем в принятое дельтой.
          const adopted = (startJson && liveJson === startJson)
            ? persisted._allianceWorld
            : mergeAllianceWorld(live, persisted._allianceWorld, startJson ? JSON.parse(startJson) : null);
          // Лог для прода (БАГ 8): какие форты долились в живой мир — по этим
          // строкам видно урон, который раньше откатывался следующим сохранением.
          const deltas = [];
          for (const af of adopted?.forts || []) {
            const lf = (live?.forts || []).find((f) => f.id === af.id);
            if (lf && Number(lf.garrisonHp) !== Number(af.garrisonHp)) {
              deltas.push({ fort: af.id, hp: [Number(lf.garrisonHp) || 0, Number(af.garrisonHp) || 0] });
            }
          }
          alliance.loadAllianceWorld(adopted);
          if (deltas.length) console.log('[alliance-world][adopt-merged]', JSON.stringify({ forts: deltas }));
        }
      } catch (e) {
        console.warn('⚠️  reconcile _allianceWorld:', e.message);
      }
    }
    if (!liveGuilds) return;
    for (const [k, v] of Object.entries(persisted || {})) {
      if (k === '_savedAt') continue;
      const startJson = startSnapshot[k];
      if (startJson === undefined) continue; // не было при старте — не трогаем
      let liveJson;
      try { liveJson = JSON.stringify(liveGuilds[k]); } catch { continue; }
      if (liveJson === startJson) liveGuilds[k] = v; // не мутирована локально — берём свежую
    }
  }

  function snapshotsEqual(a, b) {
    const ak = Object.keys(a);
    if (ak.length !== Object.keys(b).length) return false;
    for (const k of ak) if (a[k] !== b[k]) return false;
    return true;
  }

  async function save(guilds, { retries = 2, liveGuilds = null } = {}) {
    const startSnapshot = snapshotOf(guilds); // глубокий снимок на момент старта записи
    // 1.5.8: блоб не изменился с последней синхронизации → НЕ пишем в KV вовсе.
    // Большинство сохранений меняют профиль игрока, а не гильдию — это убирает
    // лишнюю CAS-запись гильд-блоба на каждое действие (экономия KV-лимита).
    if (snapshotsEqual(startSnapshot, syncedJson)) {
      return { ok: true, version, unchanged: true };
    }
    let payloadObj = { ...(guilds || {}), _savedAt: Date.now() };
    // Снимок payload текущей попытки (аудит 1-12). Инвариант на входе в
    // итерацию: payloadSnapshot === snapshotOf(payloadObj). Первая попытка
    // переиспользует startSnapshot: между snapshotOf(guilds) и
    // JSON.stringify(payloadObj) в eval нет await — оба описывают одно
    // состояние (snapshotOf пропускает _savedAt). Раньше после успешной
    // записи весь blob сериализовался ПОВТОРНО ради syncedJson — лишний
    // stringify на каждое сохранение, плюс за await eval'а другой запрос
    // мог мутировать живую гильдию, и пост-записный снимок объявлял
    // «синхронизированной» мутацию, которой в KV нет.
    let payloadSnapshot = startSnapshot;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const expected = version;
      const saved = await redis.eval(
        GUILD_CAS_LUA,
        [dataKey, verKey],
        [String(expected), JSON.stringify(payloadObj)],
      );
      if (Number(saved) === 1) {
        version = expected + 1;
        syncedJson = payloadSnapshot;
        reconcileLiveGuilds(liveGuilds, payloadObj, startSnapshot);
        return { ok: true, version };
      }
      // Конфликт: другой инстанс успел записать blob. Перечитываем и мержим.
      const [remoteRaw, verRaw] = await Promise.all([redis.get(dataKey), redis.get(verKey)]);
      const remote = remoteRaw
        ? (typeof remoteRaw === 'string' ? JSON.parse(remoteRaw) : remoteRaw)
        : {};
      version = parseStorageVersion(verRaw);
      const remoteJson = snapshotOf(remote);
      const localJson = payloadSnapshot;
      const merged = {};
      for (const k of new Set([...Object.keys(remoteJson), ...Object.keys(localJson)])) {
        const localHas = Object.prototype.hasOwnProperty.call(localJson, k);
        const remoteHas = Object.prototype.hasOwnProperty.call(remoteJson, k);
        const synced = syncedJson[k];
        if (localHas && (synced === undefined || localJson[k] !== synced)) {
          // Гильдия изменена локально. Если remote её ТОЖЕ менял (другой
          // инстанс) — трёхсторонний merge по полям (1.9.3): дельта-счётчики
          // славы/казны, set-merge состава, война — mergeWarState. Раньше
          // побеждала локальная копия целиком и чужие донаты сгорали.
          if (remoteHas && remoteJson[k] !== synced) {
            let syncedGuild = null;
            try { syncedGuild = synced ? JSON.parse(synced) : null; } catch { syncedGuild = null; }
            merged[k] = mergeGuildStates(payloadObj[k], remote[k], syncedGuild, k);
          } else {
            merged[k] = payloadObj[k];
          }
        } else if (!localHas && synced !== undefined && remoteHas && remoteJson[k] === synced) {
          continue; // удалена локально, remote её не менял — удаляем
        } else if (remoteHas) {
          merged[k] = remote[k]; // локально не менялась — свежая версия из KV
        } else if (localHas && synced !== undefined) {
          continue; // удалена на remote, локально не менялась — принимаем удаление
        } else if (localHas) {
          merged[k] = payloadObj[k];
        }
      }
      merged._savedAt = Date.now();
      payloadObj = merged;
      // merged собран из новых объектов merge/remote — снимок пересчитываем,
      // чтобы инвариант payloadSnapshot === snapshotOf(payloadObj) держался.
      payloadSnapshot = snapshotOf(merged);
      // Дальше сравниваем с тем, что реально лежит в KV.
      syncedJson = remoteJson;
    }
    // Retry исчерпан — сообщаем наверх ok:false; saveGameData превращает это
    // в ошибку сохранения (клиент получит 503), чтобы blob в KV не расходился
    // с памятью незамеченным.
    console.warn('⚠️  saveGuildsBlob: конфликт версий после retry — blob не записан');
    return { ok: false, conflict: true };
  }

  return {
    load,
    loadVersion,
    save,
    // Для сквозного refresh (чтений): synced-снимок и версия нужны dirty-гейту,
    // чтобы перечитка из KV не затирала локальные несохранённые мутации.
    getSyncedJson: () => syncedJson,
    getVersion: () => version,
  };
}

let guildBlobStore = null;
function getGuildBlobStore() {
  if (!guildBlobStore) guildBlobStore = createGuildBlobStore(getRedis());
  return guildBlobStore;
}

async function loadGuildsBlob() {
  if (!useKv) return null;
  try {
    return await getGuildBlobStore().load();
  } catch (e) {
    console.error('⚠️  loadGuildsBlob:', e.message);
    return null;
  }
}

async function saveGuildsBlob(guilds, opts = {}) {
  if (!useKv) return { ok: false };
  return getGuildBlobStore().save(guilds, opts);
}

/**
 * Сквозное чтение guild blob — фикс «откатов после reload» (прод, 28.08).
 *
 * Болезнь: blob грузился ОДИН раз на cold start (loadGuildsBlob →
 * applyPersistedState), а дальше инстанс обновлял свою карту только при
 * СВОИХ записях (reconcileLiveGuilds). Read-only тёплый инстанс отдавал
 * состояние часовой давности: донат/урон/война, сделанные через другой
 * инстанс, выглядели «откатившимися». Записи в KV при этом не терялись —
 * ломались именно чтения.
 *
 * Паттерн — как у worldBossRef.refresh: троттл (per-instance, module-level,
 * §19), один in-flight на веер параллельных запросов, identity живых объектов
 * сохраняется (вливаем в существующие, а не подменяем ссылки — их держат
 * запросы в полёте). Локально мутированные гильдии НЕ затираем: гейт по
 * synced-снимку до перечитки, как reconcileLiveGuilds.
 *
 * Служебные ключи blob (`_`-префикс: _allianceWorld, _worldBoss, _savedAt)
 * здесь не трогаем: у _worldBoss есть свой авторитетный ключ с собственным
 * refresh, _allianceWorld подменяет модуль альянса при cold start — их
 * освежение остаётся на стартовом пути (follow-up, если понадобится).
 */
const GUILDS_REFRESH_THROTTLE_MS = 12000;
let guildsRefreshAt = 0;
let guildsRefreshInFlight = null;

/** Влить содержимое src в dst, сохранив ссылку на dst. */
function assignInPlace(dst, src) {
  for (const k of Object.keys(dst)) {
    if (!Object.prototype.hasOwnProperty.call(src, k)) delete dst[k];
  }
  Object.assign(dst, src);
  return dst;
}

async function refreshGuildsBlob(liveGuilds, { force = false, throttleMs = GUILDS_REFRESH_THROTTLE_MS, store = null, now = () => Date.now(), onAllianceWorld = null } = {}) {
  if (!liveGuilds || (!useKv && !store)) return { ok: false, mode: 'skip' };
  if (!force && now() - guildsRefreshAt < throttleMs) return { ok: true, mode: 'throttled' };
  if (guildsRefreshInFlight) return guildsRefreshInFlight;
  const target = store || getGuildBlobStore();
  guildsRefreshInFlight = (async () => {
    try {
      // Снимок ДО перечитки: dirty-гейт «гильдия мутирована локально».
      const preSynced = { ...(target.getSyncedJson() || {}) };
      // Аудит 1-11: сначала дёшевый GET ключа версии. Весь payload (сотни КБ)
      // тянем, только когда blob реально изменился на другом инстансе —
      // раньше каждый инстанс читал blob целиком каждые 12с ради ответа
      // «ничего не изменилось». Хранилища без loadVersion (старые тестовые
      // фейки) — прежний путь с полным load().
      if (typeof target.loadVersion === 'function') {
        const remoteVersion = await target.loadVersion();
        if (remoteVersion === target.getVersion()) {
          guildsRefreshAt = now();
          return { ok: true, mode: 'unchanged', version: remoteVersion };
        }
      }
      const fresh = await target.load(); // одновременно обновляет version/synced
      if (!fresh || typeof fresh !== 'object') return { ok: true, mode: 'empty' };
      for (const [k, v] of Object.entries(fresh)) {
        if (k.startsWith('_')) {
          // Мир осад — живой module-state альянса (форты, попытки осады):
          // вливаем свежее через колбэк, иначе тёплый инстанс нёс замороженную
          // копию часовой давности и клобберил ей живой мир при сейве.
          if (k === '_allianceWorld' && typeof onAllianceWorld === 'function') {
            try { onAllianceWorld(v); } catch (e) { console.warn('⚠️  refreshGuildsBlob allianceWorld:', e.message); }
          }
          continue; // остальные служебные ключи — не здесь (см. шапку)
        }
        if (!v || typeof v !== 'object' || Array.isArray(v)) { liveGuilds[k] = v; continue; }
        const live = liveGuilds[k];
        if (!live || typeof live !== 'object' || Array.isArray(live)) { liveGuilds[k] = v; continue; }
        let liveJson;
        try { liveJson = JSON.stringify(live); } catch { continue; }
        if (preSynced[k] !== undefined && liveJson !== preSynced[k]) continue; // локально мутирована — не трогаем
        assignInPlace(live, v);
      }
      // Удалённые в KV гильдии вымываем из памяти (если не мутированы локально).
      for (const k of Object.keys(liveGuilds)) {
        if (k.startsWith('_') || k in fresh) continue;
        let liveJson;
        try { liveJson = JSON.stringify(liveGuilds[k]); } catch { continue; }
        if (preSynced[k] !== undefined && liveJson !== preSynced[k]) continue;
        delete liveGuilds[k];
      }
      guildsRefreshAt = now();
      return { ok: true, mode: 'refreshed', version: target.getVersion() };
    } catch (e) {
      // Чтение важнее свежести: отвечаем по локальной копии, как worldBossRef.
      console.warn('⚠️  refreshGuildsBlob:', e.message);
      return { ok: false, mode: 'error' };
    } finally {
      guildsRefreshInFlight = null;
    }
  })();
  return guildsRefreshInFlight;
}

/**
 * Хранилище мирового босса — СВОЙ ключ, а не блоб гильдий (1.9.19).
 *
 * Почему переехали. Событие — горячий общий счётчик: в окне атаки по нему
 * одновременно пишут все, кто бьёт. Блоб гильдий при этом переписывается на
 * КАЖДОЕ действие любого игрока, поэтому CAS-конфликты там постоянные, а
 * бюджета в три попытки под нагрузкой не хватало. Замер (пять одновременных
 * атак, воспроизведён офлайн на фейковом Redis): две записи из пяти —
 * «конфликт версий после retry», урон двух игроков не доехал до KV вовсе.
 *
 * Отдельный ключ убирает чужой трафик (пишут только атаки события), а
 * повторов теперь шесть с рассинхронизирующей паузой — при столкновении
 * инстансы расходятся по времени, а не долбятся в один и тот же момент.
 *
 * Слияние при конфликте — то же mergeWorldBoss: урон по игрокам складывается
 * дельтами, потраченные попытки берутся максимумом, выданные награды — union.
 *
 * САМОЕ ГОРЯЧЕЕ — урон — идёт вообще мимо CAS: WORLD_BOSS_ATTACK_LUA применяет
 * дельту атомарно внутри Redis. Одновременные атаки перестают конкурировать за
 * версию: при двенадцати параллельных ударах CAS-путь (даже с шестью
 * повторами) терял шесть, атомарный — ни одного. CAS остаётся для редких
 * записей: смена суток, закрытие рейтинга, журналы выдач.
 */
const WORLD_BOSS_KEY = 'aob:world_boss';
const WORLD_BOSS_VER_KEY = 'aob:world_boss:ver';

/**
 * Атомарная атака по мировому боссу.
 * KEYS: [состояние, версия]
 * ARGV: [userId, урон, дата суток, индекс окна, лимит атак на окно,
 *        DoT-тиков урезано капом, DoT-тиков всего, requestId]
 * Возвращает JSON нового состояния либо ошибку (её обрабатывает вызывающий).
 *
 * ДЕДУП по requestId (аудит 04.09: «урон бегает / попытка не засчитывается»).
 * Побочный эффект атаки живёт в world-ключе, а replay-запись — в профиле
 * игрока: любой сбой сохранения профиля ПОСЛЕ успешной Lua-атаки (конфликт
 * версии, KV-ошибка, клиентский авторетрай на 503) заново исполнял attackOp
 * целиком — второй инкремент spent и damage за один клик. Скрипт записывает
 * requestId атаки: повтор с тем же id возвращает уже записанный урон БЕЗ
 * инкремента, мир не двигается.
 */
const WORLD_BOSS_ATTACK_LUA = `local dataKey = KEYS[1]
local verKey = KEYS[2]
local userId = ARGV[1]
local dealt = tonumber(ARGV[2])
local date = ARGV[3]
local win = ARGV[4]
local limit = tonumber(ARGV[5])
local dotCapped = tonumber(ARGV[6]) or 0
local dotTotal = tonumber(ARGV[7]) or 0
local reqId = tostring(ARGV[8] or '')
local raw = redis.call('GET', dataKey)
if not raw then return redis.error_reply('WB_NO_STATE') end
local ok, st = pcall(cjson.decode, raw)
if not ok or type(st) ~= 'table' then return redis.error_reply('WB_BAD_STATE') end
local cur = st.current
if type(cur) ~= 'table' then return redis.error_reply('WB_NO_CURRENT') end
if tostring(cur.date) ~= date then return redis.error_reply('WB_DATE_MISMATCH') end
if type(cur.attackRequests) ~= 'table' then cur.attackRequests = {} end
local prevReq = cur.attackRequests[userId]
if reqId ~= '' and type(prevReq) == 'table' and tostring(prevReq.requestId or '') == reqId then
  local verDup = tonumber(redis.call('GET', verKey) or '0')
  return cjson.encode({ state = raw, dealt = tonumber(prevReq.dealt) or 0, version = verDup, replay = true })
end
if type(cur.attacks) ~= 'table' then cur.attacks = {} end
if type(cur.damage) ~= 'table' then cur.damage = {} end
if type(cur.best) ~= 'table' then cur.best = {} end
local mine = cur.attacks[userId]
if type(mine) ~= 'table' then mine = {} end
local spent = tonumber(mine[win] or 0)
if spent >= limit then return redis.error_reply('WB_NO_ATTACKS') end
mine[win] = spent + 1
cur.attacks[userId] = mine
local hp = tonumber(cur.hp) or 0
if dealt < 0 then dealt = 0 end
-- Запас босса и ЛИЧНЫЙ прогресс — разные числа. Раньше здесь стояло
-- 'if dealt > hp then dealt = hp end', и урон обрезался ЦЕЛИКОМ: игрок наносил
-- 2 млн, ему записывали 300 тысяч, потому что у босса столько оставалось.
-- Теперь клампится только общий запас; в личный счёт, лучший удар и рейтинг
-- идёт полный урон.
local applied = dealt
if applied > hp then applied = hp end
cur.hp = hp - applied
cur.damage[userId] = (tonumber(cur.damage[userId]) or 0) + dealt
if (tonumber(cur.best[userId]) or 0) < dealt then cur.best[userId] = dealt end
if reqId ~= '' then cur.attackRequests[userId] = { requestId = reqId, dealt = dealt } end
-- Агрегат наблюдаемости капа DoT за сутки: «кап применился N раз» читается
-- одним GET статуса босса, без реконструкции из симуляций.
cur.dotTicksCapped = (tonumber(cur.dotTicksCapped) or 0) + dotCapped
cur.dotTicksTotal = (tonumber(cur.dotTicksTotal) or 0) + dotTotal
cur.dealt = nil
st.current = cur
local out = cjson.encode(st)
redis.call('SET', dataKey, out)
local ver = tonumber(redis.call('GET', verKey) or '0')
redis.call('SET', verKey, tostring(ver + 1))
return cjson.encode({ state = out, dealt = dealt, version = ver + 1 })`;

/**
 * Привести форму состояния к ожидаемой после round-trip через Lua.
 *
 * Зачем: cjson не различает пустой объект и пустой массив — `claimed: {}` может
 * вернуться как `[]`. Тогда журнал выданных наград перестал бы сохраняться
 * (JSON.stringify выбрасывает именованные свойства массива), а это уже двойная
 * выдача. Пустой `ranking` наоборот обязан остаться массивом или null — иначе
 * publicWorldBoss позовёт .slice у объекта и уронит экран события.
 */
const WORLD_BOSS_MAPS = ['damage', 'best', 'attacks', 'claimed', 'rankClaimed', 'purchased', 'attackRequests'];
function normalizeWorldBossShape(state) {
  if (!state || typeof state !== 'object') return state;
  for (const day of [state.current, state.previous]) {
    if (!day || typeof day !== 'object') continue;
    for (const key of WORLD_BOSS_MAPS) {
      const v = day[key];
      if (Array.isArray(v)) day[key] = v.length ? { ...v } : {};
      else if (!v || typeof v !== 'object') day[key] = {};
    }
    // attacks[userId] — тоже карта «окно → потрачено».
    for (const [uid, spent] of Object.entries(day.attacks)) {
      if (Array.isArray(spent)) {
        const out = {};
        spent.forEach((n, i) => { if (n !== null && n !== undefined) out[i] = n; });
        day.attacks[uid] = out;
      } else if (!spent || typeof spent !== 'object') {
        day.attacks[uid] = {};
      }
    }
    if (day.ranking !== null && day.ranking !== undefined && !Array.isArray(day.ranking)) {
      const vals = Object.values(day.ranking);
      day.ranking = vals.length ? vals : null;
    }
  }
  return state;
}

function createWorldBossStore(redis, {
  dataKey = WORLD_BOSS_KEY,
  verKey = WORLD_BOSS_VER_KEY,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  jitter = () => Math.random(),
} = {}) {
  let version = 0;
  let syncedJson = null;

  const parse = (raw) => {
    if (!raw) return null;
    try {
      return normalizeWorldBossShape(typeof raw === 'string' ? JSON.parse(raw) : raw);
    } catch { return null; }
  };

  async function readRemote() {
    const [raw, ver] = await Promise.all([redis.get(dataKey), redis.get(verKey)]);
    return { remote: parse(raw), version: parseStorageVersion(ver) };
  }

  /** Свежее состояние из KV, слитое с живой копией инстанса. */
  async function refresh(local) {
    const { remote, version: ver } = await readRemote();
    version = ver;
    if (!remote) return local; // ключа ещё нет — наша копия и есть источник
    // Первое чтение инстанса: своей несохранённой дельты у него быть не может,
    // а вот копия из старого блоба гильдий (миграция) — может. Слить её с KV
    // значило бы посчитать один и тот же урон дважды: база слияния пуста, и
    // дельта-счётчик принял бы ВЕСЬ урон копии за новый. Берём KV как есть.
    if (syncedJson === null) {
      syncedJson = JSON.stringify(remote);
      return remote;
    }
    let synced = null;
    try { synced = JSON.parse(syncedJson); } catch { synced = null; }
    syncedJson = JSON.stringify(remote);
    return (local && typeof local === 'object' && Object.keys(local).length)
      ? mergeWorldBoss(local, remote, synced)
      : remote;
  }

  /**
   * Записать состояние. Возвращает { ok, state } — state это то, что реально
   * лежит в KV (после слияния): вызывающий обязан принять его в живую копию,
   * иначе инстанс продолжит считать от своей версии.
   */
  async function save(state, { retries = 5 } = {}) {
    let payload = state;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const expected = version;
      const saved = await redis.eval(
        GUILD_CAS_LUA, [dataKey, verKey], [String(expected), JSON.stringify(payload)],
      );
      if (Number(saved) === 1) {
        version = expected + 1;
        syncedJson = JSON.stringify(payload);
        return { ok: true, state: payload, version };
      }
      const { remote, version: ver } = await readRemote();
      version = ver;
      let synced = null;
      try { synced = syncedJson ? JSON.parse(syncedJson) : null; } catch { synced = null; }
      payload = remote ? mergeWorldBoss(payload, remote, synced) : payload;
      syncedJson = remote ? JSON.stringify(remote) : syncedJson;
      // Пауза с разбросом: без неё столкнувшиеся инстансы повторяют попытку
      // синхронно и конфликтуют снова. 10-60 мс, растёт с номером попытки.
      await sleep(Math.round((attempt + 1) * 10 * (1 + jitter())));
    }
    return { ok: false, conflict: true, state: payload };
  }

  /**
   * Атомарно применить атаку. Возвращает { ok, state, dealt } либо
   * { ok: false, reason } — вызывающий решает, откатываться на CAS-путь
   * (`reason === 'unsupported'`) или отвечать игроку отказом.
   */
  let luaUnsupported = false;
  async function applyAttack({ userId, damage, date, windowIndex, attacksPerWindow, dotTicksCapped = 0, dotTicksTotal = 0, requestId = '' }) {
    // Скрипт не поддержан этим Redis — второй раз не пробуем: каждая атака
    // платила бы лишним неудачным round-trip'ом.
    if (luaUnsupported) return { ok: false, reason: 'unsupported' };
    let out;
    try {
      out = await redis.eval(
        WORLD_BOSS_ATTACK_LUA,
        [dataKey, verKey],
        [String(userId), String(Math.max(0, Math.round(Number(damage) || 0))),
          String(date), String(windowIndex), String(attacksPerWindow),
          String(Math.max(0, Math.round(Number(dotTicksCapped) || 0))),
          String(Math.max(0, Math.round(Number(dotTicksTotal) || 0))),
          String(requestId || '')],
      );
    } catch (e) {
      const msg = String(e?.message || e);
      // Код ошибки — ТОЛЬКО начало сообщения. Upstash дописывает эхо команды
      // (", command was: [\"eval\",\"<весь текст скрипта>\"]"), а в тексте
      // скрипта есть строки WB_NO_STATE и т.д.: матч по всему сообщению
      // классифицировал честный WB_NO_ATTACKS как 'state', и игроки вместо
      // 429 уходили в CAS-фолбэк, теряющий урон под параллелью (прод, 28.08).
      const head = msg.split(',', 1)[0];
      // Состояния ещё нет / сутки сменились / попытки кончились — это НЕ сбой
      // скрипта: пусть вызывающий пройдёт обычным путём и получит корректный
      // ответ по своей логике.
      if (/WB_NO_STATE|WB_BAD_STATE|WB_NO_CURRENT|WB_DATE_MISMATCH/.test(head)) {
        return { ok: false, reason: 'state', message: msg };
      }
      if (/WB_NO_ATTACKS/.test(head)) return { ok: false, reason: 'no_attacks' };
      // Навсегда отключаем скриптовый путь ТОЛЬКО когда скрипта нет в принципе
      // (Redis без eval). Сетевая ошибка, таймаут или рейт-лимит Upstash —
      // transient'ны; из-за одного такого случая инстанс до конца жизни уходил
      // на CAS-путь, который теряет урон под параллельными атаками.
      if (/unknown command|NOSCRIPT|not supported/i.test(head)) luaUnsupported = true;
      console.warn('⚠️  worldBoss applyAttack (эта атака — CAS-путь):', msg);
      return { ok: false, reason: 'unsupported', message: msg };
    }
    let parsed = null;
    try { parsed = typeof out === 'string' ? JSON.parse(out) : out; } catch { parsed = null; }
    const state = normalizeWorldBossShape(
      parsed && typeof parsed.state === 'string' ? parse(parsed.state) : parsed?.state,
    );
    if (!state || !state.current) return { ok: false, reason: 'unsupported', message: 'пустой ответ скрипта' };
    version = Number(parsed.version) || version + 1;
    syncedJson = JSON.stringify(state);
    return { ok: true, state, dealt: Number(parsed.dealt) || 0, replay: parsed.replay === true };
  }

  return { refresh, save, readRemote, applyAttack };
}

let worldBossStore = null;
function getWorldBossStore() {
  if (!worldBossStore) worldBossStore = createWorldBossStore(getRedis());
  return worldBossStore;
}

/**
 * Свежее состояние мирового босса из KV, слитое с копией инстанса.
 * В файловом режиме памяти достаточно — инстанс один. Ошибка чтения не должна
 * ронять экран события: возвращаем локальную копию, она просто чуть отстанет.
 */
async function refreshWorldBossState(localWorldBoss) {
  if (!useKv) return localWorldBoss;
  try {
    return await getWorldBossStore().refresh(localWorldBoss);
  } catch (e) {
    console.warn('⚠️  refreshWorldBossState:', e.message);
    return localWorldBoss;
  }
}

/**
 * Сохранить состояние события. Отказ НЕ проглатываем: атака, не доехавшая до
 * KV, — это потерянный урон игрока, честный 503 лучше молчаливой потери.
 */
/**
 * Атомарная атака (быстрый путь). В файловом режиме и при недоступном скрипте
 * возвращает { ok: false, reason }, и вызывающий применяет урон по-старому.
 */
async function applyWorldBossAttack(params) {
  if (!useKv) return { ok: false, reason: 'unsupported' };
  try {
    return await getWorldBossStore().applyAttack(params);
  } catch (e) {
    console.warn('⚠️  applyWorldBossAttack:', e.message);
    return { ok: false, reason: 'unsupported', message: e.message };
  }
}

/**
 * Самопроверка атомарного пути на ЖИВОМ Redis (ключи-времянки, боевое
 * состояние не трогается).
 *
 * Зачем отдельная ручка: окна атаки открыты три часа в сутки, и убедиться, что
 * EVAL со скриптом реально работает на этом Redis (cjson, error_reply), иначе
 * можно было бы только во время окна. Проверяем то, ради чего скрипт и писался:
 * урон применяется, попытки списываются, лимит окна не пробивается.
 */
async function selfCheckWorldBossAtomic() {
  if (!useKv) return { ok: false, reason: 'file-mode' };
  const suffix = `selfcheck:${Date.now()}`;
  const dataKey = `${WORLD_BOSS_KEY}:${suffix}`;
  const verKey = `${WORLD_BOSS_VER_KEY}:${suffix}`;
  const redis = getRedis();
  const store = createWorldBossStore(redis, { dataKey, verKey });
  const date = '1970-01-01';
  const probe = {
    current: {
      date, bossId: 'selfcheck', maxHp: 1000, hp: 1000,
      damage: {}, best: {}, attacks: {}, claimed: {}, rankClaimed: {},
      closed: false, ranking: null,
    },
    previous: null,
    championId: null,
  };
  try {
    await redis.set(dataKey, JSON.stringify(probe));
    await redis.set(verKey, '0');
    const args = { userId: 'probe', damage: 100, date, windowIndex: 0, attacksPerWindow: 2 };
    const first = await store.applyAttack(args);
    const second = await store.applyAttack(args);
    const third = await store.applyAttack(args);
    const after = (await store.readRemote()).remote;
    const cur = after?.current || {};
    return {
      ok: !!(first.ok && second.ok && !third.ok && third.reason === 'no_attacks'
        && cur.damage?.probe === 200 && cur.hp === 800),
      atomic: !!first.ok,
      damage: cur.damage?.probe ?? null,
      hp: cur.hp ?? null,
      attemptsGuard: third.reason || null,
      // Реальная ошибка атомарного Lua-пути: на проде третья атака возвращала
      // reason 'state' вместо 'no_attacks, а текст ошибки здесь терялся —
      // без него путь записи чинился бы вслепую.
      thirdMessage: third.message || null,
      secondReason: second.ok ? null : (second.reason || null),
      secondMessage: second.ok ? null : (second.message || null),
      claimedShape: Array.isArray(cur.claimed) ? 'array' : typeof cur.claimed,
      message: first.ok ? null : (first.message || first.reason),
    };
  } catch (e) {
    return { ok: false, reason: 'error', message: e.message };
  } finally {
    try { await redis.del(dataKey, verKey); } catch { /* времянки протухнут сами */ }
  }
}

async function saveWorldBossState(state) {
  if (!useKv) return { ok: true, state };
  const res = await getWorldBossStore().save(state);
  if (!res.ok) {
    const err = new Error('WORLD_BOSS_SAVE_FAILED: состояние события не записано после retry');
    err.code = 'WORLD_BOSS_SAVE_FAILED';
    throw err;
  }
  return res;
}

/**
 * Атомарный дедуп-ключ спавна сундука альянса (SET NX + TTL). Переживает
 * cold start и гонки serverless-инстансов — в отличие от ключей в памяти
 * и guild blob (которые last-write-wins может затереть).
 * @returns {Promise<{ok:boolean, claimed:boolean, alreadyExists?:boolean, degraded?:boolean}>}
 */
function createChestSpawnClaim(redis, { prefix = GUILD_CHEST_SPAWN_PREFIX } = {}) {
  return async function claimChestSpawnKey(key, { ttlSec = 7 * 24 * 60 * 60 } = {}) {
    try {
      const set = await redis.set(prefix + key, '1', { nx: true, ex: Math.floor(ttlSec) });
      if (set === 'OK') return { ok: true, claimed: true };
      return { ok: true, claimed: false, alreadyExists: true };
    } catch (e) {
      console.error('⚠️  claimChestSpawnKey:', e.message);
      // KV недоступен — деградируем до прежнего best-effort (ключи в blob).
      return { ok: true, claimed: true, degraded: true };
    }
  };
}

async function claimGuildChestSpawn(key, opts) {
  if (!useKv || !key) return { ok: true, claimed: true, degraded: !useKv };
  return createChestSpawnClaim(getRedis())(key, opts);
}

// ── Атомарный claim убийства рейд-босса альянса (SET NX + TTL) ──
// Два serverless-инстанса могут одновременно добить босса (оба видели
// boss.active=true и вошли в ветку boss.hp <= 0), а mergeGuildBoss сливает
// hp-дельты и active без конфликта — kill-награда раздавалась ВСЕМ участникам
// damageLog дважды. Per-user KV-lock здесь не помогает: атакуют РАЗНЫЕ игроки.
// Поэтому перед раздачей наград берём дедуп-ключ на цикл босса: кто claim
// не взял — сохраняет только свой урон, наград не раздаёт.
const GUILD_BOSS_KILL_PREFIX = 'aob:guild:bossKill:';
// File-mode (локальная разработка без KV): процесс один, а гонка возможна
// только на ОДНОМ объекте босса в памяти (два запроса одного процесса делят
// guild blob). Поэтому claim — WeakSet по ссылке на boss: check-and-add
// синхронен (до первого await в раздаче наград), а новый цикл/свежая копия
// босса — новый объект, который ложно не блокируется прошлым claim'ом.
// Строковый Set — фолбэк, если ссылку на объект не передали.
const localBossKillClaimRefs = new WeakSet();
const localBossKillClaimKeys = new Set();
const LOCAL_BOSS_KILL_CLAIMS_CAP = 5000;

function localClaimBossKill(key, bossRef) {
  if (bossRef && typeof bossRef === 'object') {
    if (localBossKillClaimRefs.has(bossRef)) return false;
    localBossKillClaimRefs.add(bossRef);
    return true;
  }
  if (localBossKillClaimKeys.has(key)) return false;
  if (localBossKillClaimKeys.size >= LOCAL_BOSS_KILL_CLAIMS_CAP) {
    localBossKillClaimKeys.delete(localBossKillClaimKeys.values().next().value);
  }
  localBossKillClaimKeys.add(key);
  return true;
}

function localReleaseBossKill(key, bossRef) {
  if (bossRef && typeof bossRef === 'object') localBossKillClaimRefs.delete(bossRef);
  localBossKillClaimKeys.delete(key);
}

function createBossKillClaim(redis, { prefix = GUILD_BOSS_KILL_PREFIX } = {}) {
  return async function claimBossKillKey(key, { ttlSec = 8 * 24 * 60 * 60 } = {}) {
    try {
      const set = await redis.set(prefix + key, '1', { nx: true, ex: Math.floor(ttlSec) });
      if (set === 'OK') return { ok: true, claimed: true };
      return { ok: true, claimed: false, alreadyExists: true };
    } catch (e) {
      console.error('⚠️  claimBossKillKey:', e.message);
      // KV недоступен — деградируем до прежнего поведения (выплатить), иначе
      // убийство босса вообще не оплачивалось бы при сбое KV.
      return { ok: true, claimed: true, degraded: true };
    }
  };
}

/**
 * @param {string} guildId
 * @param {number|string} cycle — цикл рейд-босса (boss.cycle); внутри цикла
 *   босс умирает один раз (hp=0 не реактивируется), поэтому пары гильдия+цикл
 *   достаточно. TTL 8 суток перекрывает 7-дневный цикл.
 * @param {{bossRef?: object, ttlSec?: number}} [opts] — bossRef: живая ссылка
 *   на объект босса для file-mode (WeakSet, см. выше).
 */
async function claimGuildBossKill(guildId, cycle, { bossRef, ttlSec } = {}) {
  const key = `${guildId}:${cycle}`;
  if (!useKv) {
    return localClaimBossKill(key, bossRef)
      ? { ok: true, claimed: true, mode: 'local' }
      : { ok: true, claimed: false, alreadyExists: true, mode: 'local' };
  }
  return createBossKillClaim(getRedis())(key, { ttlSec });
}

/**
 * Освобождение claim'а: запрос взял его, но упал ДО персиста (503). Без
 * release ключ остался бы, а босс в KV — живым/неоплаченным: kill-награда
 * цикла не выплачивалась бы никому. Вызывать ТОЛЬКО при финальной ошибке
 * запроса — после удачного save claim обязан остаться.
 */
async function releaseGuildBossKill(guildId, cycle, { bossRef } = {}) {
  const key = `${guildId}:${cycle}`;
  if (!useKv) {
    localReleaseBossKill(key, bossRef);
    return { ok: true, mode: 'local' };
  }
  try {
    await getRedis().del(GUILD_BOSS_KILL_PREFIX + key);
    return { ok: true };
  } catch (e) {
    console.error('⚠️  releaseGuildBossKill:', e.message);
    return { ok: false };
  }
}

// ── Режим обслуживания — общий флаг на все инстансы. На Vercel процессы не
// разделяют память, поэтому состояние живёт в KV; без KV (локально) хватает
// процессной переменной. ──
/**
 * Служебные значения сервера (не игровые данные): версия баланса и подобное.
 * Отдельный ключ, чтобы миграции не лезли в профили игроков.
 */
const META_KEY = 'aob:meta';
const META_FILE = path.join(path.dirname(LOCAL_DATA_FILE), 'server-meta.json');
let localMeta = null;

function readLocalMeta() {
  if (localMeta) return localMeta;
  try {
    localMeta = JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
  } catch { localMeta = {}; }
  return localMeta;
}

async function loadMeta(key) {
  if (!useKv) return readLocalMeta()[key] ?? null;
  try {
    const data = await getRedis().hget(META_KEY, key);
    return data ?? null;
  } catch (e) {
    console.error('⚠️  loadMeta:', e.message);
    return null;
  }
}

async function saveMeta(key, value) {
  if (!useKv) {
    const meta = { ...readLocalMeta(), [key]: value };
    localMeta = meta;
    try {
      fs.writeFileSync(META_FILE, JSON.stringify(meta));
      return { ok: true, mode: 'local' };
    } catch (e) {
      console.error('⚠️  saveMeta:', e.message);
      return { ok: false, mode: 'local' };
    }
  }
  try {
    await getRedis().hset(META_KEY, { [key]: value });
    return { ok: true, mode: 'kv' };
  } catch (e) {
    console.error('⚠️  saveMeta:', e.message);
    return { ok: false, mode: 'kv' };
  }
}

const MAINTENANCE_KEY = 'aob:maintenance';
const MAINTENANCE_FILE = path.join(path.dirname(LOCAL_DATA_FILE), 'maintenance.json');
let localMaintenance = null;

/**
 * Строгое чтение maintenance-блоба: ошибка чтения БРОСАЕТСЯ, а не маскируется
 * под «блоба нет». Нужно при старте: «блоба нет» (кнопку беты не нажимали —
 * дефолтная эпоха окончательна) и «не смогли прочитать» (override возможен —
 * сезонные сбросы надо отложить) — принципиально разные исходы.
 */
async function loadMaintenanceBlobStrict() {
  if (!useKv) {
    // Читаем файл каждый раз: флаг должен переживать рестарт и быть виден
    // другим процессам. Отсутствующий файл — это честное «блоба нет» (null),
    // а не ошибка: в файловом режиме override'у больше негде жить.
    try {
      localMaintenance = JSON.parse(fs.readFileSync(MAINTENANCE_FILE, 'utf8'));
    } catch (e) {
      if (e && e.code === 'ENOENT') localMaintenance = null;
      else throw e;
    }
    return localMaintenance;
  }
  const redis = getRedis();
  const data = await redis.get(MAINTENANCE_KEY);
  if (!data) return null;
  return typeof data === 'string' ? JSON.parse(data) : data;
}

async function loadMaintenanceBlob() {
  try {
    return await loadMaintenanceBlobStrict();
  } catch (e) {
    console.error('⚠️  loadMaintenanceBlob:', e.message);
    return null;
  }
}

/**
 * Ручные места в таблицах закрытия сезона: { pvp: [userId, ...],
 * prosperity: [...] }. Владелец закрепляет игрока за местом, когда знает то,
 * чего нет в данных (спорный бой, компенсация). Порядок в массиве и есть
 * порядок мест; остальные игроки идут следом по своим очкам.
 */
const SEASON_PINS_KEY = 'aob:season-pins';
const SEASON_PINS_FILE = path.join(path.dirname(LOCAL_DATA_FILE), 'season-pins.json');

async function loadSeasonPinsBlob() {
  if (!useKv) {
    try { return JSON.parse(fs.readFileSync(SEASON_PINS_FILE, 'utf8')); } catch { return null; }
  }
  try {
    const redis = getRedis();
    const data = await redis.get(SEASON_PINS_KEY);
    if (!data) return null;
    return typeof data === 'string' ? JSON.parse(data) : data;
  } catch (e) {
    console.error('⚠️  loadSeasonPinsBlob:', e.message);
    return null;
  }
}

async function saveSeasonPinsBlob(state) {
  const payload = { ...state, _savedAt: Date.now() };
  if (!useKv) {
    try {
      fs.writeFileSync(SEASON_PINS_FILE, JSON.stringify(payload));
    } catch (e) {
      console.error('⚠️  saveSeasonPinsBlob:', e.message);
      return { ok: false, mode: 'local' };
    }
    return { ok: true, mode: 'local' };
  }
  const redis = getRedis();
  await redis.set(SEASON_PINS_KEY, payload);
  return { ok: true, mode: 'kv' };
}

/**
 * Замороженный снимок таблиц закрытия сезона.
 *
 * Таблицы собираются из архивов игроков и профилей, которые сброс ещё не
 * тронул, — и то и другое ПЕРЕЗАПИСЫВАЕТСЯ при следующем сбросе (старт беты
 * кладёт свежий архив поверх, и таблица закрытия превращается в таблицу
 * состояния на момент беты). Поэтому перед любым массовым сбросом снимок
 * замораживается сюда: по нему потом раздаются награды.
 */
const SEASON_BOARDS_KEY = 'aob:season-boards';
const SEASON_BOARDS_FILE = path.join(path.dirname(LOCAL_DATA_FILE), 'season-boards.json');

async function loadSeasonBoardsBlob() {
  if (!useKv) {
    try { return JSON.parse(fs.readFileSync(SEASON_BOARDS_FILE, 'utf8')); } catch { return null; }
  }
  try {
    const redis = getRedis();
    const data = await redis.get(SEASON_BOARDS_KEY);
    if (!data) return null;
    return typeof data === 'string' ? JSON.parse(data) : data;
  } catch (e) {
    console.error('⚠️  loadSeasonBoardsBlob:', e.message);
    return null;
  }
}

async function saveSeasonBoardsBlob(state) {
  const payload = { ...state, _savedAt: Date.now() };
  if (!useKv) {
    try {
      fs.writeFileSync(SEASON_BOARDS_FILE, JSON.stringify(payload));
    } catch (e) {
      console.error('⚠️  saveSeasonBoardsBlob:', e.message);
      return { ok: false, mode: 'local' };
    }
    return { ok: true, mode: 'local' };
  }
  const redis = getRedis();
  await redis.set(SEASON_BOARDS_KEY, payload);
  return { ok: true, mode: 'kv' };
}

async function saveMaintenanceBlob(state) {
  const payload = { ...state, _savedAt: Date.now() };
  localMaintenance = payload;
  if (!useKv) {
    try {
      fs.writeFileSync(MAINTENANCE_FILE, JSON.stringify(payload));
    } catch (e) {
      console.error('⚠️  saveMaintenanceBlob:', e.message);
      return { ok: false, mode: 'local' };
    }
    return { ok: true, mode: 'local' };
  }
  const redis = getRedis();
  await redis.set(MAINTENANCE_KEY, payload);
  return { ok: true, mode: 'kv' };
}

// ── Блоб безопасности ──
// Он уходит в KV на КАЖДОМ мутирующем запросе, поэтому здесь два предохранителя:
//  1) не пишем, если содержимое не изменилось (тот же приём, что у гильд-блоба
//     и карточек игрока) — экономия и трафика, и лимита запросов;
//  2) логируем размер при каждой фактической записи и громко предупреждаем при
//     превышении порога: до 1.9.1 блоб дорос до 7,5 МБ (75% лимита Upstash) и
//     мы узнали об этом из письма Upstash, а не из своих логов.
const SECURITY_BLOB_WARN_BYTES = 2 * 1024 * 1024; // 2 МБ — заранее, а не «когда поздно»
// 8 МБ — жёсткий срез хвоста suspiciousEvents: за ним лимит значения Upstash
// (~10 МБ) и падение SET, то есть сохранение прогресса всех игроков.
const SECURITY_BLOB_HARD_BYTES = 8 * 1024 * 1024;
let lastSecurityJson = null; // снимок последней записи (на инстанс, как у гильд-блоба)

/**
 * Рынок игроков — общий блоб (1.9.85).
 *
 * Витрину видят все, поэтому состояние общее, как у мира альянсов. Пишем через
 * CAS: два игрока могут выставить лот одновременно, и простой set затёр бы
 * чужой лот молча. При конфликте версий вызывающий перечитывает и повторяет —
 * потеря лота, за который списали 500K золота, недопустима.
 */
async function loadMarketBlob() {
  if (!useKv) return null;
  try {
    const redis = getRedis();
    const [data, ver] = await Promise.all([redis.get(MARKET_KEY), redis.get(MARKET_VER_KEY)]);
    if (!data) return { state: null, version: parseStorageVersion(ver) };
    const parsed = typeof data === 'string' ? JSON.parse(data) : data;
    return { state: parsed, version: parseStorageVersion(ver) };
  } catch (e) {
    console.error('⚠️  loadMarketBlob:', e.message);
    return null;
  }
}

/**
 * Записать состояние рынка, если версия в KV не изменилась.
 * @returns {{ok:boolean, version?:number, conflict?:boolean}}
 */
async function saveMarketBlob(state, expectedVersion = 0) {
  if (!useKv) return { ok: false, reason: 'no-kv' };
  const redis = getRedis();
  const current = parseStorageVersion(await redis.get(MARKET_VER_KEY));
  if (current !== expectedVersion) return { ok: false, conflict: true, version: current };
  const next = current + 1;
  await redis.set(MARKET_KEY, { ...state, _savedAt: Date.now() });
  await redis.set(MARKET_VER_KEY, next);
  return { ok: true, version: next };
}

async function loadSecurityBlob() {
  if (!useKv) return null;
  try {
    const redis = getRedis();
    const data = await redis.get(SECURITY_KEY);
    if (!data) return null;
    const parsed = typeof data === 'string' ? JSON.parse(data) : data;
    // Схема v1 держала globalResourceLog на 10 000 записей (~5 МБ). Читать его
    // обратно в память нельзя: он тут же уехал бы назад при первом сохранении.
    // См. AGENTS.md §17 — чужая версия схемы = поля нет.
    const { sanitizeSecurityState } = require('./anti-cheat/suspicious-log');
    const { state, legacyCount } = sanitizeSecurityState(parsed);
    if (legacyCount) {
      console.log('[security-blob][migrate-v1]', JSON.stringify({
        droppedResourceLogEntries: legacyCount,
        wasBytes: Buffer.byteLength(JSON.stringify(parsed)),
        nowBytes: Buffer.byteLength(JSON.stringify(state)),
      }));
    }
    return state;
  } catch (e) {
    console.error('⚠️  loadSecurityBlob:', e.message);
    return null;
  }
}

async function saveSecurityBlob(gameSecurity) {
  if (!useKv) return { ok: false };
  const redis = getRedis();
  // Буфер журнала — состояние процесса, в блоб не попадает (он уже слит в LIST).
  const { pendingResourceLog, globalResourceLog, _savedAt, ...persisted } = gameSecurity || {};
  let json = JSON.stringify(persisted);
  if (json === lastSecurityJson) return { ok: true, unchanged: true };

  let bytes = Buffer.byteLength(json);
  // Жёсткий предохранитель: лимит значения Upstash ~10 МБ, при пересечении
  // падает SET — то есть сохранение прогресса ВСЕХ игроков. На подходе к 8 МБ
  // срезаем хвост suspiciousEvents (самое объёмное и самое расходуемое поле:
  // это журнал для разбора, а не рабочее состояние) и ОРЁМ в лог. Критичные
  // флаги (securityBlobVersion, блокировки, профили) не трогаем — они маленькие
  // и без них анти-чит ослепнет. Срез идёт и в память (self-heal), иначе
  // следующий save собрал бы раздутый json заново.
  if (bytes >= SECURITY_BLOB_HARD_BYTES) {
    const events = Array.isArray(persisted.suspiciousEvents) ? persisted.suspiciousEvents : [];
    // unshift кладёт свежие в начало — срезаем с КОНЦА (самые старые).
    let keep = events.length;
    while (keep > 0 && bytes >= SECURITY_BLOB_HARD_BYTES) {
      keep = Math.floor(keep / 2);
      persisted.suspiciousEvents = events.slice(0, keep);
      json = JSON.stringify(persisted);
      bytes = Buffer.byteLength(json);
    }
    console.error('🚨 [security-blob][hard-truncate]', JSON.stringify({
      bytes,
      hardBytes: SECURITY_BLOB_HARD_BYTES,
      eventsKept: keep,
      eventsDropped: events.length - keep,
    }));
    if (gameSecurity && Array.isArray(gameSecurity.suspiciousEvents)) {
      gameSecurity.suspiciousEvents = persisted.suspiciousEvents;
    }
  }
  await redis.set(SECURITY_KEY, { ...persisted, _savedAt: Date.now() });
  lastSecurityJson = json;

  const meta = {
    bytes,
    kb: Math.round(bytes / 1024),
    events: Array.isArray(persisted.suspiciousEvents) ? persisted.suspiciousEvents.length : 0,
    version: persisted.securityBlobVersion || 1,
  };
  if (bytes >= SECURITY_BLOB_WARN_BYTES) {
    console.warn('⚠️  [security-blob][oversized]', JSON.stringify({
      ...meta, warnBytes: SECURITY_BLOB_WARN_BYTES, limitBytes: 10 * 1024 * 1024,
    }));
  } else {
    console.log('[security-blob][write]', JSON.stringify(meta));
  }
  return { ok: true, bytes };
}

// ── Глобальный журнал ресурсов: Redis LIST вместо поля в блобе ──
// RPUSH + LTRIM (как мировой чат): запись стоит ~600 Б независимо от глубины
// журнала, вместо перезаливки всего массива на каждое действие игрока.
const RESOURCE_LOG_KEY = 'aob:security:resource-log';
let localResourceLog = []; // файловый режим (без KV) — как было, в памяти

async function pushResourceLog(entries) {
  const list = (Array.isArray(entries) ? entries : [entries]).filter(Boolean);
  if (!list.length) return { ok: true, pushed: 0 };
  const { RESOURCE_LOG_MAX } = require('./anti-cheat/suspicious-log');
  if (!useKv) {
    localResourceLog.push(...list);
    if (localResourceLog.length > RESOURCE_LOG_MAX) {
      localResourceLog = localResourceLog.slice(-RESOURCE_LOG_MAX);
    }
    return { ok: true, pushed: list.length, mode: 'local' };
  }
  try {
    const redis = getRedis();
    // Одна команда на весь запрос, сколько бы записей в нём ни было.
    await redis.rpush(RESOURCE_LOG_KEY, ...list.map((e) => JSON.stringify(e)));
    await redis.ltrim(RESOURCE_LOG_KEY, -RESOURCE_LOG_MAX, -1);
    return { ok: true, pushed: list.length, mode: 'kv' };
  } catch (e) {
    // Журнал — аудит, а не игровая механика: его сбой не должен ронять запрос.
    console.warn('⚠️  [resource-log][push-failed]', JSON.stringify({ error: e.message, count: list.length }));
    return { ok: false, error: e.message };
  }
}

/** Последние записи журнала (для админ-роута). Фильтр по игроку — по месту. */
async function loadResourceLog({ limit = 100, userId = null } = {}) {
  const n = Math.max(1, Math.min(200, Number(limit) || 100));
  // При фильтре по игроку читаем журнал целиком: его записи почти всегда лежат
  // глубже последних n (журнал общий на всех игроков). Это админ-роут, дёргают
  // его при разборе инцидента, а весь журнал — ~1,2 МБ на капе 2000.
  const { RESOURCE_LOG_MAX } = require('./anti-cheat/suspicious-log');
  const depth = userId ? RESOURCE_LOG_MAX : n;
  let raw;
  if (!useKv) {
    raw = localResourceLog.slice(-depth);
  } else {
    try {
      raw = await getRedis().lrange(RESOURCE_LOG_KEY, -depth, -1);
    } catch (e) {
      console.error('⚠️  loadResourceLog:', e.message);
      return [];
    }
  }
  const parsed = (raw || [])
    .map((r) => {
      if (r == null) return null;
      if (typeof r !== 'string') return r;
      try { return JSON.parse(r); } catch { return null; }
    })
    .filter(Boolean)
    .reverse(); // свежие сверху, как в остальных админ-журналах
  const filtered = userId ? parsed.filter((e) => e.userId === userId) : parsed;
  return filtered.slice(0, n);
}

// ── World chat — a shared, cross-instance message stream. Uses a Redis LIST
// (RPUSH + LTRIM) so concurrent senders never lose each other's messages
// (a read-modify-write blob would drop updates). Local/no-KV mode keeps an
// in-process ring buffer (ephemeral across restarts — fine for dev). ──
const WORLD_CHAT_KEY = 'aob:worldchat';
const WORLD_CHAT_MAX = 80;
let localWorldChat = [];

async function pushWorldChatMessage(msg) {
  if (!useKv) {
    localWorldChat.push(msg);
    if (localWorldChat.length > WORLD_CHAT_MAX) localWorldChat = localWorldChat.slice(-WORLD_CHAT_MAX);
    return { ok: true, mode: 'local' };
  }
  try {
    const redis = getRedis();
    await redis.rpush(WORLD_CHAT_KEY, JSON.stringify(msg));
    await redis.ltrim(WORLD_CHAT_KEY, -WORLD_CHAT_MAX, -1);
    return { ok: true, mode: 'kv' };
  } catch (e) {
    console.error('⚠️  pushWorldChatMessage:', e.message);
    return { ok: false, error: e.message };
  }
}

async function loadWorldChatMessages(limit = 50) {
  const n = Math.max(1, Math.min(WORLD_CHAT_MAX, Number(limit) || 50));
  if (!useKv) return localWorldChat.slice(-n);
  try {
    const redis = getRedis();
    const raw = await redis.lrange(WORLD_CHAT_KEY, -n, -1);
    return (raw || [])
      .map((r) => {
        try { return typeof r === 'string' ? JSON.parse(r) : r; } catch { return null; }
      })
      .filter(Boolean);
  } catch (e) {
    console.error('⚠️  loadWorldChatMessages:', e.message);
    return [];
  }
}

// Real Shop orders — one KV key per order (race-safe; survives serverless
// cold starts so create/confirm/status work across lambda instances).
function shopOrderKey(orderId) {
  return SHOP_ORDER_KEY_PREFIX + String(orderId);
}

async function loadShopOrder(orderId) {
  if (!useKv || !orderId) return null;
  try {
    const data = await getRedis().get(shopOrderKey(orderId));
    if (!data) return null;
    return typeof data === 'string' ? JSON.parse(data) : data;
  } catch (e) {
    console.error('⚠️  loadShopOrder:', e.message);
    return null;
  }
}

function shopUserOrdersKey(userId) {
  return `aob:shop:userorders:${String(userId)}`;
}

// TTL заказа в KV: ~90 суток. Заказ — это запись об ОДНОЙ попытке покупки;
// recovery (reconcile/init) смотрит только на pending-заказы последних дней,
// а исполненные хранить вечно незачем — ключи копятся без уборщика. Каждая
// перезапись (confirm/fulfill) продлевает срок, так что «живой» заказ не
// истечёт посреди оплаты. Индекс txsig (claimPaymentRef) живёт дольше
// (400 суток): он и защищает от повторной траты подписи, когда самого заказа
// уже нет, — ссылка на истёкший заказ безопасна, loadShopOrder вернёт null.
const SHOP_ORDER_TTL_SEC = 90 * 24 * 60 * 60;

async function saveShopOrder(order) {
  if (!useKv || !order?.orderId) return { ok: false };
  try {
    const redis = getRedis();
    await redis.set(shopOrderKey(order.orderId), order, { ex: SHOP_ORDER_TTL_SEC });
    // Maintain a per-user index so a player's orders can be found across
    // serverless instances (the in-memory map is per-lambda + ephemeral). This
    // is what lets a paid-but-unfulfilled order be located and reconciled.
    if (order.userId) {
      await redis.sadd(shopUserOrdersKey(order.userId), order.orderId);
    }
    return { ok: true };
  } catch (e) {
    console.error('⚠️  saveShopOrder:', e.message);
    return { ok: false, error: e.message };
  }
}

function shopTxSigKey(signature) {
  return shopPaymentRefKey('txsig', signature);
}

function shopPaymentRefKey(prefix, ref) {
  return `aob:shop:${prefix}:${String(ref)}`;
}

/**
 * Atomically bind a payment reference to an order (SET NX), namespaced by
 * prefix: 'txsig' for on-chain signatures, 'tgcharge' for Telegram
 * telegram_payment_charge_id. Survives cold starts, unlike the old in-memory
 * scan, so one payment reference can never be spent on two different orders
 * across lambda instances.
 * @returns {Promise<{ok:boolean, orderId:(string|null), conflict?:boolean, alreadyOurs?:boolean, degraded?:boolean, storageError?:boolean, code?:string}>}
 */
async function claimPaymentRef(prefix, ref, orderId, { ttlSec = 400 * 24 * 60 * 60 } = {}) {
  if (!useKv || !ref || !orderId) return { ok: true, orderId, degraded: !useKv };
  try {
    const redis = getRedis();
    const key = shopPaymentRefKey(prefix, ref);
    const set = await redis.set(key, String(orderId), { nx: true, ex: Math.floor(ttlSec) });
    if (set === 'OK') return { ok: true, orderId: String(orderId) };
    const existing = await redis.get(key);
    const owner = existing != null ? String(existing) : null;
    if (owner === String(orderId)) return { ok: true, orderId: owner, alreadyOurs: true };
    return { ok: false, conflict: true, orderId: owner };
  } catch (e) {
    console.error('⚠️  claimPaymentRef:', e.message);
    // Fail-closed: при сбое Redis нельзя узнать, не привязан ли этот платёжный
    // ref к ДРУГОМУ заказу на другом инстансе — пропуск (прежний degraded)
    // позволял потратить одну подпись/charge id дважды. Отказ безопасен:
    // on-chain платёж не теряется, заказ подтвердится повтором или recovery.
    // conflict: true оставлен, чтобы существующие вызовы вида
    // `if (!claim.ok && claim.conflict)` тоже отклоняли операцию; storageError
    // позволяет вызывающему отличить сбой хранилища от честного конфликта.
    return {
      ok: false,
      conflict: true,
      orderId: null,
      storageError: true,
      code: 'PAYMENT_REF_STORAGE_UNAVAILABLE',
    };
  }
}

async function claimTxSignature(signature, orderId, opts) {
  return claimPaymentRef('txsig', signature, orderId, opts);
}

/** Which order owns this payment reference (KV index; null when unknown). */
async function loadOrderIdByPaymentRef(prefix, ref) {
  if (!useKv || !ref) return null;
  try {
    const v = await getRedis().get(shopPaymentRefKey(prefix, ref));
    return v != null ? String(v) : null;
  } catch (e) {
    console.error('⚠️  loadOrderIdByPaymentRef:', e.message);
    return null;
  }
}

async function loadOrderIdByTxSignature(signature) {
  return loadOrderIdByPaymentRef('txsig', signature);
}

/** All orderIds recorded for a user (via the per-user index). */
async function listUserOrderIds(userId) {
  if (!useKv || !userId) return [];
  try {
    const ids = await getRedis().smembers(shopUserOrdersKey(userId));
    return Array.isArray(ids) ? ids : [];
  } catch (e) {
    console.error('⚠️  listUserOrderIds:', e.message);
    return [];
  }
}

/**
 * Bounded SCAN of all shop-order keys — a one-time fallback to locate orders
 * created before the per-user index existed (recovery of legacy paid orders).
 * @returns {Promise<string[]>} orderIds
 */
async function scanShopOrderIds({ max = 1000 } = {}) {
  if (!useKv) return [];
  try {
    const redis = getRedis();
    const ids = [];
    let cursor = '0';
    do {
      const [next, keys] = await redis.scan(cursor, { match: `${SHOP_ORDER_KEY_PREFIX}*`, count: 200 });
      cursor = next;
      for (const k of keys || []) {
        const id = String(k).slice(SHOP_ORDER_KEY_PREFIX.length);
        if (id) ids.push(id);
        if (ids.length >= max) return ids;
      }
    } while (cursor !== '0');
    return ids;
  } catch (e) {
    console.error('⚠️  scanShopOrderIds:', e.message);
    return [];
  }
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
  // saveUser атомарно пишет каждый профиль И его id в индекс (SADD внутри Lua),
  // поэтому отдельный bulk-sadd не нужен. Флаг ставим ТОЛЬКО после полного успеха:
  // раньше индексная запись была best-effort, флаг ставился всегда — при сбое
  // индекс оставался пустым навсегда, а миграция не повторялась.
  await Promise.all(ids.map((id) => saveUser(id, users[id])));
  await redis.set('aob:migrated_per_player', '1');
  return true;
}

/**
 * Save full snapshot — local file OR per-player KV writes.
 */
async function saveGameData(payload, { liveGuilds = null } = {}) {
  const body = { ...payload, savedAt: Date.now(), storageVersion: 2 };

  if (useKv) {
    try {
      const { users, guilds, gameSecurity } = body;
      if (guilds) {
        // Гильд-блоб — ПЕРВЫМ, до профилей, а не в общем Promise.all. Это
        // единственный порядок, на который рассчитана идемпотентность shared-
        // мутаций (markGuildProcessed/readGuildProcessed в донате, апгрейдах,
        // боссе): если blob записан, а профиль упал с STORAGE_CONFLICT, retry
        // находит маркер в ПЕРСИСТИРОВАННОМ blob и применяет только user-side
        // часть. Обратный порядок давал худший сценарий: профиль сохранён
        // (списание + replay-кэш), blob — нет → ретрай с тем же requestId
        // читал replay-кэш из профиля и возвращал ФЕЙКОВЫЙ 200 «донат прошёл»,
        // а казна в KV оставалась нулевой («ресурсы альянса обнуляются»).
        const r = await saveGuildsBlob(guilds, { liveGuilds });
        if (!r?.ok) {
          // Полный провал записи blob после retry — ошибка наверх ДО записи
          // профилей: молча устаревший blob хуже — после cold start босс
          // «воскресал» и rewardAll выдавался повторно. persistMiddleware /
          // respondPersistError ответят клиенту честным 503, ретрай повторит
          // операцию целиком (профиль ещё не тронут записью).
          const err = new Error('GUILD_BLOB_SAVE_FAILED: guild blob не записан после retry');
          err.code = 'GUILD_BLOB_SAVE_FAILED';
          throw err;
        }
      }
      const saves = [];
      if (users) {
        for (const [id, u] of Object.entries(users)) {
          saves.push(saveUser(id, u));
        }
      }
      if (gameSecurity) {
        // Журнал ресурсов — отдельным RPUSH'ем, до записи блоба: буфер
        // забирается один раз, повторной записи тех же строк не будет.
        const { takePendingResourceLog } = require('./anti-cheat/suspicious-log');
        const pending = takePendingResourceLog(gameSecurity);
        if (pending.length) saves.push(pushResourceLog(pending));
        saves.push(saveSecurityBlob(gameSecurity));
      }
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
    let existing = null;
    if (fs.existsSync(LOCAL_DATA_FILE)) {
      existing = JSON.parse(fs.readFileSync(LOCAL_DATA_FILE, 'utf8'));
    }

    const mergedUsers = {
      ...(existing?.users || {}),
      ...(body.users || {}),
    };
    for (const u of Object.values(mergedUsers)) {
      if (u && typeof u === 'object') {
        u._storageVersion = (u._storageVersion || 0) + 1;
        u._savedAt = Date.now();
      }
    }

    // Файловый режим: журнал ресурсов тоже уходит из монолита (в localResourceLog),
    // чтобы локальная и прод-схема не разъезжались.
    let fileSecurity = body.gameSecurity ?? existing?.gameSecurity ?? null;
    if (fileSecurity) {
      const { takePendingResourceLog, sanitizeSecurityState } = require('./anti-cheat/suspicious-log');
      const pending = takePendingResourceLog(body.gameSecurity);
      if (pending.length) await pushResourceLog(pending);
      fileSecurity = sanitizeSecurityState(fileSecurity).state;
    }

    const fileBody = {
      users: mergedUsers,
      guilds: body.guilds ?? existing?.guilds ?? {},
      gameSecurity: fileSecurity,
      savedAt: Date.now(),
      storageVersion: 2,
    };
    /**
     * Запись АТОМАРНАЯ: сначала во временный файл, потом rename поверх.
     *
     * Прямой writeFileSync поверх существующего файла не усекает его до новой
     * длины в тех случаях, когда запись оборвалась, — и если новое сохранение
     * короче прежнего, в конце остаётся ХВОСТ старого. Файл перестаёт быть
     * валидным JSON («Unexpected non-whitespace character after JSON»), сервер
     * больше не может ни прочитать, ни записать прогресс, а игроки видят
     * «Не удалось загрузить сохранение». Ровно это и случилось 2026-08-10:
     * 229 профилей уцелели только потому, что целый документ лежал в начале.
     *
     * rename в пределах одной ФС атомарен: читатель видит либо старый файл
     * целиком, либо новый целиком, но никогда — их склейку.
     */
    const tmpFile = `${LOCAL_DATA_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(fileBody), 'utf8');
    fs.renameSync(tmpFile, LOCAL_DATA_FILE);
    return { ok: true, mode: 'file', path: LOCAL_DATA_FILE };
  } catch (e) {
    console.error('⚠️  saveGameData file:', e.message);
    throw e;
  }
}

/**
 * Load all users for cold start.
 *
 * На KV монолит (`age-of-blood:game-data`) больше НЕ читаем по умолчанию: это
 * блоб со всеми игроками, он давно перерос лимит Upstash 10 МБ, чтение падало и
 * холодный старт всё равно получал «Прогресс загружен (kv): 0 игрок(ов)». Профили
 * авторитетно живут в per-player ключах и подгружаются по запросу (findUser), так
 * что греть память всей базой на старте не нужно и вредно.
 *
 * Разовая миграция со монолита: AOB_MIGRATE_MONOLITH_ON_STARTUP=1.
 * Локальный файловый режим не менялся — там монолит и есть хранилище.
 */
const MIGRATE_MONOLITH_ON_STARTUP = process.env.AOB_MIGRATE_MONOLITH_ON_STARTUP === '1';

async function loadAllUsersForStartup() {
  if (useKv && !MIGRATE_MONOLITH_ON_STARTUP) {
    const [guilds, gameSecurity] = await Promise.all([loadGuildsBlob(), loadSecurityBlob()]);
    return { users: {}, guilds: guilds || {}, gameSecurity: gameSecurity || null };
  }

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

// Sequential, human-friendly player numbers. New guests get guest_100001,
// guest_100002, … instead of a random hex string. KV uses an atomic INCR; the
// local file mode falls back to an in-process counter seeded above the current
// player count. The guest_ prefix is kept (guest-auth/secret logic depends on it).
const PLAYER_SEQ_KEY = 'aob:player:seq';
// Base is 8 digits so minted ids (guest_10000001, …) have >=8 chars after the
// `guest_` prefix and pass isValidGuestUserId's /^guest_[...]{8,80}$/ check —
// otherwise /api/init would 400 the returning player and the game wouldn't load.
const PLAYER_SEQ_BASE = 10000000;
let localPlayerSeq = null;
async function mintPlayerId(existingCount = 0) {
  if (useKv) {
    try {
      const n = await getRedis().incr(PLAYER_SEQ_KEY);
      return `guest_${PLAYER_SEQ_BASE + Number(n)}`;
    } catch (e) {
      console.error('⚠️  mintPlayerId KV incr failed, using local counter:', e.message);
    }
  }
  if (localPlayerSeq === null) localPlayerSeq = PLAYER_SEQ_BASE + Math.max(0, existingCount);
  localPlayerSeq += 1;
  return `guest_${localPlayerSeq}`;
}

// ── Username → userId index (case-insensitive; caller passes the lowercased name). ──
async function setUsernameIndex(lower, userId) {
  if (!useKv || !lower || !userId) return { ok: false, mode: 'skip' };
  const redis = getRedis();
  await redis.set(`${USERNAME_INDEX_PREFIX}${lower}`, String(userId));
  return { ok: true, mode: 'kv' };
}

async function getUserIdByUsername(lower) {
  if (!useKv || !lower) return null;
  try {
    const redis = getRedis();
    const id = await redis.get(`${USERNAME_INDEX_PREFIX}${lower}`);
    return id != null ? String(id) : null;
  } catch (e) {
    console.error('⚠️  getUserIdByUsername:', e.message);
    return null;
  }
}

// ── Email → userId index (case-insensitive; caller passes the lowercased email).
// Email is the unique login identity (one account per email). Local/no-KV mode is
// a no-op returning null; the caller falls back to scanning the in-memory users. ──
async function setEmailIndex(lower, userId) {
  if (!useKv || !lower || !userId) return { ok: false, mode: 'skip' };
  const redis = getRedis();
  await redis.set(`${EMAIL_INDEX_PREFIX}${lower}`, String(userId));
  return { ok: true, mode: 'kv' };
}

async function getUserIdByEmail(lower) {
  if (!useKv || !lower) return null;
  try {
    const redis = getRedis();
    const id = await redis.get(`${EMAIL_INDEX_PREFIX}${lower}`);
    return id != null ? String(id) : null;
  } catch (e) {
    console.error('⚠️  getUserIdByEmail:', e.message);
    return null;
  }
}

// Remove a stale email → userId index key (e.g. after a user changes their
// email). No-op in local/no-KV mode. Best-effort: never throws.
async function deleteEmailIndex(lower) {
  if (!useKv || !lower) return { ok: true, mode: 'local' };
  try {
    await getRedis().del(`${EMAIL_INDEX_PREFIX}${lower}`);
    return { ok: true, mode: 'kv' };
  } catch (e) {
    console.error('⚠️  deleteEmailIndex:', e.message);
    return { ok: false, error: e.message };
  }
}

// ── /start-приветствие бота: file_id картинки, которую Telegram один раз
// принял по прямому URL, переиспользуется дальше — не тянуть картинку с
// нашего сайта заново на каждый /start. Один ключ на всех игроков, не per-user. ──
async function setStartPhotoFileId(fileId) {
  if (!useKv || !fileId) return { ok: false, mode: 'skip' };
  const redis = getRedis();
  await redis.set(TG_START_PHOTO_FILE_ID_KEY, String(fileId));
  return { ok: true, mode: 'kv' };
}

async function getStartPhotoFileId() {
  if (!useKv) return null;
  try {
    const redis = getRedis();
    const id = await redis.get(TG_START_PHOTO_FILE_ID_KEY);
    return id != null ? String(id) : null;
  } catch (e) {
    console.error('⚠️  getStartPhotoFileId:', e.message);
    return null;
  }
}

// ── Лидерборды в Redis ZSET ──
// score = метрика рейтинга, member = userId. Топ-N читается за O(log N + N)
// без полного скана игроков (smembers + mget всех). Ключи: aob:lb:<board>.
// Локально (без KV) — in-memory fallback с той же семантикой: сортировка по
// score desc, при равном score — member desc (как ZREVRANGE в Redis).
const LB_ZSET_PREFIX = 'aob:lb:';
const localLeaderboardZsets = new Map(); // board → Map(member → score)

function lbZsetKey(board) {
  return `${LB_ZSET_PREFIX}${board}`;
}

function localZset(board) {
  let z = localLeaderboardZsets.get(board);
  if (!z) {
    z = new Map();
    localLeaderboardZsets.set(board, z);
  }
  return z;
}

function sortedLocalEntries(z) {
  return [...z.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
}

/** Upsert member→score в борт. Best-effort: не бросает, возвращает {ok}. */
async function zaddLeaderboard(board, member, score) {
  if (!board || member == null || !Number.isFinite(Number(score))) return { ok: false };
  const m = String(member);
  const s = Number(score);
  if (!useKv) {
    localZset(board).set(m, s);
    return { ok: true, mode: 'local' };
  }
  try {
    await getRedis().zadd(lbZsetKey(board), { score: s, member: m });
    return { ok: true, mode: 'kv' };
  } catch (e) {
    console.error('⚠️  zaddLeaderboard:', e.message);
    return { ok: false, error: e.message };
  }
}

async function zremLeaderboard(board, member) {
  if (!board || member == null) return { ok: false };
  const m = String(member);
  if (!useKv) {
    const z = localLeaderboardZsets.get(board);
    if (z) z.delete(m);
    return { ok: true, mode: 'local' };
  }
  try {
    await getRedis().zrem(lbZsetKey(board), m);
    return { ok: true, mode: 'kv' };
  } catch (e) {
    console.error('⚠️  zremLeaderboard:', e.message);
    return { ok: false, error: e.message };
  }
}

/** Топ-N борта: [{ member, score }] по убыванию score. */
async function ztopLeaderboard(board, limit = 50) {
  const n = Math.max(1, Math.min(1000, Number(limit) || 50));
  if (!useKv) {
    const z = localLeaderboardZsets.get(board);
    if (!z) return [];
    return sortedLocalEntries(z).slice(0, n).map(([member, score]) => ({ member, score }));
  }
  try {
    const raw = await getRedis().zrange(lbZsetKey(board), 0, n - 1, { rev: true, withScores: true });
    const out = [];
    for (let i = 0; i + 1 < raw.length; i += 2) {
      out.push({ member: String(raw[i]), score: Number(raw[i + 1]) });
    }
    return out;
  } catch (e) {
    console.error('⚠️  ztopLeaderboard:', e.message);
    return [];
  }
}

async function zscoreLeaderboard(board, member) {
  if (!board || member == null) return null;
  const m = String(member);
  if (!useKv) {
    const z = localLeaderboardZsets.get(board);
    return z && z.has(m) ? z.get(m) : null;
  }
  try {
    const s = await getRedis().zscore(lbZsetKey(board), m);
    return s == null ? null : Number(s);
  } catch (e) {
    console.error('⚠️  zscoreLeaderboard:', e.message);
    return null;
  }
}

/** Ранг member'а (0-based, по убыванию score); null если не в борте. */
async function zrankLeaderboard(board, member) {
  if (!board || member == null) return null;
  const m = String(member);
  if (!useKv) {
    const z = localLeaderboardZsets.get(board);
    if (!z || !z.has(m)) return null;
    const idx = sortedLocalEntries(z).findIndex(([member2]) => member2 === m);
    return idx === -1 ? null : idx;
  }
  try {
    const r = await getRedis().zrevrank(lbZsetKey(board), m);
    return r == null ? null : Number(r);
  } catch (e) {
    console.error('⚠️  zrankLeaderboard:', e.message);
    return null;
  }
}

/**
 * Соседи игрока по борту: `before` позиций выше и `after` ниже (по убыванию
 * score). Нужен подбору соперников арены — 10 выше / 10 ниже по рейтингу без
 * полного скана игроков. Возвращает [{ member, score }] БЕЗ самого игрока.
 * Если игрока в борте нет — берём верхнюю часть борта (новичку показываем топ
 * ближайших, а не пустой список).
 */
async function zaroundLeaderboard(board, member, before = 10, after = 10) {
  const b = Math.max(0, Math.min(100, Number(before) || 0));
  const a = Math.max(0, Math.min(100, Number(after) || 0));
  const me = String(member);
  const slice = (entries, rank) => {
    const from = rank == null ? 0 : Math.max(0, rank - b);
    const to = rank == null ? b + a : rank + a;
    return entries.slice(from, to + 1).filter((e) => e.member !== me);
  };
  if (!useKv) {
    const z = localLeaderboardZsets.get(board);
    if (!z) return [];
    const entries = sortedLocalEntries(z).map(([m, s]) => ({ member: m, score: Number(s) }));
    const rank = entries.findIndex((e) => e.member === me);
    return slice(entries, rank < 0 ? null : rank);
  }
  try {
    const redis = getRedis();
    const rank = await redis.zrevrank(lbZsetKey(board), me);
    const hasRank = rank != null && Number.isFinite(Number(rank));
    const from = hasRank ? Math.max(0, Number(rank) - b) : 0;
    const to = hasRank ? Number(rank) + a : b + a;
    const raw = await redis.zrange(lbZsetKey(board), from, to, { rev: true, withScores: true });
    const out = [];
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const m = String(raw[i]);
      if (m === me) continue;
      out.push({ member: m, score: Number(raw[i + 1]) });
    }
    return out;
  } catch (e) {
    console.error('⚠️  zaroundLeaderboard:', e.message);
    return [];
  }
}

// ── Индекс карточек игроков (компактная проекция для списков и поиска) ──
// Один хеш: поле = userId, значение = JSON карточки (~300-400 Б). Чтение всех
// карточек — один HGETALL на ~100 КБ при 250 игроках вместо 22 МБ профилей.
const PLAYER_CARDS_KEY = 'aob:player:cards';
const localPlayerCards = new Map(); // file-mode / тесты
const PLAYER_CARDS_CACHE_TTL_MS = 15000;
let playerCardsCache = null;
let playerCardsCacheAt = 0;

function invalidatePlayerCardsCache() {
  playerCardsCache = null;
  playerCardsCacheAt = 0;
}

async function savePlayerCard(userId, card) {
  if (!userId || !card) return { ok: false };
  invalidatePlayerCardsCache();
  if (!useKv) { localPlayerCards.set(String(userId), card); return { ok: true, mode: 'local' }; }
  try {
    await getRedis().hset(PLAYER_CARDS_KEY, { [String(userId)]: JSON.stringify(card) });
    return { ok: true, mode: 'kv' };
  } catch (e) {
    console.error('⚠️  savePlayerCard:', e.message);
    return { ok: false, error: e.message };
  }
}

/** Пакетная запись (backfill): один HSET на все поля. */
async function savePlayerCards(cardsById) {
  const entries = Object.entries(cardsById || {});
  if (!entries.length) return { ok: true, count: 0 };
  invalidatePlayerCardsCache();
  if (!useKv) {
    for (const [id, card] of entries) localPlayerCards.set(String(id), card);
    return { ok: true, mode: 'local', count: entries.length };
  }
  try {
    const redis = getRedis();
    // Чанкуем и здесь: HSET на 10k полей — тот же риск по размеру запроса.
    for (let i = 0; i < entries.length; i += 200) {
      const payload = {};
      for (const [id, card] of entries.slice(i, i + 200)) payload[String(id)] = JSON.stringify(card);
      await redis.hset(PLAYER_CARDS_KEY, payload);
    }
    return { ok: true, mode: 'kv', count: entries.length };
  } catch (e) {
    console.error('⚠️  savePlayerCards:', e.message);
    return { ok: false, error: e.message };
  }
}

async function deletePlayerCard(userId) {
  if (!userId) return { ok: false };
  invalidatePlayerCardsCache();
  if (!useKv) { localPlayerCards.delete(String(userId)); return { ok: true, mode: 'local' }; }
  try {
    await getRedis().hdel(PLAYER_CARDS_KEY, String(userId));
    return { ok: true, mode: 'kv' };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/**
 * Профили по списку id — ОДНИМ батчем (внутри чанкуется). Нужен гидрации топа
 * лидербордов: раньше топ-50 читался 50 отдельными loadUser, это ~1,5 с только
 * на round-trip'ах. Возвращает { id → user } (отсутствующие просто пропущены).
 */
async function loadUsersByIds(ids) {
  const list = [...new Set((ids || []).filter(Boolean).map(String))];
  if (!list.length) return {};
  if (!useKv) {
    const out = {};
    for (const id of list) {
      try {
        const u = await loadUser(id);
        if (u) out[id] = u;
      } catch { /* пропускаем */ }
    }
    return out;
  }
  const redis = getRedis();
  const { values } = await mgetUsersChunked(redis, list);
  const out = {};
  list.forEach((id, i) => {
    const data = values[i];
    if (data == null) return;
    try {
      out[id] = typeof data === 'string' ? JSON.parse(data) : data;
    } catch { /* битая запись — пропускаем */ }
  });
  return out;
}

/** Сколько игроков в индексе (SCARD) — дёшево, без чтения профилей. */
async function countIndexedUsers() {
  if (!useKv) return 0;
  try {
    return Number(await getRedis().scard(USER_INDEX_KEY)) || 0;
  } catch {
    return 0;
  }
}

/**
 * Карточки по списку id — ОДИН HMGET. Ради этого карточки и живут в одном хеше:
 * гидрация топ-50 лидерборда стоит ~35 КБ вместо ~15 МБ профилей.
 * Возвращает { id → card } только для найденных.
 */
async function loadPlayerCardsByIds(ids) {
  const list = [...new Set((ids || []).filter(Boolean).map(String))];
  if (!list.length) return {};
  if (!useKv) {
    const out = {};
    for (const id of list) { if (localPlayerCards.has(id)) out[id] = localPlayerCards.get(id); }
    return out;
  }
  try {
    const raw = await getRedis().hmget(PLAYER_CARDS_KEY, ...list);
    const out = {};
    // hmget отдаёт массив в порядке ключей; у Upstash значения уже распарсены,
    // если писались объектом — поддерживаем оба варианта.
    const values = Array.isArray(raw) ? raw : list.map((id) => raw?.[id]);
    list.forEach((id, i) => {
      const v = values[i];
      if (v == null) return;
      try { out[id] = typeof v === 'string' ? JSON.parse(v) : v; } catch { /* битая карточка */ }
    });
    return out;
  } catch (e) {
    console.error('⚠️  loadPlayerCardsByIds:', e.message);
    return {};
  }
}

/** Все карточки: { id → card }. null — индекса нет (нужен фолбэк на профили). */
async function loadAllPlayerCards() {
  const now = Date.now();
  if (playerCardsCacheAt !== 0 && now - playerCardsCacheAt < PLAYER_CARDS_CACHE_TTL_MS) {
    return playerCardsCache;
  }
  if (!useKv) {
    const out = localPlayerCards.size ? Object.fromEntries(localPlayerCards) : null;
    playerCardsCache = out;
    playerCardsCacheAt = now;
    return out;
  }
  try {
    const raw = await getRedis().hgetall(PLAYER_CARDS_KEY);
    if (!raw || !Object.keys(raw).length) {
      playerCardsCache = null;
      playerCardsCacheAt = now;
      return null;
    }
    const out = {};
    for (const [id, value] of Object.entries(raw)) {
      try {
        out[id] = typeof value === 'string' ? JSON.parse(value) : value;
      } catch { /* битая карточка — пропускаем, профиль всё равно авторитетен */ }
    }
    playerCardsCache = Object.keys(out).length ? out : null;
    playerCardsCacheAt = now;
    return playerCardsCache;
  } catch (e) {
    console.error('⚠️  loadAllPlayerCards:', e.message);
    return null;
  }
}

// Отметка «борт уже наполнен разовым backfill». Нужна для НОВЫХ бортов: ленивая
// миграция запускалась только при zcard===0, а свежий борт успевает набрать пару
// member'ов от обычных сохранений — и тогда backfill не срабатывает никогда, борт
// навсегда остаётся с горстью игроков вместо всей базы (так и вышло с бортом pvp
// сразу после деплоя). Ratio-эвристику применять нельзя: у aphrodites/prosperity
// участников мало законно.
const LB_BACKFILL_FLAG_PREFIX = 'aob:lb:backfilled:';
const localBackfilledBoards = new Set();

async function isLeaderboardBackfilled(board) {
  if (!board) return true;
  if (!useKv) return localBackfilledBoards.has(board);
  try {
    return !!(await getRedis().get(`${LB_BACKFILL_FLAG_PREFIX}${board}`));
  } catch {
    return true; // KV недоступен — не устраиваем backfill наугад
  }
}

async function markLeaderboardBackfilled(board) {
  if (!board) return { ok: false };
  if (!useKv) { localBackfilledBoards.add(board); return { ok: true, mode: 'local' }; }
  try {
    await getRedis().set(`${LB_BACKFILL_FLAG_PREFIX}${board}`, String(Date.now()));
    return { ok: true, mode: 'kv' };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

async function zcardLeaderboard(board) {
  if (!board) return 0;
  if (!useKv) {
    const z = localLeaderboardZsets.get(board);
    return z ? z.size : 0;
  }
  try {
    return Number(await getRedis().zcard(lbZsetKey(board))) || 0;
  } catch (e) {
    console.error('⚠️  zcardLeaderboard:', e.message);
    return 0;
  }
}

/** Полностью очистить один борт (миграции, админка, тесты). */
async function zclearLeaderboard(board) {
  if (!board) return { ok: false };
  if (!useKv) {
    localLeaderboardZsets.delete(board);
    return { ok: true, mode: 'local' };
  }
  try {
    await getRedis().del(lbZsetKey(board));
    return { ok: true, mode: 'kv' };
  } catch (e) {
    console.error('⚠️  zclearLeaderboard:', e.message);
    return { ok: false, error: e.message };
  }
}

// Вычистить member'а из всех ZSET-бордов (KV: SCAN по aob:lb:*, best-effort).
async function zremFromAllLeaderboards(member) {
  if (member == null) return;
  const m = String(member);
  if (!useKv) {
    for (const z of localLeaderboardZsets.values()) z.delete(m);
    return;
  }
  try {
    const redis = getRedis();
    let cursor = '0';
    do {
      const [next, keys] = await redis.scan(cursor, { match: `${LB_ZSET_PREFIX}*`, count: 100 });
      cursor = next;
      for (const k of keys || []) {
        try { await redis.zrem(k, m); } catch { /* ignore */ }
      }
    } while (cursor !== '0');
  } catch (e) {
    console.error('⚠️  zremFromAllLeaderboards:', e.message);
  }
}

// Delete a single player everywhere (KV per-player key + version + index +
// username index + ZSET-борды). Local file mode: caller removes from the
// users map and saves; ZSET-fallback чистится здесь же.
async function deleteUser(userId, { usernameLower, emailLower } = {}) {
  invalidateAllUsersCache(); // invalidate leaderboard cache
  if (userId) await deletePlayerCard(userId); // карточка не должна пережить аккаунт
  if (!useKv || !userId) {
    if (userId) await zremFromAllLeaderboards(userId);
    return { ok: true, mode: 'local' };
  }
  const redis = getRedis();
  await redis.del(userKey(userId));
  try { await redis.del(userVersionKey(userId)); } catch { /* ignore */ }
  try { await redis.srem(USER_INDEX_KEY, userId); } catch { /* ignore */ }
  try { await zremFromAllLeaderboards(userId); } catch { /* ignore */ }
  if (usernameLower) {
    try { await redis.del(`${USERNAME_INDEX_PREFIX}${usernameLower}`); } catch { /* ignore */ }
  }
  if (emailLower) {
    try { await redis.del(`${EMAIL_INDEX_PREFIX}${emailLower}`); } catch { /* ignore */ }
  }
  return { ok: true, mode: 'kv' };
}

// Wipe ALL players (KV): every per-player key + the index + all username keys +
// the legacy monolith blob + ZSET-борды. Local file mode: caller clears the
// users map + saves; ZSET-fallback чистится здесь же.
async function deleteAllUsers() {
  invalidateAllUsersCache();
  if (!useKv) {
    localLeaderboardZsets.clear();
    return { ok: true, mode: 'local', deleted: 0 };
  }
  const redis = getRedis();
  const ids = (await redis.smembers(USER_INDEX_KEY)) || [];
  for (const id of ids) {
    try { await redis.del(userKey(id)); } catch { /* ignore */ }
    try { await redis.del(userVersionKey(id)); } catch { /* ignore */ }
  }
  try { await redis.del(USER_INDEX_KEY); } catch { /* ignore */ }
  // Индекс карточек и отметки backfill бортов — производные, чистим вместе с базой.
  try { await redis.del(PLAYER_CARDS_KEY); } catch { /* ignore */ }
  invalidatePlayerCardsCache();
  // Delete username index keys via SCAN.
  try {
    let cursor = 0;
    do {
      const [next, keys] = await redis.scan(cursor, { match: `${USERNAME_INDEX_PREFIX}*`, count: 200 });
      cursor = Number(next) || 0;
      if (keys && keys.length) await redis.del(...keys);
    } while (cursor !== 0);
  } catch { /* ignore */ }
  // Delete email index keys via SCAN (email is the unique login identity).
  try {
    let cursor = 0;
    do {
      const [next, keys] = await redis.scan(cursor, { match: `${EMAIL_INDEX_PREFIX}*`, count: 200 });
      cursor = Number(next) || 0;
      if (keys && keys.length) await redis.del(...keys);
    } while (cursor !== 0);
  } catch { /* ignore */ }
  try { await redis.del(GAME_DATA_KEY); } catch { /* ignore */ }
  // Delete leaderboard ZSET keys via SCAN.
  try {
    let cursor = 0;
    do {
      const [next, keys] = await redis.scan(cursor, { match: `${LB_ZSET_PREFIX}*`, count: 200 });
      cursor = Number(next) || 0;
      if (keys && keys.length) await redis.del(...keys);
    } while (cursor !== 0);
  } catch { /* ignore */ }
  return { ok: true, mode: 'kv', deleted: ids.length };
}

module.exports = {
  // Прямой доступ к клиенту нужен модулям со своими структурами (журнал
  // действий админов — список aob:admin:audit). Возвращает null без KV.
  getRedis,
  deleteUser,
  deleteAllUsers,
  loadGameData,
  saveGameData,
  setUsernameIndex,
  getUserIdByUsername,
  setEmailIndex,
  getUserIdByEmail,
  deleteEmailIndex,
  setStartPhotoFileId,
  getStartPhotoFileId,
  loadUser,
  loadAllUsers,
  invalidateAllUsersCache,
  getAllUsersMeta,
  savePlayerCard,
  savePlayerCards,
  deletePlayerCard,
  loadAllPlayerCards,
  loadPlayerCardsByIds,
  invalidatePlayerCardsCache,
  countIndexedUsers,
  loadUsersByIds,
  mintPlayerId,
  saveUser,
  saveUserCas,
  readUserVersion,
  StorageConflictError,
  createGuildBlobStore,
  refreshGuildsBlob,
  refreshWorldBossState,
  saveWorldBossState,
  applyWorldBossAttack,
  selfCheckWorldBossAtomic,
  createWorldBossStore,
  mergeWorldBoss,
  mergeGuildStates,
  createChestSpawnClaim,
  claimGuildChestSpawn,
  createBossKillClaim,
  claimGuildBossKill,
  releaseGuildBossKill,
  loadAllUsersForStartup,
  migrateMonolithToPerPlayer,
  pingStorage,
  getStorageInfo,
  getStorageMode,
  pushWorldChatMessage,
  loadWorldChatMessages,
  pushResourceLog,
  loadResourceLog,
  saveSecurityBlob,
  loadSecurityBlob,
  loadMarketBlob,
  saveMarketBlob,
  SECURITY_BLOB_WARN_BYTES,
  SECURITY_BLOB_HARD_BYTES,
  SHOP_ORDER_TTL_SEC,
  loadMaintenanceBlob,
  loadMaintenanceBlobStrict,
  saveMaintenanceBlob,
  loadSeasonPinsBlob,
  saveSeasonPinsBlob,
  loadSeasonBoardsBlob,
  saveSeasonBoardsBlob,
  loadMeta,
  saveMeta,
  loadShopOrder,
  saveShopOrder,
  listUserOrderIds,
  scanShopOrderIds,
  claimTxSignature,
  loadOrderIdByTxSignature,
  shopPaymentRefKey,
  claimPaymentRef,
  loadOrderIdByPaymentRef,
  zaddLeaderboard,
  zremLeaderboard,
  ztopLeaderboard,
  zaroundLeaderboard,
  isLeaderboardBackfilled,
  markLeaderboardBackfilled,
  zscoreLeaderboard,
  zrankLeaderboard,
  zcardLeaderboard,
  zclearLeaderboard,
  zremFromAllLeaderboards,
  useKv,
  IS_VERCEL,
  GAME_DATA_KEY,
  LOCAL_DATA_FILE,
  userKey,
  userVersionKey,
  userLockKey,
  acquireUserLock,
  releaseUserLock,
};
