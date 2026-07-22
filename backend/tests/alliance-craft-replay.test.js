// Поведенческие replay-тесты шага D: alliance/donate-glory (реальная
// alliance.donateGlory) и craft/create (op повторяет форму роута).
// До перевода на withIdempotentResult повтор с тем же requestId давал
// двойное пожертвование / двойной расход материалов.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createConflictRetry } = require('../save-retry');
const { createRequestReplay } = require('../request-replay');
const alliance = require('../alliance');

const USER_ID = 'u1';

function makeHarness({ freshUser, op, publicState }) {
  const users = { [USER_ID]: freshUser() };
  let saves = 0;
  let opCalls = 0;
  const storage = { async loadUser() { return freshUser(); } };
  const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile: () => {} });
  const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });

  async function saveDataToDisk() {
    saves += 1;
    return { ok: true };
  }
  const wrappedOp = async (user, markResult) => {
    opCalls += 1;
    return op(user, markResult, saveDataToDisk, publicState);
  };
  return { users, withIdempotentResult, op: wrappedOp, saves: () => saves, opCalls: () => opCalls };
}

// ── alliance/donate-glory: реальная donateGlory из alliance.js ──

function makeDonateHarness() {
  const guild = alliance.ensureAllianceGuild({ id: 'g1', name: 'Test', icon: '🛡️', members: [USER_ID] });
  return makeHarness({
    freshUser: () => ({ id: USER_ID, allianceGlory: 100, resources: {} }),
    publicState: (u) => ({ id: u.id, allianceGlory: u.allianceGlory }),
    op: async (user, markResult, saveDataToDisk, publicState) => {
      if (!user) return { status: 404, body: { error: 'not found' } };
      const donated = alliance.donateGlory(user, guild, 40);
      if (!donated.ok) return { status: 400, body: { error: donated.error } };
      const result = { status: 200, body: { ...donated, user: publicState(user) } };
      markResult(result);
      await saveDataToDisk();
      return result;
    },
  });
}

test('donate-glory replay: пожертвование списано один раз', async () => {
  const h = makeDonateHarness();

  const first = await h.withIdempotentResult(USER_ID, 'req-donate-1', h.op);
  assert.equal(first.status, 200);
  assert.equal(first.body.donated, 40);
  assert.equal(h.users[USER_ID].allianceGlory, 60);
  assert.equal(h.users[USER_ID].allianceGloryDonated, 40);

  const replay = await h.withIdempotentResult(USER_ID, 'req-donate-1', h.op);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.donated, 40, 'тот же сохранённый результат');
  assert.equal(h.users[USER_ID].allianceGlory, 60, 'второго списания славы нет');
  assert.equal(h.users[USER_ID].allianceGloryDonated, 40, 'двойного пожертвования нет');
  assert.equal(h.opCalls(), 1, 'op не исполнялся повторно');
  assert.equal(h.saves(), 1);
});

test('donate-glory: новый requestId — новое пожертвование', async () => {
  const h = makeDonateHarness();
  await h.withIdempotentResult(USER_ID, 'req-donate-1', h.op);
  const second = await h.withIdempotentResult(USER_ID, 'req-donate-2', h.op);
  assert.equal(second.status, 200);
  assert.equal(h.users[USER_ID].allianceGlory, 20);
  assert.equal(h.users[USER_ID].allianceGloryDonated, 80);
  assert.equal(h.opCalls(), 2);
});

// ── craft/create: op повторяет форму роута из server.js ──

function makeCraftHarness() {
  return makeHarness({
    freshUser: () => ({ id: USER_ID, materials: { iron_ore: 10 }, craftedItems: [] }),
    publicState: (u) => ({ id: u.id, iron_ore: u.materials.iron_ore }),
    op: async (user, markResult, saveDataToDisk, publicState) => {
      if (!user) return { status: 404, body: { error: 'not found' } };
      // Форма executeMaterialCraft: расход материалов → выдача crafted item.
      if ((user.materials.iron_ore || 0) < 3) return { status: 400, body: { error: 'not enough materials' } };
      user.materials.iron_ore -= 3;
      user.craftedItems.push('craft_heal_scroll');
      const result = { status: 200, body: { itemId: 'craft_heal_scroll', user: publicState(user) } };
      markResult(result);
      await saveDataToDisk(user.id);
      return result;
    },
  });
}

test('craft/create replay: материалы не расходуются дважды, предмет один', async () => {
  const h = makeCraftHarness();

  const first = await h.withIdempotentResult(USER_ID, 'req-craft-1', h.op);
  assert.equal(first.status, 200);
  assert.equal(h.users[USER_ID].materials.iron_ore, 7);
  assert.equal(h.users[USER_ID].craftedItems.length, 1);

  const replay = await h.withIdempotentResult(USER_ID, 'req-craft-1', h.op);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.itemId, 'craft_heal_scroll');
  assert.equal(h.users[USER_ID].materials.iron_ore, 7, 'повторного расхода материалов нет');
  assert.equal(h.users[USER_ID].craftedItems.length, 1, 'второго предмета нет');
  assert.equal(h.opCalls(), 1);
  assert.equal(h.saves(), 1);
});

test('craft/create: новый requestId — новый предмет', async () => {
  const h = makeCraftHarness();
  await h.withIdempotentResult(USER_ID, 'req-craft-1', h.op);
  const second = await h.withIdempotentResult(USER_ID, 'req-craft-2', h.op);
  assert.equal(second.status, 200);
  assert.equal(h.users[USER_ID].materials.iron_ore, 4);
  assert.equal(h.users[USER_ID].craftedItems.length, 2);
  assert.equal(h.opCalls(), 2);
});
