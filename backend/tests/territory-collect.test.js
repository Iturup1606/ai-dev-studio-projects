// Релиз 1.5.2 — территория:
//  1) /api/territory/attack сверяет squadIndex тела с сессией превью:
//     иначе превью одним отрядом, а бой — другим (обход SQUAD_BUSY).
//  2) Единый дневной счётчик сборов 'territoryCollects' (лимит 24): раньше
//     лимит стоял только на collect-all и обходился одиночным /collect.
//     collect-all считается за 1 сбор независимо от числа слотов.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerTerritoryRoutes } = require('../routes/territory');
const { createPveBattleSession, consumePveBattleSession } = require('../anti-cheat/battle-sessions');
const { getDailyCounter } = require('../anti-cheat/security-profile');

const USER_ID = 'u1';
const COLLECT_DAILY_MAX = 24;

function freshUser(over = {}) {
  return {
    id: USER_ID,
    resources: { gold: 0, wood: 0, stone: 0, iron: 0 },
    territory: {},
    territorySlots: { gold: 2, wood: 2, stone: 2, iron: 2 },
    squads: [['h1', 'h2', 'h3'], ['h4'], []],
    ...over,
  };
}

function makeHarness(over = {}) {
  const users = { [USER_ID]: freshUser(over) };
  const routes = {};
  const app = {
    get: (p, h) => { routes[`GET ${p}`] = h; },
    post: (p, h) => { routes[`POST ${p}`] = h; },
  };

  registerTerritoryRoutes(app, {
    users,
    ac: {
      createPveBattleSession: (user, ctx) => createPveBattleSession(user, ctx),
      consumePveBattleSession: (user, battleId) => consumePveBattleSession(user, battleId),
      applyResourceChange: (user, deltas) => {
        for (const [k, v] of Object.entries(deltas)) {
          user.resources[k] = (user.resources[k] || 0) + v;
        }
        return { ok: true };
      },
      chargeResources: () => ({ ok: true }),
      runAntiAbuseChecks: () => {},
      recordClaim: () => {},
    },
    publicState: (u) => u,
    saveDataToDisk: () => {},
    respondPersistError: (res) => res.status(503).json({ code: 'PERSISTENCE_FAILED' }),
    withIdempotentResult: (userId, requestId, op) => op(users[userId], () => {}),
    applyPassiveIncome: () => {},
    woodCapFor: () => 1e9,
    stoneCapFor: () => 1e9,
    // Полный набор helpers для settleTerritory (роуты досчитывают слоты сами).
    territoryHelpers: () => ({
      getVipTier: () => ({ bonusIncome: 0 }),
      getResearchEffect: () => 0,
      woodCapFor: () => 1e9,
      stoneCapFor: () => 1e9,
      normalizeUserResources: (u) => { u.resources = u.resources || {}; },
      normalizeResourceKey: (k) => k,
    }),
    // Бой стабовый: тестируем валидацию сессии и лимиты, а не combat-engine.
    buildPlayerBattleTeam: () => ({ ok: true, team: [{ name: 'h1' }], heroUids: ['h1'] }),
    simulateBattle: () => ({ winner: 'A', log: [] }),
    applyBattleDmg: () => {},
    addLordXpServer: () => {},
  });

  const call = (route, body) => {
    const req = { body: { userId: USER_ID, ...body }, securityContext: {} };
    const res = {
      statusCode: 200,
      body: null,
      status(code) { res.statusCode = code; return res; },
      json(b) { res.body = b; return res; },
    };
    return Promise.resolve(routes[route](req, res)).then(() => res);
  };

  return { users, call };
}

// --- 1. squadIndex тела vs сессии ---

test('/api/territory/attack: squadIndex не совпал с сессией — 400 BATTLE_SLOT_MISMATCH', async () => {
  const h = makeHarness();
  const user = h.users[USER_ID];
  // Превью создано под отряд 1 (индекс 0), в теле прислали отряд 2 (индекс 1).
  const session = await createPveBattleSession(user, {
    type: 'territory', slotKey: 'gold_0', resType: 'gold', slotIndex: 0, squadIndex: 0,
  });

  const res = await h.call('POST /api/territory/attack', {
    slotKey: 'gold_0', resType: 'gold', slotIndex: 0, squadIndex: 1, battleId: session.battleId,
  });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'BATTLE_SLOT_MISMATCH');
  assert.equal(user.territory.gold_0, undefined, 'участок не захвачен');
  assert.equal(user.resources.gold, 0, 'награда не выдана');
});

