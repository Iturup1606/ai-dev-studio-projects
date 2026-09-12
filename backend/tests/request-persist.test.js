const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  persistMiddleware,
  enqueueSave,
  enqueueSaveFinalizer,
} = require('../request-persist');

function runPersistResponse({ savePromise, body = { ok: true } }) {
  return new Promise((resolve, reject) => {
    const events = [];
    const req = { path: '/api/test', url: '/api/test' };
    const res = {
      headersSent: false,
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(payload) {
        events.push('response');
        resolve({ payload, statusCode: this.statusCode, events });
        return this;
      },
    };

    persistMiddleware(req, res, () => {
      enqueueSave(Promise.resolve(savePromise).then(() => events.push('saved')));
      enqueueSaveFinalizer(async () => { events.push('released'); });
      try {
        res.json(body);
      } catch (error) {
        reject(error);
      }
    });
  });
}

describe('request persistence lifecycle', () => {
  it('saves and releases the user lock before sending JSON', async () => {
    const result = await runPersistResponse({ savePromise: Promise.resolve() });
    assert.deepEqual(result.events, ['saved', 'released', 'response']);
    assert.deepEqual(result.payload, { ok: true });
    assert.equal(result.statusCode, 200);
  });

  it('releases the user lock and returns a conflict response when CAS fails', async () => {
    const conflict = new Error('conflict');
    conflict.code = 'STORAGE_CONFLICT';
    const result = await runPersistResponse({ savePromise: Promise.reject(conflict) });
    assert.deepEqual(result.events, ['released', 'response']);
    assert.equal(result.statusCode, 503);
    assert.equal(result.payload.code, 'STORAGE_CONFLICT');
  });

  it('does not report success when storage fails', async () => {
    const result = await runPersistResponse({ savePromise: Promise.reject(new Error('KV unavailable')) });
    assert.deepEqual(result.events, ['released', 'response']);
    assert.equal(result.statusCode, 503);
    assert.equal(result.payload.code, 'PERSISTENCE_FAILED');
  });
});

describe('request persistence: откат побочных эффектов при сбое сейва', () => {
  const { enqueueSaveFailureHandler } = require('../request-persist');

  function run({ method = 'POST', savePromise }) {
    return new Promise((resolve) => {
      const events = [];
      const seen = [];
      const req = { method, path: '/api/battle/pve', url: '/api/battle/pve' };
      const res = {
        headersSent: false,
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(payload) { events.push('response'); resolve({ payload, statusCode: this.statusCode, events, seen }); return this; },
      };
      persistMiddleware(req, res, () => {
        enqueueSave(Promise.resolve(savePromise));
        enqueueSaveFinalizer(async () => { events.push('released'); });
        enqueueSaveFailureHandler(async (err) => { seen.push(err.code || 'none'); events.push('rolled-back'); });
        res.json({ ok: true });
      });
    });
  }

  it('сейв упал — обработчик получает ошибку ДО снятия блокировки и ответа', async () => {
    const conflict = Object.assign(new Error('conflict'), { code: 'STORAGE_CONFLICT' });
    const r = await run({ savePromise: Promise.reject(conflict) });
    assert.deepEqual(r.events, ['rolled-back', 'released', 'response']);
    assert.deepEqual(r.seen, ['STORAGE_CONFLICT']);
    assert.equal(r.statusCode, 503);
  });

  it('сейв лёг — обработчик не зовётся', async () => {
    const r = await run({ savePromise: Promise.resolve() });
    assert.deepEqual(r.events, ['released', 'response']);
  });

  it('GET: побочный сейв упал — ничего не откатываем', async () => {
    const r = await run({ method: 'GET', savePromise: Promise.reject(new Error('x')) });
    assert.deepEqual(r.events, ['released', 'response']);
  });
});
