// Блоб безопасности (aob:security) уходил в KV ЦЕЛИКОМ на каждом мутирующем
// запросе, без проверки «изменился ли». Замер: globalResourceLog на 10 000
// записей = 5,07 МБ (513 Б на запись — в ней три снимка баланса),
// suspiciousEvents на 5000 = 2,42 МБ, итого 7,49 МБ = 75% лимита Upstash.
// То есть каждое действие любого игрока оплачивалось мегабайтами трафика, а до
// отказа `max request size` НА ЗАПИСИ (503 на сохранении прогресса всем)
// оставалось четверть.
//
// Здесь проверяется вся тройка правок:
//  1) блоб не пишется при неизменном содержимом (счётчик KV-операций);
//  2) журнал ресурсов уехал в Redis LIST (RPUSH + LTRIM) и ничего не теряет;
//  3) кап событий 5000 → 1000, а старая схема v1 не затягивается обратно.
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const SUSPICIOUS_PATH = require.resolve('../anti-cheat/suspicious-log');
const STORAGE_PATH = require.resolve('../storage');

const {
  logSuspiciousEvent, logGlobalResource, takePendingResourceLog, sanitizeSecurityState,
  MAX_EVENTS, RESOURCE_LOG_MAX, SECURITY_BLOB_VERSION,
} = require(SUSPICIOUS_PATH);
const { createGameSecurityState } = require('../anti-cheat');

/** Фейковый Upstash: считает команды и умеет падать на слишком большом запросе. */
function makeRedis({ maxRequestBytes = Infinity } = {}) {
  const kv = new Map();
  const lists = new Map();
  const calls = [];
  const guard = (name, payload) => {
    calls.push(name);
    const bytes = Buffer.byteLength(typeof payload === 'string' ? payload : JSON.stringify(payload ?? ''));
    if (bytes > maxRequestBytes) {
      throw new Error(`ERR max request size exceeded. Limit: ${maxRequestBytes} bytes, Actual: ${bytes} bytes`);
    }
  };
  return {
    calls,
    kv,
    lists,
    countOf: (name) => calls.filter((c) => c === name).length,
    async set(key, value) { guard('set', value); kv.set(key, value); return 'OK'; },
    async get(key) { calls.push('get'); return kv.has(key) ? kv.get(key) : null; },
    async rpush(key, ...values) {
      guard('rpush', values.join(''));
      const list = lists.get(key) || [];
      list.push(...values);
      lists.set(key, list);
      return list.length;
    },
    async ltrim(key, start) {
      calls.push('ltrim');
      const list = lists.get(key) || [];
      // Поддерживаем только форму (-N, -1), которую использует код.
      lists.set(key, start < 0 ? list.slice(start) : list);
      return 'OK';
    },
    async lrange(key, start) {
      calls.push('lrange');
      const list = lists.get(key) || [];
      return start < 0 ? list.slice(start) : list.slice(start);
    },
  };
}

/** storage.js с подставленным redis и включённым KV-режимом (как в users-chunked-load). */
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

const resourceEntry = (i, userId = 'guest_1') => ({
  userId,
  actionType: 'territory_collect_all',
  deltas: { gold: 15000, wood: 8000 },
  before: { gold: 1, wood: 1, stone: 1, iron: 1, crystals: 1, summonCards: 1, heroDust: 1 },
  after: { gold: 15001, wood: 8001, stone: 1, iron: 1, crystals: 1, summonCards: 1, heroDust: 1 },
  createdAt: 1785420000000 + i,
  requestId: `req_${i}`,
  transactionId: `tx_req_${i}`,
  meta: null,
});

