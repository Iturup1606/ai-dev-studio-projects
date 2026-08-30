// Аудит 3-4: двойная/бесплатная попытка мирбосса при CAS-retry.
//
// Корень бага: списание алмазов живёт в профиле, а счётчик purchasedAttacks
// жил в world blob — два хранилища, два коммита. При StorageConflict retry
// тела op они расходились в обе стороны:
//   • blob закоммичен, профиль откатился → попытка доставалась бесплатно;
//   • профиль задедупил списание (claim жив), blob откатился → игрок заплатил
//     и не получил ничего.
// Маркер requestId в blob (как markGuildProcessed) не работает:
// mergeWorldBossDay собирает результат из remote-копии и неизвестные локальные
// поля роняет — маркер терялся бы ровно на нужном конфликте.
//
// Фикс: авторитетный счётчик — в профиле (user.worldBossPurchased), он
// коммитится одним saveDataToDisk вместе со списанием и replay-записью; blob
// остаётся зеркалом для attackCap/attacksLeft и пишется ПОСЛЕ коммита профиля.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { createConflictRetry } = require('../save-retry');
const { createRequestReplay } = require('../request-replay');
const { chargeResources } = require('../anti-cheat/resource-ledger');
const { registerWorldBossRoutes } = require('../routes/world-boss');
const wb = require('../world-boss');

const USER_ID = 'guest_wb_cas';

function freshUser() {
  return {
    id: USER_ID,
    resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 1_000, summonCards: 0 },
    heroes: [],
  };
}

/**
 * Харнес роута с НАСТОЯЩИМИ chargeResources, replay-кэшем и conflict-retry.
 * kv — «хранилище»: saveDataToDisk коммитит туда снимок профиля, loadUser
 * отдаёт свежую копию (именно так withConflictRetry перечитывает игрока).
 */
