// ADMIN_API_KEY должен быть задан ДО require('../anti-cheat') — ключ читается
// при загрузке модуля (каждый test-файл — отдельный процесс node --test).
process.env.ADMIN_API_KEY = process.env.ADMIN_API_KEY || 'stats-test-admin-key';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { adminAuth } = require('../anti-cheat');
const { buildOverviewStats, registerAdminStatsRoutes } = require('../admin-stats');

const DAY = 86400000;
const NOW = Date.parse('2026-07-28T12:00:00Z');

function fixtureUser(id, createdAt) {
  return { id, createdAt, resources: {}, heroes: [] };
}

describe('buildOverviewStats', () => {
  const users = {
    a: fixtureUser('a', NOW - 2 * 3600_000), // сегодня
    b: fixtureUser('b', NOW - 3 * DAY), // за неделю
    c: fixtureUser('c', NOW - 15 * DAY), // за «месяц» (30 дней)
    d: fixtureUser('d', NOW - 90 * DAY), // старый
    e: fixtureUser('e', 0), // без createdAt — не считаем в регистрации
  };
  const orders = [
    { orderId: 'o1', status: 'fulfilled', finalPriceUsd: 10, priceUsd: 12, fulfilledAt: NOW - DAY },
    { orderId: 'o2', status: 'fulfilled', priceUsd: 5.5, createdAt: NOW - 40 * DAY }, // старый, без finalPriceUsd
    { orderId: 'o3', status: 'confirmed', priceUsd: 99, createdAt: NOW - DAY }, // оплачен, но не выдан — не выручка
    { orderId: 'o4', status: 'pending', priceUsd: 99 },
    null, // битая запись из KV — пропускаем
  ];

  it('counts registrations by day/week/month and totals revenue of fulfilled orders', () => {
    const stats = buildOverviewStats(users, orders, NOW);
    assert.equal(stats.registeredDay, 1);
    assert.equal(stats.registeredWeek, 2);
    assert.equal(stats.registeredMonth, 3);
    assert.equal(stats.totalUsers, 5);
    assert.equal(stats.ordersPaidCount, 2);
    assert.equal(stats.revenueUsdTotal, 15.5); // finalPriceUsd приоритетнее priceUsd
    assert.equal(stats.revenueUsdMonth, 10); // только свежий fulfilled
  });

  it('handles empty inputs', () => {
    const stats = buildOverviewStats({}, [], NOW);
    assert.equal(stats.totalUsers, 0);
    assert.equal(stats.revenueUsdTotal, 0);
    assert.equal(stats.ordersPaidCount, 0);
  });
});

describe('GET /api/admin/stats/overview', () => {
  let server;
  let base;
  let loadAllCalls;
  let scanCalls;

  const kvUsers = {
    kv_1: fixtureUser('kv_1', Date.now()),
    kv_2: fixtureUser('kv_2', Date.now() - 10 * DAY),
  };
  const kvOrders = {
    ord_1: { orderId: 'ord_1', status: 'fulfilled', finalPriceUsd: 20, fulfilledAt: Date.now() },
    ord_2: { orderId: 'ord_2', status: 'failed', priceUsd: 7 },
  };

  before(async () => {
    const app = express();
    app.use(express.json());
    loadAllCalls = 0;
    scanCalls = 0;
    registerAdminStatsRoutes(app, {
      users: {}, // in-memory пуст — цифры должны прийти из «KV»
      adminAuth,
      storage: {
        useKv: true,
        loadAllUsers: async () => { loadAllCalls += 1; return kvUsers; },
        scanShopOrderIds: async () => { scanCalls += 1; return Object.keys(kvOrders); },
        loadShopOrder: async (id) => kvOrders[id] || null,
      },
    });
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => server && server.close());

  const get = (headers = {}) => fetch(`${base}/api/admin/stats/overview`, { headers })
    .then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

  it('rejects a request without the admin key', async () => {
    const { status } = await get();
    assert.ok([401, 403].includes(status), `ожидали 401/403, получили ${status}`);
  });

  it('serves KV-wide stats with the admin key and caches the heavy scan for 60s', async () => {
    const first = await get({ 'x-admin-key': process.env.ADMIN_API_KEY });
    assert.equal(first.status, 200);
    assert.equal(first.body.cached, false);
    const stats = first.body.stats;
    assert.equal(stats.totalUsers, 2); // не 0 из in-memory
    assert.equal(stats.registeredDay, 1);
    assert.equal(stats.registeredWeek, 1);
    assert.equal(stats.registeredMonth, 2);
    assert.equal(stats.ordersPaidCount, 1);
    assert.equal(stats.revenueUsdTotal, 20);
    assert.equal(stats.revenueUsdMonth, 20);
    assert.equal(loadAllCalls, 1);
    assert.equal(scanCalls, 1);

    // Повторный запрос в пределах TTL — из кэша, без нового скана KV.
    const second = await get({ 'x-admin-key': process.env.ADMIN_API_KEY });
    assert.equal(second.status, 200);
    assert.equal(second.body.cached, true);
    assert.deepEqual(second.body.stats, stats);
    assert.equal(loadAllCalls, 1);
    assert.equal(scanCalls, 1);
  });
});
