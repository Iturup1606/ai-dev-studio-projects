// Индекс всех игроков aob:user:index (регрессия «рассылка видит 7 получателей»).
//
// Профиль в KV может существовать, а записи в индексе — нет (sadd после CAS-записи
// был best-effort со проглоченными ошибками; флаг миграции ставился даже при
// провале индексной записи; wipe-all удаляет индекс). loadAllUsers при пустом
// индексе возвращал {} — truthy, поэтому фолбэк на in-memory у ВСЕХ потребителей
// (рассылка, конкурс «Кровавый Призыв», админ-статистика, pvp) молча отключался.
//
// Тесты гоняются на in-memory «Redis»: @upstash/redis подменяется через
// require.cache ДО require('../storage'), env KV_* выставлен до загрузки модуля.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

// Как в auth-accounts.test.js: файл много логирует (💾 rebuild индекса и т.п.),
// а на Windows stdout мультиплексирован с IPC раннера — тяжёлый интерливинг
// ломал pipe («Unable to deserialize cloned data») и файл «падал» целиком.
const realLog = console.log;
console.log = () => {};
test.after(() => { console.log = realLog; });

process.env.KV_REST_API_URL = process.env.KV_REST_API_URL || 'http://fake-kv.local';
process.env.KV_REST_API_TOKEN = process.env.KV_REST_API_TOKEN || 'fake-token';

const express = require('express');

function makeFakeRedis() {
  const data = new Map(); // key → string (как в Redis: всё строки)
  const sets = new Map(); // key → Set
  const redis = {
    data,
    sets,
    async get(k) {
      return data.has(k) ? data.get(k) : null;
    },
    async set(k, v) {
      data.set(k, String(v));
      return 'OK';
    },
    async del(...keys) {
      let n = 0;
      for (const k of keys) {
        if (data.delete(k)) n += 1;
        if (sets.delete(k)) n += 1;
      }
      return n;
    },
    async mget(...keys) {
      return keys.map((k) => (data.has(k) ? data.get(k) : null));
    },
    async sadd(k, ...members) {
      if (!sets.has(k)) sets.set(k, new Set());
      const s = sets.get(k);
      let added = 0;
      for (const m of members) {
        if (!s.has(String(m))) { s.add(String(m)); added += 1; }
      }
      return added;
    },
    async smembers(k) {
      return sets.has(k) ? [...sets.get(k)] : [];
    },
    async srem(k, ...members) {
      const s = sets.get(k);
      if (!s) return 0;
      let n = 0;
      for (const m of members) if (s.delete(String(m))) n += 1;
      return n;
    },
    async incr(k) {
      const n = (parseInt(data.get(k) ?? '0', 10) || 0) + 1;
      data.set(k, String(n));
      return n;
    },
    // Префиксный match ('aob:user:*') — единственная форма, что использует storage.
    async scan(cursor, { match, count } = {}) {
      const prefix = String(match || '*').replace(/\*$/, '');
      const keys = [...data.keys(), ...sets.keys()].filter((k) => k.startsWith(prefix));
      const start = Number(cursor) || 0;
      const slice = keys.slice(start, start + (count || keys.length || 1));
      const next = start + slice.length >= keys.length ? '0' : String(start + slice.length);
      return [next, slice];
    },
    // Реализуем ровно ту Lua-семантику, что использует CAS-скрипт saveUserCas
    // (после фикса — с атомарным SADD в индекс внутри скрипта).
    async eval(script, keys, args) {
      const [dataKey, verKey, indexKey] = keys;
      const [expected, payload, userId] = args;
      const current = parseInt(data.get(verKey) ?? '0', 10) || 0;
      if (current !== Number(expected)) return 0;
      data.set(dataKey, payload);
      data.set(verKey, String(Number(expected) + 1));
      if (indexKey && /SADD/i.test(String(script))) {
        if (!sets.has(indexKey)) sets.set(indexKey, new Set());
        sets.get(indexKey).add(String(userId));
      }
      return 1;
    },
  };
  return redis;
}

