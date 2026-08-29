// Купленные за алмазы попытки мирового босса (жалоба 29.08: «купил попытку,
// а атаковать не даёт — «Атаки в этом окне закончились» при свободной 1/4»).
//
// Корень бага: роут атаки передавал в атомарный Lua-путь жёсткий
// ATTACKS_PER_WINDOW (3) вместо персонального капа (база + purchased).
// JS-пречек видел свободную купленную попытку и пускал дальше, бой
// симулировался целиком, а Lua отбивал WB_NO_ATTACKS на третьей атаке.
// До 28.08 баг маскировался: WB_NO_ATTACKS ошибочно классифицировался как
// WB_NO_STATE и уходил в CAS-фолбэк, который атаку пропускал.
//
// Плюс две дыры ПОТЕРИ покупки: mergeWorldBossDay не мержил `purchased`
// (CAS-конфликт затирал свежую покупку — алмазы списаны, попытки нет), и
// WORLD_BOSS_MAPS не нормализовал `purchased` после Lua round-trip
// (пустая карта возвращалась массивом, JSON.stringify её выбрасывал).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorldBossStore } = require('../storage');

const KEY = 'aob:world_boss';
const VER = 'aob:world_boss:ver';
const DAY = '2026-08-29';

const freshState = () => ({
  current: {
    date: DAY, bossId: 'morvella_blood_eclipse', maxHp: 1_000_000, hp: 1_000_000,
    damage: {}, best: {}, attacks: {}, claimed: {}, rankClaimed: {}, purchased: {},
    closed: false, ranking: null,
  },
  previous: null,
  championId: null,
});

/** Фейковый Redis, зеркалящий семантику WORLD_BOSS_ATTACK_LUA (как в world-boss-store.test.js). */
function fakeRedis() {
  const data = new Map();
  return {
    data,
    async get(k) { return data.has(k) ? data.get(k) : null; },
    async set(k, v) { data.set(k, v); return 'OK'; },
    async eval(script, keys, args) {
      const [dataKey, verKey] = keys;
      if (!script.includes('WB_NO_STATE')) { // CAS
        const [expected, payload] = args;
        const cur = parseInt(data.get(verKey) ?? '0', 10) || 0;
        if (cur !== Number(expected)) return 0;
        data.set(dataKey, payload); data.set(verKey, String(cur + 1));
        return 1;
      }
      const [userId, dealtRaw, date, win, limit] = args;
      const raw = data.get(dataKey);
      if (!raw) throw new Error('WB_NO_STATE');
      const st = JSON.parse(raw);
      const cur = st.current;
      if (!cur) throw new Error('WB_NO_CURRENT');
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
      if ((Number(cur.best[userId]) || 0) < dealt) cur.best[userId] = dealt;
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

test('Lua-путь уважает персональный кап: купленная четвёртая атака проходит', async () => {
  const redis = fakeRedis();
  await newStore(redis).save(freshState());
  const store = newStore(redis);
  // Игрок потратил 3 базовые и купил 1 — кап 4 (так роут считает wb.attackCap).
  const args = { userId: 'p1', damage: 100, date: DAY, windowIndex: 0, attacksPerWindow: 4 };
  for (let i = 0; i < 4; i += 1) {
    assert.equal((await store.applyAttack(args)).ok, true, `атака ${i + 1} из 4 засчитана`);
  }
  const fifth = await store.applyAttack(args);
  assert.equal(fifth.ok, false);
  assert.equal(fifth.reason, 'no_attacks', 'пятая атака отклоняется — кап 4 исчерпан');
  assert.equal(stored(redis).damage.p1, 400, 'урон за все четыре атаки, включая купленную');
});

test('роут атаки передаёт в Lua персональный кап, а не жёсткую базу', () => {
  // Регрессия: attacksPerWindow: wb.ATTACKS_PER_WINDOW превращал покупку в
  // потерю алмазов. Источник проверяем текстом — поведение Lua-пути выше.
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'world-boss.js'), 'utf8');
  const call = src.slice(src.indexOf('await applyAttack({'));
  assert.match(call.slice(0, call.indexOf('})')), /attacksPerWindow: wb\.attackCap\(state, user\.id\)/,
    'applyAttack обязан получать кап с купленными попытками');
});

test('CAS-конфликт не затирает покупку: purchased сливается дельтой', async () => {
  // Два инстанса независимо провели по покупке одного игрока (обе оплачены):
  // обе обязаны зачесться. До фикса поле purchased в mergeWorldBossDay не
  // мержилось вообще — remote-версия затирала свежую покупку.
  const redis = fakeRedis();
  await newStore(redis).save(freshState());
  const A = newStore(redis); const B = newStore(redis);
  const sa = await A.refresh(null); const sb = await B.refresh(null);
  sa.current.purchased = { p1: 1 }; // покупка №1 (инстанс A)
  sb.current.purchased = { p1: 1 }; // покупка №2 (инстанс B, та же база)
  assert.equal((await A.save(sa)).ok, true);
  const res = await B.save(sb);
  assert.equal(res.ok, true);
  assert.equal(stored(redis).purchased.p1, 2, 'обе оплаченные покупки зачтены');
});

test('покупка ДРУГОГО игрока на соседнем инстансе не теряется', async () => {
  const redis = fakeRedis();
  await newStore(redis).save(freshState());
  const A = newStore(redis); const B = newStore(redis);
  const sa = await A.refresh(null); const sb = await B.refresh(null);
  sa.current.purchased = { p1: 1 };
  sb.current.purchased = { p2: 1 };
  assert.equal((await A.save(sa)).ok, true);
  assert.equal((await B.save(sb)).ok, true);
  assert.deepEqual(stored(redis).purchased, { p1: 1, p2: 1 }, 'покупки обоих игроков уцелели');
});

test('пустая карта purchased, вернувшаяся из Lua массивом, нормализуется', async () => {
  // cjson отдаёт {} как []; без нормализации grantPurchasedAttack писал бы
  // именованное свойство в массив, и JSON.stringify его молча выбрасывал —
  // покупка исчезала при ближайшем сохранении.
  const redis = fakeRedis();
  const broken = freshState();
  broken.current.purchased = [];
  redis.data.set(KEY, JSON.stringify(broken));
  redis.data.set(VER, '1');

  const state = await newStore(redis).refresh(null);
  assert.deepEqual(state.current.purchased, {}, 'карта покупок снова объект');
  state.current.purchased.p1 = 1;
  await newStore(redis).save(state);
  assert.equal(stored(redis).purchased.p1, 1, 'покупка доезжает до KV');
});
