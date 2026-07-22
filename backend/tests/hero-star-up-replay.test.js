// Поведенческий replay-тест /api/hero/star-up (шаг B системной идемпотентности).
// До перевода на withIdempotentResult повтор запроса с тем же requestId давал
// списание no-op (chargeResources дедупит по requestId) + ПОВТОРНУЮ звезду.
// op повторяет форму роута из server.js: валидация → charge → stars += 1 →
// markResult → await save.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createConflictRetry } = require('../save-retry');
const { createRequestReplay } = require('../request-replay');
const { StorageConflictError } = require('../storage');

const USER_ID = 'u1';
const STAR_UP_COST = 200; // как starUpCost для 1★ (hero-star-up логика в server.js)

function freshUser() {
  return {
    id: USER_ID,
    heroDust: 1000,
    heroes: [{ uid: 'h1', stars: 1, maxStars: 5 }],
  };
}

function makeStarUpHarness() {
  const users = { [USER_ID]: freshUser() };
  let saves = 0;
  let opCalls = 0;
  const storage = { async loadUser() { return freshUser(); } };
  const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile: () => {} });
  const publicState = (u) => ({ id: u.id, heroDust: u.heroDust, stars: u.heroes[0].stars });
  const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });

  const ac = {
    chargeResources: (user, cost) => {
      for (const [k, v] of Object.entries(cost)) {
        if ((user[k] || 0) < v) return { ok: false, error: `Недостаточно ${k}` };
      }
      for (const [k, v] of Object.entries(cost)) user[k] -= v;
      return { ok: true };
    },
  };

  async function saveDataToDisk() {
    saves += 1;
    return { ok: true };
  }

  // Форма /api/hero/star-up из server.js.
  const op = async (user, markResult) => {
    opCalls += 1;
    if (!user) return { status: 404, body: { error: 'not found' } };
    const hero = user.heroes.find((h) => h.uid === 'h1');
    if (!hero) return { status: 404, body: { error: 'hero not found' } };
    if (hero.stars >= hero.maxStars) return { status: 400, body: { error: 'max stars' } };
    const charge = ac.chargeResources(user, { heroDust: STAR_UP_COST });
    if (!charge.ok) return { status: 400, body: { error: 'Недостаточно пыли героев' } };
    hero.stars += 1;
    const result = { status: 200, body: { user: publicState(user) } };
    markResult(result);
    await saveDataToDisk();
    return result;
  };

  return { users, withIdempotentResult, op, saves: () => saves, opCalls: () => opCalls };
}

test('star-up replay: повтор requestId НЕ даёт вторую звезду и не списывает пыль', async () => {
  const h = makeStarUpHarness();

  const first = await h.withIdempotentResult(USER_ID, 'req-star-1', h.op);
  assert.equal(first.status, 200);
  assert.equal(h.users[USER_ID].heroes[0].stars, 2);
  assert.equal(h.users[USER_ID].heroDust, 800);

  // Ответ «потерялся», клиент повторяет с тем же requestId.
  const replay = await h.withIdempotentResult(USER_ID, 'req-star-1', h.op);
  assert.equal(replay.status, 200);
  assert.equal(h.users[USER_ID].heroes[0].stars, 2, 'второй звезды нет');
  assert.equal(h.users[USER_ID].heroDust, 800, 'повторного списания нет');
  assert.equal(h.opCalls(), 1, 'op не исполнялся повторно');
  assert.equal(h.saves(), 1, 'повтор не сохранялся');
  // user в ответе — актуальный publicState.
  assert.deepEqual(replay.body.user, { id: USER_ID, heroDust: 800, stars: 2 });
});

test('star-up: новый requestId — новая звезда (кэш не мешает обычным запросам)', async () => {
  const h = makeStarUpHarness();
  await h.withIdempotentResult(USER_ID, 'req-star-1', h.op);
  const second = await h.withIdempotentResult(USER_ID, 'req-star-2', h.op);
  assert.equal(second.status, 200);
  assert.equal(h.users[USER_ID].heroes[0].stars, 3);
  assert.equal(h.users[USER_ID].heroDust, 600);
  assert.equal(h.opCalls(), 2);
});
