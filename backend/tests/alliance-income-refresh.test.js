// Фикс «мигания» альянс-бонуса дохода между serverless-инстансами:
// read-путь (calcIncome → allianceIncomeMultFor, territory getAllianceIncomeMult)
// читал guild только из in-memory guildsRef; устаревший инстанс не видел чужие
// прокачки tech/уровня → множитель прыгал 1.15 ↔ 1.0. Лечится throttled
// refreshGuilds() в preloadUserMiddleware (scope — игровые роуты игрока).
// Run: node --test tests/alliance-income-refresh.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createGuildBlobStore, refreshGuildsBlob } = require('../storage');
const alliance = require('../alliance');

const SERVER_SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const GUILDS_KEY = 'aob:guilds';
const VER_KEY = 'aob:guilds:ver';

function makeFakeRedis() {
  const data = new Map();
  return {
    data,
    getsByKey: new Map(),
    async get(k) {
      this.getsByKey.set(k, (this.getsByKey.get(k) || 0) + 1);
      return data.has(k) ? data.get(k) : null;
    },
    async set(k, v) { data.set(k, v); return 'OK'; },
    async eval(_script, keys, args) {
      const [dataKey, verKey] = keys;
      const [expected, payload] = args;
      const current = parseInt(data.get(verKey) ?? '0', 10) || 0;
      if (current !== Number(expected)) return 0;
      data.set(dataKey, payload);
      data.set(verKey, String(Number(expected) + 1));
      return 1;
    },
  };
}

const verGets = (redis) => redis.getsByKey.get(VER_KEY) || 0;

// Гильдия альянса с tech/уровнем — минимум для allianceIncomeMultFor.
function guildWith({ level = 1, harvest = 0 } = {}) {
  return {
    id: 'g1', members: ['u1'], level, gloryXp: 0,
    buildings: { council_hall: 1, academy: 2 },
    tech: harvest ? { harvest_rite: harvest } : {},
    treasury: { gold: 0, wood: 0, stone: 0, iron: 0 },
    allianceSeasonId: 's1',
  };
}

// «Два инстанса»: KV обновил инстанс A (свежая гильдия), инстанс B держит
// в liveB устаревшую копию со своего cold start.
async function staleInstanceB(redis, { oldGuild, newGuild }) {
  const A = createGuildBlobStore(redis);
  await A.save({ g1: oldGuild });
  const B = createGuildBlobStore(redis);
  await B.load(); // cold start B: старая версия blob
  const liveB = { g1: JSON.parse(JSON.stringify(oldGuild)) };
  await A.save({ g1: newGuild }); // A прокачал tech и записал свежий blob
  return { B, liveB };
}

test('устаревший инстанс: tech=0 в памяти + свежий KV → после refresh стабильный ×1.15, без мигания', async () => {
  const redis = makeFakeRedis();
  const { B, liveB } = await staleInstanceB(redis, {
    oldGuild: guildWith({ level: 1, harvest: 0 }),
    newGuild: guildWith({ level: 7, harvest: 1 }), // 12% уровень + 3% tech = 15%
  });
  const user = { id: 'u1', guildId: 'g1' };

  assert.equal(alliance.allianceIncomeMultFor(user, liveB), 1, 'до refresh — старая память, множитель 1.0');

  // Первый запрос на устаревшем инстансе: throttleMs=0 моделирует истёкшее
  // окно троттла (module-level timestamp общий на процесс теста).
  const r = await refreshGuildsBlob(liveB, { store: B, throttleMs: 0 });
  assert.equal(r.ok, true);
  assert.equal(r.mode, 'refreshed');

  const mults = [];
  for (let i = 0; i < 10; i++) {
    await refreshGuildsBlob(liveB, { store: B }); // в окне троттла — throttled
    mults.push(alliance.allianceIncomeMultFor(user, liveB));
  }
  assert.ok(mults.every((m) => Math.abs(m - 1.15) < 1e-9), `все 10 чтений = 1.15: ${mults.join(',')}`);
});

