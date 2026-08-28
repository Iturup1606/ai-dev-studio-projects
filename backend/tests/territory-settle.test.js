// Ленивый досчёт территорий (settleTerritory):
//  1) settle-математика: autoPct 0 / 0.22, повторный settle = no-op,
//     оффлайн-окно обрезано capOfflineSeconds, сгоревшее — в lostAmount,
//     а не в ресурсы;
//  2) гидрация СТАРОЙ схемы слота (только claimedAt) без двойного учёта (§17.4);
//  3) холодный инстанс: GET status без сохранения → collect не двоит;
//  4) ролловер castleLevel 1: автосбор 0, потеря видна в status;
//  5) release после settle: штраф от claimedAt, выплата = accruedManual × (1 − penalty).
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  settleTerritory,
  publicTerritoryState,
  territoryAutoCollectPct,
  TERRITORY_CAP_HOURS,
} = require('../territory');
const { registerTerritoryRoutes } = require('../routes/territory');

const HOUR = 3600e3;
// Шахта ур.1: 40000 за 4ч → 10000/час (без множителей).
const RATE_T1 = 10000;

// Множитель строго 1: склады заполнены под потолок → collectMult без надбавки.
function makeHelpers() {
  return {
    getVipTier: () => ({ bonusIncome: 0 }),
    getResearchEffect: () => 0,
    woodCapFor: () => 1e9,
    stoneCapFor: () => 1e9,
    normalizeUserResources: (u) => { u.resources = u.resources || {}; },
    normalizeResourceKey: (k) => k,
  };
}

function mkUser(over = {}) {
  const now = Date.now();
  return {
    id: 'u1',
    castleLevel: 1,
    createdAt: now - 30 * 24 * HOUR, // не новичок: оффлайн-кап стандартный (12ч)
    resources: { gold: 0, wood: 1e9, stone: 1e9, iron: 0 },
    territory: {},
    territorySlots: { gold: 2, wood: 2, stone: 2, iron: 2 },
    ...over,
  };
}

test('settle, autoPct 0 (замок 1): вся добыча — в ручной пул, ресурсы не тронуты', () => {
  const now = Date.now();
  const user = mkUser({
    territory: { gold_0: { claimed: true, claimedAt: now - 2 * HOUR, resType: 'gold' } },
  });
  const r = settleTerritory(user, now, makeHelpers());
  assert.equal(r.autoTotal, 0);
  assert.equal(user.resources.gold, 0);
  assert.equal(Math.floor(user.territory.gold_0.accruedManual), 2 * RATE_T1);
  assert.equal(user.territory.gold_0.lostAmount, 0);
});

test('settle, autoPct 0.22 (замок 2): 22% в ресурсы, 78% — в ручной пул', () => {
  const now = Date.now();
  const user = mkUser({
    castleLevel: 2,
    territory: { gold_0: { claimed: true, claimedAt: now - 2 * HOUR, resType: 'gold' } },
  });
  assert.equal(territoryAutoCollectPct(user, makeHelpers()), 0.22);
  const r = settleTerritory(user, now, makeHelpers());
  assert.equal(r.autoTotal, Math.floor(2 * RATE_T1 * 0.22));
  assert.equal(user.resources.gold, 4400);
  assert.equal(Math.floor(user.territory.gold_0.accruedManual), 2 * RATE_T1 - 4400);
});

test('повторный settle без хода времени — no-op (идемпотентность)', () => {
  const now = Date.now();
  const user = mkUser({
    castleLevel: 2,
    territory: { gold_0: { claimed: true, claimedAt: now - 2 * HOUR, resType: 'gold' } },
  });
  settleTerritory(user, now, makeHelpers());
  const accrued = user.territory.gold_0.accruedManual;
  const gold = user.resources.gold;
  const r2 = settleTerritory(user, now, makeHelpers());
  assert.equal(r2.autoTotal, 0);
  assert.equal(user.territory.gold_0.accruedManual, accrued);
  assert.equal(user.resources.gold, gold);
  assert.equal(user.territory.gold_0.lastAccrueAt, now);
});

