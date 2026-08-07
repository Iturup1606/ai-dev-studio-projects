// Роут обменника осколков обязан СОХРАНЯТЬ покупку (hotfix/world-boss-shop-persist).
//
// Прод-баг: op покупки мутировал профиль и кэшировал ответ (markResult), но
// не вызывал saveDataToDisk — вопреки контракту withIdempotentResult
// («валидация + мутация + await saveDataToDisk»). Обмен жил только в памяти
// тёплого инстанса; запрос, попавший на другой (холодный) инстанс, читал KV
// без покупки и записывал откат: «осколки вернулись, товар пропал».
//
// Здесь: покупка пишется в KV, а повтор с тем же requestId отдаёт сохранённый
// ответ БЕЗ повторного списания (replay-кэш попадает в то же сохранение).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { registerWorldBossRoutes } = require('../routes/world-boss');
const { createRequestReplay } = require('../request-replay');
const { createConflictRetry } = require('../save-retry');
const shop = require('../world-boss-shop');
const { addMaterial, getMaterialAmount } = require('../materials');

const USER_ID = 'guest_test_persist';
const LOT = shop.LOT_BY_ID.summon_card;
const START_SHARDS = 1000; // с запасом на все три теста (лот 80 за карту)

function makeApp() {
  const users = {
    [USER_ID]: { id: USER_ID, resources: {}, materials: {} },
  };
  addMaterial(users[USER_ID], shop.CURRENCY_MATERIAL, START_SHARDS);

  // Фейковое KV: saveDataToDisk сериализует профиль — как настоящее сохранение.
  const kv = new Map();
  const saveCalls = [];
  const saveDataToDisk = async (id) => {
    saveCalls.push(id);
    kv.set(id, JSON.parse(JSON.stringify(users[id])));
  };

  const publicState = (u) => ({ id: u.id, summonCards: u.resources.summonCards || 0 });
  const withConflictRetry = createConflictRetry({ users, storage: {}, migratePlayerProfile: () => {} });
  const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.securityContext = { requestId: req.headers['x-request-id'] };
    next();
  });
  registerWorldBossRoutes(app, {
    users,
    ac: { runAntiAbuseChecks: () => {} },
    publicState,
    saveDataToDisk,
    respondPersistError: (res, e) => res.status(503).json({ error: e.message }),
    withIdempotentResult,
  });
  return { app, users, kv, saveCalls };
}

async function postBuy(app, requestId, qty = 2) {
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/world-boss/shop/buy`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-request-id': requestId },
      body: JSON.stringify({ userId: USER_ID, lotId: 'summon_card', qty }),
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

describe('обменник осколков: покупка персистится', () => {
  it('покупка сохраняется в KV: списание и выдача доезжают до хранилища', async () => {
    const { app, kv, saveCalls } = makeApp();
    const { status, body } = await postBuy(app, 'req-persist-1');

    assert.equal(status, 200);
    assert.equal(body.spent, LOT.cost * 2);
    assert.ok(saveCalls.includes(USER_ID), 'op обязан сохранить профиль после покупки');
    const saved = kv.get(USER_ID);
    assert.ok(saved, 'профиль записан в KV');
    assert.equal(saved.resources.summonCards, 2, 'выдача в сохранении');
    assert.equal(
      getMaterialAmount(saved, shop.CURRENCY_MATERIAL),
      START_SHARDS - LOT.cost * 2,
      'списание в сохранении — холодный инстанс увидит обмен',
    );
  });

  it('повтор с тем же requestId: тот же ответ, БЕЗ повторного списания', async () => {
    const { app, kv, saveCalls, users } = makeApp();
    const first = await postBuy(app, 'req-replay-1');
    const second = await postBuy(app, 'req-replay-1');

    assert.equal(second.status, 200);
    assert.equal(second.body.spent, first.body.spent, 'повтор возвращает тот же результат');
    assert.equal(saveCalls.length, 1, 'повтор не пересохраняет (op не исполнялся)');
    assert.equal(users[USER_ID].resources.summonCards, 2, 'выдача не удвоилась');
    assert.equal(
      getMaterialAmount(kv.get(USER_ID), shop.CURRENCY_MATERIAL),
      START_SHARDS - LOT.cost * 2,
      'осколки списаны ровно один раз',
    );
  });

  it('другой requestId — новая покупка со своим сохранением', async () => {
    const { app, kv, users } = makeApp();
    await postBuy(app, 'req-a', 1);
    await postBuy(app, 'req-b', 1);
    assert.equal(users[USER_ID].resources.summonCards, 2);
    assert.equal(kv.get(USER_ID).resources.summonCards, 2);
  });
});
