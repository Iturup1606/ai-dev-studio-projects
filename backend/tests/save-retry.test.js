const test = require('node:test');
const assert = require('node:assert/strict');
const { createConflictRetry } = require('../save-retry');
const { StorageConflictError } = require('../storage');

function makeDeps() {
  const users = { u1: { id: 'u1', gold: 1000 } };
  const storage = {
    loadCalls: 0,
    // «KV» хранит состояние ДО операции — имитация записи другого инстанса.
    async loadUser() {
      storage.loadCalls += 1;
      return { id: 'u1', gold: 1000 };
    },
  };
  const migratePlayerProfile = () => {};
  const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile });
  return { users, storage, withConflictRetry };
}

test('успех с первой попытки: op вызван 1 раз, reload не вызывался', async () => {
  const { users, storage, withConflictRetry } = makeDeps();
  let calls = 0;
  const result = await withConflictRetry('u1', async (user) => {
    calls += 1;
    user.gold -= 100;
    return { status: 200, body: { ok: true } };
  });
  assert.equal(calls, 1);
  assert.equal(storage.loadCalls, 0);
  assert.equal(users.u1.gold, 900);
  assert.deepEqual(result, { status: 200, body: { ok: true } });
});

test('конфликт на 1-й попытке: op вызван 2 раза, мутация применена на свежем состоянии', async () => {
  const { users, storage, withConflictRetry } = makeDeps();
  let calls = 0;
  let saves = 0;
  const result = await withConflictRetry('u1', async (user) => {
    calls += 1;
    user.gold -= 100;
    saves += 1;
    if (saves === 1) throw new StorageConflictError('u1', 1, 2);
    return { status: 200, body: { user } };
  });
  assert.equal(calls, 2);
  assert.equal(storage.loadCalls, 1);
  // Списание применено ровно один раз к свежему состоянию (1000 - 100).
  assert.equal(users.u1.gold, 900);
  assert.equal(result.status, 200);
});

test('конфликт на всех попытках: STORAGE_CONFLICT после retries+1 вызовов', async () => {
  const { users, storage, withConflictRetry } = makeDeps();
  let calls = 0;
  await assert.rejects(
    withConflictRetry('u1', async (user) => {
      calls += 1;
      user.gold -= 100;
      throw new StorageConflictError('u1', 1, 2);
    }, { retries: 2 }),
    (e) => e.code === 'STORAGE_CONFLICT',
  );
  assert.equal(calls, 3);
  assert.equal(storage.loadCalls, 3);
  // Фантомных списаний не осталось: память каждый раз перечитывалась из «KV».
  assert.equal(users.u1.gold, 1000);
});

test('не-конфликтная ошибка сохранения: проброс сразу, без retry', async () => {
  const { storage, withConflictRetry } = makeDeps();
  let calls = 0;
  await assert.rejects(
    withConflictRetry('u1', async () => {
      calls += 1;
      throw new Error('KV down');
    }),
    /KV down/,
  );
  assert.equal(calls, 1);
  assert.equal(storage.loadCalls, 0);
});
