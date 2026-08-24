// /api/guild/mine → guild.today.arena.max обязан быть ПЕРСОНАЛЬНЫМ капом:
// 10 у обычного игрока, 15 у владельца Elite сезонного пропуска
// (pvpEnergy.maxFor, battle-energy.js). Раньше роут отдавал константу
// pvpEnergy.max — Elite видел «x/10» при реальном лимите 15, и кольцо
// арены на обзоре альянса врало.
// Run: node --test tests/guild-mine-today-arena.test.js
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const alliance = require('../alliance');
const { registerGuildRoutes } = require('../routes/guild');
const { currentSeasonInfo } = require('../pvp-season');
const { PVP_FREE_MAX, ELITE_PVP_MAX } = require('../battle-energy');

function mockUser(id) {
  return {
    id,
    firstName: 'Test',
    resources: { gold: 1000, wood: 500, stone: 500, iron: 100 },
    guildId: 'g1',
  };
}

function mockGuild(ownerId) {
  return alliance.ensureAllianceGuild({
    id: 'g1',
    name: 'Blood Legion',
    ownerId,
    members: [ownerId],
    level: 1,
    gloryXp: 0,
    buildings: { council_hall: 1, barracks: 1, treasury: 1, academy: 1 },
    tech: {},
    treasury: { gold: 0, wood: 0, stone: 0, iron: 0 },
    helpRequests: [],
    chat: [],
    boss: { level: 1, hp: 1000, maxHp: 1000, name: 'Boss', icon: '👹', damageLog: {} },
    createdAt: Date.now(),
  });
}

async function makeServer(user) {
  const users = { [user.id]: user };
  const app = express();
  app.use(express.json());
  registerGuildRoutes(app, {
    users,
    guilds: { g1: mockGuild(user.id) },
    heroPower: () => 0,
    publicState: (u) => ({ id: u.id }),
    saveDataToDisk: async () => ({ ok: true }),
    respondPersistError: (res, e) => res.status(503).json({ error: String(e?.message || e) }),
    findUser: async () => null,
    saveSecondaryUser: async () => ({ ok: true }),
    squadPowerFor: () => 0,
  });
  return new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
}

async function fetchToday(server, userId) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/guild/mine/${userId}`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.guild?.today, 'блок «Сегодня» присутствует');
  return body.guild.today;
}

describe('/api/guild/mine — today.arena.max персональный', () => {
  it('обычный игрок видит кап 10', async () => {
    const server = await makeServer(mockUser('u1'));
    try {
      const today = await fetchToday(server, 'u1');
      assert.equal(today.arena.max, PVP_FREE_MAX);
    } finally {
      server.close();
    }
  });

  it('Elite сезонного пропуска видит кап 15, а не 10', async () => {
    const user = mockUser('u1');
    user.battlePass = { [currentSeasonInfo().seasonId]: { elite: true } };
    const server = await makeServer(user);
    try {
      const today = await fetchToday(server, 'u1');
      assert.equal(today.arena.max, ELITE_PVP_MAX, 'Elite-кап, а не базовый');
      assert.notEqual(today.arena.max, PVP_FREE_MAX);
    } finally {
      server.close();
    }
  });

  it('used у Elite считается от его капа: 12 осталось → 3 использовано из 15', async () => {
    const user = mockUser('u1');
    user.battlePass = { [currentSeasonInfo().seasonId]: { elite: true } };
    // День уже наступил (пул не перезаписывается get()), потрачено 3 боя.
    user.arenaEnergyDay = Math.floor(Date.now() / 86400000);
    user.arenaEnergy = ELITE_PVP_MAX - 3;
    const server = await makeServer(user);
    try {
      const today = await fetchToday(server, 'u1');
      assert.deepEqual(today.arena, { used: 3, max: ELITE_PVP_MAX });
    } finally {
      server.close();
    }
  });
});
