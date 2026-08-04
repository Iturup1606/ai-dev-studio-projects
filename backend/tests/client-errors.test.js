// Отчёты о крахах вкладок: кольцевой буфер на 50 в отдельном KV-ключе с TTL.
//
// Повод: краш Alliance у игрока на телефоне. TabErrorBoundary писал только в
// console.error, до которой не добраться, и час ушёл на диагностику вслепую.
// Ключевое требование к отчёту — по нему должно быть видно, старый ли это чанк
// в кэше PWA (версия сборки + состояние SW) или сломанный код (сообщение и стек).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  createClientErrorLog, normalizeReport, CLIENT_ERRORS_MAX, CLIENT_ERRORS_TTL_SEC, CLIENT_ERRORS_KEY,
} = require('../client-errors');

/** Минимальная подделка Upstash: список + TTL. */
function fakeRedis() {
  const lists = new Map();
  const ttls = new Map();
  return {
    calls: { expire: 0 },
    async lpush(key, value) {
      if (!lists.has(key)) lists.set(key, []);
      lists.get(key).unshift(value);
      return lists.get(key).length;
    },
    async ltrim(key, start, stop) {
      const arr = lists.get(key) || [];
      lists.set(key, arr.slice(start, stop + 1));
      return 'OK';
    },
    async expire(key, sec) { ttls.set(key, sec); this.calls.expire += 1; return 1; },
    async lrange(key, start, stop) { return (lists.get(key) || []).slice(start, stop + 1); },
    _len: (key) => (lists.get(key) || []).length,
    _ttl: (key) => ttls.get(key),
  };
}

const storageWith = (redis) => ({ useKv: true, getRedis: () => redis });

describe('нормализация отчёта', () => {
  it('берёт поля, по которым отличается старый чанк от сломанного кода', () => {
    const e = normalizeReport({
      tab: 'guild',
      message: 'Failed to fetch dynamically imported module',
      componentStack: '\n at AllianceTab',
      appVersion: '1.9.56',
      swState: 'active-controlled',
      userAgent: 'Mozilla/5.0 (iPhone)',
      url: 'https://ageofblood.net/',
    }, { userId: 'guest_1' });
    assert.equal(e.tab, 'guild');
    assert.equal(e.appVersion, '1.9.56');
    assert.equal(e.swState, 'active-controlled');
    assert.equal(e.userId, 'guest_1');
    assert.ok(e.at > 0);
  });

  it('обрезает длинные строки и не пускает объекты', () => {
    const e = normalizeReport({
      tab: 'x'.repeat(500),
      message: 'y'.repeat(5000),
      componentStack: 'z'.repeat(9000),
      userAgent: { evil: true },
    });
    assert.equal(e.tab.length, 40);
    assert.equal(e.message.length, 300);
    assert.equal(e.componentStack.length, 1500);
    assert.equal(typeof e.userAgent, 'string');
  });

  it('мусор на входе не роняет нормализацию', () => {
    for (const bad of [null, undefined, 'строка', 42, []]) {
      const e = normalizeReport(bad);
      assert.equal(e.message, null);
      assert.ok(e.at > 0);
    }
  });
});

describe('кольцевой буфер в KV', () => {
  it('хранит не больше 50 и ставит TTL', async () => {
    const redis = fakeRedis();
    const log = createClientErrorLog({ storage: storageWith(redis) });
    for (let i = 0; i < CLIENT_ERRORS_MAX + 17; i += 1) {
      await log.push(normalizeReport({ tab: 'guild', message: `err ${i}` }));
    }
    assert.equal(redis._len(CLIENT_ERRORS_KEY), CLIENT_ERRORS_MAX);
    assert.equal(redis._ttl(CLIENT_ERRORS_KEY), CLIENT_ERRORS_TTL_SEC);

    const { entries, source } = await log.list();
    assert.equal(source, 'kv');
    assert.equal(entries.length, CLIENT_ERRORS_MAX);
    // Свежие сверху: последний записанный — первый в выдаче.
    assert.match(entries[0].message, /err 66/);
  });

  it('сбой KV не роняет запись игрока и отдаёт память', async () => {
    const broken = { useKv: true, getRedis: () => { throw new Error('kv down'); } };
    const log = createClientErrorLog({ storage: broken });
    await log.push(normalizeReport({ tab: 'guild', message: 'boom' })); // не бросает
    const { entries, source } = await log.list();
    assert.equal(entries.length, 1);
    assert.match(source, /memory/);
  });

  it('без KV работает на памяти', async () => {
    const log = createClientErrorLog({ storage: null });
    await log.push(normalizeReport({ tab: 'shop', message: 'local' }));
    const { entries, source } = await log.list();
    assert.equal(source, 'memory');
    assert.equal(entries[0].tab, 'shop');
  });
});
