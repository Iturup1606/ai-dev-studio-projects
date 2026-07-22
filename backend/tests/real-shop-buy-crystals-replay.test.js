// Replay-защита /api/real-shop/buy-crystals (зона денег).
// До фикса повтор запроса с тем же x-request-id списание делал no-op
// (chargeResources дедупит по requestId), а товар выдавался повторно:
// pseudoOrder.orderId генерировался заново и дедуп по fulfilledOrderIds
// replay не ловил. Теперь роут обёрнут в withIdempotentResult (как
// /api/shop/buy-pack), а orderId детерминирован по requestId.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { REAL_SHOP_CATALOG } = require('../shop-catalog');
const { registerRealShopRoutes } = require('../shop-routes');
const { createRequestReplay } = require('../request-replay');

const TEST_PRODUCT_ID = 'test_crystal_pack_replay';

describe('buy-crystals — идемпотентность повтора (replay)', () => {
  let server; let base;
  const realLog = console.log;
  let saveCount = 0;

  const users = {
    guest_r: { id: 'guest_r', lordLevel: 10, resources: { crystals: 100, gold: 0 } },
  };

  const publicState = (u) => ({ id: u.id, resources: { ...(u.resources || {}) } });

  // Минимальный леджер: списание/начисление реально мутируют ресурсы,
  // чтобы тест видел двойную выдачу, если бы она случилась.
  const ac = {
    chargeResources(user, delta) {
      for (const [k, v] of Object.entries(delta)) {
        if (((user.resources || {})[k] || 0) < v) return { ok: false, error: 'Недостаточно алмазов' };
      }
      for (const [k, v] of Object.entries(delta)) user.resources[k] -= v;
      return { ok: true };
    },
    applyResourceChange(user, delta) {
      for (const [k, v] of Object.entries(delta)) {
        user.resources[k] = (user.resources[k] || 0) + v;
      }
      return { ok: true };
    },
  };

  before(async () => {
    console.log = () => {};
    // Тестовый товар за алмазы (в боевом каталоге crystalPrice сейчас нет —
    // роут защищаем до появления таких товаров).
    REAL_SHOP_CATALOG[TEST_PRODUCT_ID] = {
      productId: TEST_PRODUCT_ID,
      name: 'Тестовый набор за алмазы',
      category: 'resources',
      crystalPrice: 40,
      reward: { gold: 5000 },
    };

    // Настоящий replay-кэш поверх тривиального retry (без KV — один прогон op).
    const withConflictRetry = async (userId, op) => op(users[userId]);
    const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.securityContext = { requestId: req.headers['x-request-id'] || null };
      next();
    });
    registerRealShopRoutes(app, {
      users,
      saveDataToDisk: async () => { saveCount += 1; },
      publicState,
      antiCheat: ac,
      getVipProgress: () => null,
      withIdempotentResult,
      respondPersistError: (res, e) => res.status(503).json({ error: String(e && e.message || e) }),
    });
    await new Promise((r) => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((r) => {
    console.log = realLog;
    delete REAL_SHOP_CATALOG[TEST_PRODUCT_ID];
    return server ? server.close(r) : r();
  }));

  const buy = (requestId) => fetch(`${base}/api/real-shop/buy-crystals`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-request-id': requestId },
    body: JSON.stringify({ userId: 'guest_r', productId: TEST_PRODUCT_ID }),
  }).then((r) => r.json().then((body) => ({ status: r.status, body })));

  it('повтор с тем же requestId не списывает и не выдаёт дважды', async () => {
    const first = await buy('req-replay-1');
    assert.equal(first.status, 200);
    assert.equal(first.body.ok, true);
    assert.deepEqual(first.body.granted, { gold: 5000 });
    assert.equal(users.guest_r.resources.crystals, 60);
    assert.equal(users.guest_r.resources.gold, 5000);
    assert.deepEqual(users.guest_r.fulfilledOrderIds, [`crystals_req-replay-1_${TEST_PRODUCT_ID}`]);

    const replay = await buy('req-replay-1');
    assert.equal(replay.status, 200);
    assert.equal(replay.body.ok, true);
    // Тот же результат, но состояние не изменилось.
    assert.deepEqual(replay.body.granted, first.body.granted);
    assert.equal(replay.body.paidCrystals, first.body.paidCrystals);
    assert.equal(users.guest_r.resources.crystals, 60);
    assert.equal(users.guest_r.resources.gold, 5000);
    assert.equal(users.guest_r.fulfilledOrderIds.length, 1);
    // Сохранение при replay не нужно — мутации не было.
    assert.equal(saveCount, 1);
  });

  it('новый requestId — новая покупка (orderId детерминирован по requestId)', async () => {
    const second = await buy('req-replay-2');
    assert.equal(second.status, 200);
    assert.equal(users.guest_r.resources.crystals, 20);
    assert.equal(users.guest_r.resources.gold, 10000);
    assert.deepEqual(users.guest_r.fulfilledOrderIds, [
      `crystals_req-replay-1_${TEST_PRODUCT_ID}`,
      `crystals_req-replay-2_${TEST_PRODUCT_ID}`,
    ]);
  });

  it('недостаток алмазов — 400, выдачи нет', async () => {
    users.guest_r.resources.crystals = 10;
    const poor = await buy('req-replay-3');
    assert.equal(poor.status, 400);
    assert.equal(users.guest_r.resources.crystals, 10);
    assert.equal(users.guest_r.resources.gold, 10000);
  });
});
