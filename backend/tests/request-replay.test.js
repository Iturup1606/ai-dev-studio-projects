// Релиз 1.4.5: идемпотентность выдачи (grant-side).
// Повтор запроса с тем же requestId (потерянный HTTP-ответ после успешного
// сохранения) получает СОХРАНЁННЫЙ ответ из user.processedRequests — без
// повторной выдачи героев/товара/уровня. Кэш-запись пишется в то же
// сохранение, что и выдача; при STORAGE_CONFLICT она не кэшируется.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createConflictRetry } = require('../save-retry');
const { StorageConflictError } = require('../storage');
const {
  createRequestReplay,
  readProcessedResult,
  recordProcessedResult,
  REPLAY_MAX_ENTRIES,
  REPLAY_TTL_MS,
} = require('../request-replay');

// ── Юнит: record/read ──

test('recordProcessedResult: кэширует 2xx без поля user, read возвращает тело', () => {
  const user = { id: 'u1' };
  recordProcessedResult(user, 'req1', {
    status: 200,
    body: { user: { huge: 'profile' }, pull: 'hero_a', paidWith: 'card' },
  });
  const cached = readProcessedResult(user, 'req1');
  assert.ok(cached);
  assert.equal(cached.status, 200);
  assert.equal(cached.body.pull, 'hero_a');
  assert.equal(cached.body.paidWith, 'card');
  assert.equal(cached.body.user, undefined, 'поле user не должно храниться в кэше');
  // В профиле — компактная запись с меткой времени.
  assert.equal(typeof user.processedRequests.req1.at, 'number');
});

test('recordProcessedResult: ошибки (4xx) не кэшируются', () => {
  const user = { id: 'u1' };
  recordProcessedResult(user, 'req1', { status: 400, body: { error: 'not enough' } });
  assert.equal(readProcessedResult(user, 'req1'), null);
  assert.equal(user.processedRequests, undefined);
});

test('recordProcessedResult: слишком большой ответ не кэшируется', () => {
  const user = { id: 'u1' };
  recordProcessedResult(user, 'big', { status: 200, body: { dump: 'x'.repeat(64 * 1024) } });
  assert.equal(readProcessedResult(user, 'big'), null);
});

test('prune: записи старше TTL вычищаются', () => {
  const user = { id: 'u1' };
  recordProcessedResult(user, 'old', { status: 200, body: { ok: 1 } });
  user.processedRequests.old.at = Date.now() - REPLAY_TTL_MS - 1000;
  recordProcessedResult(user, 'fresh', { status: 200, body: { ok: 2 } });
  assert.equal(readProcessedResult(user, 'old'), null);
  assert.ok(readProcessedResult(user, 'fresh'));
});

test(`prune: хранится не больше ${REPLAY_MAX_ENTRIES} последних`, () => {
  const user = { id: 'u1' };
  for (let i = 0; i < REPLAY_MAX_ENTRIES + 10; i += 1) {
    recordProcessedResult(user, `r${i}`, { status: 200, body: { i } });
    // разносим по времени, чтобы старейшие были первыми
    user.processedRequests[`r${i}`].at = Date.now() - (REPLAY_MAX_ENTRIES + 10 - i);
  }
  const keys = Object.keys(user.processedRequests);
  assert.equal(keys.length, REPLAY_MAX_ENTRIES);
  assert.equal(user.processedRequests.r0, undefined, 'самая старая запись вытеснена');
  assert.ok(user.processedRequests[`r${REPLAY_MAX_ENTRIES + 9}`]);
});

// ── Интеграция: createRequestReplay + createConflictRetry ──

const USER_ID = 'u1';

function freshUser() {
  return { id: USER_ID, gold: 1000, heroes: [] };
}