test('оффлайн 20ч обрезан capOfflineSeconds (12ч); сгоревшее — в lostAmount, не в ресурсы', () => {
  const now = Date.now();
  const user = mkUser({
    territory: { gold_0: { claimed: true, claimedAt: now - 20 * HOUR, resType: 'gold' } },
  });
  settleTerritory(user, now, makeHelpers());
  const slot = user.territory.gold_0;
  // Учтено 12ч × 10000 = 120000; кап пула 4ч × 10000 = 40000; сгорело 80000.
  assert.equal(Math.floor(slot.accruedManual), TERRITORY_CAP_HOURS * RATE_T1);
  assert.equal(Math.floor(slot.lostAmount), 12 * RATE_T1 - TERRITORY_CAP_HOURS * RATE_T1);
  assert.equal(user.resources.gold, 0, 'сгоревшее не доначисляется');
  // Хвост за капом не досчитывается повторно.
  const r2 = settleTerritory(user, now, makeHelpers());
  assert.equal(r2.lost, 0);
});

test('сгоревшее при включённом автосборе: авто капает всегда, ручное сверх капа — в lost', () => {
  const now = Date.now();
  const user = mkUser({
    castleLevel: 2,
    territory: { gold_0: { claimed: true, claimedAt: now - 12 * HOUR, resType: 'gold' } },
  });
  settleTerritory(user, now, makeHelpers());
  const slot = user.territory.gold_0;
  // 12ч × 10000 = 120000: авто 26400 в ресурсы, ручное 93600 → 40000 пул + 53600 сгорело.
  assert.equal(user.resources.gold, Math.floor(120000 * 0.22));
  assert.equal(Math.floor(slot.accruedManual), TERRITORY_CAP_HOURS * RATE_T1);
  assert.equal(Math.floor(slot.lostAmount), 120000 - 26400 - TERRITORY_CAP_HOURS * RATE_T1);
});

test('СТАРАЯ схема слота (только claimedAt): гидрация, корректный pending, без двоения', () => {
  const now = Date.now();
  const user = mkUser({
    territory: { gold_0: { claimed: true, claimedAt: now - 3 * HOUR, resType: 'gold', squadIndex: 0 } },
  });
  settleTerritory(user, now, makeHelpers());
  const slot = user.territory.gold_0;
  assert.equal(slot.lastAccrueAt, now, 'точка досчёта поднялась с claimedAt');
  assert.equal(Math.floor(slot.accruedManual), 3 * RATE_T1);
  assert.equal(slot.lostAmount, 0);
  // Повторный досчёт того же окна не добавляет ничего.
  settleTerritory(user, now, makeHelpers());
  assert.equal(Math.floor(slot.accruedManual), 3 * RATE_T1);
  assert.equal(user.resources.gold, 0);
  const stats = publicTerritoryState(user, makeHelpers());
  assert.equal(stats.pendingManual, 3 * RATE_T1);
});

// --- Роуты: холодный инстанс, ролловер, release ---

function makeHarness(user) {
  const users = { [user.id]: user };
  const routes = {};
  const app = {
    get: (p, h) => { routes[`GET ${p}`] = h; },
    post: (p, h) => { routes[`POST ${p}`] = h; },
  };
  const saves = [];
  registerTerritoryRoutes(app, {
    users,
    ac: {
      applyResourceChange: (u, deltas) => {
        for (const [k, v] of Object.entries(deltas)) {
          u.resources[k] = (u.resources[k] || 0) + v;
        }
        return { ok: true };
      },
      runAntiAbuseChecks: () => {},
      recordClaim: () => {},
    },
    publicState: (u) => u,
    saveDataToDisk: (id) => { saves.push(id ?? user.id); },
    respondPersistError: (res) => res.status(503).json({ code: 'PERSISTENCE_FAILED' }),
    withIdempotentResult: (userId, requestId, op) => op(users[userId], () => {}),
    applyPassiveIncome: () => {},
    woodCapFor: () => 1e9,
    stoneCapFor: () => 1e9,
    territoryHelpers: () => makeHelpers(),
  });

  const call = (route, body = {}, params = {}) => {
    const req = { body: { userId: user.id, ...body }, params, securityContext: {} };
    const res = {
      statusCode: 200,
      body: null,
      status(code) { res.statusCode = code; return res; },
      json(b) { res.body = b; return res; },
    };
    return Promise.resolve(routes[route](req, res)).then(() => res);
  };

  return { user, call, saves };
}