test('/api/territory/attack: squadIndex совпал с сессией — захват проходит', async () => {
  const h = makeHarness();
  const user = h.users[USER_ID];
  const session = await createPveBattleSession(user, {
    type: 'territory', slotKey: 'gold_0', resType: 'gold', slotIndex: 0, squadIndex: 0,
  });

  const res = await h.call('POST /api/territory/attack', {
    slotKey: 'gold_0', resType: 'gold', slotIndex: 0, squadIndex: 0, battleId: session.battleId,
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.captured, true);
  assert.equal(user.territory.gold_0.claimed, true);
  assert.equal(user.territory.gold_0.squadIndex, 0);
});

// --- 2. Единый дневной счётчик сборов ---

// Слот с накопленным часом добычи; collect обнуляет accruedManual и
// перезапускает цикл, поэтому перед каждым одиночным сбором слот
// «перезаряжаем» заново.
function mineSlot() {
  return { claimed: true, claimedAt: Date.now() - 3600e3, resType: 'gold', squadIndex: 0 };
}

// Возврат слота в состояние «час добычи накоплено» — как будто отряд
// только что отработал час после прошлого сбора.
function rearmSlot(slot) {
  slot.claimedAt = Date.now() - 3600e3;
  slot.lastAccrueAt = slot.claimedAt;
  slot.accruedManual = 0;
  slot.lostAmount = 0;
}

test('/api/territory/collect: 24 сбора проходят, 25-й — 429 TERRITORY_COLLECT_DAILY_LIMIT', async () => {
  const h = makeHarness({ territory: { gold_0: mineSlot() } });
  const user = h.users[USER_ID];

  for (let i = 0; i < COLLECT_DAILY_MAX; i += 1) {
    rearmSlot(user.territory.gold_0);
    const res = await h.call('POST /api/territory/collect', { slotKey: 'gold_0' });
    assert.equal(res.statusCode, 200, `сбор ${i + 1} должен пройти`);
    assert.ok(res.body.amount > 0);
  }
  assert.equal(getDailyCounter(user, 'territoryCollects'), COLLECT_DAILY_MAX);

  rearmSlot(user.territory.gold_0);
  const blocked = await h.call('POST /api/territory/collect', { slotKey: 'gold_0' });
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.body.code, 'TERRITORY_COLLECT_DAILY_LIMIT');
  assert.equal(blocked.body.dailyCap, COLLECT_DAILY_MAX);
});

test('единый счётчик: после 24 одиночных collect collect-all тоже 429 (обход закрыт)', async () => {
  const h = makeHarness({ territory: { gold_0: mineSlot(), gold_1: { ...mineSlot(), squadIndex: 1 } } });
  const user = h.users[USER_ID];

  for (let i = 0; i < COLLECT_DAILY_MAX; i += 1) {
    rearmSlot(user.territory.gold_0);
    const res = await h.call('POST /api/territory/collect', { slotKey: 'gold_0' });
    assert.equal(res.statusCode, 200);
  }

  const blocked = await h.call('POST /api/territory/collect-all', {});
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.body.code, 'TERRITORY_COLLECT_DAILY_LIMIT');
});

test('collect-all считается за 1 сбор независимо от числа слотов', async () => {
  const h = makeHarness({
    territory: {
      gold_0: mineSlot(),
      gold_1: { ...mineSlot(), squadIndex: 1 },
      wood_0: { ...mineSlot(), resType: 'wood', squadIndex: 2 },
    },
  });
  const user = h.users[USER_ID];

  const res = await h.call('POST /api/territory/collect-all', {});
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.slotsCollected, 3);
  // Один бамп на весь collect-all, а не по слоту.
  assert.equal(getDailyCounter(user, 'territoryCollects'), 1);

  // Дальше доступно ещё 23 одиночных сбора, 24-й за день — 429.
  for (let i = 1; i < COLLECT_DAILY_MAX; i += 1) {
    rearmSlot(user.territory.gold_0);
    const r = await h.call('POST /api/territory/collect', { slotKey: 'gold_0' });
    assert.equal(r.statusCode, 200, `сбор ${i + 1} за день должен пройти`);
  }
  rearmSlot(user.territory.gold_0);
  const blocked = await h.call('POST /api/territory/collect', { slotKey: 'gold_0' });
  assert.equal(blocked.statusCode, 429);
});