function makeSummonHarness({ conflictTimes = 0 } = {}) {
  const users = { [USER_ID]: freshUser() };
  let saves = 0;
  let opCalls = 0;

  const storage = {
    // «KV» хранит состояние ДО операции — имитация записи другого инстанса.
    async loadUser() { return freshUser(); },
  };
  const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile: () => {} });
  const publicState = (u) => ({ id: u.id, gold: u.gold, heroesCount: u.heroes.length });
  const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });

  async function saveDataToDisk() {
    saves += 1;
    if (saves <= conflictTimes) throw new StorageConflictError(USER_ID, 1, 2);
    return { ok: true };
  }

  // Форма op — как в /api/summon: списание → выдача → markResult → save.
  const op = async (user, markResult) => {
    opCalls += 1;
    if (!user) return { status: 404, body: { error: 'not found' } };
    if (user.gold < 100) return { status: 400, body: { error: 'not enough' } };
    user.gold -= 100;
    const pull = `hero_${user.heroes.length + 1}`;
    user.heroes.push(pull);
    const result = { status: 200, body: { user: publicState(user), pull } };
    markResult(result);
    await saveDataToDisk();
    return result;
  };

  return {
    users,
    withIdempotentResult,
    op,
    saves: () => saves,
    opCalls: () => opCalls,
  };
}

test('повтор requestId: сохранённый ответ, выдача и списание — ровно один раз', async () => {
  const h = makeSummonHarness();

  const first = await h.withIdempotentResult(USER_ID, 'req-abc', h.op);
  assert.equal(first.status, 200);
  assert.equal(first.body.pull, 'hero_1');
  assert.equal(h.users[USER_ID].gold, 900);

  // Ответ «потерялся», клиент повторяет с тем же requestId.
  const second = await h.withIdempotentResult(USER_ID, 'req-abc', h.op);
  assert.equal(second.status, 200);
  assert.equal(second.body.pull, 'hero_1', 'тот же сохранённый результат, без нового ролла');
  assert.equal(h.opCalls(), 1, 'op не исполнялся повторно');
  assert.equal(h.users[USER_ID].gold, 900, 'двойного списания нет');
  assert.equal(h.users[USER_ID].heroes.length, 1, 'двойной выдачи нет');
  assert.equal(h.saves(), 1, 'повтор не сохранялся заново');
  // user в ответе — актуальный publicState, а не сохранённый снимок.
  assert.deepEqual(second.body.user, { id: USER_ID, gold: 900, heroesCount: 1 });
});

test('другой requestId — новая выдача (кэш не мешает обычным запросам)', async () => {
  const h = makeSummonHarness();
  await h.withIdempotentResult(USER_ID, 'req-1', h.op);
  const second = await h.withIdempotentResult(USER_ID, 'req-2', h.op);
  assert.equal(second.body.pull, 'hero_2');
  assert.equal(h.opCalls(), 2);
  assert.equal(h.users[USER_ID].gold, 800);
});

// 1.5.2: replay-кэш живёт как claims-дедуп списаний (90 дней, было 24ч).
// Старый requestId через 25+ часов обязан получить СОХРАНЁННЫЙ ответ, а не
// повторное исполнение op (иначе charge — no-op по живому claim, выдача —
// бесплатная).
test('replay через 25 часов: сохранённый ответ, повторной выдачи нет', async () => {
  const h = makeSummonHarness();
  const first = await h.withIdempotentResult(USER_ID, 'req-old', h.op);
  assert.equal(first.status, 200);
  assert.equal(h.users[USER_ID].gold, 900);

  // Прошло 25 часов — при TTL 24ч кэш-запись уже была бы вычищена.
  h.users[USER_ID].processedRequests['req-old'].at = Date.now() - 25 * 60 * 60 * 1000;

  const second = await h.withIdempotentResult(USER_ID, 'req-old', h.op);
  assert.equal(second.status, 200);
  assert.equal(second.body.pull, 'hero_1', 'тот же сохранённый результат спустя 25ч');
  assert.equal(h.opCalls(), 1, 'op не исполнялся повторно — бесплатной выдачи нет');
  assert.equal(h.users[USER_ID].gold, 900, 'двойного списания нет');
  assert.equal(h.users[USER_ID].heroes.length, 1, 'двойной выдачи нет');
});

