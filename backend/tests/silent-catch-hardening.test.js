// Обработка сбоев на денежных путях (аудит: молчаливые catch).
// 1) real-shop read-back: сбой чтения KV не молчит (лог с orderId), заказ
//    честно уходит в reconciliation_required — не fulfilled.
// 2) guild blob: несериализуемые данные — save() падает громко (честный 503
//    на роуте), а не пишет молчаливый null в merge-снимок.
const test = require('node:test');
const assert = require('node:assert/strict');
const { grantPersistVerify } = require('../shop-routes');
const { createGuildBlobStore } = require('../storage');

function captureConsoleError() {
  const real = console.error;
  const calls = [];
  console.error = (...args) => { calls.push(args); };
  return { calls, restore: () => { console.error = real; } };
}

test('real-shop read-back: сбой loadUser → reconciliation_required + лог с orderId', async () => {
  const cap = captureConsoleError();
  // storage — модульный синглтон, grantPersistVerify читает его напрямую:
  // временно подменяем useKv/loadUser (и возвращаем обратно).
  const storage = require('../storage');
  const savedUseKv = storage.useKv;
  const savedLoadUser = storage.loadUser;
  storage.useKv = true;
  storage.loadUser = async () => { throw new Error('KV read timeout'); };
  try {
    const user = { id: 'u1', resources: {}, fulfilledOrderIds: [] };
    const order = { orderId: 'order_test_1', userId: 'u1', productId: 'p1', currency: 'USDC', amount: 5 };
    const product = { productId: 'p1', reward: { gold: 100 } };
    const deps = {
      antiCheat: {
        applyResourceChange: (u, deltas) => {
          for (const [k, v] of Object.entries(deltas)) {
            u.resources[k] = (u.resources[k] || 0) + v;
          }
          return { ok: true };
        },
        recordClaim: () => {},
      },
      saveDataToDisk: async () => ({ ok: true }),
      rewardDeps: {},
    };

    const result = await grantPersistVerify(order, product, user, deps, {});
    assert.equal(result.ok, false, 'заказ НЕ fulfilled при непроверенной выдаче');
    assert.equal(result.stage, 'reconciliation_required');
    assert.equal(result.reason, 'readback_missing');
    // Выдача в память прошла (довыдастся reconcile по fulfilledOrderIds).
    assert.equal(user.resources.gold, 100);

    const logged = cap.calls.some((args) => {
      const ctx = args[1] || {};
      return String(args[0]).includes('read-back') && ctx.orderId === 'order_test_1';
    });
    assert.ok(logged, 'сбой read-back залогирован с orderId');
  } finally {
    storage.useKv = savedUseKv;
    storage.loadUser = savedLoadUser;
    cap.restore();
  }
});

test('guild blob: несериализуемая гильдия → save() падает громко, без silent null', async () => {
  const cap = captureConsoleError();
  try {
    const redis = {
      async get() { return null; },
      async eval() { return 1; },
    };
    const store = createGuildBlobStore(redis);
    await store.load();
    // BigInt роняет JSON.stringify — старый код писал бы null в merge-снимок.
    const broken = { g1: { id: 'g1', name: 'Broken', level: 1n } };
    await assert.rejects(
      store.save(broken),
      /BigInt|GUILD_SNAPSHOT_FAILED|serialize/i,
      'save() должен честно упасть, а не писать null в снимок',
    );
  } finally {
    cap.restore();
  }
});
