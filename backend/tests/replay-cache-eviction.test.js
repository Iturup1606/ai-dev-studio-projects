// Аудит: дуп выдачи через ВЫТЕСНЕНИЕ replay-кэша.
//
// Сценарий эксплойта:
//   1. платный запрос с requestId R → списание (claim на 90 дней) + кэш-запись;
//   2. REPLAY_MAX_ENTRIES дешёвых успешных запросов вытесняют R из кэша;
//   3. повтор с тем же R → кэш-промах → op исполняется заново →
//      chargeResources дедупит списание ({ ok: true, idempotentReplay: true }),
//      а выдача повторялась БЕСПЛАТНО (у кристального призыва нет дневного
//      лимита — дуп был безлимитным).
//
// Фикс — двухслойный: каждый роут «chargeResources → выдача» при
// charge.idempotentReplay возвращает успех БЕЗ повторной выдачи (эталон —
// /api/battle/buy-energy), а replay-кэш получил бюджет размера вместо голого
// лимита записей (см. request-replay.js).
//
// Тесты ниже падают на старом коде: поведенческие — потому что replay
// приносил бесплатную выдачу (а в buy-crystals ещё и refund сверху),
// контрактный — потому что в исходниках роутов не было проверки
// charge.idempotentReplay.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const express = require('express');

const { createConflictRetry } = require('../save-retry');
const { createRequestReplay, REPLAY_MAX_ENTRIES } = require('../request-replay');
const { chargeResources } = require('../anti-cheat/resource-ledger');
const { REAL_SHOP_CATALOG } = require('../shop-catalog');
const { registerRealShopRoutes } = require('../shop-routes');

// ── 1. Живой харнес: настоящие chargeResources + replay-кэш, op в форме
//       исправленного /api/summon (charge → проверка idempotentReplay → выдача).

const USER_ID = 'u1';
const SUMMON_COST = 100;

function freshUser() {
  return {
    id: USER_ID,
    resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 1_000_000, summonCards: 0 },
    heroes: [],
  };
}

function makeSummonHarness() {
  const users = { [USER_ID]: freshUser() };
  const storage = { async loadUser() { return freshUser(); } };
  const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile: () => {} });
  const publicState = (u) => ({ id: u.id, crystals: u.resources.crystals, heroesCount: u.heroes.length });
  const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });
  const current = { requestId: null };

  async function saveDataToDisk() { return { ok: true }; }

  const op = async (user, markResult) => {
    if (!user) return { status: 404, body: { error: 'not found' } };
    const charge = chargeResources(user, { crystals: SUMMON_COST }, {
      actionType: 'summon_pay_crystals',
      requestId: current.requestId,
      meta: { count: 1 },
    });
    if (!charge.ok) return { status: 400, body: { error: charge.error } };
    // Форма ИСПРАВЛЕННОГО /api/summon: replay при живом claim — успех без выдачи.
    if (charge.idempotentReplay) {
      return { status: 200, body: { user: publicState(user), pulls: [], idempotentReplay: true } };
    }
    const pull = `hero_${user.heroes.length + 1}`;
    user.heroes.push(pull);
    const result = { status: 200, body: { user: publicState(user), pulls: [pull] } };
    markResult(result);
    await saveDataToDisk();
    return result;
  };

  return { users, withIdempotentResult, op, current };
}

test('вытеснение replay-кэша: повтор requestId — ни выдачи, ни списания', async () => {
  const h = makeSummonHarness();
  const user = h.users[USER_ID];

  // 1. Платный «призыв» с requestId R: списание + выдача + кэш-запись.
  h.current.requestId = 'R-summon';
  const first = await h.withIdempotentResult(USER_ID, 'R-summon', h.op);
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.pulls, ['hero_1']);
  assert.equal(user.heroes.length, 1);
  assert.equal(user.resources.crystals, 1_000_000 - SUMMON_COST);

  // 2. REPLAY_MAX_ENTRIES успешных запросов с другими requestId вытесняют R.
  for (let i = 0; i < REPLAY_MAX_ENTRIES; i += 1) {
    h.current.requestId = `filler-${i}`;
    const r = await h.withIdempotentResult(USER_ID, `filler-${i}`, h.op);
    assert.equal(r.status, 200);
  }
  assert.equal(user.processedRequests['R-summon'], undefined, 'R должен быть вытеснен из кэша');
  const crystalsBeforeReplay = user.resources.crystals;
  const heroesBeforeReplay = user.heroes.length;

  // 3. Повтор с тем же R: кэш-промах, op исполняется заново, chargeResources
  //    видит живой claim (90 дней) → idempotentReplay → успех БЕЗ выдачи.
  h.current.requestId = 'R-summon';
  const replay = await h.withIdempotentResult(USER_ID, 'R-summon', h.op);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.idempotentReplay, true);
  assert.deepEqual(replay.body.pulls, []);
  assert.equal(user.heroes.length, heroesBeforeReplay, 'бесплатной повторной выдачи нет');
  assert.equal(user.resources.crystals, crystalsBeforeReplay, 'повторного списания нет');
});

// ── 2. Реальный роут /api/real-shop/buy-crystals (express), вытеснение кэша.
//       На старом коде replay падал в fulfillRealShopOrder (заказ уже
//       fulfilled) → refund НАЧИСЛЯЛ алмазы за воздух.

