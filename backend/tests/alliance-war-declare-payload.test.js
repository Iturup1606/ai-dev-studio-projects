/**
 * Паритетный тест фронт↔бэк для POST /api/alliance/war/declare.
 *
 * Payload'ы ниже продублированы из frontend/src/components/AllianceWarRoom.jsx
 * (функция declareWar). При смене payload на фронте ЭТОТ ТЕСТ ОБНОВИТЬ —
 * он существует, чтобы «оба теста зелёные, а declare на проде не работает»
 * (targetGuildId vs targetAllianceId, коммит 1334ec4) не повторилось.
 *
 * Run: node --test tests/alliance-war-declare-payload.test.js
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const alliance = require('../alliance');
const config = require('../alliance-config');
const { createRequestReplay } = require('../request-replay');
const { registerAllianceWarRoutes } = require('../routes/alliance-war');

function mockUser(id) {
  return { id, firstName: `Lord ${id}` };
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

// Минимальный route-сервер: два клана по 5 членов, у g1 хватает казны.
async function makeDeclareServer() {
  const users = {};
  for (const id of ['a1', 'a2', 'a3', 'a4', 'a5', 'b1', 'b2', 'b3', 'b4', 'b5']) {
    users[id] = mockUser(id);
  }
  ['a1', 'a2', 'a3', 'a4', 'a5'].forEach((id) => { users[id].guildId = 'g1'; });
  ['b1', 'b2', 'b3', 'b4', 'b5'].forEach((id) => { users[id].guildId = 'g2'; });
  const g1 = mockGuild('g1', ['a1', 'a2', 'a3', 'a4', 'a5'], { treasuryGold: 50000 });
  const g2 = mockGuild('g2', ['b1', 'b2', 'b3', 'b4', 'b5']);
  const guilds = { g1, g2 };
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
    publicState: (u) => ({ id: u.id }),
    saveDataToDisk: async () => ({ ok: true }),
    withIdempotentResult: createRequestReplay({ withConflictRetry, publicState: (u) => ({ id: u.id }) }),
    respondPersistError: (res, e) => res.status(500).json({ error: String(e?.message || e) }),
    findUser: async (id) => users[id] || null,
    requireServerBattleTeam: () => ({ ok: true, heroUids: ['h1'] }),
    buildPlayerBattleTeam: (u) => ({ ok: true, team: [{ name: u.id, stats: {}, maxHp: 100 }], heroUids: ['h1'] }),
    simulateBattle: () => ({ winner: 'A', powerA: 100, powerB: 100, log: [] }),
    applyBattleDmg: () => {},
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const port = server.address().port;
  const post = (path, body, requestId) => fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(requestId ? { 'x-request-id': requestId } : {}) },
    body: JSON.stringify(body),
  }).then(async (res) => ({ status: res.status, body: await res.json() }));
  return { server, g1, g2, post };
}

describe('war declare — контракт payload фронт↔бэк', () => {
  it('канонический payload фронта { userId, targetAllianceId } → успешный declare', async () => {
    const { server, g1, g2, post } = await makeDeclareServer();
    try {
      // РОВНО тот payload, что шлёт AllianceWarRoom.jsx (declareWar).
      const r = await post('/api/alliance/war/declare', { userId: 'a1', targetAllianceId: 'g2' }, 'dec-canon');
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.ok(r.body.war?.id, 'война создана');
      assert.equal(g1.activeWar.id, g2.activeWar.id, 'война раздана обоим blob');
      assert.equal(g1.treasury.gold, 50000 - config.WAR_DECLARE_COST_GOLD);
    } finally {
      server.close();
    }
  });

  it('легаси payload { userId, targetGuildId } → тоже успешный declare', async () => {
    const { server, g1, g2, post } = await makeDeclareServer();
    try {
      // Легаси-алиас: фронт слал targetGuildId с рождения war v2 (коммит
      // 1334ec4) — declare падал с WAR_TARGET_NOT_FOUND. Бэкенд принимает оба.
      const r = await post('/api/alliance/war/declare', { userId: 'a1', targetGuildId: 'g2' }, 'dec-legacy');
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.ok(r.body.war?.id, 'война создана');
      assert.equal(g1.activeWar.id, g2.activeWar.id);
      assert.equal(g1.treasury.gold, 50000 - config.WAR_DECLARE_COST_GOLD);
    } finally {
      server.close();
    }
  });
});
