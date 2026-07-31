// 1.9.4: реф-комиссия 5% — догрузка реферера из KV + идемпотентность.
// До фикса комиссия читалась ТОЛЬКО из памяти инстанса (deps.users[referredBy])
// — на serverless профиль реферера там почти никогда не лежит, и 5% молча
// не начислялись (баг тестера). Паттерн подмены storage — как в
// silent-catch-hardening.test.js (storage — модульный синглтон).
const test = require('node:test');
const assert = require('node:assert/strict');
const { grantPersistVerify, applyReferralCommission } = require('../shop-routes');
const storage = require('../storage');

function withPatchedStorage(patch, fn) {
  const saved = {};
  for (const k of Object.keys(patch)) { saved[k] = storage[k]; storage[k] = patch[k]; }
  return Promise.resolve()
    .then(fn)
    .finally(() => { for (const k of Object.keys(patch)) storage[k] = saved[k]; });
}

function makeDeps({ users = {}, saveSecondaryUser } = {}) {
  return {
    users,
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
    saveSecondaryUser,
    rewardDeps: {},
  };
}

function makeBuyer(id, referredBy) {
  return { id, referredBy, resources: {}, fulfilledOrderIds: [] };
}

const ORDER = { orderId: 'order_rc_1', userId: 'buyer1', productId: 'p1', currency: 'USDC', amount: 10 };
const PRODUCT = { productId: 'p1', priceUsd: 10, reward: { gold: 100 } };

test('ОСНОВНОЙ ПРОД-СЦЕНАРИЙ: реферер не в памяти (только KV) — комиссия начисляется', async () => {
  const referrer = { id: 'ref1', resources: { crystals: 7 } };
  const buyer = makeBuyer('buyer1', 'ref1');
  const savedSecondary = [];
  const deps = makeDeps({
    users: {}, // память инстанса ПУСТАЯ — как на serverless
    saveSecondaryUser: async (id, reapply) => {
      savedSecondary.push(id);
      // Имитация CAS-retry: повторное наложение на свежую копию не задваивает.
      if (typeof reapply === 'function') reapply(referrer);
      return { ok: true };
    },
  });

  await withPatchedStorage({
    useKv: true,
    loadUser: async (id) => {
      if (id === 'ref1') return referrer; // реферер находится ТОЛЬКО через KV
      if (id === 'buyer1') return { ...buyer, fulfilledOrderIds: [ORDER.orderId] };
      return null;
    },
  }, async () => {
    const order = { ...ORDER };
    const result = await grantPersistVerify(order, PRODUCT, buyer, deps, {});
    assert.equal(result.ok, true);
    // 5% от $10 по курсу 100💎/$ = 50💎 рефереру.
    assert.equal(referrer.resources.crystals, 57, 'реферер получил 50💎 комиссии');
    assert.equal(order.commissionPaid, 50, 'заказ помечен суммой комиссии');
    assert.equal(referrer.referralCommissionLedger[ORDER.orderId], 50, 'маркер в журнале');
    // Реферер поднят в память инстанса (для saveDataToDisk-семьи).
    assert.equal(deps.users.ref1, referrer);
    assert.deepEqual(savedSecondary, ['ref1'], 'реферер сохранён через saveSecondaryUser');
  });
});

test('повторный fulfill того же заказа — комиссия НЕ задваивается', async () => {
  const referrer = { id: 'ref1', resources: { crystals: 0 } };
  const buyer = makeBuyer('buyer1', 'ref1');
  const deps = makeDeps({ users: { ref1: referrer }, saveSecondaryUser: async () => ({ ok: true }) });

  await withPatchedStorage({
    useKv: true,
    loadUser: async (id) => (id === 'buyer1' ? { ...buyer, fulfilledOrderIds: [ORDER.orderId] } : null),
  }, async () => {
    const first = await grantPersistVerify({ ...ORDER }, PRODUCT, buyer, deps, {});
    assert.equal(first.ok, true);
    assert.equal(referrer.resources.crystals, 50);

    // Ре-вход по тому же заказу: order.commissionPaid уже проставлен → пропуск.
    const again = await grantPersistVerify(
      { ...ORDER, commissionPaid: 50 }, PRODUCT, buyer, deps, {});
    assert.equal(again.ok, true);
    assert.equal(referrer.resources.crystals, 50, 'комиссия осталась 50, не 100');
  });
});

test('applyReferralCommission: идемпотентна по orderId (CAS-retry не задваивает)', () => {
  const referrer = { id: 'ref1', resources: { crystals: 100 } };
  assert.equal(applyReferralCommission(referrer, 'o1', 50), true);
  assert.equal(referrer.resources.crystals, 150);
  // Повторное наложение той же мутации на ту же копию (CAS-retry).
  assert.equal(applyReferralCommission(referrer, 'o1', 50), false);
  assert.equal(referrer.resources.crystals, 150);
  // Другой заказ — новая комиссия.
  assert.equal(applyReferralCommission(referrer, 'o2', 25), true);
  assert.equal(referrer.resources.crystals, 175);
  // Мусорные входы не роняют.
  assert.equal(applyReferralCommission(null, 'o3', 10), false);
  assert.equal(applyReferralCommission(referrer, 'o4', 0), false);
});

test('реферер недоступен и в KV — заказ выдаётся, комиссия просто пропускается', async () => {
  const buyer = makeBuyer('buyer1', 'ghost_ref');
  const deps = makeDeps({ users: {} });
  await withPatchedStorage({
    useKv: true,
    loadUser: async (id) => {
      if (id === 'ghost_ref') throw new Error('KV read timeout'); // сбой не должен ронять выдачу
      if (id === 'buyer1') return { ...buyer, fulfilledOrderIds: [ORDER.orderId] };
      return null;
    },
  }, async () => {
    const order = { ...ORDER };
    const result = await grantPersistVerify(order, PRODUCT, buyer, deps, {});
    assert.equal(result.ok, true, 'выдача заказа не пострадала');
    assert.equal(order.commissionPaid, undefined, 'комиссия не помечена — reconcile сможет доначислить');
    assert.equal(buyer.resources.gold, 100, 'награда покупателю выдана');
  });
});
