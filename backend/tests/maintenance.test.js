const test = require('node:test');
const assert = require('node:assert');

const {
  getMaintenance,
  setMaintenance,
  isAllowedDuringMaintenance,
  maintenanceMiddleware,
} = require('../maintenance');

function runMiddleware(path) {
  return new Promise((resolve) => {
    const req = { path };
    const res = {
      status(code) { this._code = code; return this; },
      json(body) { resolve({ blocked: true, code: this._code, body }); },
    };
    maintenanceMiddleware(req, res, () => resolve({ blocked: false }));
  });
}

test('maintenance: выключен по умолчанию, игровые маршруты проходят', async () => {
  await setMaintenance({ active: false });
  const state = await getMaintenance({ fresh: true });
  assert.equal(state.active, false);
  assert.equal((await runMiddleware('/api/battle/pvp')).blocked, false);
});

test('maintenance: включённый режим отдаёт 503 MAINTENANCE на игровых маршрутах', async () => {
  await setMaintenance({ active: true, message: 'Обновляемся', etaMinutes: 15 });
  const res = await runMiddleware('/api/battle/pvp');
  assert.equal(res.blocked, true);
  assert.equal(res.code, 503);
  assert.equal(res.body.code, 'MAINTENANCE');
  assert.equal(res.body.error, 'Обновляемся');
  assert.equal(res.body.maintenance.etaMinutes, 15);
  await setMaintenance({ active: false });
});

test('maintenance: админка и health не блокируются — иначе режим нечем выключить', async () => {
  await setMaintenance({ active: true });
  for (const path of ['/api/admin/maintenance', '/api/health', '/health', '/api/maintenance']) {
    assert.equal(isAllowedDuringMaintenance(path), true, path);
    assert.equal((await runMiddleware(path)).blocked, false, path);
  }
  assert.equal(isAllowedDuringMaintenance('/api/battle/pvp'), false);
  await setMaintenance({ active: false });
});

test('maintenance: since ставится один раз и переживает смену сообщения', async () => {
  const first = await setMaintenance({ active: true, message: 'A' });
  const second = await setMaintenance({ active: true, message: 'B' }, first);
  assert.equal(second.since, first.since);
  assert.equal(second.message, 'B');
  const off = await setMaintenance({ active: false });
  assert.equal(off.since, null);
});

test('maintenance: telegram webhook не блокируется — иначе бесконечные ретраи successful_payment', async () => {
  await setMaintenance({ active: true, message: 'Обновляемся' });
  assert.equal(isAllowedDuringMaintenance('/api/telegram/webhook'), true);
  const res = await runMiddleware('/api/telegram/webhook');
  assert.equal(res.blocked, false);
  await setMaintenance({ active: false });
});

test('maintenance: сообщение обрезается до 300 символов', async () => {
  const state = await setMaintenance({ active: true, message: 'x'.repeat(500) });
  assert.equal(state.message.length, 300);
  await setMaintenance({ active: false });
});
