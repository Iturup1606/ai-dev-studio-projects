// Хранилище мирового босса на СВОЁМ ключе (1.9.19).
//
// История правок по жалобе «уроны общие и рейтинг разные на телефоне и на ПК»:
//   1.9.16 — слияние состояния при CAS-конфликте (запись);
//   1.9.17 — сквозное чтение из KV (инстансы больше не расходятся);
//   1.9.18 — ссылка на состояние не подменяется под запросом в полёте;
//   1.9.19 — событие уехало из блоба гильдий в свой ключ, а урон применяется
//            атомарно: замер офлайн на фейковом Redis показал, что при 12
//            одновременных атаках CAS-путь терял ШЕСТЬ ударов из двенадцати.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorldBossStore } = require('../storage');

const KEY = 'aob:world_boss';
const VER = 'aob:world_boss:ver';
const DAY = '2026-07-31';

const freshState = (damage = {}) => ({
  current: {
    date: DAY, bossId: 'varkhan_world_devourer', maxHp: 1_000_000, hp: 1_000_000,
    damage: { ...damage }, best: {}, attacks: {}, claimed: {}, rankClaimed: {},
    closed: false, ranking: null,
  },
  previous: null,
  championId: null,
});

/**
 * Фейковый Redis. `eval` умеет два скрипта: CAS (как в бою) и «атака» —
 * последний ЗЕРКАЛИТ семантику WORLD_BOSS_ATTACK_LUA, чтобы проверить
 * атомарность и контракт ответа без живого Lua-интерпретатора. Сам скрипт
 * дополнительно проверяется на проде сразу после деплоя.
 */
