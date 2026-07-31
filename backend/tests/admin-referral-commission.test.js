// 1.9.4: одноразовый аудит реф-комиссий — dry-run отчёт + доначисление
// только по явному подтверждению; начисление идемпотентно.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { registerAdminReferralCommissionRoutes } = require('../admin-referral-commission');
const storage = require('../storage');

function withPatchedStorage(patch, fn) {
  const saved = {};
  for (const k of Object.keys(patch)) { saved[k] = storage[k]; storage[k] = patch[k]; }
  return Promise.resolve().then(fn).finally(() => {
    for (const k of Object.keys(patch)) storage[k] = saved[k];
  });
}

function makeWorld() {
  const orders = {
    o_paid_noref:  { orderId: 'o_paid_noref', userId: 'buyer2', status: 'fulfilled', finalPriceUsd: 10 },
    o_paid_ref:    { orderId: 'o_paid_ref', userId: 'buyer1', status: 'confirmed', finalPriceUsd: 10 },
    o_paid_marked: { orderId: 'o_paid_marked', userId: 'buyer1', status: 'fulfilled', finalPriceUsd: 20, commissionPaid: 100 },
    o_pending:     { orderId: 'o_pending', userId: 'buyer1', status: 'pending', finalPriceUsd: 10 },
  };
  const kv = {
    buyer1: { id: 'buyer1', referredBy: 'ref1', resources: {} },
    buyer2: { id: 'buyer2', resources: {} },
    ref1: { id: 'ref1', resources: { crystals: 5 } },
  };
  return { orders, kv };
}

function makeApp({ orders, kv, users = {}, secondaryLog = [] }) {
  const patch = {
    useKv: true,
    scanShopOrderIds: async () => Object.keys(orders),
    loadShopOrder: async (id) => orders[id] || null,
    saveShopOrder: async (o) => { orders[o.orderId] = o; },
    loadUser: async (id) => kv[id] || null,
    saveUser: async (id, u) => { kv[id] = u; },
  };
  const app = express();
  app.use(express.json());
  registerAdminReferralCommissionRoutes(app, {
    adminAuth: (_req, _res, next) => next(),
    users,
    saveSecondaryUser: async (id, reapply) => {
      secondaryLog.push(id);
      if (typeof reapply === 'function') reapply(kv[id]);
      return { ok: true };
    },
  });
  return { app, patch };
}

const call = async (base, method, path, body) => fetch(`${base}${path}`, {
  method,
  headers: { 'Content-Type': 'application/json' },
  body: body ? JSON.stringify(body) : undefined,
}).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

describe('admin referral-commissions audit', () => {
  it('dry-run: находит только неоплаченные комиссии, ничего не меняет', async () => {
    const world = makeWorld();
    const { app, patch } = makeApp(world);
    await withPatchedStorage(patch, async () => {
      const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
      const base = `http://127.0.0.1:${server.address().port}`;
      try {
        const { status, body } = await call(base, 'GET', '/api/admin/referral-commissions/audit');
        assert.equal(status, 200);
        assert.equal(body.dryRun, true);
        assert.equal(body.unpaidOrders, 1, 'только o_paid_ref без commissionPaid и с реферером');
        assert.equal(body.totalCrystals, 50, '5% от $10 по 100💎/$');
        assert.equal(body.byReferrer.ref1.crystals, 50);
        // Ничего не изменилось:
        assert.equal(world.orders.o_paid_ref.commissionPaid, undefined);
        assert.equal(world.kv.ref1.resources.crystals, 5);
      } finally {
        server.close();
      }
    });
  });

  it('backfill: без confirm — 400; с confirm — доначисляет, помечает заказ, идемпотентен', async () => {
    const world = makeWorld();
    const secondaryLog = [];
    const { app, patch } = makeApp({ ...world, secondaryLog });
    await withPatchedStorage(patch, async () => {
      const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
      const base = `http://127.0.0.1:${server.address().port}`;
      try {
        const noConfirm = await call(base, 'POST', '/api/admin/referral-commissions/backfill', {});
        assert.equal(noConfirm.status, 400, 'без подтверждения не запускается');
        assert.equal(world.kv.ref1.resources.crystals, 5);

        const ok = await call(base, 'POST', '/api/admin/referral-commissions/backfill', { confirm: 'BACKFILL' });
        assert.equal(ok.status, 200);
        assert.equal(ok.body.credited, 1);
        assert.equal(ok.body.crystals, 50);
        assert.equal(world.kv.ref1.resources.crystals, 55, 'реферер получил 50💎');
        assert.equal(world.orders.o_paid_ref.commissionPaid, 50, 'заказ помечен');
        assert.deepEqual(secondaryLog, ['ref1'], 'реферер сохранён через saveSecondaryUser');

        // Повторный прогон: нечего доначислять.
        const again = await call(base, 'POST', '/api/admin/referral-commissions/backfill', { confirm: 'BACKFILL' });
        assert.equal(again.body.credited, 0);
        assert.equal(world.kv.ref1.resources.crystals, 55, 'двойной выплаты нет');
      } finally {
        server.close();
      }
    });
  });
});
