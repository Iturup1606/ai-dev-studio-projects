// Заказы Real Shop (aob:shop:order:*) писались в KV БЕЗ срока жизни и копились
// вечно: у каждой попытки покупки свой ключ, уборщика нет. Wave 4: EX ~90
// суток при записи; каждая перезапись (confirm/fulfill) продлевает срок, так
// что живой заказ не истечёт посреди оплаты.
//
// Здесь фейковый redis ловит аргументы SET: проверяем, что TTL ставится,
// и что per-user индекс (SADD) по-прежнему ведётся — от него зависит
// recovery оплаченных, но не выданных заказов.
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const STORAGE_PATH = require.resolve('../storage');

function makeRedis() {
  const kv = new Map();
  const sets = new Map();
  const setCalls = [];
  return {
    kv,
    sets,
    setCalls,
    async set(key, value, opts) {
      setCalls.push({ key, value, opts });
      kv.set(key, value);
      return 'OK';
    },
    async sadd(key, member) {
      const set = sets.get(key) || new Set();
      set.add(String(member));
      sets.set(key, set);
      return 1;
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

describe('saveShopOrder — TTL ~90 суток на ключ заказа', () => {
  let redis; let storage;
  beforeEach(() => {
    redis = makeRedis();
    storage = freshStorage(redis);
  });

  it('заказ пишется с EX ≈ 90 суток', async () => {
    const res = await storage.saveShopOrder({ orderId: 'ord_1', userId: 'guest_1', status: 'pending' });
    assert.equal(res.ok, true);

    const call = redis.setCalls.find((c) => c.key === 'aob:shop:order:ord_1');
    assert.ok(call, 'заказ записан своим ключом');
    const daySec = 24 * 60 * 60;
    assert.ok(call.opts && typeof call.opts.ex === 'number', 'TTL обязан быть');
    assert.ok(call.opts.ex >= 89 * daySec && call.opts.ex <= 91 * daySec,
      `EX=${call.opts.ex}, ожидали ~90 суток`);
  });

  it('per-user индекс заказов ведётся, как раньше', async () => {
    await storage.saveShopOrder({ orderId: 'ord_2', userId: 'guest_9', status: 'pending' });
    assert.ok(redis.sets.get('aob:shop:userorders:guest_9')?.has('ord_2'),
      'recovery по индексу пользователя не сломан');
  });

  it('константа TTL экспортирована и равна 90 суткам', () => {
    assert.equal(storage.SHOP_ORDER_TTL_SEC, 90 * 24 * 60 * 60);
  });
});
