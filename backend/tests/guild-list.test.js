// GET /api/guild/list: поля карточки альянса для AllianceBrowser —
// totalPower (та же формула, что у гильд-лидерборда), ratingPoints (очки
// текущей войны), activityStars (звёзды недели), language (дефолт 'en').
// publicAlliance (через /api/guild/mine) отдаёт warHistory для AllianceWarRoom.
// POST /api/alliance/settings: опциональная смена language (whitelist en/ru/zh).
// Харнес: реальный express + registerGuildRoutes/registerAllianceRoutes на
// in-memory данных (стиль guild-boss-attack.test.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { registerGuildRoutes } = require('../routes/guild');
const { registerAllianceRoutes } = require('../routes/alliance');
const alliance = require('../alliance');
const { BUILDINGS, TECH_TREE } = require('../alliance-config');

// Мощь героя по пользователю — в проде heroPower из server.js.
const POWERS = { u1: 120, u2: 80, u3: 50 };
const heroPower = (u) => POWERS[u.id] || 0;

function mkUser(id, guildId = null) {
  return {
    id,
    firstName: 'Tester',
    allianceGlory: 0,
    resources: { gold: 0, crystals: 0 },
    buildings: { kazarma: { level: 1 } },
    heroes: [],
    battleTeam: [],
    squads: [[], [], []],
    territory: {},
    guildId,
    guildBossStats: { lastAt: 0, dailyCount: 0, dailyDate: '' },
  };
}

function mkBoss() {
  return {
    level: 2,
    name: 'Вархан, Кровавый Колосс',
    icon: '/images/alliance/boss/varkhan-battle.webp',
    cycle: 0,
    startsAt: Date.now() - 1000,
    endsAt: Date.now() + 1000,
    maxHp: 100000,
    hp: 100000,
    damageLog: {},
    defeatedCount: 0,
    scaledPower: 200,
    powerPending: false,
    hpFormulaVersion: 2,
  };
}

function mkGuild(id, memberIds, overrides = {}) {
  const guild = {
    id,
    name: `Guild ${id}`,
    icon: '🛡️',
    ownerId: memberIds[0],
    members: [...memberIds],
    createdAt: Date.now(),
    level: 1,
    gloryXp: 0,
    buildings: { council_hall: 1, barracks: 1, treasury: 1, academy: 1 },
    tech: {},
    memberRoles: { [memberIds[0]]: 'magister' },
    memberStats: Object.fromEntries(memberIds.map((mid) => [mid, { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() }])),
    applications: [],
    treasury: { gold: 0, wood: 0, stone: 0, iron: 0 },
    helpRequests: [],
    chests: [],
    activeWar: null,
    warHistory: [],
    boss: mkBoss(),
    ...overrides,
  };
  return alliance.ensureAllianceGuild(guild);
}

function mkApp(users, guilds) {
  const publicState = (u) => ({ id: u.id });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.securityContext = { requestId: req.headers['x-request-id'] || null };
    next();
  });
  const common = {
    users,
    guilds,
    heroPower,
    publicState,
    saveDataToDisk: () => {},
    respondPersistError: (res, e) => res.status(500).json({ error: String(e && e.message || e) }),
    findUser: async (uid) => users[uid] || null,
    requireServerBattleTeam: () => ({ ok: false, status: 400, error: 'no team' }),
    buildPlayerBattleTeam: () => ({ ok: false, status: 400, error: 'no heroes' }),
    simulateBattle: () => ({ winner: 'A', log: [] }),
    applyBattleDmg: () => {},
  };
  registerGuildRoutes(app, {
    ...common,
    ac: { runAntiAbuseChecks: () => {}, applyResourceChange: () => ({ ok: true }) },
    withConflictRetry: async (id, fn) => fn(users[id]),
    withIdempotentResult: async (id, _rid, fn) => fn(users[id], () => {}),
    squadPowerFor: () => 0,
    applyPassiveIncome: () => {},
    grantBossChestDrop: () => null,
  });
  registerAllianceRoutes(app, {
    ...common,
    createGuildBase: () => null,
    newRaidBoss: mkBoss,
    withIdempotentResult: async (id, _rid, fn) => fn(users[id], () => {}),
    BUILDINGS,
    TECH_TREE,
  });
  return app;
}

async function request(app, method, path, body = null) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

