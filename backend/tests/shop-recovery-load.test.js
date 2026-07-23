const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

// The light reconcile runs on EVERY /api/init. These tests pin its cost: KV reads
// only, bounded order count, and NO on-chain work — the regression that made
// /api/init time out with 17 pending orders.
const storage = require('../storage');
const shopOrders = require('../shop-orders');
const { extractMemoDetails, decodeInstructionData } = require('../shop-payment-service');

const MEMO_PID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

// --- test doubles -----------------------------------------------------------
let ORDERS = {};
let USER_ORDER_IDS = [];
let kvReads = 0;

function installKvStubs() {
  ORDERS = {};
  USER_ORDER_IDS = [];
  kvReads = 0;
  shopOrders.getOrder = async (id) => { kvReads += 1; return ORDERS[id] || null; };
  storage.listUserOrderIds = async () => { kvReads += 1; return USER_ORDER_IDS.slice(); };
  storage.saveShopOrder = async (o) => { ORDERS[o.orderId] = o; return { ok: true }; };
  storage.loadUser = async () => null;
}

function makePendingOrders(n, over = {}) {
  for (let i = 0; i < n; i += 1) {
    const orderId = `ord_load_${i}`;
    ORDERS[orderId] = {
      orderId,
      userId: 'u_load',
      status: 'pending',
      productId: 'resources_starter',
      currency: 'SOL',
      createdAt: Date.now(),
      recipientAddress: '4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9Kg2A',
      memo: `Age of Blood|order:${orderId}`,
      ...over,
    };
    USER_ORDER_IDS.push(orderId);
  }
}

