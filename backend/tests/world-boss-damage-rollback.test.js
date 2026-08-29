// Откат урона мирового босса посреди суток (жалоба 29.08: «было 1.6M урона,
// стало 400K», «урон уменьшается» у нескольких игроков).
//
// Корень №1 — mergeWorldBossDay сливал сутки против synced-базы ЧУЖОЙ ДАТЫ.
// Инстанс, проспавший ролловер (троттл refresh'а в первые 500мс после
// полуночи, замороженный serverless-инстанс, ошибка чтения KV под catch),
// нёс вчерашний syncedJson. В mergeMapThreeWay игрок из базы, отсутствующий в
// свежих локальных сутках, считался «удалённым» — и его СЕГОДНЯШНИЙ урон из
// remote выбрасывался; у оставшихся дельта считалась против ВЧЕРАШНИХ чисел
// и обнулялась клампом. Одно CAS-слияние после полуночи схлопывало дневной
// урон всего сервера.
//
// Корень №2 — ЛЮБАЯ ошибка eval (таймаут, рейт-лимит Upstash) навсегда
// выключала Lua-путь на инстансе: luaUnsupported ставился без разбора, и все
// последующие атаки шли CAS-фолбэком, теряющим урон под параллелью.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorldBossStore } = require('../storage');

const KEY = 'aob:world_boss';
const VER = 'aob:world_boss:ver';
const YESTERDAY = '2026-08-28';
const TODAY = '2026-08-29';

const dayState = (date, damage) => ({
  current: {
    date, bossId: 'morvella_blood_eclipse', maxHp: 10_000_000,
    hp: 10_000_000 - Object.values(damage).reduce((s, v) => s + v, 0),
    damage: { ...damage }, best: {}, attacks: {}, claimed: {}, rankClaimed: {},
    closed: false, ranking: null,
  },
  previous: null,
  championId: null,
});

function fakeRedis() {
  const data = new Map();
  return {
    data,
    evalCalls: 0,
    failEval: null, // можно подменить на лету: функция-заглушка Lua-ветки
    async get(k) { return data.has(k) ? data.get(k) : null; },
    async set(k, v) { data.set(k, v); return 'OK'; },
    async eval(script, keys, args) {
      this.evalCalls += 1;
      const [dataKey, verKey] = keys;
      if (!script.includes('WB_NO_STATE')) { // CAS
        const [expected, payload] = args;
        const cur = parseInt(data.get(verKey) ?? '0', 10) || 0;
        if (cur !== Number(expected)) return 0;
        data.set(dataKey, payload); data.set(verKey, String(cur + 1));
        return 1;
      }
      if (this.failEval) return this.failEval();
      const [userId, dealtRaw, date, win, limit] = args;
      const st = JSON.parse(data.get(dataKey));
      const cur = st.current;
      if (String(cur.date) !== date) throw new Error('WB_DATE_MISMATCH');
      cur.attacks = cur.attacks || {}; cur.damage = cur.damage || {}; cur.best = cur.best || {};
      const mine = cur.attacks[userId] || {};
      const spent = Number(mine[win] || 0);
      if (spent >= Number(limit)) throw new Error('WB_NO_ATTACKS');
      mine[win] = spent + 1;
      cur.attacks[userId] = mine;
      const dealt = Math.min(Math.max(0, Number(dealtRaw)), Number(cur.hp) || 0);
      cur.hp -= dealt;
      cur.damage[userId] = (Number(cur.damage[userId]) || 0) + dealt;
      const out = JSON.stringify(st);
      data.set(dataKey, out);
      const ver = (parseInt(data.get(verKey) ?? '0', 10) || 0) + 1;
      data.set(verKey, String(ver));
      return JSON.stringify({ state: out, dealt, version: ver });
    },
  };
}

const stored = (redis) => JSON.parse(redis.data.get(KEY)).current;
const newStore = (redis) => createWorldBossStore(redis, { sleep: () => Promise.resolve(), jitter: () => 0 });