// Контракт выравнивания: replay-кэш должен жить НЕ КОРОЧЕ claims-дедупа
// списаний — иначе открывается окно «charge no-op + повторная выдача».
test('контракт: REPLAY_TTL_MS не короче CLAIM_TTL_MS (90 дней)', () => {
  const { CLAIM_TTL_MS } = require('../anti-cheat/idempotency');
  assert.ok(
    REPLAY_TTL_MS >= CLAIM_TTL_MS,
    `REPLAY_TTL_MS (${REPLAY_TTL_MS}) < CLAIM_TTL_MS (${CLAIM_TTL_MS}) — окно бесплатной выдачи`,
  );
});

test('STORAGE_CONFLICT: кэш не фиксирует несохранённую выдачу, retry чистый', async () => {
  const h = makeSummonHarness({ conflictTimes: 1 });
  const result = await h.withIdempotentResult(USER_ID, 'req-x', h.op);

  assert.equal(result.status, 200);
  // Память перечитана из «KV» и op исполнен заново на свежем состоянии:
  // списание и выдача применены ровно один раз.
  assert.equal(h.users[USER_ID].gold, 900);
  assert.deepEqual(h.users[USER_ID].heroes, ['hero_1']);
  // Кэш-запись первой (несохранённой) попытки ушла вместе с протухшим объектом —
  // в финальном состоянии ровно одна запись, и повтор requestId её находит.
  const replay = await h.withIdempotentResult(USER_ID, 'req-x', h.op);
  assert.equal(replay.body.pull, 'hero_1');
  assert.equal(h.users[USER_ID].gold, 900);
  assert.equal(h.users[USER_ID].heroes.length, 1);
});

test('без requestId кэш не работает, op исполняется всегда', async () => {
  const h = makeSummonHarness();
  await h.withIdempotentResult(USER_ID, null, h.op);
  await h.withIdempotentResult(USER_ID, undefined, h.op);
  assert.equal(h.opCalls(), 2);
  assert.equal(h.users[USER_ID].gold, 800);
});

// ── Контракт: эндпоинты с выдачей используют withIdempotentResult ──
// server.js + вынесенные роут-модули (territory/craft) — по образцу allianceSrc ниже.
const src = ['../server.js', '../routes/territory.js', '../routes/craft.js']
  .map((p) => require('node:fs').readFileSync(require.resolve(p), 'utf8'))
  .join('\n');

const IDEMPOTENT_ROUTES = [
  '/api/summon',
  '/api/summon/gold',
  // /api/shop/buy-pack удалён в 1.4.7 вместе с золотым магазином.
  '/api/hero/levelup',
  '/api/hero/skill/upgrade',
  '/api/amulets/upgrade',
  '/api/equipment/craft',
  // Системная идемпотентность (шаг B): перманентная сила и премиум-валюта.
  '/api/hero/star-up',
  // /api/hero/stats/upgrade удалён в 1.4.7 как мёртвый код (фронт его не вызывал).
  // 1.9.14: /api/hero/expertise/allocate удалён — экспертиза слита с общим
  // списком характеристик, прокачка идёт через /api/hero/stats/upgrade.
  '/api/backpack/expand',
  '/api/territory/expand',
  // Шаг C: таланты аккаунта за рубины (списание не в леджере — exactly-once
  // даёт replay-кэш обёртки).
  // 2.0.21: Древо мастерства закрыто — роут отвечает 410 и ничего не выдаёт,
  // поэтому ни идемпотентность выдачи, ни сохранение профиля ему больше не
  // нужны. Сам роут оставлен отвечающим, чтобы старые экраны получали внятный
  // ответ, а не «страница не найдена».
  // '/api/expertise/upgrade',
  // Шаг D: craft-цепочка и связанные траты (двойной расход материалов/карт
  // при replay больше невозможен).
  '/api/craft/reforge',
  '/api/craft/reforge-epic',
  '/api/craft/sell-material',
  // '/api/craft/create' — крафт по рецептам убран (2.0.15, решение владельца):
  // роут отвечает 410 и ничего не мутирует, идемпотентность ему не нужна.
  '/api/craft/material',
  '/api/crafted/use',
  '/api/equipment/sell',
  '/api/hero/fuse',
  '/api/backpack/destroy',
];