// Свежий инстанс storage над подменённым @upstash/redis (кэш модуля чистим,
// чтобы сбросить in-process кэш loadAllUsers между сценариями).
function freshStorage(redis) {
  const upstashPath = require.resolve('@upstash/redis', { paths: [path.join(__dirname, '..')] });
  require.cache[upstashPath] = {
    id: upstashPath,
    filename: upstashPath,
    loaded: true,
    exports: { Redis: function Redis() { return redis; } },
  };
  const storagePath = require.resolve('../storage');
  delete require.cache[storagePath];
  return require('../storage');
}

function seedProfile(redis, id, extra = {}) {
  const user = {
    id,
    firstName: 'Герой',
    lastUpdate: Date.now(),
    createdAt: Date.now(),
    resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0 },
    heroes: [],
    mailbox: [],
    ...extra,
  };
  redis.data.set(`aob:user:${id}`, JSON.stringify(user));
  redis.data.set(`aob:user:${id}:ver`, '3');
  return user;
}

test('пустой индекс при существующих профилях: loadAllUsers сам залечивает индекс SCAN-ом', async () => {
  const redis = makeFakeRedis();
  // Профили есть (писались до появления индекса / индекс потерян), индекс ПУСТ.
  seedProfile(redis, 'guest_10000001');
  seedProfile(redis, 'guest_10000002');

  const storage = freshStorage(redis);
  const map = await storage.loadAllUsers();

  // Было: {} (truthy) — рассылка/конкурс видели 0 игроков из KV, фолбэк не срабатывал.
  assert.ok(map && map.guest_10000001 && map.guest_10000002, 'профили найдены несмотря на пустой индекс');
  assert.equal(map.guest_10000001.id, 'guest_10000001');

  // Индекс восстановлен — следующие чтения идут обычным путём smembers.
  const ids = await redis.smembers('aob:user:index');
  assert.deepEqual([...ids].sort(), ['guest_10000001', 'guest_10000002']);
});

test('совсем пустое KV: loadAllUsers возвращает null (а не {}), чтобы сработал in-memory фолбэк', async () => {
  const redis = makeFakeRedis();
  const storage = freshStorage(redis);
  const map = await storage.loadAllUsers();
  assert.equal(map, null);
});

function seedMonolith(redis) {
  return redis.set('age-of-blood:game-data', JSON.stringify({
    users: {
      guest_10000030: { id: 'guest_10000030', heroes: [], stale: true }, // старая копия — не должна победить
      guest_10000031: { id: 'guest_10000031', heroes: [] },
      guest_10000032: { id: 'guest_10000032', heroes: [] },
    },
    guilds: {},
    gameSecurity: null,
  }));
}

// 1.8.3: чтение монолита в горячем пути выключено — это блоб со ВСЕМИ игроками,
// он перерос лимит Upstash 10 МБ и его чтение всегда падало в глушилку.
// Слияние осталось для разовой миграции по флагу AOB_MERGE_MONOLITH_USERS=1.
test('по умолчанию монолит в loadAllUsers НЕ читается (не влезает в лимит)', async () => {
  const redis = makeFakeRedis();
  seedProfile(redis, 'guest_10000030');
  await redis.sadd('aob:user:index', 'guest_10000030');
  await seedMonolith(redis);

  delete process.env.AOB_MERGE_MONOLITH_USERS;
  const storage = freshStorage(redis);
  const map = await storage.loadAllUsers();

  assert.deepEqual(Object.keys(map), ['guest_10000030'], 'только per-player ключи');
  assert.equal(map.guest_10000030.stale, undefined, 'per-player запись, не монолитная');
});

