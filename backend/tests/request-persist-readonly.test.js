// Чтение не должно падать из-за необязательного сохранения.
//
// Прод-инцидент: GET /api/battle/pvp-preview/:userId сохраняет профиль (ролловер
// сезона, prune сессий, кеш сессии), и при конфликте CAS persistMiddleware
// подменял ответ на 503 «Save conflict». Игрок просто смотрел список соперников
// каждые 10–20 сек и каждый раз получал ошибку. Мутации при этом обязаны
// по-прежнему падать 503 — иначе клиент решит, что трата/бой сохранились.
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('fs');
const path = require('path');

const { persistMiddleware, enqueueSave, enqueueSaveFinalizer } = require('../request-persist');

async function listen(app) {
  return new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
}

function conflictError() {
  const e = new Error('Storage conflict for u1: expected v5, got v6');
  e.code = 'STORAGE_CONFLICT';
  return e;
}

/**
 * Приложение с одним роутом на метод. saveMode:
 *   'conflict' — сейв падает с STORAGE_CONFLICT
 *   'broken'   — сейв падает обычной ошибкой (PERSISTENCE_FAILED)
 *   'ok'       — сейв проходит (и обязан быть дождан до ответа)
 */
function makeApp(saveMode, { onFinalize } = {}) {
  const app = express();
  app.use(express.json());
  app.use(persistMiddleware);
  const state = { saveSettled: false, finalized: false };

  const handler = (req, res) => {
    if (saveMode === 'ok') {
      enqueueSave(new Promise((resolve) => setTimeout(() => { state.saveSettled = true; resolve(); }, 20)));
    } else if (saveMode === 'conflict') {
      enqueueSave(new Promise((_r, reject) => setTimeout(() => reject(conflictError()), 10)));
    } else {
      enqueueSave(new Promise((_r, reject) => setTimeout(() => reject(new Error('kv down')), 10)));
    }
    enqueueSaveFinalizer(() => { state.finalized = true; if (onFinalize) onFinalize(); });
    // Тело ответа = уже посчитанные данные чтения (как превью арены).
    res.json({ payload: 'preview-data', saveSettled: state.saveSettled });
  };

  app.get('/api/probe', handler);
  app.post('/api/probe', handler);
  app.put('/api/probe', handler);
  return { app, state };
}

async function call(server, method, path = '/api/probe') {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify({}),
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text }; }
  return { status: res.status, body };
}

// Перехват логов: тег [persist][read-only-save-failed] — наблюдаемость не теряем.
let warnLines = [];
let errorLines = [];
const realWarn = console.warn;
const realError = console.error;

beforeEach(() => {
  warnLines = [];
  errorLines = [];
  console.warn = (...args) => { warnLines.push(args.join(' ')); };
  console.error = (...args) => { errorLines.push(args.join(' ')); };
});

afterEach(() => {
  console.warn = realWarn;
  console.error = realError;
});

describe('persistMiddleware — конфликт сейва на чтении не валит ответ', () => {
  it('GET + STORAGE_CONFLICT → 200 с данными и лог [persist][read-only-save-failed]', async (t) => {
    const { app, state } = makeApp('conflict');
    const server = await listen(app);
    t.after(() => server.close());

    const r = await call(server, 'GET');
    assert.equal(r.status, 200, 'чтение обязано отдать данные');
    assert.equal(r.body.payload, 'preview-data', 'полезная нагрузка не подменена ошибкой');
    assert.equal(r.body.code, undefined, 'кода ошибки в теле нет');

    const tagged = warnLines.filter((l) => l.includes('[persist][read-only-save-failed]'));
    assert.equal(tagged.length, 1, `ожидали один тегированный лог, получили: ${JSON.stringify(warnLines)}`);
    assert.match(tagged[0], /STORAGE_CONFLICT/);
    assert.match(tagged[0], /"method":"GET"/);
    assert.match(tagged[0], /"path":"\/api\/probe"/);
    assert.equal(state.finalized, true, 'финализаторы (снятие блокировки) всё равно выполняются');
  });

  it('GET + обычная ошибка сохранения → тоже 200 с данными и лог', async (t) => {
    const { app } = makeApp('broken');
    const server = await listen(app);
    t.after(() => server.close());

    const r = await call(server, 'GET');
    assert.equal(r.status, 200);
    assert.equal(r.body.payload, 'preview-data');
    const tagged = warnLines.filter((l) => l.includes('[persist][read-only-save-failed]'));
    assert.equal(tagged.length, 1);
    assert.match(tagged[0], /kv down/);
  });

  it('GET с успешным сейвом: ответ уходит ПОСЛЕ записи — данные не теряются', async (t) => {
    const { app, state } = makeApp('ok');
    const server = await listen(app);
    t.after(() => server.close());

    const r = await call(server, 'GET');
    assert.equal(r.status, 200);
    assert.equal(state.saveSettled, true, 'сохранение дождано до отправки ответа');
    assert.equal(warnLines.filter((l) => l.includes('read-only-save-failed')).length, 0, 'успешный сейв ничего не логирует');
  });
});

