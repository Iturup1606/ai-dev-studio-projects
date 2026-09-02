// Коммит 3: рассылка/конкурс/раздача и гидрация бортов перестают читать профили
// ВСЕЙ базы. Таргетинг и списки — по карточкам, профили грузятся адресно батчем.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const LB = require('../leaderboards');
const { buildPlayerCard } = require('../player-cards');
const { registerAdminMailRoutes } = require('../mail-system');
const { currentGameSeason } = require('../game-season');

const heroPower = (u) => (u.heroes || []).length * 100;

function makeUser(n, extra = {}) {
  return {
    id: `guest_2000${String(n).padStart(4, '0')}`,
    firstName: `Лорд ${n}`,
    heroes: [{ templateId: 'orc_warrior' }],
    resources: { crystals: 0, gold: 0, wood: 0, stone: 0, iron: 0 },
    mailbox: [],
    lastUpdate: 1_700_000_000_000 + n,
    createdAt: 1_600_000_000_000,
    arenaRating: 1000 + n,
    pveTier: n,
    towerFloor: n,
    castleLevel: 1,
    buildings: {},
    ...extra,
  };
}

async function listen(app) {
  return new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
}

describe('гидрация бортов — один батч вместо N чтений', () => {
  it('топ-50 гидрируется одним loadUsersByIds, а не 50 × loadUser', async () => {
    const storage = require('../storage');
    const usersMap = {};
    for (let i = 1; i <= 60; i += 1) { const u = makeUser(i); usersMap[u.id] = u; }

    await storage.zclearLeaderboard('power');
    for (const u of Object.values(usersMap)) {
      await storage.zaddLeaderboard('power', u.id, heroPower(u) + u.pveTier);
    }
    await storage.markLeaderboardBackfilled('power');

    let batchCalls = 0;
    let singleCalls = 0;
    const shim = {
      ...storage,
      zcardLeaderboard: (b) => storage.zcardLeaderboard(b),
      ztopLeaderboard: (b, n) => storage.ztopLeaderboard(b, n),
      isLeaderboardBackfilled: async () => true,
      loadUsersByIds: async (ids) => {
        batchCalls += 1;
        return Object.fromEntries(ids.map((id) => [id, usersMap[id]]).filter(([, u]) => u));
      },
      loadUser: async (id) => { singleCalls += 1; return usersMap[id] || null; },
    };

    const rows = await LB.getPowerLeaderboard({
      users: {}, loadAllUsers: async () => usersMap, heroPowerFn: heroPower, storage: shim, limit: 50,
    });
    assert.equal(rows.length, 50, 'борт отдал топ-50');
    assert.equal(batchCalls, 1, 'ровно один батч-запрос профилей');
    assert.equal(singleCalls, 0, 'поштучных loadUser нет');
    // Записи те же, что и раньше + frame: рамка портрета добавлена осознанно
    // (ui(rating): рамки в рейтингах, equippedFrame → борт).
    assert.deepEqual(Object.keys(rows[0]).sort(), ['firstName', 'frame', 'heroCount', 'id', 'lordAvatarTemplateId', 'losses', 'power', 'rank', 'wins']);
  });

  it('соседи арены тоже гидрируются батчем', async () => {
    const storage = require('../storage');
    const usersMap = {};
    for (let i = 1; i <= 41; i += 1) { const u = makeUser(i); usersMap[u.id] = u; }
    await storage.zclearLeaderboard('pvp');
    for (const u of Object.values(usersMap)) {
      await storage.zaddLeaderboard('pvp', u.id, LB.pvpSortScore(u));
    }
    let batchCalls = 0;
    let singleCalls = 0;
    const shim = {
      ...storage,
      loadUsersByIds: async (ids) => {
        batchCalls += 1;
        return Object.fromEntries(ids.map((id) => [id, usersMap[id]]).filter(([, u]) => u));
      },
      loadUser: async (id) => { singleCalls += 1; return usersMap[id] || null; },
    };
    const neighbours = await LB.getPvpNeighbours({
      userId: 'guest_20000021', users: {}, storage: shim, before: 10, after: 10,
    });
    assert.equal(neighbours.length, 20);
    assert.equal(batchCalls, 1);
    assert.equal(singleCalls, 0);
  });

  it('без loadUsersByIds (старый storage) работает поштучный фолбэк', async () => {
    const storage = require('../storage');
    const usersMap = {};
    for (let i = 1; i <= 5; i += 1) { const u = makeUser(i); usersMap[u.id] = u; }
    await storage.zclearLeaderboard('floors');
    for (const u of Object.values(usersMap)) {
      await storage.zaddLeaderboard('floors', u.id, LB.floorSortScore(u));
    }
    let singleCalls = 0;
    const shim = {
      zcardLeaderboard: (b) => storage.zcardLeaderboard(b),
      ztopLeaderboard: (b, n) => storage.ztopLeaderboard(b, n),
      isLeaderboardBackfilled: async () => true,
      loadUser: async (id) => { singleCalls += 1; return usersMap[id] || null; },
    };
    const rows = await LB.getFloorLeaderboard({
      users: {}, loadAllUsers: async () => usersMap, heroPowerFn: heroPower, storage: shim, limit: 10,
    });
    assert.equal(rows.length, 5);
    assert.equal(singleCalls, 5, 'фолбэк читает поштучно');
  });
});

