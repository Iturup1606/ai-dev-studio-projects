// 1.9.6: добивка паттерна «чужой профиль только из памяти».
// 1) help/click: владелец заявки помощи только в KV — клик засчитывается,
//    таймер сокращается и ПЕРСИСТИТСЯ вторичным сейвом.
// 2) forts/defense: защитник только в KV — встаёт в гарнизон со своей мощью,
//    а не с нулём.
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const alliance = require('../alliance');
const { registerAllianceRoutes } = require('../routes/alliance');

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

function makeApp({ users, guild, findUser, secondaryCalls }) {
  const app = express();
  app.use(express.json());
  registerAllianceRoutes(app, {
    users,
    guilds: { g1: guild },
    heroPower: (u) => (u.heroes?.length ? 5000 : 0),
    publicState: (u) => ({ id: u.id }),
    saveDataToDisk: async () => ({ ok: true }),
    withIdempotentResult: async (_u, _r, fn) => fn(null, () => {}),
    respondPersistError: (res, e) => res.status(503).json({ error: String(e?.message || e) }),
    findUser,
    saveSecondaryUser: async (id, reapply) => {
      secondaryCalls.push({ id, reapply });
      if (typeof reapply === 'function') reapply(users[id]);
      return { ok: true };
    },
  });
  return app;
}

function makeGuild() {
  return alliance.ensureAllianceGuild({
    id: 'g1', name: 'Test', ownerId: 'u_officer', members: ['u_officer', 'u_owner', 'u_def'],
    level: 1, gloryXp: 0, buildings: { council_hall: 1 }, tech: {}, treasury: {},
    createdAt: Date.now(),
  });
}

describe('help/click — владелец заявки только в KV', () => {
  it('клик засчитывается, таймер сокращён и сохранён вторичным сейвом', async () => {
    const officer = { id: 'u_officer', guildId: 'g1', resources: {} };
    const ownerKv = {
      id: 'u_owner', guildId: 'g1', resources: {},
      constructionQueue: { type: 'building', key: 'kazarma', targetLevel: 2, finishAt: Date.now() + 3600_000 },
    };
    const users = { u_officer: officer }; // владельца в памяти НЕТ
    const guild = makeGuild();
    alliance.pushHelpRequest(ownerKv, guild, 'building', 'constructionQueue');
    const secondaryCalls = [];
    const findUser = async (id) => {
      if (id === 'u_owner') { users[id] = ownerKv; return ownerKv; }
      return users[id] || null;
    };
    const server = await listen(makeApp({ users, guild, findUser, secondaryCalls }));
    const base = `http://127.0.0.1:${server.address().port}`;
    const before = ownerKv.constructionQueue.finishAt;
    try {
      const { status, body } = await post(base, '/api/alliance/help/click', { userId: 'u_officer' });
      assert.equal(status, 200);
      assert.equal(body.helped, 1, 'клик по заявке офлайн-соклановца засчитан');
      assert.ok(ownerKv.constructionQueue.finishAt < before, 'таймер стройки сокращён');
      const call = secondaryCalls.find((c) => c.id === 'u_owner');
      assert.ok(call, 'владелец сохранён через saveSecondaryUser');
      // Повторное наложение на копию ДО клика даёт то же сокращение (идемпотентно по смыслу CAS-retry).
      const freshCopy = { constructionQueue: { finishAt: before } };
      call.reapply(freshCopy);
      assert.ok(freshCopy.constructionQueue.finishAt < before);
    } finally {
      server.close();
    }
  });
});

describe('forts/defense — защитник только в KV', () => {
  before(() => {
    alliance.loadAllianceWorld(null); // чистый мир крепостей
  });

  it('защитник встаёт в гарнизон со своей мощью, не с нулём', async () => {
    const officer = { id: 'u_officer', guildId: 'g1', resources: {} };
    const defenderKv = { id: 'u_def', guildId: 'g1', resources: {}, heroes: [{ id: 'h1' }] };
    const users = { u_officer: officer }; // защитника в памяти НЕТ
    const guild = makeGuild();
    const fort = alliance.getAllianceWorld().forts.find((f) => !f.throne && !f.capital);
    Object.assign(fort, { ownerAllianceId: 'g1', defenseChangedAt: null, defense: [] });
    const secondaryCalls = [];
    const findUser = async (id) => {
      if (id === 'u_def') { users[id] = defenderKv; return defenderKv; }
      return users[id] || null;
    };
    const server = await listen(makeApp({ users, guild, findUser, secondaryCalls }));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const { status } = await post(base, '/api/alliance/forts/defense', {
        userId: 'u_officer', fortId: fort.id, defenderUserIds: ['u_def'],
      });
      assert.equal(status, 200);
      const slot = fort.defense.find((s) => s.userId === 'u_def');
      assert.ok(slot, 'защитник назначен в гарнизон');
      // HP гарнизона = max(6000, power × 3). Наш heroPower = 5000 → 15000;
      // мощь 0 (защитник не догружен) дала бы floor 6000.
      assert.equal(slot.maxHp, 15000, `HP гарнизона из реальной мощи, не floor: ${slot.maxHp}`);
    } finally {
      server.close();
    }
  });
});
