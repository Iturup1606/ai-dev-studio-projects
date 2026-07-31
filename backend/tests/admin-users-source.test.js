// Админка честно сообщает о неполных данных (1.8.3).
//
// Раньше каждый админ-роут делал `try { map = await storage.loadAllUsers() }
// catch { map = null }` БЕЗ лога. Когда loadAllUsers перестал влезать в лимит
// Upstash, админка молча показывала «6 игроков из 100+», а в логах не было ни
// строчки — жалобу «админка видит не всех» невозможно было связать с причиной.
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { loadAdminUsers, loadAdminCards, dataQuality } = require('../admin-users-source');
const { registerAdminPlayerRoutes } = require('../admin-players');
const { buildPlayerCard } = require('../player-cards');

let errorLines = [];
const realError = console.error;
beforeEach(() => { errorLines = []; console.error = (...a) => { errorLines.push(a.join(' ')); }; });
afterEach(() => { console.error = realError; });

const degradedTag = () => errorLines.filter((l) => l.includes('[admin][users-source-degraded]'));

function kvStorage({ map = null, meta = null, throws = null } = {}) {
  return {
    useKv: true,
    loadAllUsers: async () => { if (throws) throw new Error(throws); return map; },
    getAllUsersMeta: () => meta,
    loadUser: async (id) => (map ? map[id] : null),
  };
}

function makePlayers(n, prefix = 'guest_100000') {
  const out = {};
  for (let i = 1; i <= n; i += 1) {
    const id = `${prefix}${i}`;
    out[id] = { id, firstName: `Лорд ${i}`, heroes: [], resources: { crystals: i }, updatedAt: 1000 + i };
  }
  return out;
}

describe('loadAdminUsers — источник карты игроков для админки', () => {
  it('KV отдал полный снапшот → source=kv, complete, без логов деградации', async () => {
    const map = makePlayers(250);
    const src = await loadAdminUsers(kvStorage({
      map, meta: { indexed: 250, loaded: 250, failedChunks: 0, complete: true },
    }), {}, 'test.ok');
    assert.equal(src.source, 'kv');
    assert.equal(src.complete, true);
    assert.equal(src.loaded, 250);
    assert.equal(degradedTag().length, 0);
    assert.equal(dataQuality(src).incomplete, false);
    assert.equal(dataQuality(src).warning, null);
  });

  it('loadAllUsers упал по лимиту → лог с тегом + фолбэк на память + признак неполноты', async () => {
    const memory = makePlayers(2, 'guest_mem');
    const src = await loadAdminUsers(
      kvStorage({ throws: 'ERR max request size exceeded. Limit: 10485760 bytes, Actual: 21406067 bytes' }),
      memory,
      'test.limit',
    );
    assert.equal(src.source, 'memory');
    assert.equal(src.complete, false);
    assert.equal(src.loaded, 2, 'видно ровно то, что было в памяти инстанса');

    const tagged = degradedTag();
    assert.equal(tagged.length, 1, `ожидали один тегированный лог: ${JSON.stringify(errorLines)}`);
    assert.match(tagged[0], /load_failed/);
    assert.match(tagged[0], /max request size exceeded/);
    assert.match(tagged[0], /"tag":"test\.limit"/);

    const dq = dataQuality(src);
    assert.equal(dq.incomplete, true);
    assert.match(dq.warning, /неполный/i);
    assert.match(dq.error, /max request size exceeded/);
  });

  it('часть чанков не прочиталась → complete:false и лог partial_snapshot', async () => {
    const map = makePlayers(20);
    const src = await loadAdminUsers(kvStorage({
      map, meta: { indexed: 30, loaded: 20, failedChunks: 1, complete: false },
    }), {}, 'test.partial');
    assert.equal(src.source, 'kv');
    assert.equal(src.complete, false);
    assert.equal(src.indexed, 30);
    assert.equal(src.failedChunks, 1);
    const tagged = degradedTag();
    assert.equal(tagged.length, 1);
    assert.match(tagged[0], /partial_snapshot/);
    assert.equal(dataQuality(src).incomplete, true);
  });

  it('пустой снапшот (null) → лог empty_snapshot и фолбэк', async () => {
    const src = await loadAdminUsers(kvStorage({ map: null }), makePlayers(1), 'test.empty');
    assert.equal(src.source, 'memory');
    assert.match(degradedTag()[0], /empty_snapshot/);
  });

  it('локальный режим без KV — не деградация', async () => {
    const src = await loadAdminUsers({ useKv: false }, makePlayers(3), 'test.local');
    assert.equal(src.source, 'memory');
    assert.equal(src.complete, true);
    assert.equal(degradedTag().length, 0);
    assert.equal(dataQuality(src).warning, null);
  });
});

