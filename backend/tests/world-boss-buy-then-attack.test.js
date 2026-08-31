// БАГ 7: купленная попытка мирового босса не давала атаковать.
//
// Цепь, которая обязана работать целиком: базовые попытки исчерпаны →
// покупка за алмазы → attacksLeft > 0 в состоянии экрана → атака проходит
// проверку лимита (не 429). Счётчик — в профиле (user.worldBossPurchased),
// blob — зеркало, которое поднимается healPurchasedMirror на чтении, в
// покупке и в атаке.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { createConflictRetry } = require('../save-retry');
const { createRequestReplay } = require('../request-replay');
const { chargeResources } = require('../anti-cheat/resource-ledger');
const { registerWorldBossRoutes } = require('../routes/world-boss');
const wb = require('../world-boss');

const USER_ID = 'guest_wb_buy7';

function freshUser() {
  return {
    id: USER_ID,
    resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 1_000, summonCards: 0 },
    heroes: [],
  };
}

function makeHarness() {
  const kv = new Map();
  kv.set(USER_ID, freshUser());
  const users = { [USER_ID]: JSON.parse(JSON.stringify(kv.get(USER_ID))) };
  let world = { current: null, previous: null, championId: null };

  const storage = {
    async loadUser(id) {
      const raw = kv.get(id);
      return raw ? JSON.parse(JSON.stringify(raw)) : null;
    },
  };
  async function saveDataToDisk(userId) {
    kv.set(userId, JSON.parse(JSON.stringify(users[userId])));
    return { ok: true };
  }

  const publicState = (u) => ({ id: u.id, crystals: u.resources.crystals });
  const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile: () => {} });
  const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.securityContext = { requestId: req.headers['x-request-id'] || null };
    next();
  });
  registerWorldBossRoutes(app, {
    users,
    ac: {
      chargeResources: (user, cost, ctx) => chargeResources(user, cost, ctx),
      runAntiAbuseChecks: () => {},
      applyResourceChange: () => ({ ok: true }),
    },
    publicState,
    saveDataToDisk,
    respondPersistError: (res, e) => res.status(503).json({ error: String(e?.message || e), code: e?.code }),
    withIdempotentResult,
    requireServerBattleTeam: () => ({ ok: true }),
    buildPlayerBattleTeam: () => ({ ok: true, team: [], heroUids: [] }),
    simulateBattle: () => ({ winner: 'B', log: [], teamBResult: [{ maxHp: 1000, hpLeft: 900 }] }),
    applyBattleDmg: () => {},
    consumeCraftBuffBattle: () => {},
    applyPassiveIncome: () => {},
    addMaterial: () => {},
    getWorldBoss: () => world,
    refreshWorldBoss: async () => world,
    persistWorldBoss: async () => ({ ok: true, state: world }),
    applyWorldBossAttack: null, // Lua нет — атака идёт CAS-фолбэком
    adoptWorldBoss: (s) => { world = s; },
    teamPowerSum: () => 0,
    findUser: async (id) => users[id] || null,
    storage,
  });
  return { app, users, kv, world: () => world };
}

async function withServer(harness, fn) {
  const server = await new Promise((r) => { const s = harness.app.listen(0, () => r(s)); });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = (path, requestId) => fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-request-id': requestId },
      body: JSON.stringify({ userId: USER_ID }),
    }).then((r) => r.json().then((body) => ({ status: r.status, body })));
    const getState = () => fetch(`${base}/api/world-boss/state/${USER_ID}`)
      .then((r) => r.json());
    await fn({ post, getState });
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test('купил попытку → экран видит attacksLeft > 0 → атака проходит', async () => {
  const harness = makeHarness();
  await withServer(harness, async ({ post, getState }) => {
    // Открываем сутки и имитируем исчерпание ВСЕХ базовых попыток.
    await post('/api/world-boss/buy-attempt', 'seed-day');
    const state = harness.world().current;
    const win = wb.windowState(Date.now());
    assert.ok(win.active, 'окно события активно (окно — весь день)');
    // seed-покупка дала 1 purchased; возвращаем профиль/зеркало к «только база
    // исчерпана», чтобы сценарий был чистым: 3 из 3 потрачено, покупок нет.
    state.attacks = { [USER_ID]: { [win.activeIndex]: wb.ATTACKS_PER_WINDOW } };
    state.purchased = {};
    delete harness.users[USER_ID].worldBossPurchased;

    // 1. Без покупки атака честно отбита: попытки окна закончились.
    const blocked = await post('/api/world-boss/attack', 'R-atk-blocked');
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.code, 'WORLD_BOSS_NO_ATTACKS');

    // 2. Покупка: алмазы списаны, ответ обещает свободную попытку.
    const bought = await post('/api/world-boss/buy-attempt', 'R-buy-1');
    assert.equal(bought.status, 200);
    assert.equal(bought.body.purchased, 1);
    assert.ok(bought.body.attacksLeft >= 1, 'ответ покупки сразу обещает атаку');

    // 3. Экран (GET state) видит ту же свободную попытку — кнопка активна.
    const view = await getState();
    assert.equal(view.window.attacksLeft, 1, 'attacksLeft в витрине — 1');
    assert.equal(view.window.attacksPurchased, 1);

    // 4. Атака проходит проверку лимита и списывает купленную попытку.
    const attack = await post('/api/world-boss/attack', 'R-atk-1');
    assert.equal(attack.status, 200, 'купленная попытка даёт атаковать');
    assert.notEqual(attack.body.code, 'WORLD_BOSS_NO_ATTACKS');
    const after = harness.world().current;
    assert.equal(
      after.attacks?.[USER_ID]?.[win.activeIndex],
      wb.ATTACKS_PER_WINDOW + 1,
      'попытка сверх базы списана (кап = база + купленные)',
    );
    // Повторная атака снова упирается в лимит — купленная была одна.
    const blockedAgain = await post('/api/world-boss/attack', 'R-atk-2');
    assert.equal(blockedAgain.status, 429);
  });
});

test('зеркало blob отстало от профиля — витрина и атака лечатся при чтении', async () => {
  // Потерянная запись зеркала (тихий CAS-конфликт saveWorld после покупки):
  // профиль говорит «1 оплачено», blob — 0. Экран и атака обязаны поднять
  // зеркало из профиля, иначе оплаченная попытка отобьётся лимитом.
  const harness = makeHarness();
  await withServer(harness, async ({ post, getState }) => {
    await post('/api/world-boss/buy-attempt', 'R-buy-lag');
    const state = harness.world().current;
    const win = wb.windowState(Date.now());
    state.attacks = { [USER_ID]: { [win.activeIndex]: wb.ATTACKS_PER_WINDOW } };
    state.purchased = {}; // ломаем зеркало: покупка в профиле есть, в blob — нет

    const view = await getState();
    assert.equal(view.window.attacksLeft, 1, 'витрина подняла зеркало из профиля');
    assert.equal(view.window.attacksPurchased, 1);

    const attack = await post('/api/world-boss/attack', 'R-atk-lag');
    assert.equal(attack.status, 200, 'атака тоже лечит зеркало, 429 нет');
  });
});
