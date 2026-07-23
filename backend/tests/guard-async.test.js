// 1.5.2: Express 4 не ловит throw/reject из async-хендлеров — необработанная
// ошибка (KV/хранилище) вешала запрос вместо 503. Все inline async-хендлеры
// server.js обёрнуты в guardAsync (тот же приём, что в routes/battle.js).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const src = fs.readFileSync(require.resolve('../server.js'), 'utf8');

describe('контракт server.js: guardAsync', () => {
  it('все inline async-хендлеры app.get/app.post обёрнуты в guardAsync', () => {
    const unwrapped = src.match(/app\.(get|post)\('[^']*', async \(/g) || [];
    assert.deepEqual(unwrapped, [], `без обёртки: ${unwrapped.join(', ')}`);
    const wrapped = src.match(/app\.(get|post)\('[^']*', guardAsync\(async \(/g) || [];
    assert.ok(wrapped.length >= 30, `ожидается ≥30 обёрток, найдено ${wrapped.length}`);
  });

  it('guardAsync определён и отвечает 503 STORAGE_UNAVAILABLE', () => {
    assert.ok(/function guardAsync\(handler\)/.test(src), 'guardAsync не определён');
    assert.ok(/code: 'STORAGE_UNAVAILABLE'/.test(src), 'нет ответа 503 STORAGE_UNAVAILABLE');
  });
});

// Поведение обёртки — харнесс повторяет guardAsync из server.js дословно.
function guardAsync(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (e) {
      if (!res.headersSent) {
        res.status(503).json({ error: 'Хранилище временно недоступно. Повторите попытку.', code: 'STORAGE_UNAVAILABLE' });
      }
    }
  };
}

function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    headersSent: false,
    status(code) { res.statusCode = code; return res; },
    json(b) { res.body = b; return res; },
  };
  return res;
}

describe('guardAsync — поведение', () => {
  it('throw в async-хендлере превращается в 503, а не в зависший запрос', async () => {
    const res = makeRes();
    await guardAsync(async () => { throw new Error('KV down'); })({}, res, () => {});
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.code, 'STORAGE_UNAVAILABLE');
  });

  it('reject (async-ошибка без try внутри) тоже ловится', async () => {
    const res = makeRes();
    await guardAsync(async () => { await Promise.reject(new Error('conflict')); })({}, res, () => {});
    assert.equal(res.statusCode, 503);
  });

  it('успешный хендлер проходит без вмешательства', async () => {
    const res = makeRes();
    await guardAsync(async (_req, r) => { r.status(200).json({ ok: true }); })({}, res, () => {});
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { ok: true });
  });

  it('если ответ уже отправлен — повторной записи в сокет нет', async () => {
    const res = makeRes();
    res.headersSent = true;
    await guardAsync(async () => { throw new Error('late'); })({}, res, () => {});
    assert.equal(res.statusCode, 200, 'статус не перезаписан');
    assert.equal(res.body, null, 'тело не перезаписано');
  });
});