test('list: totalPower/ratingPoints/activityStars/language заполнены по модели гильдии', async () => {
  const u1 = mkUser('u1', 'g1');
  const u2 = mkUser('u2', 'g1');
  const guild = mkGuild('g1', ['u1', 'u2'], {
    language: 'ru',
    activeWar: {
      id: 'war1',
      attackerId: 'g1',
      defenderId: 'g2',
      endsAt: Date.now() + 3600 * 1000,
      points: { g1: 42, g2: 10 },
    },
  });
  // Звёзды текущей недели — иначе ensureGuildActivity честно сбросит счётчик.
  guild.activity = { weekKey: alliance.activityWeekKey(), stars: 7, target: 100, chestClaimedWeek: '' };
  const app = mkApp({ u1, u2 }, { g1: guild });

  const { status, body } = await request(app, 'GET', '/api/guild/list');
  assert.equal(status, 200);
  assert.equal(body.guilds.length, 1);
  const row = body.guilds[0];
  assert.equal(row.totalPower, 200, 'сумма heroPower членов (120 + 80), как в buildGuildLeaderboard');
  assert.equal(row.ratingPoints, 42, 'очки текущей войны из activeWar.points');
  assert.equal(row.activityStars, 7, 'звёзды активности недели');
  assert.equal(row.language, 'ru');
});

test('list: дефолты для гильдии без войны/активности/языка', async () => {
  const u3 = mkUser('u3', 'g2');
  const guild = mkGuild('g2', ['u3']);
  delete guild.activity; // старая гильдия без поля activity
  const app = mkApp({ u3 }, { g2: guild });

  const { status, body } = await request(app, 'GET', '/api/guild/list');
  assert.equal(status, 200);
  const row = body.guilds[0];
  assert.equal(row.totalPower, 50);
  assert.equal(row.ratingPoints, 0, 'нет активной войны → 0');
  assert.equal(row.activityStars, 0, 'нет activity → 0 (ensureGuildActivity создаёт с нулём)');
  assert.equal(row.language, 'en', 'дефолт языка');
});

test('list: мощь гильдии считается по guildId, а не только по g.members (как лидерборд)', async () => {
  // u2 числится в гильдии по guildId, но выпал из g.members (десинк) —
  // лидерборд его учитывает, и list обязан дать ту же мощь.
  const u1 = mkUser('u1', 'g1');
  const u2 = mkUser('u2', 'g1');
  const guild = mkGuild('g1', ['u1']);
  const app = mkApp({ u1, u2 }, { g1: guild });

  const { status, body } = await request(app, 'GET', '/api/guild/list');
  assert.equal(status, 200);
  assert.equal(body.guilds[0].totalPower, 200, 'мощь по ростеру guildId (120 + 80)');
});

test('publicAlliance (mine): warHistory присутствует и отдаётся массивом', async () => {
  const u1 = mkUser('u1', 'g1');
  const warResult = {
    id: 'war_old',
    attackerId: 'g1',
    defenderId: 'g9',
    points: { g1: 30, g9: 12 },
    winnerId: 'g1',
    resolvedAt: Date.now() - 86400000,
  };
  const guild = mkGuild('g1', ['u1'], { warHistory: [warResult] });
  const app = mkApp({ u1 }, { g1: guild });

  const { status, body } = await request(app, 'GET', '/api/guild/mine/u1');
  assert.equal(status, 200);
  assert.ok(Array.isArray(body.guild.warHistory), 'warHistory — массив');
  assert.equal(body.guild.warHistory.length, 1);
  assert.equal(body.guild.warHistory[0].id, 'war_old');
  assert.equal(body.guild.language, 'en', 'язык альянса в публичном ответе (дефолт)');
});

test('publicAlliance (mine): warHistory по умолчанию — пустой массив', async () => {
  const u1 = mkUser('u1', 'g1');
  const guild = mkGuild('g1', ['u1']);
  delete guild.warHistory;
  const app = mkApp({ u1 }, { g1: guild });

  const { status, body } = await request(app, 'GET', '/api/guild/mine/u1');
  assert.equal(status, 200);
  assert.deepEqual(body.guild.warHistory, []);
});

test('settings: language сохраняется по whitelist, мусор отклоняется', async () => {
  const u1 = mkUser('u1', 'g1');
  const guild = mkGuild('g1', ['u1']);
  const app = mkApp({ u1 }, { g1: guild });

  const ok = await request(app, 'POST', '/api/alliance/settings', { userId: 'u1', language: 'zh' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.alliance.language, 'zh');
  assert.equal(guild.language, 'zh', 'поле сохранено в модели гильдии');

  const bad = await request(app, 'POST', '/api/alliance/settings', { userId: 'u1', language: 'klingon' });
  assert.equal(bad.status, 400);
  assert.equal(guild.language, 'zh', 'невалидный язык не перезаписал сохранённый');
});

test('settings: language меняет только Магистр', async () => {
  const u1 = mkUser('u1', 'g1');
  const u2 = mkUser('u2', 'g1');
  const guild = mkGuild('g1', ['u1', 'u2']);
  const app = mkApp({ u1, u2 }, { g1: guild });

  const res = await request(app, 'POST', '/api/alliance/settings', { userId: 'u2', language: 'ru' });
  assert.equal(res.status, 403);
  assert.equal(guild.language, undefined);
});
