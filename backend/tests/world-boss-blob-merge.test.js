// 1.9.17 — жалоба игрока: «общий урон и рейтинг мирового босса разные на
// телефоне и на ПК».
//
// Состояние события лежит в blob'е гильдий под ключом `_worldBoss`, и при
// CAS-конфликте двух serverless-инстансов оно шло через общий merge гильдий:
// неизвестные поля разрешались «побеждает локальная копия», то есть весь объект
// current забирала одна сторона, а урон, нанесённый через другой инстанс,
// исчезал. Отсюда и расхождение между устройствами.
//
// Паттерн теста — как в guild-blob-merge.test.js: два store над одним
// in-memory Redis = два инстанса с общим исходным снимком.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGuildBlobStore } = require('../storage');

const GUILDS_KEY = 'aob:guilds';
const DAY = '2026-07-31';

function makeFakeRedis() {
  const data = new Map();
  return {
    data,
    async get(k) { return data.has(k) ? data.get(k) : null; },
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

const readBlob = (redis) => {
  const raw = redis.data.get(GUILDS_KEY);
  return raw ? JSON.parse(raw) : null;
};

const MAX_HP = 40_000_000;

function baseWorldBoss() {
  return {
    current: {
      date: DAY,
      bossId: 'varkhan_world_devourer',
      maxHp: MAX_HP,
      hp: MAX_HP - 1_000_000,
      damage: { phone: 600_000, other: 400_000 },
      best: { phone: 300_000, other: 250_000 },
      attacks: { phone: { w0: 1 } },
      claimed: { phone: [10] },
      rankClaimed: {},
      closed: false,
      ranking: null,
    },
    previous: null,
    championId: null,
  };
}

/** Пересчитывает hp так же, как это делает applyDamage на сервере. */
function withDamage(state, userId, extra) {
  const next = JSON.parse(JSON.stringify(state));
  next.current.damage[userId] = (next.current.damage[userId] || 0) + extra;
  next.current.hp = Math.max(0, next.current.maxHp
    - Object.values(next.current.damage).reduce((s, v) => s + v, 0));
  next.current.best[userId] = Math.max(next.current.best[userId] || 0, extra);
  return next;
}

async function twoInstances(redis, seed) {
  const seeder = createGuildBlobStore(redis);
  await seeder.save({ _worldBoss: seed });
  const A = createGuildBlobStore(redis);
  const B = createGuildBlobStore(redis);
  await A.load();
  await B.load();
  return { A, B };
}

test('репро: урон с телефона и с ПК складывается, а не затирает друг друга', async () => {
  const redis = makeFakeRedis();
  const seed = baseWorldBoss();
  const { A, B } = await twoInstances(redis, seed);

  // Телефон бьёт через инстанс A (+500K), ПК — через B (+300K), оба со «своей»
  // stale-копией: ровно ситуация игрока.
  await A.save({ _worldBoss: withDamage(seed, 'phone', 500_000) });
  await B.save({ _worldBoss: withDamage(seed, 'pc', 300_000) });

  const wb = readBlob(redis)._worldBoss.current;
  assert.equal(wb.damage.phone, 1_100_000, `урон телефона: ${wb.damage.phone}`);
  assert.equal(wb.damage.pc, 300_000, `урон ПК: ${wb.damage.pc}`);
  assert.equal(wb.damage.other, 400_000, 'чужой урон не потерялся');
});

test('общий запас HP пересчитывается из суммарного урона, а не мержится', async () => {
  const redis = makeFakeRedis();
  const seed = baseWorldBoss();
  const { A, B } = await twoInstances(redis, seed);

  await A.save({ _worldBoss: withDamage(seed, 'phone', 500_000) });
  await B.save({ _worldBoss: withDamage(seed, 'pc', 300_000) });

  const wb = readBlob(redis)._worldBoss.current;
  const total = Object.values(wb.damage).reduce((s, v) => s + v, 0);
  assert.equal(wb.hp, MAX_HP - total, 'запас HP должен сходиться с суммой урона');
  assert.equal(total, 1_800_000);
});

test('лучший удар — максимум обеих сторон', async () => {
  const redis = makeFakeRedis();
  const seed = baseWorldBoss();
  const { A, B } = await twoInstances(redis, seed);

  await A.save({ _worldBoss: withDamage(seed, 'phone', 900_000) });
  await B.save({ _worldBoss: withDamage(seed, 'phone', 100_000) });

  assert.equal(readBlob(redis)._worldBoss.current.best.phone, 900_000);
});

test('потраченные попытки не «возвращаются» слиянием', async () => {
  const redis = makeFakeRedis();
  const seed = baseWorldBoss();
  const { A, B } = await twoInstances(redis, seed);

  const a = JSON.parse(JSON.stringify(seed));
  a.current.attacks.phone = { w0: 3 };            // на телефоне потрачены все три
  const b = JSON.parse(JSON.stringify(seed));
  b.current.attacks.phone = { w0: 1 };            // ПК помнит только одну
  await A.save({ _worldBoss: a });
  await B.save({ _worldBoss: b });

  assert.equal(readBlob(redis)._worldBoss.current.attacks.phone.w0, 3,
    'иначе игрок получил бы лишние атаки, просто зайдя с другого устройства');
});

test('забранные пороги и награда рейтинга не развыдаются', async () => {
  const redis = makeFakeRedis();
  const seed = baseWorldBoss();
  const { A, B } = await twoInstances(redis, seed);

  const a = JSON.parse(JSON.stringify(seed));
  a.current.claimed.phone = [10, 25];
  a.current.rankClaimed = { phone: true };
  const b = JSON.parse(JSON.stringify(seed));
  b.current.claimed.phone = [10, 50];
  await A.save({ _worldBoss: a });
  await B.save({ _worldBoss: b });

  const wb = readBlob(redis)._worldBoss.current;
  assert.deepEqual([...wb.claimed.phone].sort((x, y) => x - y), [10, 25, 50]);
  assert.equal(wb.rankClaimed.phone, true, 'выданную награду рейтинга нельзя развыдать');
});

test('закрытые сутки не открываются обратно, рейтинг не затирается пустым', async () => {
  const redis = makeFakeRedis();
  const seed = baseWorldBoss();
  const { A, B } = await twoInstances(redis, seed);

  const closed = JSON.parse(JSON.stringify(seed));
  closed.current.closed = true;
  closed.current.ranking = [{ userId: 'phone', damage: 600_000, rank: 1 }];
  closed.current.championId = 'phone';
  const open = withDamage(seed, 'pc', 300_000); // инстанс, который ещё не закрыл сутки

  await A.save({ _worldBoss: closed });
  await B.save({ _worldBoss: open });

  const wb = readBlob(redis)._worldBoss.current;
  assert.equal(wb.closed, true);
  assert.equal(wb.ranking?.length, 1, 'зафиксированный рейтинг не должен пропасть');
  assert.equal(wb.championId, 'phone');
});

test('разные сутки не сливаются: новый босс не наследует вчерашний урон', async () => {
  const redis = makeFakeRedis();
  const seed = baseWorldBoss();
  const { A, B } = await twoInstances(redis, seed);

  const tomorrow = JSON.parse(JSON.stringify(seed));
  tomorrow.current.date = '2026-08-01';
  tomorrow.current.damage = {};
  tomorrow.current.hp = MAX_HP;

  await A.save({ _worldBoss: tomorrow });
  await B.save({ _worldBoss: withDamage(seed, 'pc', 300_000) });

  const wb = readBlob(redis)._worldBoss.current;
  assert.ok(wb.date === '2026-08-01' || wb.date === DAY, `дата: ${wb.date}`);
  if (wb.date === '2026-08-01') {
    assert.equal(Object.keys(wb.damage).length, 0, 'вчерашний урон не переносится на нового босса');
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// ЧТЕНИЕ (1.9.17, вторая часть той же жалобы).
//
// Слияния при записи мало: состояние читается из памяти инстанса, а blob
// грузится один раз при холодном старте. Замер на проде после первой правки:
// 14 параллельных GET /api/world-boss/state вернули СЕМЬ разных значений общего
// урона (8 557 694 … 11 582 118) и от 12 до 17 участников — это и есть «на
// телефоне одно, на ПК другое». Лечится сквозным чтением: refreshKey.
// ─────────────────────────────────────────────────────────────────────────────

const { mergeWorldBoss } = require('../storage');

test('репро чтения: инстанс видит урон, нанесённый через другой инстанс', async () => {
  const redis = makeFakeRedis();
  const { A, B } = await twoInstances(redis, baseWorldBoss());

  // Игрок бьёт с телефона — запрос попал на инстанс A.
  const afterPhone = withDamage(baseWorldBoss(), 'phone', 500_000);
  await A.save({ _worldBoss: afterPhone });

  // Тот же игрок открывает игру на ПК — запрос попал на инстанс B, у которого
  // в памяти копия с холодного старта.
  const staleOnB = baseWorldBoss();
  assert.equal(staleOnB.current.damage.phone, 600_000, 'копия B ещё не знает про удар');

  const freshOnB = await B.refreshKey('_worldBoss', staleOnB, mergeWorldBoss);
  assert.equal(freshOnB.current.damage.phone, 1_100_000, 'ПК видит урон, нанесённый с телефона');
  assert.equal(freshOnB.current.hp, MAX_HP - 1_500_000, 'общий запас HP тоже сходится');
});

test('сквозное чтение не теряет свой ещё не сохранённый урон', async () => {
  const redis = makeFakeRedis();
  const { A, B } = await twoInstances(redis, baseWorldBoss());

  // A сохранил свой удар в KV…
  await A.save({ _worldBoss: withDamage(baseWorldBoss(), 'other', 200_000) });
  // …а B в этот момент держит СВОЙ удар, ещё не уехавший в KV.
  const localOnB = withDamage(baseWorldBoss(), 'phone', 300_000);

  const merged = await B.refreshKey('_worldBoss', localOnB, mergeWorldBoss);
  assert.equal(merged.current.damage.phone, 900_000, 'свой урон остался');
  assert.equal(merged.current.damage.other, 600_000, 'чужой урон подтянулся');
});

test('после сквозного чтения сохранение не удваивает чужой урон', async () => {
  const redis = makeFakeRedis();
  const { A, B } = await twoInstances(redis, baseWorldBoss());

  await A.save({ _worldBoss: withDamage(baseWorldBoss(), 'other', 200_000) });
  const merged = await B.refreshKey('_worldBoss', baseWorldBoss(), mergeWorldBoss);
  // B ничего своего не добавлял — запись после чтения обязана оставить KV как есть.
  await B.save({ _worldBoss: merged });

  const stored = readBlob(redis)._worldBoss.current;
  assert.equal(stored.damage.other, 600_000, 'чужие 200К не посчитались дважды');
  assert.equal(stored.damage.phone, 600_000);
});

test('чтение переживает пустую копию инстанса (холодный старт)', async () => {
  const redis = makeFakeRedis();
  const { B } = await twoInstances(redis, baseWorldBoss());
  const fresh = await B.refreshKey('_worldBoss', {}, mergeWorldBoss);
  assert.equal(fresh.current.damage.phone, 600_000, 'пустая копия не обнуляет событие');
});

test('проводка: каждый обработчик события начинается со сквозного чтения', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'world-boss.js'), 'utf8');

  // Обработчик, который читает состояние из памяти инстанса без syncWorld(),
  // вернёт игроку чужую (устаревшую) картину события — тот самый баг.
  const handlers = [
    "app.get('/api/world-boss/state/:userId'",
    'async function attackOp(',
    "app.post('/api/world-boss/claim'",
    "app.post('/api/world-boss/claim-rank'",
  ];
  for (const start of handlers) {
    const idx = src.indexOf(start);
    assert.ok(idx > 0, `не найден обработчик ${start}`);
    const head = src.slice(idx, idx + 900);
    const sync = head.indexOf('await syncWorld()');
    const read = Math.min(...['stateFor(', 'ensureWorldBossState('].map((n) => {
      const i = head.indexOf(n);
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    }));
    assert.ok(sync >= 0, `${start}: нет сквозного чтения состояния`);
    assert.ok(sync < read, `${start}: состояние читается раньше синхронизации`);
  }

  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /refreshWorldBoss,/, 'сервер обязан передавать refreshWorldBoss в роуты');
});