describe('persistMiddleware — мутации по-прежнему падают 503', () => {
  it('POST + STORAGE_CONFLICT → 503 STORAGE_CONFLICT', async (t) => {
    const { app } = makeApp('conflict');
    const server = await listen(app);
    t.after(() => server.close());

    const r = await call(server, 'POST');
    assert.equal(r.status, 503, 'мутация обязана честно сообщить, что не сохранилась');
    assert.equal(r.body.code, 'STORAGE_CONFLICT');
    assert.equal(r.body.payload, undefined, 'тело подменено на ошибку');
    assert.equal(warnLines.filter((l) => l.includes('read-only-save-failed')).length, 0,
      'read-only-ветка на мутации не срабатывает');
  });

  it('PUT + обычная ошибка сохранения → 503 PERSISTENCE_FAILED', async (t) => {
    const { app } = makeApp('broken');
    const server = await listen(app);
    t.after(() => server.close());

    const r = await call(server, 'PUT');
    assert.equal(r.status, 503);
    assert.equal(r.body.code, 'PERSISTENCE_FAILED');
    assert.ok(errorLines.some((l) => l.includes('Save failed before response')), 'ошибка мутации логируется как раньше');
  });

  it('POST с успешным сейвом → 200 и тело роута', async (t) => {
    const { app, state } = makeApp('ok');
    const server = await listen(app);
    t.after(() => server.close());

    const r = await call(server, 'POST');
    assert.equal(r.status, 200);
    assert.equal(r.body.payload, 'preview-data');
    assert.equal(state.saveSettled, true);
  });
});

// Контракт: правка выше не должна «лечиться» удалением самих сохранений —
// иначе ролловер/отметки/кеш перестанут писаться вообще. Эти три GET-роута
// обязаны продолжать сохранять (некритично, но сохранять).
describe('контракт: GET-писатели сохраняют по-прежнему', () => {
  const SRC = path.join(__dirname, '..');
  const cases = [
    ['routes/battle.js', "app.get('/api/battle/pvp-preview/:userId'", 'PvP-превью: сессия арены + ролловер'],
    ['routes/social.js', "app.get('/api/dm/thread/:userId/:otherId'", 'чат: отметка «прочитано»'],
    ['solana-routes.js', "app.get('/api/wallet/balance'", 'кошелёк: кеш баланса токена'],
  ];

  for (const [file, marker, what] of cases) {
    it(`${file} — ${what}`, () => {
      const src = fs.readFileSync(path.join(SRC, file), 'utf8');
      const start = src.indexOf(marker);
      assert.ok(start >= 0, `${marker} не найден в ${file}`);
      // Тело роута — до следующего объявления app.<method>(.
      const rest = src.slice(start + marker.length);
      const next = rest.search(/\n\s*app\.(get|post|put|patch|delete|head|use)\(/);
      const body = next >= 0 ? rest.slice(0, next) : rest;
      assert.match(body, /saveDataToDisk\s*\(/, `${file}: сохранение из ${what} пропало`);
    });
  }
});
