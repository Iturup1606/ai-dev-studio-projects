const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { registerAdminPlayerRoutes, playerReport } = require('../admin-players');

// A disposable test player (never a real account). guest_ + 8 digits = valid id.
const TEST_ID = 'guest_90000001';
const OTHER_ID = 'guest_90000002';

function makeTestUser(id, over = {}) {
  return {
    id,
    firstName: 'Test Lord',
    lordLevel: 7,
    resources: { gold: 1000, wood: 500, stone: 300, iron: 200, crystals: 50, summonCards: 3 },
    bloodRubies: 10,
    heroDust: 25,
    heroes: [{ uid: 'h1', templateId: 'bloodline_militia_spearman', name: 'Spearman', rarity: 'common', level: 5, stars: 1 }],
    lordAvatarTemplateId: 'bloodline_militia_spearman',
    avatarImage: null,
    equippedTitle: 'warrior',
    achievementsClaimed: { battles_won: 0 },
    lifetimeCrystalsPurchased: 3000,
    purchaseHistory: [
      { productId: 'diamonds_1000', at: 111, status: 'fulfilled', paidAmount: 10, currency: 'USDC', orderId: 'SECRET_ORDER', signature: 'SECRET_SIG' },
    ],
    wins: 12,
    lastUpdate: 999,
    ...over,
  };
}

let server;
let base;
let users;
let saveCalls;

