// Релиз 1.4.3: траты ресурсов вне зданий/замка.
// 1) /api/shop/buy-pack — результат ac.chargeResources() проверяется: при ошибке
//    списания покупка отклоняется (402), товар НЕ выдаётся (зона денег).
// 2) Траты ресурсов (summon, крафт, levelup, навыки, экспертиза, амулеты,
//    buy-pack) обёрнуты в withConflictRetry — STORAGE_CONFLICT не теряет списание.
// Роуты живут inline в server.js, поэтому контракт проверяем по исходнику
// (как в gold-shop.test.js), а поведение retry — живым харнесом на
// createConflictRetry, повторяющим форму op из server.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createConflictRetry } = require('../save-retry');
const { StorageConflictError } = require('../storage');

const src = require('node:fs').readFileSync(require.resolve('../server.js'), 'utf8');

const RETRY_ROUTES = [
  '/api/summon',
  '/api/summon/gold',
  '/api/equipment/craft',
  '/api/hero/levelup',
  '/api/hero/skill/upgrade',
  '/api/shop/buy-pack',
  '/api/hero/expertise/allocate',
  '/api/hero/expertise/reset',
  '/api/amulets/upgrade',
];

test('контракт: траты ресурсов обёрнуты в withConflictRetry / withIdempotentResult', () => {
  for (const route of RETRY_ROUTES) {
    const re = new RegExp(
      `app\\.post\\('${route.replace(/\//g, '\\/')}', async \\(req, res\\) => \\{\\s*try \\{\\s*const \\{ status, body \\} = await (?:withConflictRetry|withIdempotentResult)\\(`,
    );
    assert.ok(re.test(src), `${route} должен быть обёрнут в withConflictRetry/withIdempotentResult`);
  }
});

test('контракт: buy-pack проверяет результат chargeResources (charge.ok)', () => {
  const m = src.match(/const charge = ac\.chargeResources\(user, cost, \{ actionType: 'shop_buy_pack'[\s\S]*?\}\);\s*\n\s*if \(!charge\.ok\) return \{ status: 402/);
  assert.ok(m, 'buy-pack: при !charge.ok покупка должна отклоняться с 402 до выдачи товара');
});

test('контракт: ошибка сохранения после retry — честный 503', () => {
  assert.match(src, /function respondPersistError\(res, e\)/);
  assert.match(src, /code: 'STORAGE_CONFLICT'/);
  assert.match(src, /code: 'PERSISTENCE_FAILED'/);
});

// ── Поведенческий харнес: op повторяет форму /api/shop/buy-pack из server.js ──

const USER_ID = 'u1';

function freshUser() {
  return {
    id: USER_ID,
    resources: { gold: 1_000_000, crystals: 500 },
    shopPackLastAt: {},
  };
}

function makeBuyPackHarness({ conflictTimes = 0, chargeFails = false } = {}) {
  const users = { [USER_ID]: freshUser() };
  let saves = 0;
  let grants = 0;

  const storage = {
    async loadUser() {
      // «KV» отдаёт состояние ДО покупки: конфликт = наша запись не прошла.
      return freshUser();
    },
  };

  async function saveDataToDisk() {
    saves += 1;
    if (saves <= conflictTimes) throw new StorageConflictError(USER_ID, 1, 2);
    return { ok: true };
  }

  const ac = {
    chargeResources: (user, cost) => {
      if (chargeFails) return { ok: false, error: 'charge rejected' };
      for (const [k, v] of Object.entries(cost)) {
        if ((user.resources[k] || 0) < v) return { ok: false, error: 'not enough' };
      }
      for (const [k, v] of Object.entries(cost)) user.resources[k] -= v;
      return { ok: true };
    },
    applyResourceChange: (user, delta) => {
      grants += 1;
      for (const [k, v] of Object.entries(delta)) user.resources[k] = (user.resources[k] || 0) + v;
    },
  };

  const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile: () => {} });

  // Форма op — как в /api/shop/buy-pack: валидация → charge (проверка ok!) →
  // grant → await saveDataToDisk(). Ответ через { status, body }.
  const pkg = { price: { gold: 200_000 }, give: { crystals: 50 }, cooldownDays: 1 };
  const op = async (user) => {
    if (!user) return { status: 404, body: { error: 'not found' } };
    for (const [k, v] of Object.entries(pkg.price)) {
      if ((user.resources[k] || 0) < v) return { status: 400, body: { error: 'not enough' } };
    }
    const charge = ac.chargeResources(user, pkg.price, { actionType: 'shop_buy_pack' });
    if (!charge.ok) return { status: 402, body: { error: charge.error } };
    ac.applyResourceChange(user, pkg.give, { actionType: 'shop_buy_pack_grant' });
    user.shopPackLastAt.pack = Date.now();
    await saveDataToDisk();
    return { status: 200, body: { ok: true } };
  };

  return {
    users,
    withConflictRetry,
    op,
    saves: () => saves,
    grants: () => grants,
  };
}

