// Поведенческий replay-тест /api/expertise/upgrade (шаг C системной
// идемпотентности). Рубины — НЕ ledger-ресурс (user.bloodRubies с дневным
// капом), chargeResources их не дедупит: до перевода роута на
// withIdempotentResult повтор с тем же requestId списывал рубины дважды.
// Теперь exactly-once даёт replay-кэш обёртки. Используется РЕАЛЬНЫЙ
// upgradeAccountTalent (без заглушек) — фиделити к прод-коду максимальна.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createConflictRetry } = require('../save-retry');
const { createRequestReplay } = require('../request-replay');
const { upgradeAccountTalent, talentUpgradeCost } = require('../account-talents');

const USER_ID = 'u1';
const TALENT = 'power';
const COST_0 = talentUpgradeCost(0); // 100

function freshUser() {
  return { id: USER_ID, bloodRubies: 250 };
}

function makeHarness() {
  const users = { [USER_ID]: freshUser() };
  let saves = 0;
  let opCalls = 0;
  const storage = { async loadUser() { return freshUser(); } };
  const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile: () => {} });
  const publicState = (u) => ({ id: u.id, bloodRubies: u.bloodRubies });
  const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });

  async function saveDataToDisk() {
    saves += 1;
    return { ok: true };
  }

  // Форма op /api/expertise/upgrade из server.js.
  const op = async (user, markResult) => {
    opCalls += 1;
    if (!user) return { status: 404, body: { error: 'not found' } };
    const result = upgradeAccountTalent(user, TALENT);
    if (!result.ok) return { status: 400, body: { error: result.error } };
    const response = {
      status: 200,
      body: { upgraded: result.talentId, newLevel: result.newLevel, spent: result.spent, user: publicState(user) },
    };
    markResult(response);
    await saveDataToDisk();
    return response;
  };

  return { users, withIdempotentResult, op, saves: () => saves, opCalls: () => opCalls };
}

test('expertise/upgrade replay: рубины списаны один раз, +1 уровень один раз', async () => {
  const h = makeHarness();

  const first = await h.withIdempotentResult(USER_ID, 'req-talent-1', h.op);
  assert.equal(first.status, 200);
  assert.equal(first.body.newLevel, 1);
  assert.equal(first.body.spent, COST_0);
  assert.equal(h.users[USER_ID].bloodRubies, 250 - COST_0);
  assert.equal(h.users[USER_ID].expertise.power, 1);

  // Ответ «потерялся», клиент повторяет с тем же requestId.
  const replay = await h.withIdempotentResult(USER_ID, 'req-talent-1', h.op);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.newLevel, 1, 'тот же сохранённый результат');
  assert.equal(h.users[USER_ID].bloodRubies, 250 - COST_0, 'повторного списания рубинов нет');
  assert.equal(h.users[USER_ID].expertise.power, 1, 'второго уровня нет');
  assert.equal(h.opCalls(), 1, 'op не исполнялся повторно');
  assert.equal(h.saves(), 1, 'повтор не сохранялся');
  // user в ответе — актуальный publicState.
  assert.deepEqual(replay.body.user, { id: USER_ID, bloodRubies: 250 - COST_0 });
});

test('expertise/upgrade: новый requestId — следующий уровень по нарастающей цене', async () => {
  const h = makeHarness();
  await h.withIdempotentResult(USER_ID, 'req-talent-1', h.op);
  const second = await h.withIdempotentResult(USER_ID, 'req-talent-2', h.op);
  assert.equal(second.status, 200);
  assert.equal(second.body.newLevel, 2);
  assert.equal(h.users[USER_ID].expertise.power, 2);
  assert.equal(h.users[USER_ID].bloodRubies, 250 - COST_0 - talentUpgradeCost(1));
  assert.equal(h.opCalls(), 2);
});