describe('loadAdminCards — списки читают карточки, а не профили', () => {
  const cardsStorage = (users) => ({
    useKv: true,
    loadAllPlayerCards: async () => Object.fromEntries(
      Object.values(users).map((u) => [u.id, buildPlayerCard(u, () => 1234)]),
    ),
    loadAllUsers: async () => { throw new Error('профили читать не должны'); },
    getAllUsersMeta: () => null,
  });

  it('индекс карточек есть → source=cards, профили не читаются', async () => {
    const users = makePlayers(250);
    const src = await loadAdminCards(cardsStorage(users), {}, 'test.cards');
    assert.equal(src.source, 'cards');
    assert.equal(src.complete, true);
    assert.equal(src.loaded, 250);
    assert.equal(Object.values(src.map)[0].power, 1234);
    assert.equal(degradedTag().length, 0);
  });

  it('индекса карточек нет → падаем на профили (как раньше)', async () => {
    const users = makePlayers(5);
    const src = await loadAdminCards({
      useKv: true,
      loadAllPlayerCards: async () => null,
      loadAllUsers: async () => users,
      getAllUsersMeta: () => ({ indexed: 5, loaded: 5, failedChunks: 0, complete: true }),
    }, {}, 'test.cards.fallback');
    assert.equal(src.source, 'kv');
    assert.equal(src.loaded, 5);
  });
});

describe('GET /api/admin/players — пагинация и признак неполноты', () => {
  async function listen(app) {
    return new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  }

  function makeApp(storage, users) {
    const app = express();
    app.use(express.json());
    registerAdminPlayerRoutes(app, {
      users,
      adminAuth: (_req, _res, next) => next(),
      ac: { applyResourceChange: () => {} },
      saveDataToDisk: async () => {},
      storage,
      getVipProgress: () => ({ level: 0 }),
      addHeroToUser: () => null,
      heroTemplates: [],
    });
    return app;
  }

  const call = async (server, path) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
    return { status: res.status, body: await res.json() };
  };

  it('список идёт через карточки и отдаёт те же поля (source=cards)', async (t) => {
    const map = makePlayers(120);
    const server = await listen(makeApp({
      useKv: true,
      loadAllPlayerCards: async () => Object.fromEntries(
        Object.values(map).map((u) => [u.id, buildPlayerCard(u, () => 777)]),
      ),
      loadAllUsers: async () => { throw new Error('профили в списке читать не должны'); },
      getAllUsersMeta: () => null,
      loadUser: async (id) => map[id] || null,
    }, {}));
    t.after(() => server.close());

    const r = await call(server, '/api/admin/players?limit=10');
    assert.equal(r.status, 200);
    assert.equal(r.body.source, 'cards');
    assert.equal(r.body.total, 120);
    assert.equal(r.body.shown, 10);
    assert.equal(r.body.dataQuality.incomplete, false);
    const row = r.body.players[0];
    // Форма строки не разъехалась с профильным путём (1.9.10: +guildId в обеих).
    assert.deepEqual(Object.keys(row).sort(), [
      'crystals', 'email', 'guildId', 'heroesCount', 'id', 'lastActive', 'lordLevel', 'lordName', 'realMoneyUsd', 'username',
    ]);
    assert.ok(row.lordName, 'ник на месте');

    // Поиск по нику работает и по карточкам.
    const found = await call(server, '/api/admin/players?q=лорд%2042');
    assert.ok(found.body.total >= 1, 'поиск по имени находит игрока');
  });

  it('страницы листаются offset/limit и не теряют игроков', async (t) => {
    const map = makePlayers(250);
    const server = await listen(makeApp(kvStorage({
      map, meta: { indexed: 250, loaded: 250, failedChunks: 0, complete: true },
    }), {}));
    t.after(() => server.close());

    const first = await call(server, '/api/admin/players?limit=100');
    assert.equal(first.status, 200);
    assert.equal(first.body.total, 250, 'total — весь совпавший набор, а не страница');
    assert.equal(first.body.shown, 100);
    assert.equal(first.body.nextOffset, 100);
    assert.equal(first.body.dataQuality.incomplete, false);

    const second = await call(server, '/api/admin/players?limit=100&offset=100');
    const third = await call(server, '/api/admin/players?limit=100&offset=200');
    assert.equal(third.body.shown, 50);
    assert.equal(third.body.nextOffset, null, 'последняя страница');

    const ids = new Set([
      ...first.body.players.map((p) => p.id),
      ...second.body.players.map((p) => p.id),
      ...third.body.players.map((p) => p.id),
    ]);
    assert.equal(ids.size, 250, 'три страницы дали всех 250 игроков без пересечений');
  });

  it('при сбое KV отдаёт 200, но помечает данные неполными и логирует', async (t) => {
    const server = await listen(makeApp(
      kvStorage({ throws: 'ERR max request size exceeded' }),
      makePlayers(3, 'guest_mem'),
    ));
    t.after(() => server.close());

    const r = await call(server, '/api/admin/players');
    assert.equal(r.status, 200);
    assert.equal(r.body.source, 'memory');
    assert.equal(r.body.totalPlayers, 3, 'видно только память инстанса');
    assert.equal(r.body.dataQuality.incomplete, true);
    assert.match(r.body.dataQuality.warning, /неполный/i);
    assert.ok(degradedTag().length >= 1, 'деградация залогирована тегом');
  });
});