// Шаг D: alliance-роуты живут в routes/alliance.js — контракт по его исходнику.
const ALLIANCE_IDEMPOTENT_ROUTES = [
  '/api/alliance/treasury/donate',
  '/api/alliance/forts/attack',
];
const allianceSrc = require('node:fs').readFileSync(require.resolve('../routes/alliance.js'), 'utf8');

test('контракт: alliance-роуты с тратами обёрнуты в withIdempotentResult', () => {
  for (const route of ALLIANCE_IDEMPOTENT_ROUTES) {
    const re = new RegExp(
      `app\\.post\\('${route.replace(/\//g, '\\/')}', (?:guardAsync\\()?async \\(req, res\\) => \\{\\s*try \\{\\s*const \\{ status, body \\} = await withIdempotentResult\\(`,
    );
    assert.ok(re.test(allianceSrc), `${route} должен быть обёрнут в withIdempotentResult`);
  }
});

// 1.8.0: войны v2 — routes/alliance-war.js (declare/attack/assist с тратами).
const ALLIANCE_WAR_IDEMPOTENT_ROUTES = [
  '/api/alliance/war/declare',
  '/api/alliance/war/attack',
  '/api/alliance/war/assist',
];
const allianceWarSrc = require('node:fs').readFileSync(require.resolve('../routes/alliance-war.js'), 'utf8');

test('контракт: war-роуты v2 с тратами обёрнуты в withIdempotentResult', () => {
  for (const route of ALLIANCE_WAR_IDEMPOTENT_ROUTES) {
    const re = new RegExp(
      `app\\.post\\('${route.replace(/\//g, '\\/')}', (?:guardAsync\\()?async \\(req, res\\) => \\{\\s*try \\{\\s*const \\{ status, body \\} = await withIdempotentResult\\(`,
    );
    assert.ok(re.test(allianceWarSrc), `${route} должен быть обёрнут в withIdempotentResult`);
  }
});

// Фикс requestId-replay: same-route replay в роутах зданий давал бесплатную
// вторую постройку/замок/ускорение — теперь они под replay-кэшем.
const BUILDINGS_IDEMPOTENT_ROUTES = [
  '/api/building/upgrade',
  '/api/building/speedup',
  '/api/castle/upgrade',
  '/api/castle/donate',
  '/api/research/speedup',
];
const buildingsSrc = require('node:fs').readFileSync(require.resolve('../routes/buildings.js'), 'utf8');

test('контракт: роуты зданий с оплатой обёрнуты в withIdempotentResult', () => {
  for (const route of BUILDINGS_IDEMPOTENT_ROUTES) {
    const re = new RegExp(
      `app\\.post\\('${route.replace(/\//g, '\\/')}', (?:guardAsync\\()?async \\(req, res\\) => \\{\\s*try \\{\\s*const \\{ status, body \\} = await withIdempotentResult\\(`,
    );
    assert.ok(re.test(buildingsSrc), `${route} должен быть обёрнут в withIdempotentResult`);
  }
});

test('контракт: эндпоинты с выдачей обёрнуты в withIdempotentResult', () => {
  for (const route of IDEMPOTENT_ROUTES) {
    const re = new RegExp(
      `app\\.post\\('${route.replace(/\//g, '\\/')}', (?:guardAsync\\()?async \\(req, res\\) => \\{\\s*try \\{\\s*const \\{ status, body \\} = await withIdempotentResult\\(`,
    );
    assert.ok(re.test(src), `${route} должен быть обёрнут в withIdempotentResult`);
  }
});

test('контракт: успешные результаты помечаются markResult до сохранения', () => {
  // server.js использует markResult(result), alliance.js — markResult(response)
  // (op-функции с вынесенными телами). Считаем по обоим файлам + buildings.js.
  const totalRoutes = IDEMPOTENT_ROUTES.length + ALLIANCE_IDEMPOTENT_ROUTES.length + BUILDINGS_IDEMPOTENT_ROUTES.length;
  const marks = (src + allianceSrc + buildingsSrc).match(/markResult\((?:result|response)\);/g) || [];
  assert.ok(
    marks.length >= totalRoutes,
    `ожидается ≥${totalRoutes} вызовов markResult, найдено ${marks.length}`,
  );
});