describe('журнал ресурсов больше не живёт в блобе', () => {
  it('logGlobalResource кладёт запись в буфер запроса, а не в блоб', () => {
    const gs = createGameSecurityState();
    logGlobalResource(gs, resourceEntry(1));
    logGlobalResource(gs, resourceEntry(2));
    assert.equal(gs.globalResourceLog, undefined, 'легаси-поля в состоянии нет');
    assert.equal(gs.pendingResourceLog.length, 2);
  });

  it('takePendingResourceLog отдаёт записи один раз (повторной записи не будет)', () => {
    const gs = createGameSecurityState();
    logGlobalResource(gs, resourceEntry(1));
    const first = takePendingResourceLog(gs);
    const second = takePendingResourceLog(gs);
    assert.equal(first.length, 1);
    assert.equal(second.length, 0, 'буфер очищен — дубля в LIST не будет');
  });

  it('буфер не растёт бесконечно, если сохранение не случилось', () => {
    const gs = createGameSecurityState();
    for (let i = 0; i < 900; i += 1) logGlobalResource(gs, resourceEntry(i));
    assert.ok(gs.pendingResourceLog.length <= 500, `буфер ${gs.pendingResourceLog.length}, кап 500`);
    // Держим ХВОСТ (свежие записи), а не голову.
    const last = gs.pendingResourceLog[gs.pendingResourceLog.length - 1];
    assert.equal(last.requestId, 'req_899');
  });
});

describe('стоимость записи: блоб не пишется при неизменном содержимом', () => {
  let redis; let storage;
  beforeEach(() => {
    redis = makeRedis();
    storage = freshStorage(redis);
  });

  it('второе сохранение без изменений НЕ делает SET', async () => {
    const gs = createGameSecurityState();
    logSuspiciousEvent(gs, { userId: 'guest_1', action: 'test', reason: 'первый' });

    const first = await storage.saveSecurityBlob(gs);
    const setsAfterFirst = redis.countOf('set');
    const second = await storage.saveSecurityBlob(gs);

    assert.equal(first.ok, true);
    assert.equal(second.unchanged, true, 'вторая запись пропущена');
    assert.equal(redis.countOf('set'), setsAfterFirst, 'ни одной лишней KV-операции');
  });

  it('новое событие анти-чита — запись происходит', async () => {
    const gs = createGameSecurityState();
    logSuspiciousEvent(gs, { userId: 'guest_1', action: 'test', reason: 'первый' });
    await storage.saveSecurityBlob(gs);
    const before = redis.countOf('set');

    logSuspiciousEvent(gs, { userId: 'guest_2', action: 'test', reason: 'второй' });
    const res = await storage.saveSecurityBlob(gs);

    assert.equal(res.unchanged, undefined);
    assert.equal(redis.countOf('set'), before + 1);
  });

  it('накопленные записи журнала НЕ считаются изменением блоба', async () => {
    const gs = createGameSecurityState();
    logSuspiciousEvent(gs, { userId: 'guest_1', action: 'test', reason: 'событие' });
    await storage.saveSecurityBlob(gs);
    const before = redis.countOf('set');

    // Игрок собрал ресурсы 50 раз — блоб от этого меняться не должен.
    for (let i = 0; i < 50; i += 1) logGlobalResource(gs, resourceEntry(i));
    const res = await storage.saveSecurityBlob(gs);

    assert.equal(res.unchanged, true, 'журнал не трогает блоб — иначе skip-if-unchanged бесполезен');
    assert.equal(redis.countOf('set'), before);
  });

  it('в KV не уезжают ни буфер, ни легаси-поле', async () => {
    const gs = createGameSecurityState();
    gs.globalResourceLog = [resourceEntry(1)]; // как будто пришло из старого блоба
    logGlobalResource(gs, resourceEntry(2));
    logSuspiciousEvent(gs, { userId: 'guest_1', action: 'test', reason: 'x' });

    await storage.saveSecurityBlob(gs);
    const stored = redis.kv.get('aob:security');

    assert.equal(stored.globalResourceLog, undefined, 'легаси-журнал не записан');
    assert.equal(stored.pendingResourceLog, undefined, 'буфер запроса не записан');
    assert.equal(stored.suspiciousEvents.length, 1);
  });
});

