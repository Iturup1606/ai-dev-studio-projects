// Релиз 1.4.4: research/territory-эндпоинты получили персистентность.
// /api/research/upgrade, /api/research/claim и /api/territory/expand раньше
// мутировали профиль без saveDataToDisk — списание и очередь висели в памяти
// инстанса и терялись при cold start на Vercel. Теперь они обёрнуты в
// withConflictRetry с обязательным await saveDataToDisk() внутри op
// (по образцу resource-spend-persistence.test.js). Research-роуты живут в
// server.js, territory-роуты вынесены в routes/territory.js — контракт по
// объединённым исходникам.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createConflictRetry } = require('../save-retry');
const { StorageConflictError } = require('../storage');

const src = ['../server.js', '../routes/territory.js']
  .map((p) => require('node:fs').readFileSync(require.resolve(p), 'utf8'))
  .join('\n');

const RETRY_ROUTES = [
  '/api/research/upgrade',
  '/api/research/claim',
  '/api/territory/expand',
];

test('контракт: research/territory траты обёрнуты в withConflictRetry / withIdempotentResult', () => {
  for (const route of RETRY_ROUTES) {
    const re = new RegExp(
      `app\\.post\\('${route.replace(/\//g, '\\/')}', (?:guardAsync\\()?async \\(req, res\\) => \\{\\s*try \\{\\s*const \\{ status, body \\} = await (?:withConflictRetry|withIdempotentResult)\\(`,
    );
    assert.ok(re.test(src), `${route} должен быть обёрнут в withConflictRetry/withIdempotentResult`);
  }
});

test('контракт: внутри op research/territory есть await saveDataToDisk', () => {
  for (const route of RETRY_ROUTES) {
    const start = src.indexOf(`app.post('${route}'`);
    assert.ok(start >= 0, `${route} найден`);
    // Берём тело роута до следующего app.post/app.get.
    const rest = src.slice(start);
    const next = rest.slice(1).search(/app\.(post|get)\('/);
    const body = next > 0 ? rest.slice(0, next + 1) : rest;
    assert.ok(body.includes('await saveDataToDisk('), `${route} должен сохраняться через await saveDataToDisk()`);
  }
});

// ── Поведенческий харнес: op повторяет форму /api/research/upgrade ──

const USER_ID = 'u1';

function freshUser() {
  return {
    id: USER_ID,
    castleLevel: 10,
    resources: { gold: 1_000_000 },
    research: {},
    researchQueue: null,
  };
}

test('research/upgrade: STORAGE_CONFLICT → retry, списание и очередь ровно один раз', async () => {
  const users = { [USER_ID]: freshUser() };
  let saves = 0;
  const storage = {
    async loadUser() {
      // «KV» отдаёт состояние ДО апгрейда: конфликт = наша запись не прошла.
      return freshUser();
    },
  };
  async function saveDataToDisk() {
    saves += 1;
    if (saves <= 1) throw new StorageConflictError(USER_ID, 1, 2);
    return { ok: true };
  }
  const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile: () => {} });

  // Форма op — как в /api/research/upgrade: валидация → списание →
  // постановка в очередь → await saveDataToDisk(). Ответ через { status, body }.
  const cost = 50_000;
  const op = async (user) => {
    if (!user) return { status: 404, body: { error: 'not found' } };
    if (user.researchQueue) return { status: 400, body: { error: 'Исследование уже идёт' } };
    if ((user.resources.gold || 0) < cost) return { status: 400, body: { error: 'not enough' } };
    user.resources.gold -= cost;
    user.researchQueue = { nodeId: 'production', targetTier: 1, finishAt: Date.now() + 3600e3 };
    await saveDataToDisk();
    return { status: 200, body: { ok: true } };
  };

  const { status } = await withConflictRetry(USER_ID, op);
  assert.equal(status, 200);
  const user = users[USER_ID];
  // Память перечитана из «KV» и операция повторена на свежем состоянии:
  // золото списано один раз, очередь выставлена один раз.
  assert.equal(user.resources.gold, 950_000);
  assert.equal(user.researchQueue.nodeId, 'production');
  assert.equal(user.researchQueue.targetTier, 1);
  // 1 конфликт + 1 успешное сохранение.
  assert.equal(saves, 2);
});

test('territory/expand: постоянный конфликт — retry исчерпывается, слот не добавлен', async () => {
  const users = { [USER_ID]: freshUser() };
  const storage = { async loadUser() { return freshUser(); } };
  async function saveDataToDisk() {
    throw new StorageConflictError(USER_ID, 1, 2);
  }
  const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile: () => {} });

  const cost = 100_000;
  const op = async (user) => {
    if (!user) return { status: 404, body: { error: 'not found' } };
    const slots = user.territorySlots?.gold || 2;
    if ((user.resources.gold || 0) < cost) return { status: 400, body: { error: 'not enough' } };
    user.resources.gold -= cost;
    user.territorySlots = { ...(user.territorySlots || {}), gold: slots + 1 };
    await saveDataToDisk();
    return { status: 200, body: { ok: true } };
  };

  await assert.rejects(
    withConflictRetry(USER_ID, op),
    (e) => e.code === 'STORAGE_CONFLICT',
  );
  const user = users[USER_ID];
  // Итоговое состояние — перечитанное из «KV», без списания и без слота.
  assert.equal(user.resources.gold, 1_000_000);
  assert.equal(user.territorySlots, undefined);
});