test('репро: synced-база вчерашней даты не схлопывает урон новых суток', async () => {
  const redis = fakeRedis();
  const store = newStore(redis);
  // Инстанс синкнулся ВЧЕРА: syncedJson = вчерашние сутки с итоговым уроном.
  await store.save(dayState(YESTERDAY, { avarise: 1_600_000, bob: 900_000 }));
  // За полночь KV переехал на новые сутки (cron + атаки с других инстансов).
  redis.data.set(KEY, JSON.stringify(dayState(TODAY, { avarise: 300_000, bob: 200_000, cara: 150_000 })));
  redis.data.set(VER, '2');
  // Проспавший инстанс (synced всё ещё вчера) сохраняет свежие локальные сутки
  // с одной новой атакой avarise на 400K → CAS-конфликт → слияние с базой.
  const res = await store.save(dayState(TODAY, { avarise: 400_000 }));
  assert.equal(res.ok, true);
  const dmg = stored(redis).damage;
  assert.equal(dmg.bob, 200_000,
    'игрок из вчерашней базы, отсутствующий локально, НЕ считается удалённым');
  assert.equal(dmg.cara, 150_000, 'игрок только из remote сохранён');
  assert.equal(dmg.avarise, 700_000,
    'локальная дельта новых суток добавлена к remote, а не обнулена против вчерашних 1.6M');
});

test('база ТОЙ ЖЕ даты продолжает сливать инкременты обеих сторон', async () => {
  const redis = fakeRedis();
  const A = newStore(redis); const B = newStore(redis);
  await A.save(dayState(TODAY, { p1: 100_000 }));
  const sa = await A.refresh(null); const sb = await B.refresh(null);
  sa.current.damage.p1 += 50_000; // атака через A
  sb.current.damage.p2 = 70_000;  // атака через B
  assert.equal((await A.save(sa)).ok, true);
  assert.equal((await B.save(sb)).ok, true);
  const dmg = stored(redis).damage;
  assert.equal(dmg.p1, 150_000, 'дельта A применилась');
  assert.equal(dmg.p2, 70_000, 'дельта B применилась');
});

test('transient-ошибка eval не выключает Lua-путь навсегда', async () => {
  const redis = fakeRedis();
  redis.data.set(KEY, JSON.stringify(dayState(TODAY, {})));
  redis.data.set(VER, '1');
  const store = newStore(redis);
  redis.failEval = () => { throw new Error('Upstash request timeout'); };
  const first = await store.applyAttack({ userId: 'p1', damage: 100, date: TODAY, windowIndex: 0, attacksPerWindow: 3 });
  assert.equal(first.ok, false);
  assert.equal(first.reason, 'unsupported', 'эта атака уходит на CAS-путь');
  // Следующая атака СНОВА пробует Lua: флага «навсегда» быть не должно.
  redis.failEval = null;
  const second = await store.applyAttack({ userId: 'p1', damage: 100, date: TODAY, windowIndex: 0, attacksPerWindow: 3 });
  assert.equal(second.ok, true, 'Lua-путь восстановился после transient-ошибки');
  assert.equal(stored(redis).damage.p1, 100);
});

test('отсутствие eval в Redis по-прежнему выключает Lua-путь насовсем', async () => {
  const redis = fakeRedis();
  redis.failEval = () => { throw new Error('ERR unknown command EVAL'); };
  redis.data.set(KEY, JSON.stringify(dayState(TODAY, {})));
  redis.data.set(VER, '1');
  const store = newStore(redis);
  const first = await store.applyAttack({ userId: 'p1', damage: 100, date: TODAY, windowIndex: 0, attacksPerWindow: 3 });
  assert.equal(first.reason, 'unsupported');
  const callsAfterFirst = redis.evalCalls;
  const second = await store.applyAttack({ userId: 'p1', damage: 100, date: TODAY, windowIndex: 0, attacksPerWindow: 3 });
  assert.equal(second.reason, 'unsupported');
  assert.equal(redis.evalCalls, callsAfterFirst, 'второй вызов даже не пробует eval');
});