function makeHarness({ conflictSaves = 0 } = {}) {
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
  let conflictsLeft = conflictSaves;
  async function saveDataToDisk(userId) {
    if (conflictsLeft > 0) {
      conflictsLeft -= 1;
      // Конфликт БЕЗ коммита: в KV остаётся версия ДО списания — ровно то,
      // что происходит при проигранном CAS на проде.
      const e = new Error('конфликт версий');
      e.code = 'STORAGE_CONFLICT';
      throw e;
    }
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
    simulateBattle: () => ({}),
    applyBattleDmg: () => {},
    consumeCraftBuffBattle: () => {},
    applyPassiveIncome: () => {},
    addMaterial: () => {},
    getWorldBoss: () => world,
    refreshWorldBoss: async () => world,
    persistWorldBoss: async () => ({ ok: true, state: world }),
    applyWorldBossAttack: null,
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
    const buy = (requestId) => fetch(`${base}/api/world-boss/buy-attempt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-request-id': requestId },
      body: JSON.stringify({ userId: USER_ID }),
    }).then((r) => r.json().then((body) => ({ status: r.status, body })));
    await fn({ base, buy });
  } finally {
    await new Promise((r) => server.close(r));
  }
}

const todayDate = (harness) => harness.world().current.date;

test('CAS-retry тела op: одно списание, одна попытка', async () => {
  // Первый saveDataToDisk падает STORAGE_CONFLICT без коммита → op повторяется
  // на свежем профиле. На старом коде retry видел откатившийся blob/профиль и
  // либо списывал алмазы второй раз, либо выдавал попытку бесплатно.
  const harness = makeHarness({ conflictSaves: 1 });
  await withServer(harness, async ({ buy }) => {
    const r = await buy('R-cas-1');
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.purchased, 1);

    const committed = harness.kv.get(USER_ID);
    assert.equal(
      committed.resources.crystals,
      1_000 - wb.ATTACK_PURCHASE_COST,
      'алмазы списаны ровно один раз (на старом коде retry списывал повторно)',
    );
    assert.equal(committed.worldBossPurchased?.count, 1, 'счётчик в профиле — 1');
    assert.equal(
      wb.purchasedAttacks(harness.world().current, USER_ID),
      1,
      'зеркало в blob — 1, не больше (бесплатной попытки нет)',
    );
  });
});

test('повтор requestId — кэшированный ответ, попытка одна', async () => {
  const harness = makeHarness();
  await withServer(harness, async ({ buy }) => {
    const first = await buy('R-repeat-1');
    assert.equal(first.status, 200);
    assert.equal(first.body.purchased, 1);

    const second = await buy('R-repeat-1');
    assert.equal(second.status, 200);
    assert.equal(second.body.purchased, 1, 'повтор вернул тот же результат');
    assert.equal(harness.kv.get(USER_ID).resources.crystals, 1_000 - wb.ATTACK_PURCHASE_COST);
    assert.equal(wb.purchasedAttacks(harness.world().current, USER_ID), 1);
  });
});

test('повтор requestId при вытесненном replay-кэше: ни списания, ни лишней попытки', async () => {
  const harness = makeHarness();
  await withServer(harness, async ({ buy }) => {
    const first = await buy('R-evict-1');
    assert.equal(first.status, 200);

    // Симулируем вытеснение replay-кэша (бюджет размера/лимит записей):
    // claim в security.claims живёт 90 дней и переживает кэш.
    delete harness.users[USER_ID].processedRequests;
    delete harness.kv.get(USER_ID).processedRequests;

    const replay = await buy('R-evict-1');
    assert.equal(replay.status, 200);
    assert.equal(replay.body.idempotentReplay, true);
    assert.equal(replay.body.purchased, 1, 'живой claim ⇔ счётчик уже включает покупку');
    assert.equal(
      harness.kv.get(USER_ID).resources.crystals,
      1_000 - wb.ATTACK_PURCHASE_COST,
      'повторного списания нет',
    );
    assert.equal(
      wb.purchasedAttacks(harness.world().current, USER_ID),
      1,
      'повторной выдачи попытки нет',
    );
  });
});

test('легаси-счётчик из blob засчитывается в дневной лимит', async () => {
  // До переезда счётчик жил только в blob; такие покупки оплачены (старый код
  // поднимал blob лишь после успешного списания). Профиль пуст → max берёт
  // blob, третья покупка отклоняется без списания.
  const harness = makeHarness();
  await withServer(harness, async ({ buy }) => {
    await buy('seed-legacy'); // открываем сутки, чтобы знать дату
    const state = harness.world().current;
    state.purchased = { [USER_ID]: wb.PURCHASABLE_ATTACKS }; // легаси: 2 куплено
    delete harness.users[USER_ID].worldBossPurchased;

    const r = await buy('R-limit-1');
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'WORLD_BOSS_BUY_LIMIT');
    assert.equal(
      harness.kv.get(USER_ID).resources.crystals,
      1_000 - wb.ATTACK_PURCHASE_COST, // только seed-покупка
      'на упёртом лимите алмазы не списаны',
    );
  });
});

test('потерянное зеркало blob лечится из профиля при покупке', async () => {
  // Зеркало отстало (тихий конфликт записи blob после прошлой покупки):
  // профиль говорит «1 оплачено», blob — 0. Следующая покупка обязана
  // поднять зеркало, иначе оплаченная атака отобьётся лимитом Lua-пути.
  const harness = makeHarness();
  await withServer(harness, async ({ buy }) => {
    const first = await buy('R-heal-1');
    assert.equal(first.status, 200);
    // Ломаем зеркало: покупка в профиле есть, в blob — нет.
    harness.world().current.purchased = {};

    const second = await buy('R-heal-2');
    assert.equal(second.status, 200);
    assert.equal(second.body.purchased, 2);
    assert.equal(
      wb.purchasedAttacks(harness.world().current, USER_ID),
      2,
      'зеркало догнало профиль: обе оплаченные попытки доступны',
    );
    assert.equal(
      harness.kv.get(USER_ID).resources.crystals,
      1_000 - 2 * wb.ATTACK_PURCHASE_COST,
    );
  });
});