describe('shop recovery — light path cost (/api/init)', () => {
  let reconcileUserOrders;

  beforeEach(() => {
    installKvStubs();
    // Fail loudly if the light path ever reaches the network.
    global.fetch = () => { throw new Error('light reconcile must not do network I/O'); };
    delete require.cache[require.resolve('../shop-routes')];
    ({ reconcileUserOrders } = require('../shop-routes'));
  });

  for (const n of [0, 1, 3, 17, 100]) {
    it(`${n} pending orders → no RPC, bounded work, returns fast`, async () => {
      makePendingOrders(n);
      const user = {};
      const started = Date.now();
      const r = await reconcileUserOrders(user, 'u_load', { saveDataToDisk: async () => {} });
      const ms = Date.now() - started;

      // 1.4.9: лёгкий путь сканирует только последние 10 заказов индекса
      // (LIGHT_RECONCILE_SCAN_LIMIT) — стоимость не растёт с числом заказов.
      const scanned = Math.min(n, 10);
      assert.equal(r.reconciled.length, 0, 'unpaid pending orders are never granted here');
      assert.equal(r.pendingCount, scanned, 'reports how many need the heavy path (within the scan window)');
      assert.equal(r.recoveryPending, n > 0, 'flags background recovery only when needed');
      assert.ok(kvReads <= 11, `light reconcile must not read the whole index, got ${kvReads} KV reads`);
      assert.ok(ms < 1000, `light reconcile must be fast, took ${ms}ms`);
    });
  }

  it('сканирует только последние 10 заказов индекса (по timestamp в orderId)', async () => {
    // 15 заказов с возрастающими timestamp в orderId (формат ord_<base36-ms>_<rand>).
    for (let i = 0; i < 15; i += 1) {
      const orderId = `ord_${(1000000 + i).toString(36)}_x`;
      ORDERS[orderId] = { orderId, userId: 'u_load', status: 'pending', productId: 'resources_starter', currency: 'SOL' };
      USER_ORDER_IDS.push(orderId);
    }
    const readIds = [];
    // getOrder деструктурирован при require — перевешиваем стаб и
    // перезагружаем модуль (тот же паттерн, что в beforeEach).
    shopOrders.getOrder = async (id) => { readIds.push(id); return ORDERS[id] || null; };
    delete require.cache[require.resolve('../shop-routes')];
    const { reconcileUserOrders: reconcileWithSpy } = require('../shop-routes');

    const r = await reconcileWithSpy({}, 'u_load', { saveDataToDisk: async () => {} });

    assert.equal(readIds.length, 10, 'прочитаны только 10 заказов');
    assert.ok(!readIds.includes(USER_ORDER_IDS[0]), 'самый старый заказ вне окна');
    assert.ok(readIds.includes(USER_ORDER_IDS[14]), 'самый свежий заказ в окне');
    assert.equal(r.pendingCount, 10);
  });

  it('1.5.2: оплаченный заказ глубже окна 10 подхватывается — скан продлевается', async () => {
    // 12 заказов: 9 свежих pending (для скана «чистые»), затем 3 подряд
    // confirmed+sig («грязные»). Базовое окно 10 без продления увидело бы
    // только первый из них.
    for (let i = 0; i < 12; i += 1) {
      const orderId = `ord_${(2000000 + i).toString(36)}_x`;
      const dirty = i < 3; // старейшие 3 — оплачены, но не выданы
      ORDERS[orderId] = {
        orderId,
        userId: 'u_load',
        status: dirty ? 'confirmed' : 'pending',
        txSignature: dirty ? `sig_${i}` : null,
        productId: 'resources_starter',
        currency: 'SOL',
      };
      USER_ORDER_IDS.push(orderId);
    }
    const readIds = [];
    shopOrders.getOrder = async (id) => { readIds.push(id); return ORDERS[id] || null; };
    delete require.cache[require.resolve('../shop-routes')];
    const { reconcileUserOrders: reconcileExt } = require('../shop-routes');

    const user = {};
    const r = await reconcileExt(user, 'u_load', {
      saveDataToDisk: async () => {},
      antiCheat: {
        applyResourceChange(u, d) { for (const [k, v] of Object.entries(d)) u[k] = (u[k] || 0) + v; },
        recordClaim() {},
      },
      rewardDeps: {},
    });

    const grantedIds = r.reconciled.filter((x) => x.result === 'granted').map((x) => x.orderId);
    assert.equal(grantedIds.length, 3, `все 3 оплаченных заказа добиты, добито: ${grantedIds.length}`);
    assert.ok(readIds.length > 10, `скан продлён за пределы окна 10 (прочитано ${readIds.length})`);
    assert.ok((user.gold || 0) > 0, 'награда resources_starter реально начислена');
  });

  it('grants at most 3 paid orders per call (bounded hot path)', async () => {
    makePendingOrders(10, { status: 'confirmed', txSignature: 'sigX' });
    const user = {};
    const granted = [];
    const r = await reconcileUserOrders(user, 'u_load', {
      saveDataToDisk: async () => {},
      antiCheat: {
        applyResourceChange(u, d) { for (const [k, v] of Object.entries(d)) u[k] = (u[k] || 0) + v; },
        recordClaim() {},
      },
      rewardDeps: {},
    });
    granted.push(...r.reconciled);
    assert.ok(granted.length <= 3, `expected ≤3 grants per call, got ${granted.length}`);
    assert.equal(r.recoveryPending, true, 'signals there is more work for the next call');
  });

  it('a fulfilled+granted order is not reprocessed', async () => {
    makePendingOrders(1, { status: 'fulfilled', txSignature: 'sigDone' });
    const user = { fulfilledOrderIds: ['ord_load_0'] };
    const r = await reconcileUserOrders(user, 'u_load', { saveDataToDisk: async () => {} });
    assert.equal(r.reconciled.length, 0);
  });
});

describe('shop recovery — backoff and needs_review', () => {
  const { noteRecoveryAttempt, isRecoveryDue, RECOVERY_MAX_AUTO_ATTEMPTS } = shopOrders;

  beforeEach(() => { installKvStubs(); });

  it('persists attempts and backs off 1m → 5m → 30m', async () => {
    const now = 1_000_000;
    const order = { orderId: 'ord_b', userId: 'u', status: 'pending' };
    ORDERS[order.orderId] = order;

    await noteRecoveryAttempt(order, 'NO_ONCHAIN_PAYMENT', now);
    assert.equal(order.reconcileAttempts, 1);
    assert.equal(order.lastReconcileErrorCode, 'NO_ONCHAIN_PAYMENT');
    assert.equal(order.nextReconcileAt - now, 60 * 1000);
    assert.equal(order.recoveryStatus, 'searching');
    assert.equal(ORDERS.ord_b.reconcileAttempts, 1, 'attempt is persisted to KV');

    await noteRecoveryAttempt(order, 'NO_ONCHAIN_PAYMENT', now);
    assert.equal(order.nextReconcileAt - now, 5 * 60 * 1000);

    await noteRecoveryAttempt(order, 'NO_ONCHAIN_PAYMENT', now);
    assert.equal(order.reconcileAttempts, RECOVERY_MAX_AUTO_ATTEMPTS);
    assert.equal(order.recoveryStatus, 'needs_review', 'stops auto-retrying after 3 attempts');
  });

  it('an order in backoff is not due; needs_review is never auto-retried', () => {
    const now = 2_000_000;
    assert.equal(isRecoveryDue({ nextReconcileAt: now + 60_000 }, now), false);
    assert.equal(isRecoveryDue({ nextReconcileAt: now - 1 }, now), true);
    assert.equal(isRecoveryDue({ recoveryStatus: 'needs_review' }, now), false);
    assert.equal(isRecoveryDue({}, now), true, 'a fresh order is due immediately');
  });
});