before(async () => {
  const app = express();
  app.use(express.json());
  users = { [TEST_ID]: makeTestUser(TEST_ID), [OTHER_ID]: makeTestUser(OTHER_ID, { firstName: 'Other' }) };
  saveCalls = [];
  const ac = {
    applyResourceChange(user, deltas) {
      for (const [k, v] of Object.entries(deltas)) user.resources[k] = (user.resources[k] || 0) + v;
    },
    makeRequestId: () => 'req-test',
  };
  registerAdminPlayerRoutes(app, {
    users,
    adminAuth: (req, _res, next) => next(), // auth is covered by admin-session.test.js
    ac,
    saveDataToDisk: (...ids) => saveCalls.push(ids),
    storage: { useKv: false },
    getVipProgress: (u) => ({ level: (u.lifetimeCrystalsPurchased || 0) >= 2000 ? 1 : 0, spent: u.lifetimeCrystalsPurchased || 0 }),
  });
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server && server.close());

const get = (p) => fetch(`${base}${p}`).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const post = (p, body) => fetch(`${base}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

describe('admin players — search by id', () => {
  it('exact id returns the player', async () => {
    const { status, body } = await get(`/api/admin/players/${TEST_ID}`);
    assert.equal(status, 200);
    assert.equal(body.id, TEST_ID);
  });

  it('non-existent id → 404 with a clear message, not a server error', async () => {
    const { status, body } = await get('/api/admin/players/guest_00000000');
    assert.equal(status, 404);
    assert.match(body.error, /не найден/i);
  });

  it('id with surrounding whitespace is trimmed and resolves', async () => {
    const { status, body } = await get(`/api/admin/players/${encodeURIComponent(`  ${TEST_ID}  `)}`);
    assert.equal(status, 200);
    assert.equal(body.id, TEST_ID);
  });

  it('an email is NOT accepted as a player id (no id/email confusion)', async () => {
    const { status } = await get(`/api/admin/players/${encodeURIComponent('someone@example.com')}`);
    assert.equal(status, 404);
  });

  it('a very long id and special chars return 404, never crash', async () => {
    const long = 'guest_' + '9'.repeat(500);
    assert.equal((await get(`/api/admin/players/${long}`)).status, 404);
    assert.equal((await get(`/api/admin/players/${encodeURIComponent('<script>alert(1)</script>')}`)).status, 404);
  });

  it('search lists players and finds by id / name substring', async () => {
    const all = await get('/api/admin/players');
    assert.equal(all.status, 200);
    assert.ok(all.body.players.length >= 2);
    const byId = await get('/api/admin/players?q=90000001');
    assert.ok(byId.body.players.some((p) => p.id === TEST_ID));
  });
});

describe('admin players — full report fields', () => {
  it('report exposes profile, level, resources, heroes, avatar, title, achievements, vip, purchases', async () => {
    const { body } = await get(`/api/admin/players/${TEST_ID}`);
    assert.equal(body.lordLevel, 7);
    assert.ok(body.resources && body.resources.gold === 1000);
    assert.equal(body.heroesCount, 1);
    assert.deepEqual(body.avatar, { templateId: 'bloodline_militia_spearman', hasCustomImage: false });
    assert.equal(body.title, 'warrior');
    assert.ok(body.achievements && Array.isArray(body.achievements.claimedIds));
    assert.ok(body.vip && body.vip.level === 1);
    assert.equal(body.purchases.count, 1);
  });

  it('purchase history is summarised WITHOUT tx signature / order id', async () => {
    const { body } = await get(`/api/admin/players/${TEST_ID}`);
    const p = body.purchases.recent[0];
    assert.equal(p.productId, 'diamonds_1000');
    assert.ok(!('signature' in p) && !('orderId' in p), 'must not leak signature/orderId');
  });
});

describe('admin players — grant applies ONLY to the selected id', () => {
  it('adds resources to the chosen player and persists', async () => {
    const before = users[TEST_ID].resources.gold;
    const { status, body } = await post(`/api/admin/players/${TEST_ID}/grant`, { resources: { gold: 5000 }, reason: 'test grant' });
    assert.equal(status, 200);
    assert.equal(users[TEST_ID].resources.gold, before + 5000);
    assert.ok(saveCalls.length > 0, 'saveDataToDisk called (KV persistence)');
    assert.equal(body.ok, true);
  });

  it('the OTHER player is never touched', async () => {
    const otherBefore = users[OTHER_ID].resources.gold;
    await post(`/api/admin/players/${TEST_ID}/grant`, { resources: { crystals: 100 }, reason: 'isolation check' });
    assert.equal(users[OTHER_ID].resources.gold, otherBefore, 'grant to TEST must not change OTHER');
  });

  it('supports removing resources (negative delta)', async () => {
    const before = users[TEST_ID].resources.wood;
    await post(`/api/admin/players/${TEST_ID}/grant`, { resources: { wood: -200 }, reason: 'debit' });
    assert.equal(users[TEST_ID].resources.wood, before - 200);
  });

  it('grants top-level bloodRubies too', async () => {
    const before = users[TEST_ID].bloodRubies;
    await post(`/api/admin/players/${TEST_ID}/grant`, { resources: { bloodRubies: 5 }, reason: 'rubies' });
    assert.equal(users[TEST_ID].bloodRubies, before + 5);
  });
});

describe('admin players — input protection', () => {
  it('reason is required', async () => {
    const { status, body } = await post(`/api/admin/players/${TEST_ID}/grant`, { resources: { gold: 1 } });
    assert.equal(status, 400);
    assert.match(body.error, /reason/i);
  });

  it('at least one valid resource is required (empty / unknown keys)', async () => {
    assert.equal((await post(`/api/admin/players/${TEST_ID}/grant`, { resources: {}, reason: 'x' })).status, 400);
    assert.equal((await post(`/api/admin/players/${TEST_ID}/grant`, { resources: { madeUpKey: 5 }, reason: 'x' })).status, 400);
  });

  it('a non-finite value is rejected', async () => {
    assert.equal((await post(`/api/admin/players/${TEST_ID}/grant`, { resources: { gold: 'lots' }, reason: 'x' })).status, 400);
  });

  it('a delta beyond the sanity bound is rejected', async () => {
    const { status } = await post(`/api/admin/players/${TEST_ID}/grant`, { resources: { gold: 99_000_000 }, reason: 'x' });
    assert.equal(status, 400);
  });

  it('granting a non-existent player → 404, no crash', async () => {
    const { status } = await post('/api/admin/players/guest_00000000/grant', { resources: { gold: 1 }, reason: 'x' });
    assert.equal(status, 404);
  });
});

describe('playerReport — pure function guards', () => {
  it('degrades gracefully with a minimal user (no vip helper)', () => {
    const r = playerReport({ id: 'guest_11111111', resources: {}, heroes: [] });
    assert.equal(r.id, 'guest_11111111');
    assert.equal(r.title, 'novice');
    assert.equal(r.purchases.count, 0);
    assert.ok(!('vip' in r), 'vip omitted when no helper passed');
  });
});

// 2026-09-03: referredBy/referralCount в админ-выдаче по игроку (read-only,
// аддитивно). Приватное: в публичные роуты связь аккаунтов не отдаём.
describe('admin players — referredBy/referralCount в отчёте по игроку', () => {
  const INVITED_ID = 'guest_90000003';

  it('приглашённый игрок: referredBy и referralCount отдаются', async () => {
    users[INVITED_ID] = makeTestUser(INVITED_ID, { referredBy: OTHER_ID, referralCount: 3 });
    const { status, body } = await get(`/api/admin/players/${INVITED_ID}`);
    assert.equal(status, 200);
    assert.equal(body.referredBy, OTHER_ID, 'кто пригласил этого игрока');
    assert.equal(body.referralCount, 3, 'скольких пригласил он сам');
  });

  it('игрок без приглашения: referredBy=null, referralCount=0', async () => {
    const { status, body } = await get(`/api/admin/players/${TEST_ID}`);
    assert.equal(status, 200);
    assert.equal(body.referredBy, null);
    assert.equal(body.referralCount, 0);
  });
});

describe('приватность referredBy — публичный профиль игрока поле НЕ содержит', () => {
  const { registerSocialRoutes } = require('../routes/social');

  it('GET /api/players/profile/:id без referredBy', async () => {
    const app = express();
    app.use(express.json());
    const target = makeTestUser('guest_90000004', { referredBy: OTHER_ID, referralCount: 5 });
    const socialUsers = { [target.id]: target };
    registerSocialRoutes(app, {
      users: socialUsers,
      publicState: (u) => ({ id: u.id }),
      saveDataToDisk: () => {},
      storage: { loadUser: async () => null, loadAllUsers: async () => socialUsers },
      heroPower: () => 1000,
    });
    const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    try {
      const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/players/profile/${target.id}`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.ok(!('referredBy' in body), 'referredBy не утекает в публичный роут');
      assert.ok(!('referralCount' in body), 'referralCount не утекает в публичный роут');
    } finally {
      srv.close();
    }
  });
});