test('холодный инстанс: GET status не сохраняет, последующий collect не двоит', async () => {
  const now = Date.now();
  const fixture = () => mkUser({
    territory: { gold_0: { claimed: true, claimedAt: now - HOUR, resType: 'gold', squadIndex: 0 } },
  });

  // «Тёплый» инстанс: GET status досчитывает только в память.
  const warm = makeHarness(fixture());
  const status = await warm.call('GET /api/territory/status/:userId', {}, { userId: warm.user.id });
  assert.equal(status.statusCode, 200);
  assert.equal(warm.saves.length, 0, 'GET status не должен сохранять профиль');
  assert.ok(warm.user.territory.gold_0.accruedManual > 0, 'досчёт в памяти был');

  // «Холодный» инстанс: профиль свежий из KV (до GET), collect досчитывает
  // то же окно один раз и сохраняет один раз.
  const cold = makeHarness(fixture());
  const collected = await cold.call('POST /api/territory/collect', { slotKey: 'gold_0' });
  assert.equal(collected.statusCode, 200);
  assert.equal(collected.body.amount, RATE_T1, 'ровно одно окно досчёта, без двоения');
  assert.equal(cold.user.resources.gold, RATE_T1);
  assert.equal(cold.user.territory.gold_0.accruedManual, 0, 'пул обнулён после сбора');
});

test('ролловер: замок 1 — автосбор 0, потеря видна в status', async () => {
  const now = Date.now();
  const h = makeHarness(mkUser({
    castleLevel: 1,
    territory: { gold_0: { claimed: true, claimedAt: now - 20 * HOUR, resType: 'gold', squadIndex: 0 } },
  }));
  const status = await h.call('GET /api/territory/status/:userId', {}, { userId: h.user.id });
  assert.equal(status.body.territoryStats.autoUnlocked, false);
  assert.equal(status.body.territoryStats.autoCollectPct, 0);
  assert.equal(status.body.territoryStats.nextAutoUnlock.castleLevel, 2);
  assert.equal(status.body.territoryStats.lostTotal, 12 * RATE_T1 - TERRITORY_CAP_HOURS * RATE_T1);
  assert.equal(status.body.territoryStats.pendingManual, TERRITORY_CAP_HOURS * RATE_T1);
  assert.equal(status.body.territoryStats.fullSlots, 1);
  // Поля дневного лимита на месте (UI гасит «Собрать всё» при капе).
  assert.equal(status.body.territoryStats.collectDailyMax, 24);
  assert.equal(status.body.territoryStats.collectsToday, 0);
});

test('release после settle: штраф от claimedAt, выплата = accruedManual × (1 − penalty)', async () => {
  const now = Date.now();
  const h = makeHarness(mkUser({
    territory: { gold_0: { claimed: true, claimedAt: now - HOUR, resType: 'gold', squadIndex: 0 } },
  }));
  const res = await h.call('POST /api/territory/release', { slotKey: 'gold_0' });
  assert.equal(res.statusCode, 200);
  // Час с старта цикла → штраф 50%; накоплено 10000 → выплата 5000.
  assert.equal(res.body.penaltyPct, 0.5);
  assert.equal(res.body.collected.resource, 'gold');
  assert.equal(res.body.collected.amount, RATE_T1 / 2);
  assert.equal(h.user.resources.gold, RATE_T1 / 2);
  assert.equal(h.user.territory.gold_0, undefined, 'слот освобождён');
});

test('collect выплачивает accruedManual и начинает новый цикл, lostAmount сохраняется', async () => {
  const now = Date.now();
  const h = makeHarness(mkUser({
    territory: {
      gold_0: {
        claimed: true,
        claimedAt: now - 5 * HOUR,
        lastAccrueAt: now,
        accruedManual: 5000,
        lostAmount: 777,
        resType: 'gold',
        squadIndex: 0,
      },
    },
  }));
  const res = await h.call('POST /api/territory/collect', { slotKey: 'gold_0' });
  assert.equal(res.body.amount, 5000);
  const slot = h.user.territory.gold_0;
  assert.equal(slot.accruedManual, 0);
  assert.equal(slot.lostAmount, 777, 'сгоревшее живёт накопительно');
  assert.ok(slot.claimedAt >= now - 1000, 'цикл перезапущен');
  assert.equal(slot.lastAccrueAt, slot.claimedAt);
});