function fakeRedis({ latency = 1, luaSupported = true } = {}) {
  const data = new Map();
  const wait = () => new Promise((r) => setTimeout(r, latency));
  return {
    data,
    async get(k) { await wait(); return data.has(k) ? data.get(k) : null; },
    async set(k, v) { await wait(); data.set(k, v); return 'OK'; },
    async eval(script, keys, args) {
      await wait();
      const [dataKey, verKey] = keys;
      if (!script.includes('WB_NO_STATE')) { // CAS
        const [expected, payload] = args;
        const cur = parseInt(data.get(verKey) ?? '0', 10) || 0;
        if (cur !== Number(expected)) return 0;
        data.set(dataKey, payload); data.set(verKey, String(cur + 1));
        return 1;
      }
      if (!luaSupported) throw new Error('ERR unknown command EVAL');
      const [userId, dealtRaw, date, win, limit, dotCapped, dotTotal] = args;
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
      let dealt = Math.min(Math.max(0, Number(dealtRaw)), Number(cur.hp) || 0);
      cur.hp -= dealt;
      cur.damage[userId] = (Number(cur.damage[userId]) || 0) + dealt;
      if ((Number(cur.best[userId]) || 0) < dealt) cur.best[userId] = dealt;
      // Зеркало строк Lua: агрегат наблюдаемости капа DoT за сутки.
      cur.dotTicksCapped = (Number(cur.dotTicksCapped) || 0) + (Number(dotCapped) || 0);
      cur.dotTicksTotal = (Number(cur.dotTicksTotal) || 0) + (Number(dotTotal) || 0);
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

test('чтение отдаёт то, что лежит в KV', async () => {
  const redis = fakeRedis();
  await newStore(redis).save(freshState({ other: 5000 }));
  const fresh = await newStore(redis).refresh(null);
  assert.equal(fresh.current.damage.other, 5000);
});

test('первое чтение инстанса не удваивает урон миграционной копии', async () => {
  const redis = fakeRedis();
  await newStore(redis).save(freshState({ other: 5000 }));
  // Инстанс поднялся с копией из старого блоба гильдий — она НЕ должна
  // сложиться с той же записью в новом ключе.
  const store = newStore(redis);
  const fresh = await store.refresh(freshState({ other: 5000 }));
  assert.equal(fresh.current.damage.other, 5000, 'урон остался прежним, а не 10 000');
});

test('репро: двенадцать одновременных атак — ни одна не теряется', async () => {
  const redis = fakeRedis();
  await newStore(redis).save(freshState());
  const instances = Array.from({ length: 12 }, () => newStore(redis));
  const res = await Promise.all(instances.map((store, i) => store.applyAttack({
    userId: `p${i + 1}`, damage: 1000 * (i + 1), date: DAY, windowIndex: 0, attacksPerWindow: 3,
  })));
  assert.equal(res.filter((r) => r.ok).length, 12, 'все двенадцать записей прошли');
  const dmg = stored(redis).damage;
  for (let i = 1; i <= 12; i += 1) assert.equal(dmg[`p${i}`], 1000 * i, `урон p${i}`);
  const total = Object.values(dmg).reduce((s, v) => s + v, 0);
  assert.equal(stored(redis).hp, 1_000_000 - total, 'запас HP сходится с суммой урона');
});

test('атомарная атака копит счётчики капа DoT за сутки', async () => {
  const redis = fakeRedis();
  await newStore(redis).save(freshState());
  const store = newStore(redis);
  const r1 = await store.applyAttack({ userId: 'p1', damage: 100, date: DAY, windowIndex: 0, attacksPerWindow: 3, dotTicksCapped: 7, dotTicksTotal: 9 });
  const r2 = await store.applyAttack({ userId: 'p2', damage: 100, date: DAY, windowIndex: 0, attacksPerWindow: 3, dotTicksCapped: 5, dotTicksTotal: 11 });
  assert.equal(r1.ok && r2.ok, true);
  assert.equal(stored(redis).dotTicksCapped, 12, 'срабатывания капа суммируются атомарно');
  assert.equal(stored(redis).dotTicksTotal, 20);
});

test('атака без счётчиков (старый вызывающий) не ломает агрегат', async () => {
  const redis = fakeRedis();
  await newStore(redis).save(freshState());
  const store = newStore(redis);
  const r = await store.applyAttack({ userId: 'p1', damage: 100, date: DAY, windowIndex: 0, attacksPerWindow: 3 });
  assert.equal(r.ok, true);
  assert.equal(stored(redis).dotTicksCapped, 0);
  assert.equal(stored(redis).dotTicksTotal, 0);
});
test('атомарная атака списывает попытку и не даёт превысить лимит окна', async () => {
  const redis = fakeRedis();
  await newStore(redis).save(freshState());
  const store = newStore(redis);
  const args = { userId: 'p1', damage: 100, date: DAY, windowIndex: 0, attacksPerWindow: 3 };
  for (let i = 0; i < 3; i += 1) assert.equal((await store.applyAttack(args)).ok, true);
  const fourth = await store.applyAttack(args);
  assert.equal(fourth.ok, false);
  assert.equal(fourth.reason, 'no_attacks', 'четвёртая атака в окне отклоняется хранилищем');
  assert.equal(stored(redis).damage.p1, 300, 'урон только за три засчитанные атаки');
});

test('одновременные атаки ОДНОГО игрока не пробивают лимит окна', async () => {
  const redis = fakeRedis();
  await newStore(redis).save(freshState());
  const args = { userId: 'p1', damage: 100, date: DAY, windowIndex: 0, attacksPerWindow: 3 };
  const res = await Promise.all(Array.from({ length: 6 }, () => newStore(redis).applyAttack(args)));
  assert.equal(res.filter((r) => r.ok).length, 3, 'засчитаны ровно три');
  assert.equal(stored(redis).damage.p1, 300);
});

test('урон не уходит ниже нуля по HP', async () => {
  const redis = fakeRedis();
  await newStore(redis).save(freshState());
  const res = await newStore(redis).applyAttack({
    userId: 'p1', damage: 9_999_999, date: DAY, windowIndex: 0, attacksPerWindow: 3,
  });
  assert.equal(res.dealt, 1_000_000, 'сняли ровно остаток');
  assert.equal(stored(redis).hp, 0);
});

test('сутки сменились — атака в старую дату не применяется', async () => {
  const redis = fakeRedis();
  await newStore(redis).save(freshState());
  const res = await newStore(redis).applyAttack({
    userId: 'p1', damage: 100, date: '2026-07-30', windowIndex: 0, attacksPerWindow: 3,
  });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'state', 'вызывающий пройдёт обычным путём и создаст новые сутки');
});

test('без поддержки скрипта откатываемся на обычный путь, а не теряем урон', async () => {
  const redis = fakeRedis({ luaSupported: false });
  await newStore(redis).save(freshState());
  const store = newStore(redis);
  const res = await store.applyAttack({ userId: 'p1', damage: 100, date: DAY, windowIndex: 0, attacksPerWindow: 3 });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'unsupported');

  // Так поступает роут: применяет урон сам и сохраняет состояние через CAS.
  const local = await store.refresh(null);
  local.current.damage.p1 = 100;
  local.current.hp -= 100;
  assert.equal((await store.save(local)).ok, true);
  assert.equal(stored(redis).damage.p1, 100);
});

test('CAS-путь остаётся рабочим для редких записей (журналы, закрытие суток)', async () => {
  const redis = fakeRedis();
  await newStore(redis).save(freshState({ a: 10 }));
  const A = newStore(redis); const B = newStore(redis);
  const sa = await A.refresh(null); const sb = await B.refresh(null);
  sa.current.claimed = { a: [10] };
  sb.current.claimed = { b: [25] };
  assert.equal((await A.save(sa)).ok, true);
  const res = await B.save(sb);
  assert.equal(res.ok, true);
  assert.deepEqual(stored(redis).claimed, { a: [10], b: [25] }, 'журналы обеих сторон уцелели');
});

test('пустые карты, вернувшиеся из Lua массивами, не ломают журналы', async () => {
  // cjson не различает пустой объект и пустой массив: `claimed: {}` может
  // приехать как `[]`. Без нормализации журнал выданных наград перестал бы
  // сохраняться (JSON.stringify выбрасывает именованные свойства массива) —
  // это прямая дорога к двойной выдаче.
  const redis = fakeRedis();
  const broken = freshState();
  broken.current.claimed = []; broken.current.rankClaimed = []; broken.current.damage = [];
  broken.current.attacks = { p1: [2] };
  broken.current.ranking = {};
  redis.data.set(KEY, JSON.stringify(broken));
  redis.data.set(VER, '1');

  const state = await newStore(redis).refresh(null);
  assert.deepEqual(state.current.claimed, {}, 'журнал порогов снова карта');
  assert.deepEqual(state.current.rankClaimed, {});
  assert.deepEqual(state.current.damage, {});
  assert.deepEqual(state.current.attacks.p1, { 0: 2 }, 'потраченные попытки по окнам сохранились');
  assert.equal(state.current.ranking, null, 'пустой рейтинг — null, а не объект (иначе .slice уронит экран)');

  state.current.claimed.p1 = [10];
  await newStore(redis).save(state);
  assert.deepEqual(stored(redis).claimed, { p1: [10] }, 'журнал доезжает до KV');
});

test('самопроверка закрыта админ-доступом и не трогает боевые ключи', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const idx = server.indexOf("app.get('/api/admin/world-boss/selfcheck'");
  assert.ok(idx > 0, 'ручка самопроверки должна быть зарегистрирована');
  assert.match(server.slice(idx, idx + 200), /adminAuth/, 'без админ-доступа ручку наружу не отдаём');

  const storageSrc = fs.readFileSync(path.join(__dirname, '..', 'storage.js'), 'utf8');
  const fn = storageSrc.slice(storageSrc.indexOf('async function selfCheckWorldBossAtomic'));
  const body = fn.slice(0, fn.indexOf('\n}\n'));
  assert.match(body, /selfcheck:\$\{Date\.now\(\)\}/, 'проверка работает на ключах-времянках');
  assert.match(body, /redis\.del\(dataKey, verKey\)/, 'времянки удаляются после проверки');
  assert.ok(!/WORLD_BOSS_KEY\s*,/.test(body), 'боевой ключ события в проверке не используется');
});

test('переезд ключа не должен обнулять событие: копия в блобе и разовый сид', () => {
  // Урок 1.9.19 (боевой инцидент): выделенный ключ ввели и в том же релизе
  // перестали писать копию в блоб гильдий. Первый же инстанс, поднявшийся
  // после деплоя, не нашёл состояния ни там, ни там — и создал чистого босса,
  // стерев дневной прогресс события. Копию убираем только релизом позже, а
  // сид обязан быть идемпотентным.
  const fs = require('node:fs');
  const path = require('node:path');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  assert.match(server, /_worldBoss: worldBossHolder\.get\(\)/,
    'копия состояния обязана уезжать в блоб гильдий как резервный сид');

  const seed = server.slice(server.indexOf('async function seedWorldBossKey'));
  const body = seed.slice(0, seed.indexOf('\n}\n'));
  assert.ok(body.indexOf('refreshWorldBossState') < body.indexOf('saveWorldBossState'),
    'сид обязан сперва проверить ключ: непустой ключ — источник истины');
  assert.match(body, /if \(fresh\?\.current\?\.date\) return;/,
    'непустое состояние в ключе не перезаписываем копией из блоба');
  assert.match(server, /seedWorldBossKey\(\);/, 'сид вызывается при загрузке состояния');
});