// 2026-09-03: device-поля для развязки «какие приглашённые оплачены»
// (read-only, за adminAuth; в публичные роуты не отдаём — это чувствительно).
describe('admin players — referralDevices/guestDeviceId в отчёте', () => {
  const DEV_ID = 'guest_90000015';

  it('отчёт содержит referralDevices и guestDeviceId', async () => {
    users[DEV_ID] = makeTestUser(DEV_ID, {
      referralDevices: ['dev-alpha', 'dev-beta'],
      guestDeviceId: 'dev-self',
    });
    const { status, body } = await get(`/api/admin/players/${DEV_ID}`);
    assert.equal(status, 200);
    assert.deepEqual(body.referralDevices, ['dev-alpha', 'dev-beta']);
    assert.equal(body.guestDeviceId, 'dev-self');
  });

  it('дефолты для профиля без полей: [] и null', async () => {
    const { status, body } = await get(`/api/admin/players/${TEST_ID}`);
    assert.equal(status, 200);
    assert.deepEqual(body.referralDevices, []);
    assert.equal(body.guestDeviceId, null);
  });
});

describe('приватность: device-поля в публичный профиль не утекают', () => {
  const { registerSocialRoutes } = require('../routes/social');

  it('GET /api/players/profile/:id без referralDevices/guestDeviceId', async () => {
    const app = express();
    app.use(express.json());
    const target = makeTestUser('guest_90000016', {
      referralDevices: ['dev-x'],
      guestDeviceId: 'dev-y',
    });
    const socialUsers = { [target.id]: target };
    registerSocialRoutes(app, {
      users: socialUsers,
      publicState: (u) => ({ id: u.id }),
      saveDataToDisk: () => {},
      storage: { loadUser: async () => null, loadAllUsers: async () => socialUsers },
      heroPower: () => 1000,
    });
    const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    try {
      const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/players/profile/${target.id}`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.ok(!('referralDevices' in body), 'referralDevices не утекает');
      assert.ok(!('guestDeviceId' in body), 'guestDeviceId не утекает');
    } finally {
      srv.close();
    }
  });
});

// 2026-09-03: read-only поля диагностики реферальных наград + фильтр
// ?referredBy=<id> в списке игроков. Только чтение, только за adminAuth.
describe('admin players — диагностика реферальных наград (read-only поля)', () => {
  const DIAG_ID = 'guest_90000005';

  it('отчёт содержит rewardedReferralIds/referralRewardCount/referralCrystalDay/referralPending', async () => {
    users[DIAG_ID] = makeTestUser(DIAG_ID, {
      rewardedReferralIds: ['guest_90000001', 'guest_90000002'],
      referralRewardCount: 2,
      referralCrystalDay: { day: '2026-09-03', amount: 100 },
      referralPending: true,
    });
    const { status, body } = await get(`/api/admin/players/${DIAG_ID}`);
    assert.equal(status, 200);
    assert.deepEqual(body.rewardedReferralIds, ['guest_90000001', 'guest_90000002']);
    assert.equal(body.referralRewardCount, 2);
    assert.deepEqual(body.referralCrystalDay, { day: '2026-09-03', amount: 100 });
    assert.equal(body.referralPending, true);
  });

  it('профиль без этих полей: дефолты (пустой журнал, 0, null, false)', async () => {
    const { status, body } = await get(`/api/admin/players/${TEST_ID}`);
    assert.equal(status, 200);
    assert.deepEqual(body.rewardedReferralIds, []);
    assert.equal(body.referralRewardCount, 0);
    assert.equal(body.referralCrystalDay, null);
    assert.equal(body.referralPending, false);
  });
});

describe('admin players — фильтр ?referredBy=<id>', () => {
  const REF_X = 'guest_90000010';

  it('возвращает ровно приглашённых X, без чужих', async () => {
    users.guest_90000011 = makeTestUser('guest_90000011', { referredBy: REF_X, firstName: 'Invitee One' });
    users.guest_90000012 = makeTestUser('guest_90000012', { referredBy: REF_X, firstName: 'Invitee Two' });
    users.guest_90000013 = makeTestUser('guest_90000013', { referredBy: 'guest_90000099', firstName: 'Stranger' });
    const { status, body } = await get(`/api/admin/players?referredBy=${REF_X}`);
    assert.equal(status, 200);
    const ids = body.players.map((p) => p.id).sort();
    assert.deepEqual(ids, ['guest_90000011', 'guest_90000012'], 'ровно два приглашённых X');
    assert.equal(body.total, 2);
  });

  it('реферер без приглашённых → пустой список, не ошибка', async () => {
    const { status, body } = await get('/api/admin/players?referredBy=guest_00000000');
    assert.equal(status, 200);
    assert.equal(body.total, 0);
    assert.deepEqual(body.players, []);
  });
});

describe('приватность: новые реф-поля в публичный профиль не утекают', () => {
  const { registerSocialRoutes } = require('../routes/social');

  it('GET /api/players/profile/:id без rewardedReferralIds/referralPending и прочих', async () => {
    const app = express();
    app.use(express.json());
    const target = makeTestUser('guest_90000014', {
      referredBy: 'guest_90000010',
      rewardedReferralIds: ['guest_90000001'],
      referralRewardCount: 1,
      referralCrystalDay: { day: '2026-09-03', amount: 50 },
      referralPending: true,
    });
    const socialUsers = { [target.id]: target };
    registerSocialRoutes(app, {
      users: socialUsers,
      publicState: (u) => ({ id: u.id }),
      saveDataToDisk: () => {},
      storage: { loadUser: async () => null, loadAllUsers: async () => socialUsers },
      heroPower: () => 1000,
    });
    const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    try {
      const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/players/profile/${target.id}`);
      assert.equal(res.status, 200);
      const body = await res.json();
      for (const f of ['referredBy', 'referralCount', 'rewardedReferralIds', 'referralRewardCount', 'referralCrystalDay', 'referralPending']) {
        assert.ok(!(f in body), `${f} не утекает в публичный роут`);
      }
    } finally {
      srv.close();
    }
  });
});