test('с флагом AOB_MERGE_MONOLITH_USERS=1: монолит дополняет индекс (разовая миграция)', async () => {
  const redis = makeFakeRedis();
  // Индекс НЕпуст (rebuild не запускается), но в нём только 1 id — частичная
  // деградация. Ещё 2 игрока существуют только в монолите (legacy-реестр).
  seedProfile(redis, 'guest_10000030');
  await redis.sadd('aob:user:index', 'guest_10000030');
  await seedMonolith(redis);

  process.env.AOB_MERGE_MONOLITH_USERS = '1';
  try {
    const storage = freshStorage(redis);
    const map = await storage.loadAllUsers();

    assert.equal(Object.keys(map).length, 3, 'монолит дополнил индекс');
    assert.ok(map.guest_10000031 && map.guest_10000032, 'legacy-игроки видны');
    assert.equal(map.guest_10000030.stale, undefined, 'per-player запись свежее монолита');

    // Индекс дозаполнен монолитными id.
    const ids = await redis.smembers('aob:user:index');
    assert.deepEqual([...ids].sort(), ['guest_10000030', 'guest_10000031', 'guest_10000032']);
  } finally {
    delete process.env.AOB_MERGE_MONOLITH_USERS;
  }
});

test('сохранение профиля атомарно пишет id в индекс (saveUser → smembers)', async () => {
  const redis = makeFakeRedis();
  const storage = freshStorage(redis);
  await storage.saveUser('guest_10000010', { id: 'guest_10000010', heroes: [] });
  const ids = await redis.smembers('aob:user:index');
  assert.deepEqual(ids, ['guest_10000010']);
  const map = await storage.loadAllUsers();
  assert.ok(map.guest_10000010, 'сохранённый игрок читается через loadAllUsers');
});

test('создание гостя → он в индексе и в получателях админ-рассылки (реальные storage + mail routes)', async () => {
  const redis = makeFakeRedis();
  const storage = freshStorage(redis);
  // «Создание гостя»: /api/init сохраняет профиль через saveGameData → saveUser.
  await storage.saveGameData({ users: { guest_10000020: { id: 'guest_10000020', heroes: [], mailbox: [] } } });

  const { registerAdminMailRoutes } = require('../mail-system');
  const { currentGameSeason } = require('../game-season');
  const app = express();
  app.use(express.json());
  const users = {}; // in-memory инстанса пуст — классический cold serverless
  registerAdminMailRoutes(app, {
    users,
    adminAuth: (_req, _res, next) => next(),
    adminSecret: 'test-secret',
    saveDataToDisk: () => Promise.resolve(),
    currentSeason: currentGameSeason,
    storage,
  });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const preview = await fetch(`${base}/api/admin/mail/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'news', title: 'Новости', body: 'Текст новости.', audience: { type: 'all' } }),
    }).then((r) => r.json());
    assert.equal(preview.preview.recipientCount, 1, 'гость из KV виден в превью рассылки при пустой памяти инстанса');
    assert.deepEqual(preview.preview.sampleUserIds, ['guest_10000020']);
  } finally {
    server.close();
  }
});

test('лидерборд «Кровавого Призыва» видит реферера, который есть только в KV', async () => {
  const redis = makeFakeRedis();
  const lo = require('../limited-offer');
  const now = Date.now();
  const mid = lo.monthIndex(now);
  // Реферер существует только в KV (сохранён другим инстансом), в памяти его нет.
  seedProfile(redis, 'guest_10000030', { lordNick: 'Призывник', contestMonth: mid, contestRefs: 5 });

  const storage = freshStorage(redis);
  // Композиция ровно как в server.js GET /api/limited-offer.
  const inMemory = {};
  const allUsers = (await storage.loadAllUsers().catch(() => null)) || inMemory;
  const lb = lo.contestLeaderboard(allUsers, now, 30);

  assert.equal(lb.rows.length, 1, 'реферер из KV попал в рейтинг конкурса');
  assert.equal(lb.rows[0].userId, 'guest_10000030');
  assert.equal(lb.rows[0].refs, 5);
  assert.equal(lb.rows[0].rank, 1);
});
