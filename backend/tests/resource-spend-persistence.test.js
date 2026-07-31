// Релиз 1.4.3: траты ресурсов вне зданий/замка.
// 1) Траты ресурсов (summon, крафт, levelup, навыки, экспертиза, амулеты)
//    обёрнуты в withConflictRetry — STORAGE_CONFLICT не теряет списание.
// 2) Ошибка сохранения после retry — честный 503 (respondPersistError).
// Роуты живут inline в server.js, поэтому контракт проверяем по исходнику,
// а поведение retry — живым харнесом на createConflictRetry, повторяющим
// форму op из server.js.
// 1.4.7: блок /api/shop/buy-pack (проверка charge.ok + харнес покупки)
// удалён вместе с золотым магазином.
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
  // 1.9.14: роуты экспертизы удалены (слита с /api/hero/stats/upgrade),
  // поэтому и проверять на них нечего.
  '/api/amulets/upgrade',
];

test('контракт: траты ресурсов обёрнуты в withConflictRetry / withIdempotentResult', () => {
  for (const route of RETRY_ROUTES) {
    const re = new RegExp(
      `app\\.post\\('${route.replace(/\//g, '\\/')}', (?:guardAsync\\()?async \\(req, res\\) => \\{\\s*try \\{\\s*const \\{ status, body \\} = await (?:withConflictRetry|withIdempotentResult)\\(`,
    );
    assert.ok(re.test(src), `${route} должен быть обёрнут в withConflictRetry/withIdempotentResult`);
  }
});

test('контракт: ошибка сохранения после retry — честный 503', () => {
  assert.match(src, /function respondPersistError\(res, e\)/);
  assert.match(src, /code: 'STORAGE_CONFLICT'/);
  assert.match(src, /code: 'PERSISTENCE_FAILED'/);
});

// ── Поведенческий харнес: op повторяет форму /api/equipment/craft ──

const USER_ID = 'u1';

function freshUser() {
  return {
    id: USER_ID,
    resources: { gold: 1_000_000, crystals: 500 },
  };
}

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
