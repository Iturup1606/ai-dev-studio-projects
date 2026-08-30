// Блоб безопасности (aob:security) пишется целиком одним SET на каждом
// мутирующем запросе. Лимит значения Upstash ~10 МБ: пересечение = отказ
// записи = прогресс не сохраняется НИ У КОГО. Wave 4: на подходе к 8 МБ
// срезаем хвост suspiciousEvents (расходуемый журнал), а не падаем.
//
// Здесь проверяется контракт среза:
//  1) запись проходит даже при раздутом блобе (раньше был бы отказ Upstash);
//  2) срезаются САМЫЕ СТАРЫЕ события (свежие в начале массива — unshift);
//  3) критичные поля (версия, флаги) не трогаются;
//  4) срез доезжает и до памяти (self-heal), иначе следующий save собрал бы
//     раздутый json заново;
//  5) срабатывание видно в логах отдельным тегом [security-blob][hard-truncate].
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const STORAGE_PATH = require.resolve('../storage');

function makeRedis({ maxRequestBytes = Infinity } = {}) {
  const kv = new Map();
  return {
    kv,
    async set(key, value) {
      const bytes = Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value ?? ''));
      if (bytes > maxRequestBytes) {
        throw new Error(`ERR max request size exceeded. Limit: ${maxRequestBytes} bytes, Actual: ${bytes} bytes`);
      }
      kv.set(key, value);
      return 'OK';
    },
  };
}

function freshStorage(redis) {
  const upstashPath = require.resolve('@upstash/redis', { paths: [path.join(__dirname, '..')] });
  require.cache[upstashPath] = {
    id: upstashPath, filename: upstashPath, loaded: true,
    exports: { Redis: function Redis() { return redis; } },
  };
  process.env.KV_REST_API_URL = 'https://fake.upstash.io';
  process.env.KV_REST_API_TOKEN = 'fake-token';
  delete require.cache[STORAGE_PATH];
  return require(STORAGE_PATH);
}

// Блоб заведомо больше 8 МБ: 10 событий по ~1 МБ. Свежие — в начале (как
// кладёт logSuspiciousEvent через unshift).
function fatGameSecurity() {
  return {
    securityBlobVersion: 2,
    // Критичный флаг анти-чита — срез его трогать не должен.
    bans: { guest_cheater: { reason: 'autoclicker', at: 1780000000000 } },
    suspiciousEvents: Array.from({ length: 10 }, (_, i) => ({
      id: `sus_${i}`, // sus_0 — самое свежее
      userId: `guest_${i}`,
      reason: 'Ж'.repeat(1024 * 1024),
    })),
  };
}

describe('security blob — жёсткий срез на подходе к 8 МБ', () => {
  it('порог среза — 8 МБ, с запасом до лимита Upstash 10 МБ', () => {
    const storage = freshStorage(makeRedis());
    assert.equal(storage.SECURITY_BLOB_HARD_BYTES, 8 * 1024 * 1024);
  });

  it('раздутый блоб записывается: срезаны старые события, флаги целы', async () => {
    // Фейковый Upstash с НАСТОЯЩИМ лимитом 10 МБ: без среза SET упал бы.
    const redis = makeRedis({ maxRequestBytes: 10 * 1024 * 1024 });
    const storage = freshStorage(redis);
    const errors = [];
    const origError = console.error;
    console.error = (...args) => errors.push(args.join(' '));

    const gs = fatGameSecurity();
    let res;
    try {
      res = await storage.saveSecurityBlob(gs);
    } finally {
      console.error = origError;
    }

    assert.equal(res.ok, true, 'запись прошла — без среза был бы отказ по размеру');
    assert.ok(errors.some((e) => e.includes('[security-blob][hard-truncate]')), 'срез виден в логах');

    const stored = redis.kv.get('aob:security');
    const storedBytes = Buffer.byteLength(JSON.stringify(stored));
    assert.ok(storedBytes < 8 * 1024 * 1024, `в KV ${Math.round(storedBytes / 1024 / 1024)} МБ — под порогом`);
    assert.ok(stored.suspiciousEvents.length < 10, 'часть событий срезана');
    assert.equal(stored.suspiciousEvents[0].id, 'sus_0', 'свежие события на месте — срезан хвост');
    assert.deepEqual(stored.bans, gs.bans, 'критичные флаги не тронуты');
    assert.equal(stored.securityBlobVersion, 2);
  });

  it('срез доезжает до памяти: повторный save не собирает раздутый json заново', async () => {
    const redis = makeRedis();
    const storage = freshStorage(redis);
    const origError = console.error;
    console.error = () => {};
    const gs = fatGameSecurity();
    try {
      await storage.saveSecurityBlob(gs);
    } finally {
      console.error = origError;
    }
    assert.equal(gs.suspiciousEvents.length, redis.kv.get('aob:security').suspiciousEvents.length,
      'память подрезана вместе с записью');
    assert.equal(gs.suspiciousEvents[0].id, 'sus_0');
  });
});
