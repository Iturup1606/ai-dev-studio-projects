/**
 * Разрыв shared-объекта войны на serverless (1.8.2) — syncWarCopies.
 *
 * Сценарий бага из аудита: после cold start / JSON-загрузки гильдии G1/G2
 * держат РАЗНЫЕ копии activeWar. Атака писала только в копию своей стороны →
 * урон противника был невидим (theirs=0), а ленивый резолв с копии одной
 * стороны СТИРАЛ чужой урон (G1 нанесла 8× больше и проиграла).
 * Фикс: syncWarCopies мержит копии обеих сторон через mergeWarState ДО
 * мутаций/резолва/чтения и присваивает обеим гильдиям общий результат.
 *
 * Run: node --test tests/alliance-war-sync.test.js
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const alliance = require('../alliance');
const war2 = require('../alliance-war');
const config = require('../alliance-config');
const { createRequestReplay } = require('../request-replay');
const { registerAllianceWarRoutes } = require('../routes/alliance-war');

function mockUser(id) {
  return {
    id,
    firstName: `Lord ${id}`,
    allianceGlory: 500,
    allianceGloryDonated: 0,
    resources: { gold: 1000, wood: 500, stone: 500, iron: 100 },
  };
}

function mockGuild(id, memberIds, { treasuryGold = 0 } = {}) {
  return alliance.ensureAllianceGuild({
    id,
    name: `Clan ${id}`,
    tag: id.toUpperCase().slice(0, 3),
    ownerId: memberIds[0],
    members: [...memberIds],
    level: 1,
    gloryXp: 0,
    buildings: { council_hall: 1, barracks: 1, treasury: 1, academy: 1 },
    tech: {},
    treasury: { gold: treasuryGold, wood: 0, stone: 0, iron: 0 },
    helpRequests: [],
    chat: [],
    createdAt: Date.now(),
  });
}

function ids(prefix, n) {
  return Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
}

// Пара кланов по 5 членов с войной, разорванной на ДВЕ «холодные» копии
// (глубокое клонирование — как JSON-загрузка из KV после cold start).
function mkColdWarPair({ ended = false } = {}) {
  const g1 = mockGuild('g1', ids('a', 5), { treasuryGold: 50000 });
  const g2 = mockGuild('g2', ids('b', 5));
  const guilds = { g1, g2 };
  const now = Date.now();
  const war = {
    id: 'w_cold',
    attackerId: 'g1',
    defenderId: 'g2',
    declaredAt: now - 7 * 3600e3,
    startedAt: now - 7 * 3600e3,
    prepEndsAt: now - 3600e3,
    endsAt: ended ? now - 1000 : now + 23 * 3600e3,
    declaredCost: config.WAR_DECLARE_COST_GOLD,
    damage: { g1: 0, g2: 0 },
    warProgress: {},
    battleLimits: {},
    recentAttackers: { g1: {}, g2: {} },
    allies: [],
    battles: [],
  };
  g1.activeWar = war;
  g2.activeWar = JSON.parse(JSON.stringify(war)); // холодная копия
  return { g1, g2, guilds };
}

describe('war-sync — syncWarCopies (юнит)', () => {
  it('мержит холодные копии: урон обеих сторон виден, blob делят один объект', () => {
    const { g1, g2, guilds } = mkColdWarPair();
    // Урон записан в РАЗНЫЕ копии (как мутации с разных инстансов).
    war2.recordWarBattle(g1.activeWar, { side: 'g1', userId: 'a1', targetUserId: 'b1', damage: 800, won: true });
    war2.recordWarBattle(g2.activeWar, { side: 'g2', userId: 'b1', targetUserId: 'a1', damage: 100, won: true });

    const merged = war2.syncWarCopies(guilds, g1.activeWar);
    assert.equal(merged.damage.g1, 800, 'урон G1 не потерян');
    assert.equal(merged.damage.g2, 100, 'урон G2 не потерян');
    assert.equal(g1.activeWar, merged, 'копия G1 заменена на общую');
    assert.equal(g2.activeWar, merged, 'копия G2 заменена на общую');
    assert.equal(g1.activeWar, g2.activeWar, 'shared-объект восстановлен');
    assert.equal(merged.battles.length, 2, 'журнал боёв объединён');
  });

  it('merge не откатывает свежую мутацию текущего запроса (merge до записи)', () => {
    const { g1, g2, guilds } = mkColdWarPair();
    war2.recordWarBattle(g2.activeWar, { side: 'g2', userId: 'b1', targetUserId: 'a1', damage: 100, won: true });
    // Порядок боевого запроса: sync → мутация. Повторный sync (следующее
    // чтение) не должен откатить только что записанный урон.
    const war = war2.syncWarCopies(guilds, g1.activeWar);
    war2.recordWarBattle(war, { side: 'g1', userId: 'a1', targetUserId: 'b1', damage: 800, won: true });
    const again = war2.syncWarCopies(guilds, war);
    assert.equal(again.damage.g1, 800, 'свежий урон G1 на месте');
    assert.equal(again.damage.g2, 100, 'урон G2 на месте');
  });

  it('живой shared-объект (один инстанс) — ссылка не ломается', () => {
    const { g1, g2, guilds } = mkColdWarPair();
    g2.activeWar = g1.activeWar; // shared-объект не рвался
    const out = war2.syncWarCopies(guilds, g1.activeWar);
    assert.equal(out, g1.activeWar);
    assert.equal(g2.activeWar, g1.activeWar);
  });

  it('другая война на стороне (прежняя резолвлена, объявлена новая) не трогается', () => {
    const { g1, g2, guilds } = mkColdWarPair();
    const newWar = { id: 'w_new', attackerId: 'g2', defenderId: 'g9', damage: { g2: 5 } };
    g2.activeWar = newWar;
    war2.recordWarBattle(g1.activeWar, { side: 'g1', userId: 'a1', targetUserId: 'b1', damage: 800, won: true });
    const out = war2.syncWarCopies(guilds, g1.activeWar);
    assert.equal(out.damage.g1, 800, 'копия G1 сохранена');
    assert.equal(g2.activeWar, newWar, 'новая война G2 не перезаписана');
  });

  it('резолв с холодной копии одной стороны видит ВЕСЬ урон: G1 с 8× побеждает', () => {
    const { g1, g2, guilds } = mkColdWarPair({ ended: true });
    // G1 нанесла 800 (в своей копии), G2 — 100 (в своей): 8× в пользу G1.
    g1.activeWar.damage = { g1: 800, g2: 0 };
    g2.activeWar.damage = { g1: 0, g2: 100 };
    // Резолв инициирует сторона G2 (её stale-копия про урон G1 «не знает»).
    const result = war2.resolveWarIfEnded(g2, guilds);
    assert.ok(result, 'война резолвлена');
    assert.equal(result.winnerId, 'g1', 'G1 с 8× уроном ПОБЕЖДАЕТ (до фикса проигрывала)');
    assert.deepEqual(result.damage, { g1: 800, g2: 100 }, 'в резолве урон обеих сторон');
    assert.equal(g1.activeWar, null, 'G1 резолвнута');
    assert.equal(g2.activeWar, null, 'G2 резолвнута');
    assert.equal(g1.warHistory.at(-1).winnerId, 'g1', 'история G1 — победа');
    assert.equal(g2.warHistory.at(-1).damage.g1, 800, 'история G2 видит чужой урон');
  });
});

// ── Route-уровень: атака с одной стороны видна в state другой ──

async function listen(app) {
  return new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
}

// Урон боя зависит от атакующего: a1 → 800, b1 → 100 (как в сценарии аудита).
async function makeColdWarServer() {
  const users = {};
  for (const id of [...ids('a', 5), ...ids('b', 5)]) users[id] = mockUser(id);
  ids('a', 5).forEach((id) => { users[id].guildId = 'g1'; });
  ids('b', 5).forEach((id) => { users[id].guildId = 'g2'; });
  const { g1, g2, guilds } = mkColdWarPair();
  const publicState = (u) => ({ id: u.id });
  const withConflictRetry = async (id, fn) => fn(users[id]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.securityContext = { requestId: req.headers['x-request-id'] || null };
    next();
  });
  registerAllianceWarRoutes(app, {
    users,
    guilds,
    heroPower: () => 100,
    publicState,
    saveDataToDisk: async () => ({ ok: true }),
    withIdempotentResult: createRequestReplay({ withConflictRetry, publicState }),
    respondPersistError: (res, e) => res.status(500).json({ error: String(e?.message || e) }),
    findUser: async (id) => users[id] || null,
    requireServerBattleTeam: () => ({ ok: true, heroUids: ['h1'] }),
    buildPlayerBattleTeam: (u) => ({ ok: true, team: [{ name: u.id, stats: {}, maxHp: 100 }], heroUids: ['h1'] }),
    simulateBattle: (teamA) => {
      const dmg = teamA[0]?.name === 'a1' ? 800 : 100;
      return { winner: 'A', powerA: 6000, powerB: 100, log: [{ targetSide: 'B', damage: dmg }] };
    },
    applyBattleDmg: () => {},
  });
  const server = await listen(app);
  const port = server.address().port;
  const post = (path, body, requestId) => fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(requestId ? { 'x-request-id': requestId } : {}) },
    body: JSON.stringify(body),
  }).then(async (res) => ({ status: res.status, body: await res.json() }));
  const get = (path) => fetch(`http://127.0.0.1:${port}${path}`).then(async (res) => ({ status: res.status, body: await res.json() }));
  return { server, users, guilds, g1, g2, post, get };
}

describe('war-sync — холодные копии через API', () => {
  it('атаки с обеих сторон: state обеих показывает ОБА урона', async () => {
    const { server, guilds, post, get } = await makeColdWarServer();
    try {
      // G1 бьёт из своей холодной копии (урон 800 × групповой бонус 1.05).
      const atk1 = await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: 'b1' }, 'req-a1');
      assert.equal(atk1.status, 200, JSON.stringify(atk1.body));
      assert.equal(atk1.body.damage, 840);
      assert.equal(atk1.body.war.damage.ours, 840);
      assert.equal(atk1.body.war.damage.theirs, 0, 'G2 ещё не била');

      // До фикса: state стороны G2 НЕ видел урон G1 (theirs=0).
      const stateB = await get('/api/alliance/war/state/b1');
      assert.equal(stateB.status, 200);
      assert.equal(stateB.body.war.damage.ours, 0, 'G2 ещё не била');
      assert.equal(stateB.body.war.damage.theirs, 840, 'урон G1 виден стороне G2');

      // G2 бьёт из своей холодной копии (урон 100 × 1.05) — merge до записи
      // не затирает уже нанесённый урон G1.
      const atk2 = await post('/api/alliance/war/attack', { userId: 'b1', targetUserId: 'a1' }, 'req-b1');
      assert.equal(atk2.status, 200, JSON.stringify(atk2.body));
      assert.equal(atk2.body.war.damage.ours, 105);
      assert.equal(atk2.body.war.damage.theirs, 840, 'урон G1 не затёрт записью G2');

      // Оба state показывают ОБА урона.
      const stateA = await get('/api/alliance/war/state/a1');
      assert.equal(stateA.body.war.damage.ours, 840);
      assert.equal(stateA.body.war.damage.theirs, 105);
      const stateB2 = await get('/api/alliance/war/state/b1');
      assert.equal(stateB2.body.war.damage.ours, 105);
      assert.equal(stateB2.body.war.damage.theirs, 840);
      assert.equal(guilds.g1.activeWar, guilds.g2.activeWar, 'shared-объект восстановлен');
    } finally {
      server.close();
    }
  });

  it('ленивый резолв через state со stale-копии: G1 с 8× уроном побеждает', async () => {
    const { server, g1, g2, get } = await makeColdWarServer();
    try {
      // Холодные копии с разнесённым уроном, война протухла.
      g1.activeWar.damage = { g1: 800, g2: 0 };
      g2.activeWar.damage = { g1: 0, g2: 100 };
      const past = Date.now() - 1000;
      g1.activeWar.endsAt = past;
      g2.activeWar.endsAt = past;
      // Резолв инициирует чтение state стороной G2 (её копия «не знает» про 800).
      const state = await get('/api/alliance/war/state/b1');
      assert.equal(state.status, 200);
      assert.equal(state.body.phase, 'none', 'война резолвлена при чтении');
      const hist = g1.warHistory.at(-1);
      assert.equal(hist.winnerId, 'g1', 'G1 с 8× уроном ПОБЕЖДАЕТ (до фикса проигрывала)');
      assert.deepEqual(hist.damage, { g1: 800, g2: 100 }, 'резолв видит весь урон');
      assert.equal(g2.warHistory.at(-1).winnerId, 'g1');
    } finally {
      server.close();
    }
  });
});
