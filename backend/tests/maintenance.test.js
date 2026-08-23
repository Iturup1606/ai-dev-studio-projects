const test = require('node:test');
const assert = require('node:assert');

const {
  getMaintenance,
  setMaintenance,
  isAllowedDuringMaintenance,
  maintenanceMiddleware,
} = require('../maintenance');

function runMiddleware(path, extra = {}) {
  return new Promise((resolve) => {
    const req = { path, ...extra };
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

test('maintenance: допущенный аккаунт играет, остальные видят заглушку', async () => {
  await setMaintenance({ active: true, message: 'Тест', allowUserIds: 'guest_777, 42' });
  const state = await getMaintenance({ fresh: true });
  assert.deepEqual(state.allowUserIds, ['guest_777', '42']);

  const allowed = await runMiddleware('/api/user/guest_777/heroes');
  assert.equal(allowed.blocked, false);

  const byBody = await runMiddleware('/api/pvp/attack', { body: { userId: '42' } });
  assert.equal(byBody.blocked, false);

  const stranger = await runMiddleware('/api/user/guest_1/heroes');
  assert.equal(stranger.blocked, true);
  assert.equal(stranger.code, 503);
  // Список допущенных ID наружу не отдаём — иначе его подставят в запрос.
  assert.equal(stranger.body.maintenance.allowUserIds, undefined);

  await setMaintenance({ active: false });
});

test('maintenance: список допущенных переживает правку сообщения', async () => {
  const prev = await setMaintenance({ active: true, message: 'A', allowUserIds: ['guest_777'] });
  const next = await setMaintenance({ active: true, message: 'B' }, prev);
  assert.deepEqual(next.allowUserIds, ['guest_777']);
  // Явно переданный пустой список — очищает.
  const cleared = await setMaintenance({ active: true, message: 'B', allowUserIds: '' }, next);
  assert.deepEqual(cleared.allowUserIds, []);
  await setMaintenance({ active: false });
});

test('maintenance: выключение чистит список допущенных', async () => {
  const on = await setMaintenance({ active: true, allowUserIds: ['guest_777'] });
  assert.deepEqual(on.allowUserIds, ['guest_777']);
  const off = await setMaintenance({ active: false }, on);
  assert.deepEqual(off.allowUserIds, []);
});

test('maintenance: чужие отметки в блобе переживают переключение режима', async () => {
  // В этом же блобе живут contestLastMonth (какой цикл конкурса уже роздан) и
  // betaStartAt. Раньше setMaintenance писал объект «с нуля» и стирал их — а
  // затёртая отметка конкурса означает повторную раздачу призов на следующем
  // холодном старте. Игрок получал ещё одно письмо с кристаллами за тот же цикл.
  const storage = require('../storage');
  await storage.saveMaintenanceBlob({ active: false, contestLastMonth: 0, betaStartAt: 12345 });

  await setMaintenance({ active: true, message: 'Обновляемся' }, await getMaintenance({ fresh: true }));
  let raw = await storage.loadMaintenanceBlob();
  assert.equal(raw.contestLastMonth, 0, 'отметка конкурса стёрта включением обслуживания');
  assert.equal(raw.betaStartAt, 12345);

  await setMaintenance({ active: false }, await getMaintenance({ fresh: true }));
  raw = await storage.loadMaintenanceBlob();
  assert.equal(raw.contestLastMonth, 0, 'отметка конкурса стёрта выключением обслуживания');
  assert.equal(raw.betaStartAt, 12345);
});
