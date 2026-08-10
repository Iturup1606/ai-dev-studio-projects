// Фикс BOT_PRECHECKOUT_TIMEOUT (Telegram Stars, живой тест): ensureDataLoaded()
// грузит ВСЕХ игроков (loadAllUsersForStartup) на холодном инстансе — на
// pre_checkout_query это может само по себе сжечь 10с окно, которое Telegram
// даёт на ответ. Роуту это не нужно: getOrder читает один KV-ключ заказа,
// findUser/storage.loadUser в handleSuccessfulPayment — точечный запрос по
// userId. /api/telegram/webhook обходит bulk-прогрев по точному пути.
//
// server.js — один файл без app-factory для инъекции зависимостей (сам
// поднимает storage/KV из окружения), поэтому, как и в
// resource-spend-persistence.test.js, контракт middleware-цепочки проверяем
// по исходнику, а не живым HTTP-запросом.
const test = require('node:test');
const assert = require('node:assert/strict');

const src = require('node:fs').readFileSync(require.resolve('../server.js'), 'utf8');

// Тело app.use((req, res, next) => { ... }) между регистрацией
// persistMiddleware и maintenanceMiddleware — тот самый ensureDataLoaded-байпас.
const BLOCK_RE = /app\.use\(\(req, res, next\) => \{([\s\S]*?)\n\}\);\s*\n\s*\/\/ Режим обслуживания/;

test('ensureDataLoaded-middleware: /api/telegram/webhook обходит bulk-прогрев по точному пути', () => {
  const m = src.match(BLOCK_RE);
  assert.ok(m, 'не нашли ensureDataLoaded-middleware между persistMiddleware и maintenanceMiddleware — переписали структуру?');
  const body = m[1];

  assert.match(body, /req\.path === '\/api\/telegram\/webhook'/,
    'ожидали точное сравнение (===), не startsWith/префикс');
  assert.doesNotMatch(body, /req\.path\.startsWith\(['"]\/api\/telegram/,
    'байпас не должен быть префиксным — другие будущие /api/telegram/* роуты не должны наследовать послабление');

  const bypassIdx = body.indexOf("req.path === '/api/telegram/webhook'");
  const loadIdx = body.indexOf('ensureDataLoaded()');
  assert.ok(bypassIdx >= 0 && loadIdx >= 0 && bypassIdx < loadIdx,
    'байпас должен идти РАНЬШЕ вызова ensureDataLoaded(), иначе он не спасает от bulk-загрузки');
});

test('ensureDataLoaded-middleware: остальные роуты по-прежнему грузят данные (нет широкого исключения)', () => {
  const m = src.match(BLOCK_RE);
  assert.ok(m);
  const body = m[1];

  // Единственная строка с ранним return next() — та, что матчит ровно вебхук;
  // любой другой путь проваливается на безусловный ensureDataLoaded().then(...).
  const earlyReturns = body.match(/return next\(\);/g) || [];
  assert.equal(earlyReturns.length, 1, 'ожидали ровно один байпас (вебхук), не общий для всех /api/telegram/*');
  assert.match(body, /ensureDataLoaded\(\)\.then\(\(\) => next\(\)\)\.catch\(next\);/,
    'безусловный путь (для всех кроме вебхука) обязан по-прежнему ждать ensureDataLoaded()');
});

test('maintenanceMiddleware регистрируется СРАЗУ после ensureDataLoaded-байпаса — оба стоят на пути обычных роутов', () => {
  // Порядок важен: maintenance проверяется до анти-чита/авторизации (см.
  // комментарий над app.use(maintenanceMiddleware) в server.js), поэтому его
  // регистрация должна остаться сразу за ensureDataLoaded-мидлваром.
  const idx = src.indexOf('app.use(maintenanceMiddleware);');
  const loadIdx = src.indexOf('ensureDataLoaded().then(() => next()).catch(next);');
  assert.ok(idx >= 0 && loadIdx >= 0 && loadIdx < idx,
    'maintenanceMiddleware должен регистрироваться после ensureDataLoaded-байпаса');
});
