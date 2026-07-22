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