test('бюджет KV: первый refresh = 1 ver-GET (+1 payload при смене), повторы в окне 12с = 0 ver-GET', async () => {
  const redis = makeFakeRedis();
  const { B, liveB } = await staleInstanceB(redis, {
    oldGuild: guildWith({ level: 1 }),
    newGuild: guildWith({ level: 7, harvest: 1 }),
  });
  const before = verGets(redis);
  await refreshGuildsBlob(liveB, { store: B, throttleMs: 0 });
  // loadVersion = 1 ver-GET; при смене версии load() читает data+ver парой —
  // итого ≤2 ver-GET + 1 payload на первый refresh. Дёшево: версия та же —
  // payload вообще не тянется (см. тест 'unchanged' ниже).
  assert.ok(verGets(redis) - before <= 2, `первый refresh ≤ 2 ver-GET (факт ${verGets(redis) - before})`);
  assert.ok((redis.getsByKey.get(GUILDS_KEY) || 0) >= 1, 'payload дочитан при смене версии');

  const afterFirst = verGets(redis);
  for (let i = 0; i < 5; i++) await refreshGuildsBlob(liveB, { store: B });
  assert.equal(verGets(redis), afterFirst, 'в окне троттла 12с — 0 ver-GET');
});

test('бюджет KV: версия не изменилась → payload НЕ тянем (unchanged)', async () => {
  const redis = makeFakeRedis();
  const A = createGuildBlobStore(redis);
  await A.save({ g1: guildWith({ level: 7, harvest: 1 }) });
  const B = createGuildBlobStore(redis);
  await B.load();
  const liveB = { g1: guildWith({ level: 7, harvest: 1 }) };
  const payloadBefore = redis.getsByKey.get(GUILDS_KEY) || 0;
  const r = await refreshGuildsBlob(liveB, { store: B, throttleMs: 0 });
  assert.equal(r.mode, 'unchanged');
  assert.equal(redis.getsByKey.get(GUILDS_KEY) || 0, payloadBefore, 'платный payload-GET не выполнялся');
});

test('§18: гильдии нет и в KV → множитель 1.0, без throw', async () => {
  const redis = makeFakeRedis();
  const A = createGuildBlobStore(redis);
  await A.save({ g1: guildWith({ level: 1 }) });
  const B = createGuildBlobStore(redis);
  await B.load();
  const liveB = { g1: JSON.parse(JSON.stringify(guildWith({ level: 1 }))) };
  // Гильдию расформировали на другом инстансе: в KV её больше нет.
  await A.save({});
  const r = await refreshGuildsBlob(liveB, { store: B, throttleMs: 0 });
  assert.equal(r.ok, true);
  const user = { id: 'u1', guildId: 'g1' };
  assert.equal(alliance.allianceIncomeMultFor(user, liveB), 1, 'гильдия вымыта из памяти → 1.0');
  assert.equal(liveB.g1, undefined, 'удалённая в KV гильдия вымыта из live-карты');
});

test('§18: KV недоступен (ошибка чтения) → запрос живёт по локальной копии', async () => {
  const broken = {
    getSyncedJson: () => ({}),
    getVersion: () => 1,
    loadVersion: async () => { throw new Error('KV down'); },
    load: async () => { throw new Error('KV down'); },
  };
  const liveB = { g1: guildWith({ level: 7, harvest: 1 }) };
  const r = await refreshGuildsBlob(liveB, { store: broken, throttleMs: 0 });
  assert.equal(r.ok, false);
  assert.equal(r.mode, 'error');
  const user = { id: 'u1', guildId: 'g1' };
  assert.ok(Math.abs(alliance.allianceIncomeMultFor(user, liveB) - 1.15) < 1e-9, 'локальная копия читается, throw нет');
});

test('wiring: refreshGuilds навешен в preloadUserMiddleware (scope игровых роутов игрока)', () => {
  const fnStart = SERVER_SRC.indexOf('async function preloadUserMiddleware');
  assert.ok(fnStart > 0);
  const rest = SERVER_SRC.slice(fnStart + 1);
  const nextFn = rest.indexOf('\nasync function ');
  const fn = SERVER_SRC.slice(fnStart, nextFn > 0 ? fnStart + 1 + nextFn : fnStart + 6000);
  assert.ok(fn.includes('await refreshGuilds()'), 'refresh вызван внутри preloadUserMiddleware');
  // Skip-list на месте: служебные пути refresh НЕ триггерят.
  for (const marker of ["'/api/health'", "'/api/auth/register'", "'/api/admin/'", "'/api/debug/'"]) {
    assert.ok(fn.includes(marker), `skip-list содержит ${marker}`);
  }
  // refresh идёт ДО захвата user-lock: не растягиваем время удержания блокировки.
  assert.ok(fn.indexOf('await refreshGuilds()') < fn.indexOf('acquireUserLock'), 'refresh раньше lock');
});