describe('журнал ресурсов через LIST не теряет записи', () => {
  let redis; let storage;
  beforeEach(() => {
    redis = makeRedis();
    storage = freshStorage(redis);
  });

  it('несколько запросов подряд: все записи на месте и в хронологии', async () => {
    await storage.pushResourceLog([resourceEntry(1), resourceEntry(2)]);
    await storage.pushResourceLog([resourceEntry(3)]);
    await storage.pushResourceLog([resourceEntry(4), resourceEntry(5)]);

    const entries = await storage.loadResourceLog({ limit: 10 });
    assert.equal(entries.length, 5, 'ни одна запись не потерялась');
    // Читатель отдаёт свежие сверху.
    assert.deepEqual(entries.map((e) => e.requestId), ['req_5', 'req_4', 'req_3', 'req_2', 'req_1']);
  });

  it('одна команда RPUSH на запрос, сколько бы записей в нём ни было', async () => {
    await storage.pushResourceLog([resourceEntry(1), resourceEntry(2), resourceEntry(3)]);
    assert.equal(redis.countOf('rpush'), 1, 'батч уходит одной командой');
    assert.equal(redis.countOf('ltrim'), 1);
  });

  it('LTRIM режет только сверх капа, свежие записи остаются', async () => {
    const batch = Array.from({ length: RESOURCE_LOG_MAX + 25 }, (_, i) => resourceEntry(i));
    await storage.pushResourceLog(batch);
    const stored = redis.lists.get('aob:security:resource-log');
    assert.equal(stored.length, RESOURCE_LOG_MAX, `в списке ${stored.length}, кап ${RESOURCE_LOG_MAX}`);
    const newest = await storage.loadResourceLog({ limit: 1 });
    assert.equal(newest[0].requestId, `req_${RESOURCE_LOG_MAX + 24}`, 'обрезан хвост, а не голова');
  });

  it('параллельные инстансы не затирают записи друг друга', async () => {
    // Ровно то, чего блоб не умел: last-write-wins терял чужие записи.
    await Promise.all([
      storage.pushResourceLog([resourceEntry(1, 'guest_A')]),
      storage.pushResourceLog([resourceEntry(2, 'guest_B')]),
      storage.pushResourceLog([resourceEntry(3, 'guest_C')]),
    ]);
    const entries = await storage.loadResourceLog({ limit: 10 });
    assert.equal(entries.length, 3);
    assert.deepEqual([...new Set(entries.map((e) => e.userId))].sort(), ['guest_A', 'guest_B', 'guest_C']);
  });

  it('сбой журнала не роняет запрос (аудит, а не механика)', async () => {
    const failing = makeRedis();
    failing.rpush = async () => { throw new Error('KV недоступен'); };
    const st = freshStorage(failing);
    const res = await st.pushResourceLog([resourceEntry(1)]);
    assert.equal(res.ok, false, 'ошибка возвращается, но не бросается');
  });

  it('запись в журнал больше не упирается в лимит запроса', async () => {
    // Фейковый Upstash с настоящим лимитом 10 МБ: 5000 записей журнала одной
    // командой раньше означали мегабайты в SET, теперь это RPUSH по записям.
    const limited = makeRedis({ maxRequestBytes: 10 * 1024 * 1024 });
    const st = freshStorage(limited);
    for (let i = 0; i < 40; i += 1) {
      await st.pushResourceLog(Array.from({ length: 50 }, (_, j) => resourceEntry(i * 50 + j)));
    }
    const entries = await st.loadResourceLog({ limit: 5 });
    assert.equal(entries.length, 5);
  });

  it('фильтр по игроку находит его записи глубже последних N', async () => {
    await storage.pushResourceLog([resourceEntry(0, 'guest_target')]);
    await storage.pushResourceLog(Array.from({ length: 300 }, (_, i) => resourceEntry(i + 1, 'guest_other')));
    const mine = await storage.loadResourceLog({ limit: 10, userId: 'guest_target' });
    assert.equal(mine.length, 1, 'запись игрока найдена, хотя её вытеснило из последних 10');
    assert.equal(mine[0].userId, 'guest_target');
  });
});

