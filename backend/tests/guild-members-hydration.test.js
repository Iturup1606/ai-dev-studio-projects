// Догрузка состава альянса (serverless-фикс «должно быть 4, показывает 3»):
// publicAlliance строил members из in-memory users с .filter(Boolean), поэтому
// члены, чей профиль не попал в память инстанса, выпадали из списка. Теперь
// все роуты, отдающие состав, догружают недостающих через findUser (KV)
// ДО publicAlliance (alliance.ensureGuildMembersLoaded, троттлинг 45с на
// гильдию, кэш в users). Харнес: реальный express (стиль guild-list.test.js),
// KV эмулируется отдельной картой — findUser читает из неё, а не из users.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { registerGuildRoutes } = require('../routes/guild');
const { registerAllianceRoutes } = require('../routes/alliance');
const alliance = require('../alliance');
const { BUILDINGS, TECH_TREE } = require('../alliance-config');

const POWERS = { u1: 120, u2: 80, u3: 50, u4: 40, u5: 30 };
const heroPower = (u) => POWERS[u.id] || 0;

function mkUser(id, guildId = null) {
  return {
    id,
    firstName: `Lord ${id}`,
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
  // Актуальный рейд-цикл (константы routes/guild.js): иначе refreshRaidBoss
  // респавнит босса с powerPending=true и следующий /mine пересчитывает HP
  // через findUser всех членов — замусоривает счётчик вызовов KV в тестах.
  const CYCLE_MS = 7 * 24 * 60 * 60 * 1000;
  const EPOCH = Date.UTC(2026, 6, 12);
  const cycle = Math.max(0, Math.floor((Date.now() - EPOCH) / CYCLE_MS));
  return {
    level: 2,
    name: 'Вархан, Кровавый Колосс',
    icon: '/images/alliance/boss/varkhan-battle.webp',
    cycle,
    startsAt: Date.now() - 1000,
    endsAt: Date.now() + 1000,
    maxHp: 100000,
    hp: 100000,
    damageLog: {},
    defeatedCount: 0,
    scaledPower: 200,
    powerPending: false,
    // Актуальная версия формулы HP (routes/guild.js BOSS_HP_FORMULA_VERSION) —
    // иначе recomputeBossHpIfStale форсит пересчёт HP через findUser всех членов
    // и замусоривает счётчик вызовов KV в тестах троттлинга.
    hpFormulaVersion: 4,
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

// users — «память инстанса», kv — «хранилище». findUser читает ТОЛЬКО kv и
// считает вызовы; в users профиль попадает лишь через догрузку (как в проде).
function mkApp(users, guilds, kv) {
  // 1.9.7: троттлинг догрузки — per-instance module state; каждый харнесс —
  // новый «инстанс», поэтому timestamp'ы прежних тестов сбрасываем.
  alliance._resetMembersLoadedThrottle();
  const findUserCalls = [];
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
    findUser: async (uid) => { findUserCalls.push(uid); return kv[uid] || null; },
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
  return { app, findUserCalls };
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

// Гильдия из 4 членов: в памяти инстанса только u1 и u2, все 4 — в KV.
function mkSplitRoster() {
  const kv = { u1: mkUser('u1', 'g1'), u2: mkUser('u2', 'g1'), u3: mkUser('u3', 'g1'), u4: mkUser('u4', 'g1') };
  const users = { u1: kv.u1, u2: kv.u2 }; // u3/u4 «не попали на этот инстанс»
  const guild = mkGuild('g1', ['u1', 'u2', 'u3', 'u4']);
  return { users, kv, guild };
}

test('mine: гильдия из 4 членов при 2 в памяти отдаёт всех 4, memberCount совпадает со списком', async () => {
  const { users, kv, guild } = mkSplitRoster();
  const { app, findUserCalls } = mkApp(users, { g1: guild }, kv);

  const { status, body } = await request(app, 'GET', '/api/guild/mine/u1');
  assert.equal(status, 200);
  assert.equal(body.guild.memberCount, 4, 'memberCount — реальное число членов ростера');
  assert.equal(body.guild.members.length, 4, 'список members полный — никто не выпал');
  assert.deepEqual(
    body.guild.members.map((m) => m.id).sort(),
    ['u1', 'u2', 'u3', 'u4'],
  );
  assert.equal(body.guild.memberCount, body.guild.members.length, 'счётчик и список не расходятся');
  assert.equal(body.guild.totalPower, 120 + 80 + 50 + 40, 'мощь посчитана по всем, включая догруженных');
  assert.deepEqual(findUserCalls.sort(), ['u3', 'u4'], 'из KV догружены только недостающие');
});

test('mine: повторный запрос не жжёт KV — догруженные закэшированы в users', async () => {
  const { users, kv, guild } = mkSplitRoster();
  const { app, findUserCalls } = mkApp(users, { g1: guild }, kv);

  await request(app, 'GET', '/api/guild/mine/u1');
  assert.equal(findUserCalls.length, 2, 'первый запрос догрузил u3/u4');
  const again = await request(app, 'GET', '/api/guild/mine/u1');
  assert.equal(again.body.guild.members.length, 4);
  assert.equal(findUserCalls.length, 2, 'повторный запрос KV не читал — кэш в users');
});

test('mine: новый член в окне троттлинга не догружается, после окна — догружается', async () => {
  const { users, kv, guild } = mkSplitRoster();
  kv.u5 = mkUser('u5', 'g1');
  const { app, findUserCalls } = mkApp(users, { g1: guild }, kv);

  await request(app, 'GET', '/api/guild/mine/u1');
  assert.equal(findUserCalls.length, 2);

  // Между запросами вступил u5: в окне троттлинга (45с) KV не дёргаем повторно —
  // состав временно без него (жертва ради экономии KV, окно ограничено).
  guild.members.push('u5');
  guild.memberStats.u5 = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
  const throttled = await request(app, 'GET', '/api/guild/mine/u1');
  assert.equal(findUserCalls.length, 2, 'окно троттлинга: повторной догрузки нет');
  assert.equal(throttled.body.guild.members.length, 4);

  // Окно истекло (эмулируем сбросом per-instance отметки) — u5 появляется.
  alliance._resetMembersLoadedThrottle('g1');
  const afterWindow = await request(app, 'GET', '/api/guild/mine/u1');
  assert.equal(afterWindow.body.guild.members.length, 5, 'после окна новый член догружен');
  assert.ok(findUserCalls.includes('u5'));
});

test('mutation-роут (alliance/settings) тоже отдаёт полный состав', async () => {
  const { users, kv, guild } = mkSplitRoster();
  const { app } = mkApp(users, { g1: guild }, kv);

  // Ответ mutation-роута перезаписывает guild state на фронте — он обязан
  // содержать полный ростер, иначе откатывал его до «2 из 4».
  const res = await request(app, 'POST', '/api/alliance/settings', { userId: 'u1', language: 'ru' });
  assert.equal(res.status, 200);
  assert.equal(res.body.alliance.members.length, 4, 'состав в ответе settings — полный');
  assert.equal(res.body.alliance.memberCount, 4);
});

test('ensureGuildMembersLoaded: ошибка KV по одному профилю не роняет догрузку остальных', async () => {
  alliance._resetMembersLoadedThrottle(); // per-instance троттлинг общий на процесс
  const users = { u1: mkUser('u1', 'g1') };
  const guild = mkGuild('g1', ['u1', 'u2', 'u3']);
  const findUser = async (uid) => {
    if (uid === 'u2') throw new Error('KV timeout');
    return mkUser(uid, 'g1');
  };

  await alliance.ensureGuildMembersLoaded(guild, users, findUser);
  assert.ok(!users.u2, 'упавший профиль пропущен');
  assert.ok(users.u3, 'остальные догружены несмотря на ошибку по соседу');

  // Без findUser (старые харнессы) — тихий no-op.
  await alliance.ensureGuildMembersLoaded(guild, {}, null);
});
