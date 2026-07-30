// Рассылка сквозь НАСТОЯЩУЮ админ-авторизацию: логин → HttpOnly-кука + CSRF →
// предпросмотр → отправка.
//
// Зачем отдельный тест: существующие тесты рассылки (mail-campaign-kv,
// cards-consumers) подставляют `adminAuth: (req,res,next) => next()` — то есть
// проверяют ЛОГИКУ письма, но не слой авторизации. А на проде рассылка падала
// именно на нём: /api/admin/mail/preview и /api/admin/mail/send отвечали 401
// ADMIN_SESSION_REQUIRED, не доходя до кода письма вообще.
//
// Здесь поднимается связка registerAntiCheat (логин, куки, CSRF, adminAuth) +
// registerAdminMailRoutes, и рассылка проходит ровно тем путём, каким её видит
// браузерная панель.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

process.env.ADMIN_API_KEY = process.env.ADMIN_API_KEY || 'test-admin-key';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret';
const ADMIN_KEY = process.env.ADMIN_API_KEY;

const { registerAntiCheat, createGameSecurityState, adminAuth } = require('../anti-cheat');
const { registerAdminMailRoutes } = require('../mail-system');
const { currentGameSeason } = require('../game-season');

const player = (id, lastUpdate = Date.now()) => ({
  id,
  firstName: `Лорд ${id}`,
  lastUpdate,
  createdAt: lastUpdate,
  resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0 },
  heroes: [],
  mailbox: [],
});

const DRAFT = {
  type: 'news',
  title: 'Новости сервера',
  body: 'Текст новости для всех игроков.',
  expiresDays: 14,
  audience: { type: 'all' },
};

let server; let base; let users; let kvMap;

before(async () => {
  const app = express();
  app.use(express.json());
  users = { guest_mem: player('guest_mem') };
  kvMap = {};
  for (let i = 0; i < 5; i += 1) kvMap[`guest_${i}`] = player(`guest_${i}`);

  const storage = {
    useKv: true,
    loadAllUsers: async () => kvMap,
    loadUsersByIds: async (ids) => Object.fromEntries(
      ids.filter((id) => kvMap[id]).map((id) => [id, kvMap[id]]),
    ),
    // Карточки игроков — то, чем считается ТАРГЕТИНГ после перевода на индекс.
    loadAllPlayerCards: async () => Object.fromEntries(
      Object.values(kvMap).map((u) => [u.id, {
        __card: true, cardVersion: 3, id: u.id, name: u.firstName,
        firstName: u.firstName, lastUpdate: u.lastUpdate, createdAt: u.createdAt, power: 1,
      }]),
    ),
    countIndexedUsers: async () => Object.keys(kvMap).length,
  };

  registerAntiCheat(app, {
    gameSecurity: createGameSecurityState(), users, storage,
    saveDataToDisk: () => {}, publicState: (u) => u,
  });
  registerAdminMailRoutes(app, {
    users,
    adminAuth, // НАСТОЯЩИЙ, не заглушка
    adminSecret: ADMIN_KEY,
    saveDataToDisk: () => Promise.resolve(),
    currentSeason: currentGameSeason,
    storage,
  });
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server && server.close());

/** Минимальный «браузер»: держит куки и echo-ит CSRF, как это делает панель. */
function makeClient() {
  const jar = new Map();
  const readSetCookie = (res) => {
    const raw = typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie')].filter(Boolean);
    for (const line of raw) {
      const [pair] = String(line).split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  };
  const cookieHeader = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  return {
    jar,
    async post(path, body, { csrf = true } = {}) {
      const headers = { 'Content-Type': 'application/json' };
      if (jar.size) headers.Cookie = cookieHeader();
      if (csrf && jar.has('aob_admin_csrf')) headers['X-CSRF-Token'] = jar.get('aob_admin_csrf');
      const res = await fetch(`${base}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
      readSetCookie(res);
      return { status: res.status, body: await res.json().catch(() => ({})) };
    },
  };
}

describe('рассылка сквозь настоящую админ-авторизацию', () => {
  it('без логина обе ручки отвечают 401 (это и было на проде)', async () => {
    const anon = makeClient();
    const preview = await anon.post('/api/admin/mail/preview', DRAFT);
    assert.equal(preview.status, 401);
    assert.equal(preview.body.code, 'ADMIN_SESSION_REQUIRED');
    const send = await anon.post('/api/admin/mail/send', { draft: DRAFT, previewToken: 'x' });
    assert.equal(send.status, 401);
  });

  it('логин → предпросмотр → отправка проходит целиком', async () => {
    const client = makeClient();
    const login = await client.post('/api/admin/login', { key: ADMIN_KEY });
    assert.equal(login.status, 200, `логин: ${JSON.stringify(login.body)}`);
    assert.ok(client.jar.get('aob_admin'), 'сессионная кука выдана');
    assert.ok(client.jar.get('aob_admin_csrf'), 'CSRF-кука выдана');

    const preview = await client.post('/api/admin/mail/preview', DRAFT);
    assert.equal(preview.status, 200, `предпросмотр: ${JSON.stringify(preview.body)}`);
    assert.ok(preview.body.preview.recipientCount > 0, 'получатели найдены по карточкам');
    assert.ok(preview.body.previewToken, 'выдан токен предпросмотра');

    const send = await client.post('/api/admin/mail/send', {
      draft: preview.body.draft,
      previewToken: preview.body.previewToken,
    });
    assert.equal(send.status, 200, `отправка: ${JSON.stringify(send.body)}`);
    assert.ok(send.body.result.delivered > 0, `доставлено ${send.body.result.delivered}`);
    assert.equal(send.body.result.missing, 0, 'никого не потеряли между расчётом и доставкой');

    // Письмо реально легло в почтовый ящик игрока.
    const target = kvMap.guest_0;
    assert.equal(target.mailbox.length, 1);
    assert.equal(target.mailbox[0].title, DRAFT.title);
  });

  it('без CSRF-заголовка — 403, а не молчаливый успех', async () => {
    const client = makeClient();
    await client.post('/api/admin/login', { key: ADMIN_KEY });
    const preview = await client.post('/api/admin/mail/preview', DRAFT, { csrf: false });
    assert.equal(preview.status, 403);
    assert.equal(preview.body.code, 'ADMIN_CSRF_INVALID');
  });

  it('CLI-путь по заголовку x-admin-key тоже работает', async () => {
    const res = await fetch(`${base}/api/admin/mail/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': ADMIN_KEY },
      body: JSON.stringify(DRAFT),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.previewToken);
  });

  it('повторная отправка тем же токеном не дублирует письмо', async () => {
    const client = makeClient();
    await client.post('/api/admin/login', { key: ADMIN_KEY });
    const preview = await client.post('/api/admin/mail/preview', {
      ...DRAFT, title: 'Второе письмо', body: 'Другой текст рассылки.',
    });
    const first = await client.post('/api/admin/mail/send', {
      draft: preview.body.draft, previewToken: preview.body.previewToken,
    });
    const second = await client.post('/api/admin/mail/send', {
      draft: preview.body.draft, previewToken: preview.body.previewToken,
    });
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(second.body.result.delivered, 0, 'второй раз никому не доставлено');
    assert.ok(second.body.result.alreadyDelivered > 0, 'повтор распознан как уже доставленный');
  });
});