describe('старая схема v1 (в KV сейчас лежит именно она)', () => {
  it('sanitizeSecurityState выбрасывает журнал и подрезает события', () => {
    const legacy = {
      suspiciousEvents: Array.from({ length: 5000 }, (_, i) => ({ id: `sus_${i}`, userId: 'guest_1' })),
      globalResourceLog: Array.from({ length: 10000 }, (_, i) => resourceEntry(i)),
      version: 1,
    };
    const { state, legacyCount } = sanitizeSecurityState(legacy);
    assert.equal(legacyCount, 10000, 'сообщаем, сколько записей отброшено');
    assert.equal(state.globalResourceLog, undefined);
    assert.equal(state.suspiciousEvents.length, MAX_EVENTS);
    assert.equal(state.securityBlobVersion, SECURITY_BLOB_VERSION);
    const bytes = Buffer.byteLength(JSON.stringify(state));
    assert.ok(bytes < 2 * 1024 * 1024, `после миграции ${Math.round(bytes / 1024)} КБ, порог тревоги 2 МБ`);
  });

  it('loadSecurityBlob не тянет 10 000 записей обратно в память', async () => {
    const redis = makeRedis();
    const storage = freshStorage(redis);
    redis.kv.set('aob:security', {
      suspiciousEvents: [{ id: 'sus_1', userId: 'guest_1' }],
      globalResourceLog: Array.from({ length: 10000 }, (_, i) => resourceEntry(i)),
      version: 1,
    });

    const loaded = await storage.loadSecurityBlob();
    assert.equal(loaded.globalResourceLog, undefined, 'легаси-журнал не поднят в память');
    assert.equal(loaded.suspiciousEvents.length, 1);
    assert.equal(loaded.securityBlobVersion, SECURITY_BLOB_VERSION);

    // И назад он тоже не уезжает.
    await storage.saveSecurityBlob(loaded);
    const stored = redis.kv.get('aob:security');
    assert.equal(stored.globalResourceLog, undefined);
    assert.ok(
      Buffer.byteLength(JSON.stringify(stored)) < 100 * 1024,
      'после миграции блоб — килобайты, а не мегабайты',
    );
  });

  it('кап событий 1000: блоб при полном капе далеко под порогом тревоги', () => {
    const gs = createGameSecurityState();
    for (let i = 0; i < MAX_EVENTS + 500; i += 1) {
      logSuspiciousEvent(gs, {
        userId: `guest_${i}`,
        action: 'resource_spike',
        reason: 'gold +250000 за 4 секунды при уровне замка 3',
        severity: 'high',
        ip: '203.0.113.42',
        userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
        meta: { actionType: 'territory_collect_all', requestId: `req_${i}` },
      });
    }
    assert.equal(gs.suspiciousEvents.length, MAX_EVENTS, 'кап 1000 держится');
    const bytes = Buffer.byteLength(JSON.stringify({ suspiciousEvents: gs.suspiciousEvents }));
    assert.ok(bytes < 2 * 1024 * 1024, `худший блоб ${Math.round(bytes / 1024)} КБ, порог тревоги 2 МБ`);
    assert.ok(bytes < 10 * 1024 * 1024 * 0.1, 'меньше 10% лимита Upstash');
  });
});

describe('видимость роста: лог размера и порог 2 МБ', () => {
  it('порог предупреждения — 2 МБ, с запасом до лимита 10 МБ', () => {
    const redis = makeRedis();
    const storage = freshStorage(redis);
    assert.equal(storage.SECURITY_BLOB_WARN_BYTES, 2 * 1024 * 1024);
  });

  it('каждая фактическая запись логирует размер и длину журнала событий', async () => {
    const redis = makeRedis();
    const storage = freshStorage(redis);
    const logs = [];
    const origLog = console.log;
    console.log = (...args) => logs.push(args.join(' '));
    try {
      const gs = createGameSecurityState();
      logSuspiciousEvent(gs, { userId: 'guest_1', action: 'test', reason: 'x' });
      await storage.saveSecurityBlob(gs);
    } finally {
      console.log = origLog;
    }
    const line = logs.find((l) => l.includes('[security-blob][write]'));
    assert.ok(line, 'запись блоба должна быть видна в логах');
    const payload = JSON.parse(line.slice(line.indexOf('{')));
    assert.ok(payload.bytes > 0);
    assert.equal(payload.events, 1);
    assert.equal(payload.version, SECURITY_BLOB_VERSION);
  });

  it('превышение порога логируется отдельным тегом [security-blob][oversized]', async () => {
    const redis = makeRedis();
    const storage = freshStorage(redis);
    const warns = [];
    const origWarn = console.warn;
    console.warn = (...args) => warns.push(args.join(' '));
    try {
      const gs = createGameSecurityState();
      // Раздуваем блоб выше 2 МБ полем, которого капы не касаются.
      gs.suspiciousEvents = [{ id: 'sus_1', reason: 'Ж'.repeat(1024 * 1024) }];
      await storage.saveSecurityBlob(gs);
    } finally {
      console.warn = origWarn;
    }
    assert.ok(warns.some((w) => w.includes('[security-blob][oversized]')), 'рост виден заранее');
  });
});
