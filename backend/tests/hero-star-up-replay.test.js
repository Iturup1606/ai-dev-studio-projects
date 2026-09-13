// Поведенческий replay-тест /api/hero/star-up (шаг B системной идемпотентности).
// До перевода на withIdempotentResult повтор запроса с тем же requestId давал
// списание no-op (chargeResources дедупит по requestId) + ПОВТОРНУЮ звезду.
// op повторяет форму роута из server.js: валидация → charge → stars += 1 →
// markResult → await save. С 2026-09-13 звезда берёт ещё и карты героя
// (economy.starUpCards) — повтор не должен списать их второй раз.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createConflictRetry } = require('../save-retry');
const { createRequestReplay } = require('../request-replay');
const { StorageConflictError } = require('../storage');
const { itemKey, backpackCount, backpackRemoveItem } = require('../backpack');
const { starUpCards } = require('../economy');

const USER_ID = 'u1';
const STAR_UP_COST = 200; // пыль за звезду в этой обвязке (в server.js — economy.starUpCost)

function freshUser(cards = 3) {
  return {
    id: USER_ID,
    heroDust: 1000,
    backpackItems: cards ? { [itemKey('card', 't1')]: cards } : {},
    heroes: [{ uid: 'h1', templateId: 't1', stars: 1, maxStars: 5 }],
  };
}

function makeStarUpHarness({ cards = 3 } = {}) {
  const users = { [USER_ID]: freshUser(cards) };
  let saves = 0;
  let opCalls = 0;
  const storage = { async loadUser() { return freshUser(cards); } };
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
    const needCards = starUpCards(hero);
    if (backpackCount(user, 'card', hero.templateId) < needCards) {
      return { status: 400, body: { error: 'Нужно больше карт', code: 'NEED_CARDS' } };
    }
    const charge = ac.chargeResources(user, { heroDust: STAR_UP_COST });
    if (!charge.ok) return { status: 400, body: { error: 'Недостаточно пыли героев' } };
    backpackRemoveItem(user, 'card', hero.templateId, needCards);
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
  assert.equal(backpackCount(h.users[USER_ID], 'card', 't1'), 2, 'карта списана один раз');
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
  // 1★→2★ — 1 карта, 2★→3★ — 2 карты: из трёх не осталось ни одной.
  assert.equal(backpackCount(h.users[USER_ID], 'card', 't1'), 0);
  assert.equal(h.opCalls(), 2);
});

test('star-up без карт героя — отказ, пыль не списана', async () => {
  const h = makeStarUpHarness({ cards: 0 });
  const res = await h.withIdempotentResult(USER_ID, 'req-star-1', h.op);
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 'NEED_CARDS');
  assert.equal(h.users[USER_ID].heroes[0].stars, 1);
  assert.equal(h.users[USER_ID].heroDust, 1000);
});
