// Аудит 04.09 «урон бегает / попытка не засчитывается»:
//  1. Lua-дедуп атаки по requestId: повтор attackOp (конфликт профиля,
//     авторетрай на 503) возвращает записанный урон БЕЗ второго инкремента
//     spent/damage — один клик = одна попытка = одна порция урона;
//  2. merge счётчиков попыток — дельта (встречные атаки с двух инстансов
//     складываются), а не MAX (1+1 терялось в 1);
//  3. merge purchased — одинаковое значение двух сторон против synced
//     применяется ОДИН раз (зеркало одной покупки не удваивается).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorldBossStore, mergeWorldBoss } = require('../storage');

const KEY = 'aob:world_boss';
const VER = 'aob:world_boss:ver';
const DAY = '2026-09-04';

const freshState = () => ({
  current: {
    date: DAY, bossId: 'morvella_blood_eclipse', maxHp: 10_000_000, hp: 10_000_000,
    damage: {}, best: {}, attacks: {}, claimed: {}, rankClaimed: {}, purchased: {},
    attackRequests: {}, closed: false, ranking: null,
  },
  previous: null,
  championId: null,
});

/** Фейковый Redis, зеркалящий WORLD_BOSS_ATTACK_LUA С дедупом по requestId. */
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
      const [userId, dealtRaw, date, win, limit, , , reqId] = args;
      const raw = data.get(dataKey);
      if (!raw) throw new Error('WB_NO_STATE');
      const st = JSON.parse(raw);
      const cur = st.current;
      if (String(cur.date) !== date) throw new Error('WB_DATE_MISMATCH');
      cur.attackRequests = cur.attackRequests || {};
      const prevReq = cur.attackRequests[userId];
      // Зеркало дедупа из скрипта: тот же requestId — отдаём записанное, мир
      // не трогаем.
      if (reqId && prevReq && String(prevReq.requestId) === String(reqId)) {
        const verDup = parseInt(data.get(verKey) ?? '0', 10) || 0;
        return JSON.stringify({ state: raw, dealt: prevReq.dealt, version: verDup, replay: true });
      }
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
      if (reqId) cur.attackRequests[userId] = { requestId: reqId, dealt };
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

test('повтор атаки с тем же requestId — replay без второго инкремента', async () => {
  const redis = fakeRedis();
  await newStore(redis).save(freshState());
  const store = newStore(redis);
  const args = { userId: 'p1', damage: 5000, date: DAY, windowIndex: 0, attacksPerWindow: 3, requestId: 'req_abc' };

  const first = await store.applyAttack(args);
  assert.equal(first.ok, true);
  assert.equal(first.replay, false, 'первая атака применена');
  assert.equal(first.dealt, 5000);

  const second = await store.applyAttack(args);
  assert.equal(second.ok, true);
  assert.equal(second.replay, true, 'повтор распознан как дубль');
  assert.equal(second.dealt, 5000, 'отдаём уже записанный урон — ответ ретрая тот же');

  assert.equal(stored(redis).damage.p1, 5000, 'урон НЕ удвоен');
  assert.equal(stored(redis).attacks.p1['0'], 1, 'попытка списана ОДИН раз');
});

test('другой requestId — честная вторая атака', async () => {
  const redis = fakeRedis();
  await newStore(redis).save(freshState());
  const store = newStore(redis);
  await store.applyAttack({ userId: 'p1', damage: 5000, date: DAY, windowIndex: 0, attacksPerWindow: 3, requestId: 'req_1' });
  const second = await store.applyAttack({ userId: 'p1', damage: 3000, date: DAY, windowIndex: 0, attacksPerWindow: 3, requestId: 'req_2' });
  assert.equal(second.replay, false);
  assert.equal(stored(redis).damage.p1, 8000, 'обе атаки засчитаны');
  assert.equal(stored(redis).attacks.p1['0'], 2);
});

test('атака без requestId (старый вызывающий) работает как раньше', async () => {
  const redis = fakeRedis();
  await newStore(redis).save(freshState());
  const store = newStore(redis);
  const r = await store.applyAttack({ userId: 'p1', damage: 100, date: DAY, windowIndex: 0, attacksPerWindow: 3 });
  assert.equal(r.ok, true);
  assert.equal(r.replay, false);
  assert.equal(stored(redis).damage.p1, 100);
});

test('merge попыток — дельта: встречные атаки с двух инстансов складываются', () => {
  const day = (spent, over = {}) => ({
    date: DAY, bossId: 'x', maxHp: 1000, hp: 1000,
    damage: {}, best: {}, attacks: { p1: { 0: spent } }, claimed: {}, rankClaimed: {},
    purchased: {}, closed: false, ranking: null, ...over,
  });
  const synced = { current: day(0), previous: null, championId: null };
  const local = { current: day(1, { damage: { p1: 5000 } }), previous: null, championId: null };
  const remote = { current: day(1, { damage: { p1: 3000 } }), previous: null, championId: null };
  const merged = mergeWorldBoss(local, remote, synced);
  assert.equal(merged.current.attacks.p1['0'], 2,
    'две РАЗНЫЕ атаки одного игрока с двух инстансов = 2 попытки (MAX терял одну)');
  assert.equal(merged.current.damage.p1, 8000, 'урон обеих тоже доехал');
});

test('merge purchased: оплаченные покупки с двух инстансов суммируются', () => {
  const day = (purchased) => ({
    date: DAY, bossId: 'x', maxHp: 1000, hp: 1000,
    damage: {}, best: {}, attacks: {}, claimed: {}, rankClaimed: {},
    purchased: { ...purchased }, closed: false, ranking: null,
  });
  const synced = { current: day({}), previous: null, championId: null };
  const l1 = { current: day({ p1: 1 }), previous: null, championId: null };
  const r1 = { current: day({ p1: 1 }), previous: null, championId: null };
  // Два инстанса провели по РАЗНОЙ покупке одного игрока (обе оплачены
  // алмазами) — merge обязан зачесть обе. Потеря оплаченного товара хуже,
  // чем возможное зеркало (оно клампится PURCHASABLE_ATTACKS на чтении).
  assert.equal(mergeWorldBoss(l1, r1, synced).current.purchased.p1, 2);
});

test('route: фолбэк атаки откатывает мутации при падении saveWorld (source-check)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'world-boss.js'), 'utf8');
  const fallback = src.slice(src.indexOf('const live = stateFor(Date.now());'));
  assert.match(fallback.slice(0, 1500), /const backup = JSON\.parse\(JSON\.stringify\(live\)\)/,
    'снапшот до мутаций фолбэка');
  assert.match(fallback.slice(0, 1500), /Object\.assign\(live, backup\)/,
    'откат мутаций в catch — фантом не живёт в памяти инстанса');
  assert.match(fallback.slice(0, 1500), /if \(!wb\.spendAttack\(live, user\.id, now\)\)/,
    'spendAttack=false честно отклоняет атаку');
});

test('route: requestId проброшен в applyAttack, 429 форсит refresh (source-check)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'world-boss.js'), 'utf8');
  const call = src.slice(src.indexOf('await applyAttack({'));
  assert.match(call.slice(0, 900), /requestId,/,
    'requestId уходит в Lua-дедуп');
  const noAttacks = src.slice(src.indexOf("applied.reason === 'no_attacks'"));
  assert.match(noAttacks.slice(0, 500), /refreshWorldBoss\(\{ force: true \}\)/,
    'перед 429 holder синхронизируется с KV');
});
