// 1.9.8: admin-роут правки email игрока (опечатка при регистрации / потеря
// доступа). Кейс Natalia: email записан с опечаткой в локальной части, логин
// по правильному адресу не находит аккаунт.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { registerAdminPlayerRoutes } = require('../admin-players');

function listen(app) {
  return new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
}

function post(base, path, body) {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
}

function makeApp({ users, kvIndex = {}, auditLog = [] }) {
  const saves = [];
  const index = new Map(Object.entries(kvIndex));
  const storage = {
    useKv: true,
    loadUser: async (id) => users[id] || null,
    getUserIdByEmail: async (e) => index.get(e) || null,
    setEmailIndex: async (e, id) => { index.set(e, id); },
    deleteEmailIndex: async (e) => { index.delete(e); },
    _index: index,
  };
  const app = express();
  app.use(express.json());
  registerAdminPlayerRoutes(app, {
    users,
    adminAuth: (_req, _res, next) => next(),
    adminAudit: { record: (req, entry) => auditLog.push(entry) },
    ac: {},
    saveDataToDisk: (...ids) => saves.push(ids),
    storage,
    getVipProgress: () => null,
    addHeroToUser: () => {},
    heroTemplates: [],
  });
  return { app, storage, saves };
}

describe('admin players/:userId/email', () => {
  it('правка email: профиль обновлён, индекс перелинкован, старый ключ удалён', async () => {
    const users = { guest_1: { id: 'guest_1', email: 'player-old@example.com', emailLower: 'player-old@example.com', emailVerified: true, resources: {} } };
    const auditLog = [];
    const { app, storage, saves } = makeApp({ users, kvIndex: { 'player-old@example.com': 'guest_1' }, auditLog });
    const server = await listen(app);
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const { status, body } = await post(base, '/api/admin/players/guest_1/email', {
        email: 'player-new@example.com', reason: 'опечатка при регистрации (кейс Natalia)',
      });
      assert.equal(status, 200);
      assert.equal(body.oldEmail, 'player-old@example.com');
      assert.equal(body.email, 'player-new@example.com');
      assert.equal(users.guest_1.emailLower, 'player-new@example.com');
      assert.equal(users.guest_1.emailVerified, false, 'новый адрес требует верификации');
      assert.equal(storage._index.get('player-new@example.com'), 'guest_1', 'индекс указывает на новый email');
      assert.equal(storage._index.has('player-old@example.com'), false, 'старый ключ индекса удалён');
      assert.deepEqual(saves[0], ['guest_1'], 'профиль сохранён');
      assert.equal(auditLog[0].action, 'player.email', 'действие залогировано в аудит');
    } finally {
      server.close();
    }
  });

  it('email занят другим аккаунтом → 409, ничего не меняется', async () => {
    const users = {
      guest_1: { id: 'guest_1', emailLower: 'a@x.com', resources: {} },
      guest_2: { id: 'guest_2', emailLower: 'b@x.com', resources: {} },
    };
    const { app, storage } = makeApp({ users, kvIndex: { 'b@x.com': 'guest_2' } });
    const server = await listen(app);
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const { status, body } = await post(base, '/api/admin/players/guest_1/email', {
        email: 'b@x.com', reason: 'попытка отобрать чужой email',
      });
      assert.equal(status, 409);
      assert.equal(body.code, 'EMAIL_TAKEN');
      assert.equal(users.guest_1.emailLower, 'a@x.com', 'email не изменился');
      assert.equal(storage._index.get('b@x.com'), 'guest_2', 'индекс не перезаписан');
    } finally {
      server.close();
    }
  });

  it('валидация: без reason → 400, мусорный email → 400', async () => {
    const users = { guest_1: { id: 'guest_1', emailLower: 'a@x.com', resources: {} } };
    const { app } = makeApp({ users });
    const server = await listen(app);
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      assert.equal((await post(base, '/api/admin/players/guest_1/email', { email: 'ok@x.com' })).status, 400);
      assert.equal((await post(base, '/api/admin/players/guest_1/email', { email: 'не-почта', reason: 'тест' })).status, 400);
      assert.equal(users.guest_1.emailLower, 'a@x.com');
    } finally {
      server.close();
    }
  });
});