describe('рассылка — таргетинг по карточкам, профили только получателям', () => {
  function makeApp({ usersInMemory = {}, cards = null, profiles = {} }) {
    const app = express();
    app.use(express.json());
    const loaded = [];
    const storage = {
      useKv: true,
      loadAllPlayerCards: async () => cards,
      countIndexedUsers: async () => (cards ? Object.keys(cards).length : 0),
      loadAllUsers: async () => { throw new Error('полный снапшот профилей читать не должны'); },
      loadUsersByIds: async (ids) => {
        loaded.push(...ids);
        return Object.fromEntries(ids.map((id) => [id, profiles[id]]).filter(([, u]) => u));
      },
    };
    registerAdminMailRoutes(app, {
      users: usersInMemory,
      adminAuth: (_q, _s, next) => next(),
      adminSecret: 'test-secret',
      saveDataToDisk: async () => {},
      currentSeason: currentGameSeason,
      storage,
    });
    return { app, loaded, usersInMemory };
  }

  const post = async (server, path, body) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };

  it('превью считает получателей по карточкам, профили не читает', async (t) => {
    const profiles = {};
    const cards = {};
    for (let i = 1; i <= 30; i += 1) {
      const u = makeUser(i);
      profiles[u.id] = u;
      cards[u.id] = buildPlayerCard(u, heroPower);
    }
    const { app, loaded } = makeApp({ cards, profiles });
    const server = await listen(app);
    t.after(() => server.close());

    const r = await post(server, '/api/admin/mail/preview', {
      type: 'news', title: 'Новости', body: 'Текст рассылки.', audience: { type: 'all' },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.preview.recipientCount, 30, 'все 30 игроков найдены по карточкам');
    assert.equal(loaded.length, 0, 'профили при превью не грузились');
  });

  it('фильтр «активные 30 дней» работает по карточкам', async (t) => {
    const now = Date.now();
    const profiles = {};
    const cards = {};
    for (let i = 1; i <= 10; i += 1) {
      // Половина «спящих»: последняя активность 60 дней назад.
      const u = makeUser(i, { lastUpdate: i <= 5 ? now - 60 * 86400000 : now - 3600_000 });
      profiles[u.id] = u;
      cards[u.id] = buildPlayerCard(u, heroPower);
    }
    const { app } = makeApp({ cards, profiles });
    const server = await listen(app);
    t.after(() => server.close());

    const r = await post(server, '/api/admin/mail/preview', {
      type: 'news', title: 'Новости', body: 'Только активным.', audience: { type: 'active_30d' },
    });
    assert.equal(r.body.preview.recipientCount, 5, 'спящие отфильтрованы по карточкам');
  });

  it('отправка догружает ПРОФИЛИ только получателей и доставляет письмо', async (t) => {
    const profiles = {};
    const cards = {};
    for (let i = 1; i <= 20; i += 1) {
      const u = makeUser(i);
      profiles[u.id] = u;
      cards[u.id] = buildPlayerCard(u, heroPower);
    }
    const wanted = ['guest_20000003', 'guest_20000007'];
    const { app, loaded, usersInMemory } = makeApp({ cards, profiles });
    const server = await listen(app);
    t.after(() => server.close());

    const prev = await post(server, '/api/admin/mail/preview', {
      type: 'gift', title: 'Награда', body: 'Держи алмазы.', rewards: { crystals: 100 },
      audience: { type: 'user_ids', userIds: wanted },
    });
    assert.equal(prev.body.preview.recipientCount, 2);

    const sent = await post(server, '/api/admin/mail/send', {
      draft: {
        type: 'gift', title: 'Награда', body: 'Держи алмазы.', rewards: { crystals: 100 },
        audience: { type: 'user_ids', userIds: wanted },
      },
      previewToken: prev.body.previewToken,
    });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    assert.equal(sent.body.result.delivered, 2);
    assert.deepEqual(loaded.sort(), wanted.slice().sort(), 'прочитаны профили ровно двух получателей');
    // Письмо реально легло в почтовый ящик профиля.
    assert.equal(usersInMemory[wanted[0]].mailbox.length, 1);
    assert.equal(usersInMemory[wanted[0]].mailbox[0].rewards.crystals, 100);
  });

  it('нет индекса карточек → таргетинг падает на профили (как раньше)', async (t) => {
    const profiles = {};
    for (let i = 1; i <= 4; i += 1) { const u = makeUser(i); profiles[u.id] = u; }
    const app = express();
    app.use(express.json());
    registerAdminMailRoutes(app, {
      users: { ...profiles },
      adminAuth: (_q, _s, next) => next(),
      adminSecret: 'test-secret',
      saveDataToDisk: async () => {},
      currentSeason: currentGameSeason,
      storage: {
        useKv: true,
        loadAllPlayerCards: async () => null,
        countIndexedUsers: async () => 0,
        loadAllUsers: async () => profiles,
      },
    });
    const server = await listen(app);
    t.after(() => server.close());
    const r = await post(server, '/api/admin/mail/preview', {
      type: 'news', title: 'Новости', body: 'Текст.', audience: { type: 'all' },
    });
    assert.equal(r.body.preview.recipientCount, 4);
  });
});