test('buy-pack: ошибка списания отклоняет покупку, товар не выдаётся', async () => {
  const h = makeBuyPackHarness({ chargeFails: true });
  const { status, body } = await h.withConflictRetry(USER_ID, h.op);

  assert.equal(status, 402);
  assert.equal(body.error, 'charge rejected');
  const user = h.users[USER_ID];
  // Ни списания, ни выдачи, ни кулдауна, ни сохранения.
  assert.equal(user.resources.gold, 1_000_000);
  assert.equal(user.resources.crystals, 500);
  assert.equal(h.grants(), 0);
  assert.equal(h.saves(), 0);
  assert.deepEqual(user.shopPackLastAt, {});
});

test('buy-pack: STORAGE_CONFLICT → retry, списание и выдача ровно один раз', async () => {
  const h = makeBuyPackHarness({ conflictTimes: 1 });
  const { status } = await h.withConflictRetry(USER_ID, h.op);

  assert.equal(status, 200);
  const user = h.users[USER_ID];
  // Память перечитана из «KV» и операция повторена на свежем состоянии:
  // золото списано один раз, кристаллы выданы один раз (двойной выдачи нет —
  // grant первой попытки остался на протухшем объекте и не сохранился).
  assert.equal(user.resources.gold, 800_000);
  assert.equal(user.resources.crystals, 550);
  // 1 конфликт + 1 успешное сохранение.
  assert.equal(h.saves(), 2);
});

test('buy-pack: постоянный конфликт — retry исчерпывается, фантомной покупки нет', async () => {
  const h = makeBuyPackHarness({ conflictTimes: Infinity });
  await assert.rejects(
    h.withConflictRetry(USER_ID, h.op),
    (e) => e.code === 'STORAGE_CONFLICT',
  );
  const user = h.users[USER_ID];
  // Итоговое состояние — перечитанное из «KV», без списаний и выдач.
  assert.equal(user.resources.gold, 1_000_000);
  assert.equal(user.resources.crystals, 500);
});

// ── Поведенческий харнес: op повторяет форму /api/equipment/craft ──

test('craft: STORAGE_CONFLICT → retry, предмет создан и оплачен один раз', async () => {
  const users = { [USER_ID]: freshUser() };
  let saves = 0;
  const storage = { async loadUser() { return freshUser(); } };
  async function saveDataToDisk() {
    saves += 1;
    if (saves <= 1) throw new StorageConflictError(USER_ID, 1, 2);
    return { ok: true };
  }
  const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile: () => {} });

  const cost = { gold: 100_000 };
  const op = async (user) => {
    if (!user) return { status: 404, body: { error: 'not found' } };
    for (const [k, v] of Object.entries(cost)) {
      if ((user.resources[k] || 0) < v) return { status: 400, body: { error: 'not enough' } };
    }
    user.equipmentInventory = user.equipmentInventory || [];
    if (user.equipmentInventory.includes('sword')) {
      return { status: 409, body: { error: 'already crafted' } };
    }
    for (const [k, v] of Object.entries(cost)) user.resources[k] -= v;
    user.equipmentInventory.push('sword');
    await saveDataToDisk();
    return { status: 200, body: { crafted: 'sword' } };
  };

  const { status } = await withConflictRetry(USER_ID, op);
  assert.equal(status, 200);
  const user = users[USER_ID];
  assert.deepEqual(user.equipmentInventory, ['sword']);
  assert.equal(user.resources.gold, 900_000);
  assert.equal(saves, 2);
});