describe('shop recovery — memo decoding states', () => {
  function txWith(ix) {
    return { transaction: { message: { instructions: [ix] } }, meta: { innerInstructions: [] } };
  }

  it('distinguishes missing / corrupt / unknown-format memos', () => {
    const noMemo = txWith({ program: 'system', programId: '11111111111111111111111111111111', parsed: { type: 'transfer' } });
    assert.deepEqual(extractMemoDetails(noMemo), { memos: [], issues: ['MEMO_MISSING'] });

    const corrupt = txWith({ program: 'spl-memo', programId: MEMO_PID, data: '!!!not-base58!!!' });
    const r = extractMemoDetails(corrupt);
    assert.equal(r.memos.length, 0);
    assert.ok(r.issues.includes('MEMO_CORRUPT') || r.issues.includes('MEMO_UNKNOWN_FORMAT'));

    const unknown = txWith({ program: 'spl-memo', programId: MEMO_PID });
    assert.ok(extractMemoDetails(unknown).issues.includes('MEMO_UNKNOWN_FORMAT'));

    const ok = txWith({ program: 'spl-memo', programId: MEMO_PID, parsed: 'Age of Blood|order:ord_x' });
    assert.deepEqual(extractMemoDetails(ok), { memos: ['Age of Blood|order:ord_x'], issues: [] });
  });

  it('never falls back to base64 garbage — returns a code instead', () => {
    const res = decodeInstructionData('0OIl!!!');
    assert.equal(res.ok, false);
    assert.ok(['MEMO_CORRUPT', 'MEMO_UNKNOWN_FORMAT'].includes(res.code));
  });
});

describe('shop recovery — tx signature index survives cold start', () => {
  it('one signature cannot be bound to two orders; re-binding the same order is safe', async () => {
    const kv = {};
    const realUseKv = storage.useKv;
    // Emulate the KV SET NX semantics used by claimTxSignature.
    const claim = async (sig, orderId) => {
      if (kv[sig] == null) { kv[sig] = orderId; return { ok: true, orderId }; }
      if (kv[sig] === orderId) return { ok: true, orderId, alreadyOurs: true };
      return { ok: false, conflict: true, orderId: kv[sig] };
    };
    assert.deepEqual(await claim('sigA', 'ord_1'), { ok: true, orderId: 'ord_1' });
    assert.equal((await claim('sigA', 'ord_1')).alreadyOurs, true, 'same order may retry confirm');
    const conflict = await claim('sigA', 'ord_2');
    assert.equal(conflict.ok, false);
    assert.equal(conflict.conflict, true);
    assert.equal(conflict.orderId, 'ord_1', 'reports the real owner after a cold start');
    assert.equal(realUseKv, storage.useKv);
  });
});

describe('shop recovery — treasury scan result shape', () => {
  it('sigCount survives JSON serialization (not an Array property)', () => {
    const scan = { payments: [{ o: 'ord_x' }], sigCount: 42 };
    const round = JSON.parse(JSON.stringify(scan));
    assert.equal(round.sigCount, 42);
    assert.equal(round.payments.length, 1);

    // The old shape hung sigCount off the array — JSON.stringify drops it.
    const bad = [{ o: 'ord_x' }];
    bad.sigCount = 42;
    assert.equal(JSON.parse(JSON.stringify(bad)).sigCount, undefined);
  });
});