test('buy-crystals: replay после вытеснения кэша — без выдачи и без refund', async () => {
  const realLog = console.log;
  console.log = () => {};
  const TEST_PRODUCT_ID = 'test_crystal_pack_eviction';
  let server;
  try {
    REAL_SHOP_CATALOG[TEST_PRODUCT_ID] = {
      productId: TEST_PRODUCT_ID,
      name: 'Тестовый набор за алмазы (eviction)',
      category: 'resources',
      crystalPrice: 40,
      reward: { gold: 5000 },
    };

    const users = {
      guest_e: { id: 'guest_e', lordLevel: 10, resources: { crystals: 100_000, gold: 0 } },
    };
    const publicState = (u) => ({ id: u.id, resources: { ...(u.resources || {}) } });

    // Леджер с настоящей семантикой дедупа: повторный requestId — ok без
    // списания и с флагом idempotentReplay (как resource-ledger).
    const chargedRequestIds = new Set();
    const ac = {
      chargeResources(user, delta, ctx) {
        const rid = ctx?.requestId;
        if (rid && chargedRequestIds.has(rid)) return { ok: true, idempotentReplay: true, requestId: rid };
        for (const [k, v] of Object.entries(delta)) {
          if (((user.resources || {})[k] || 0) < v) return { ok: false, error: 'Недостаточно алмазов' };
        }
        for (const [k, v] of Object.entries(delta)) user.resources[k] -= v;
        if (rid) chargedRequestIds.add(rid);
        return { ok: true, requestId: rid };
      },
      applyResourceChange(user, delta) {
        for (const [k, v] of Object.entries(delta)) {
          user.resources[k] = (user.resources[k] || 0) + v;
        }
        return { ok: true };
      },
    };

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
      saveDataToDisk: async () => {},
      publicState,
      antiCheat: ac,
      getVipProgress: () => null,
      withIdempotentResult,
      respondPersistError: (res, e) => res.status(503).json({ error: String((e && e.message) || e) }),
    });
    await new Promise((r) => { server = app.listen(0, r); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const buy = (requestId) => fetch(`${base}/api/real-shop/buy-crystals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-request-id': requestId },
      body: JSON.stringify({ userId: 'guest_e', productId: TEST_PRODUCT_ID }),
    }).then((r) => r.json().then((body) => ({ status: r.status, body })));

    // 1. Покупка с requestId R.
    const first = await buy('req-evict-1');
    assert.equal(first.status, 200);
    assert.equal(users.guest_e.resources.crystals, 100_000 - 40);
    assert.equal(users.guest_e.resources.gold, 5000);

    // 2. Филлеры вытесняют R из replay-кэша.
    for (let i = 0; i < REPLAY_MAX_ENTRIES; i += 1) {
      const r = await buy(`filler-${i}`);
      assert.equal(r.status, 200);
    }
    assert.equal(users.guest_e.processedRequests['req-evict-1'], undefined, 'R вытеснен из кэша');
    const crystalsBefore = users.guest_e.resources.crystals;
    const goldBefore = users.guest_e.resources.gold;
    const fulfilledBefore = users.guest_e.fulfilledOrderIds.length;

    // 3. Повтор с тем же R: успех, но НИ выдачи, НИ списания, НИ refund.
    const replay = await buy('req-evict-1');
    assert.equal(replay.status, 200);
    assert.equal(replay.body.ok, true);
    assert.equal(users.guest_e.resources.gold, goldBefore, 'повторной выдачи товара нет');
    assert.equal(
      users.guest_e.resources.crystals,
      crystalsBefore,
      'ни повторного списания, ни фантомного refund (старый баг: +40 за воздух)',
    );
    assert.equal(users.guest_e.fulfilledOrderIds.length, fulfilledBefore, 'заказ не переоформлен');
  } finally {
    console.log = realLog;
    delete REAL_SHOP_CATALOG[TEST_PRODUCT_ID];
    if (server) await new Promise((r) => server.close(r));
  }
});

// ── 3. Контракт по исходникам: каждый роут «chargeResources → выдача»
//       содержит проверку charge.idempotentReplay. Именно этот тест красный
//       на старом коде (проверок не было ни в одном из перечисленных роутов).

const GUARDED_ROUTES = {
  '../server.js': [
    '/api/summon',
    '/api/summon/gold',
    '/api/summon/buy-card-gold',
    '/api/equipment/craft',
    '/api/equipment/craft-random',
    '/api/hero/levelup',
    '/api/hero/skill/upgrade',
    '/api/hero/stats/upgrade',
    '/api/hero/star-up',
    '/api/market/slot/buy',
    '/api/exchange/swap',
    '/api/exchange/card',
    '/api/backpack/expand',
    '/api/hero/fuse',
    '/api/amulets/upgrade',
  ],
  '../routes/buildings.js': [
    '/api/building/upgrade',
    '/api/castle/upgrade',
    '/api/castle/donate',
  ],
  '../routes/territory.js': [
    '/api/territory/expand',
  ],
  '../routes/world-boss.js': [
    '/api/world-boss/buy-attempt',
  ],
  '../shop-routes.js': [
    '/api/real-shop/buy-crystals',
  ],
};

test('контракт: роуты «chargeResources → выдача» проверяют charge.idempotentReplay', () => {
  for (const [file, routes] of Object.entries(GUARDED_ROUTES)) {
    const src = fs.readFileSync(require.resolve(file), 'utf8');
    for (const route of routes) {
      const start = src.indexOf(`app.post('${route}'`);
      assert.ok(start >= 0, `${file}: роут ${route} не найден`);
      let end = src.indexOf('app.post(', start + 10);
      if (end < 0) end = src.length;
      const chunk = src.slice(start, end);
      assert.ok(
        chunk.includes('idempotentReplay'),
        `${file}: ${route} — нет проверки charge.idempotentReplay (дуп через вытеснение replay-кэша)`,
      );
    }
  }
});
