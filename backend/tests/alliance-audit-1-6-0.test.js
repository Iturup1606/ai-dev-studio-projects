/**
 * Релиз 1.6.0: фиксы аудита альянсов + новые механики.
 * - кик персистится обоим профилям + tombstone guild.kicked (self-heal/join/accept)
 * - accept заявки персистит обоих
 * - мёртвые технологии применены (harvest_rite/forge_pact/war_horn)
 * - казна-стоимости зданий и техов (wood/stone/iron)
 * - rewards.gold босса × ECON_SCALE, dailyLimit из конфига
 * - TTL help-заявок, детерминированный seed боя с боссом
 * - звёзды активности + недельный сундук, бонусы уровней, награды войн
 * Run: node --test tests/alliance-audit-1-6-0.test.js
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('fs');
const path = require('path');

const alliance = require('../alliance');
const config = require('../alliance-config');
const { ECON_SCALE } = require('../economy');
const { createRequestReplay } = require('../request-replay');
const { registerAllianceRoutes } = require('../routes/alliance');
const { registerGuildRoutes } = require('../routes/guild');

const SERVER_SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function mockUser(id = 'u1') {
  return {
    id,
    firstName: 'Test',
    resources: { gold: 1000, wood: 500, stone: 500, iron: 100 },
  };
}

function mockGuild(ownerId = 'u1') {
  return {
    id: 'g1',
    name: 'Blood Legion',
    ownerId,
    members: [ownerId],
    level: 1,
    gloryXp: 0,
    buildings: { council_hall: 1, barracks: 2, treasury: 1, academy: 5 },
    tech: {},
    treasury: { gold: 0, wood: 0, stone: 0, iron: 0 },
    helpRequests: [],
    chat: [],
    boss: { level: 1, hp: 1000, maxHp: 1000, name: 'Boss', icon: '👹', damageLog: {} },
    createdAt: Date.now(),
  };
}

async function listen(app) {
  return new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
}

// ── Фикс 1: кик персистится + tombstone ──

describe('guild kick — persist обоих профилей и tombstone (1.6.0)', () => {
  async function makeKickServer() {
    const owner = mockUser('owner');
    owner.guildId = 'g1';
    const member = mockUser('member');
    member.guildId = 'g1';
    const guild = alliance.ensureAllianceGuild({ ...mockGuild('owner'), members: ['owner', 'member'] });
    const users = { owner, member };
    const saves = [];
    const secondarySaves = [];
    const app = express();
    app.use(express.json());
    registerGuildRoutes(app, {
      users,
      guilds: { g1: guild },
      heroPower: () => 0,
      publicState: (u) => ({ id: u.id }),
      saveDataToDisk: async (...ids) => { saves.push(ids); return { ok: true }; },
      respondPersistError: (res, e) => res.status(503).json({ error: String(e?.message || e) }),
      findUser: async () => null,
      // 1.9.4: цель кика — вторичный профиль, сохраняется CAS-безопасно.
      saveSecondaryUser: async (id, reapply) => {
        secondarySaves.push(id);
        if (typeof reapply === 'function') reapply(users[id]);
        return { ok: true };
      },
      squadPowerFor: () => 0,
    });
    const server = await listen(app);
    return { server, users, guild, saves, secondarySaves };
  }

  it('кик сохраняет ОБА профиля (запросивший + цель через saveSecondaryUser)', async () => {
    const { server, guild, saves, secondarySaves } = await makeKickServer();
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/guild/kick`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 'owner', targetUserId: 'member' }),
      });
      assert.equal(res.status, 200);
      assert.deepEqual(saves[0], ['owner'], 'профиль запросившего сохранён');
      assert.deepEqual(secondarySaves, ['member'], 'цель сохранена CAS-безопасно');
      assert.ok(guild.kicked.member, 'tombstone выставлен');
    } finally {
      server.close();
    }
  });

  it('self-heal /api/guild/mine не воскрешает кикнутого', async () => {
    const { server, users, guild } = await makeKickServer();
    try {
      // Кикаем, затем имитируем протухший профиль: guildId снова на месте.
      await fetch(`http://127.0.0.1:${server.address().port}/api/guild/kick`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 'owner', targetUserId: 'member' }),
      });
      users.member.guildId = 'g1';
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/guild/mine/member`);
      assert.equal(res.status, 200);
      assert.ok(!guild.members.includes('member'), 'кикнутый не вернулся в members');
      assert.equal(guild.memberRoles.member, undefined, 'роль не восстановлена');
    } finally {
      server.close();
    }
  });

  it('кикнутый не может вступить обратно (join → 403 GUILD_KICKED)', async () => {
    const { server, users, guild } = await makeKickServer();
    try {
      await fetch(`http://127.0.0.1:${server.address().port}/api/guild/kick`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 'owner', targetUserId: 'member' }),
      });
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/guild/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 'member', guildId: 'g1' }),
      });
      assert.equal(res.status, 403);
      const body = await res.json();
      assert.equal(body.code, 'GUILD_KICKED');
      assert.ok(!guild.members.includes('member'));
    } finally {
      server.close();
    }
  });
});

// ── Фикс 2: accept заявки персистит обоих ──

describe('alliance application/resolve — persist обоих профилей (1.6.0)', () => {
  async function makeResolveServer({ kickedApplicant = false } = {}) {
    const owner = mockUser('owner');
    owner.guildId = 'g1';
    const applicant = mockUser('appl');
    const guild = alliance.ensureAllianceGuild(mockGuild('owner'));
    guild.joinMode = 'application';
    guild.applications = [{ userId: 'appl', at: Date.now() }];
    if (kickedApplicant) guild.kicked.appl = Date.now();
    const users = { owner, appl: applicant };
    const saves = [];
    const secondarySaves = [];
    const app = express();
    app.use(express.json());
    registerAllianceRoutes(app, {
      users,
      guilds: { g1: guild },
      heroPower: () => 0,
      publicState: (u) => ({ id: u.id }),
      saveDataToDisk: async (...ids) => { saves.push(ids); return { ok: true }; },
      respondPersistError: (res, e) => res.status(503).json({ error: String(e?.message || e) }),
      // 1.9.4: заявитель — вторичный профиль, сохраняется CAS-безопасно.
      saveSecondaryUser: async (id, reapply) => {
        secondarySaves.push(id);
        if (typeof reapply === 'function') reapply(users[id]);
        return { ok: true };
      },
    });
    const server = await listen(app);
    return { server, users, guild, saves, secondarySaves };
  }

  it('accept сохраняет профиль офицера И заявителя (через saveSecondaryUser)', async () => {
    const { server, users, guild, saves, secondarySaves } = await makeResolveServer();
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/alliance/application/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 'owner', applicantId: 'appl', accept: true }),
      });
      assert.equal(res.status, 200);
      assert.deepEqual(saves[0], ['owner'], 'профиль офицера сохранён');
      assert.deepEqual(secondarySaves, ['appl'], 'заявитель сохранён CAS-безопасно');
      assert.equal(users.appl.guildId, 'g1');
      assert.ok(guild.members.includes('appl'));
    } finally {
      server.close();
    }
  });

  it('кикнутого не принимают обратно заявкой (403 GUILD_KICKED)', async () => {
    const { server, users, guild } = await makeResolveServer({ kickedApplicant: true });
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/alliance/application/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 'owner', applicantId: 'appl', accept: true }),
      });
      assert.equal(res.status, 403);
      const body = await res.json();
      assert.equal(body.code, 'GUILD_KICKED');
      assert.equal(users.appl.guildId, undefined);
      assert.ok(!guild.members.includes('appl'));
    } finally {
      server.close();
    }
  });
});

// ── Фикс 3: мёртвые технологии применяются ──

describe('технологии альянса — реальные эффекты (1.6.0)', () => {
  it('harvest_rite + уровень дают incomePct (allianceIncomeBonusPct)', () => {
    const guild = alliance.ensureAllianceGuild(mockGuild());
    guild.tech.harvest_rite = 2; // 2 × 3% = 6%
    assert.equal(alliance.allianceIncomeBonusPct(guild), 6);
    guild.level = 5; // +8% от уровня (incomePct = (5-1)*2)
    assert.equal(alliance.allianceIncomeBonusPct(guild), 14);
  });

  it('альянс-бонус живёт внутри calcIncome, тик не домножает повторно', () => {
    // calcIncome — единственная точка: и тик, и превью читают её, поэтому
    // множитель внутри = экран совпадает с начислением.
    const ciStart = SERVER_SRC.indexOf('function calcIncome(buildings');
    assert.ok(ciStart > 0);
    const ciRest = SERVER_SRC.slice(ciStart + 1);
    const ciNext = ciRest.indexOf('\nfunction ');
    const ci = SERVER_SRC.slice(ciStart, ciNext > 0 ? ciStart + 1 + ciNext : ciStart + 3000);
    assert.ok(ci.includes('allianceIncomeMultFor'), 'calcIncome применяет альянс-множитель');
    // Тик: calcIncome уже вернул доход с бонусом — повторного домножения
    // быть не должно (двойное применение), а ensureAllianceGuild и
    // touchAllianceActivity обязаны остаться (сезонный rollover, активность).
    const fnStart = SERVER_SRC.indexOf('function applyPassiveIncome(user)');
    assert.ok(fnStart > 0);
    // Окно берём до следующей функции, а не фиксированной длиной: прежние 2200
    // символов однажды обрезали проверку на середине — комментарий внутри
    // applyPassiveIncome вырос, и маркер начисления «исчез».
    const rest = SERVER_SRC.slice(fnStart + 1);
    const nextFn = rest.indexOf('\nfunction ');
    const fn = SERVER_SRC.slice(fnStart, nextFn > 0 ? fnStart + 1 + nextFn : fnStart + 4000);
    assert.ok(!fn.includes('allianceIncomeBonusPct'), 'тик не домножает поверх calcIncome (двойное применение)');
    assert.ok(fn.includes('ensureAllianceGuild'), 'сезонный rollover в тике сохранён');
    assert.ok(fn.includes('touchAllianceActivity'), 'активность альянса в тике сохранена');
    // Превью читают ту же calcIncome с user — три потребителя (тик,
    // publicState.income, incomePerSec) считают одинаково.
    const calls = SERVER_SRC.split('calcIncome(user.buildings, user)').length - 1;
    assert.ok(calls >= 3, `calcIncome(user.buildings, user) зовут тик + оба превью (найдено ${calls})`);
    assert.ok(SERVER_SRC.includes('getAllianceIncomeMult'), 'territoryHelpers несут альянс-множитель в добычу шахт');
  });

  it('forge_pact снижает стоимость апгрейда зданий игрока', async () => {
    const { registerBuildingRoutes } = require('../routes/buildings');
    const owner = mockUser('owner');
    owner.guildId = 'g1';
    owner.buildings = { kazarma: { level: 1 } };
    const guild = alliance.ensureAllianceGuild(mockGuild('owner'));
    guild.tech.forge_pact = 5; // 5 × 2% = 10% скидка
    const charges = [];
    const app = express();
    app.use(express.json());
    const publicState = (u) => ({ id: u.id });
    const withConflictRetry = async (id, fn) => fn({ owner }[id]);
    registerBuildingRoutes(app, {
      users: { owner },
      guilds: { g1: guild },
      ac: {
        chargeResources: (u, cost) => { charges.push(cost); return { ok: true }; },
      },
      publicState,
      saveDataToDisk: () => {},
      withConflictRetry,
      withIdempotentResult: createRequestReplay({ withConflictRetry, publicState }),
      applyPassiveIncome: () => {},
      BUILDINGS_META: { kazarma: { resource: 'gold' } },
      MAX_BUILDING_LEVEL: 30,
      MAX_CASTLE_LEVEL: 25,
      getResourceAmount: () => 1e9,
      notEnoughRes: () => 'not enough',
      upgradeCost: () => 1000,
      buildingUpgradeDuration: () => 60,
      castleUpgradeDuration: () => 60,
      getResearchEffect: () => 0,
      freeConstructionSlot: () => 'constructionQueue',
      activeConstructionQueues: () => [],
      autoClaimConstruction: () => {},
      autoClaimResearch: () => {},
      requiredCastleLevelForBuilding: () => 1,
      castleGateError: () => ({}),
      speedupCost: () => 0,
      ensureCastleTreasury: () => {},
      donateTreasuryPoints: () => {},
      CASTLE_DONATE_MIN: 1,
      CASTLE_DONATE_DAILY_CAP: 10,
      normalizeResourceKey: (k) => k,
      addLordXpServer: () => {},
      publicCastleTreasury: () => ({}),
    });
    const server = await listen(app);
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/building/upgrade`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-request-id': 'forge-1' },
        body: JSON.stringify({ userId: 'owner', building: 'kazarma' }),
      });
      assert.equal(res.status, 200);
      assert.equal(charges.length, 1);
      assert.equal(charges[0].gold, 900, 'скидка 10% от forge_pact применена (1000 → 900)');
    } finally {
      server.close();
    }
  });

  it('war_horn усиливает урон войны в атаке (1.8.0: очки → урон)', async () => {
    const { registerAllianceWarRoutes } = require('../routes/alliance-war');
    const five = (p) => Array.from({ length: 5 }, (_, i) => `${p}${i + 1}`);
    const attacker = mockUser('a1');
    attacker.guildId = 'g1';
    const defender = mockUser('b1');
    defender.guildId = 'g2';
    const g1 = alliance.ensureAllianceGuild({ ...mockGuild('a1'), id: 'g1', members: five('a') });
    const g2 = alliance.ensureAllianceGuild({ ...mockGuild('b1'), id: 'g2', ownerId: 'b1', members: five('b') });
    g1.tech.war_horn = 1; // +8% к урону войны
    const now = Date.now();
    const war = {
      id: 'w1', attackerId: 'g1', defenderId: 'g2',
      declaredAt: now - 7 * 3600e3, startedAt: now - 7 * 3600e3,
      prepEndsAt: now - 3600e3, endsAt: now + 3600e3,
      declaredCost: config.WAR_DECLARE_COST_GOLD,
      damage: { g1: 0, g2: 0 }, warProgress: {}, battleLimits: {},
      recentAttackers: { g1: {}, g2: {} }, allies: [], battles: [],
    };
    g1.activeWar = war;
    g2.activeWar = war;
    const users = { a1: attacker, b1: defender };
    const publicState = (u) => ({ id: u.id });
    const withConflictRetry = async (id, fn) => fn(users[id]);
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.securityContext = { requestId: req.headers['x-request-id'] || null }; next(); });
    registerAllianceWarRoutes(app, {
      users,
      guilds: { g1, g2 },
      heroPower: () => 0,
      publicState,
      saveDataToDisk: () => {},
      withIdempotentResult: createRequestReplay({ withConflictRetry, publicState }),
      respondPersistError: (res, e) => res.status(500).json({ error: String(e?.message || e) }),
      findUser: async (id) => users[id] || null,
      requireServerBattleTeam: () => ({ ok: true, heroUids: ['h1'] }),
      buildPlayerBattleTeam: (u) => ({ ok: true, team: [{ name: u.id, stats: {}, maxHp: 100 }], heroUids: ['h1'] }),
      simulateBattle: () => ({ winner: 'A', powerA: 6000, powerB: 100, log: [{ targetSide: 'B', damage: 1000 }] }),
      applyBattleDmg: () => {},
    });
    const server = await listen(app);
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/alliance/war/attack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-request-id': 'raid-wh-1' },
        body: JSON.stringify({ userId: 'a1', targetUserId: 'b1' }),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      // 1000 базы × 1.05 (соло групповой бонус окна) × 1.08 (war_horn) = 1134.
      assert.equal(body.damage, Math.round(1000 * 1.05 * 1.08), 'war_horn +8% применён к урону войны');
      assert.equal(war.damage.g1, body.damage);
    } finally {
      server.close();
    }
  });
});

// ── Фикс 4: казна-стоимости зданий и техов ──

describe('казна тратит 4 ресурса на апгрейды (1.6.0)', () => {
  it('buildingUpgradeCost берёт три ресурса казны, без славы и без золота', () => {
    // 1.9.38 (аудит экономики): золото — валюта героев, здания альянса
    // оплачиваются деревом, камнем и железом, как и здания города.
    const cost = config.buildingUpgradeCost('council_hall', 2);
    assert.equal(cost.glory, undefined, 'старой славы в стоимости быть не должно');
    assert.equal(cost.gold, undefined, 'золота в прокачке альянса быть не должно');
    assert.ok(cost.wood > 0 && cost.stone > 0 && cost.iron > 0);
    assert.equal(cost.crystals, undefined, 'на низких уровнях алмазы не берём');
  });

  it('с высокого уровня здание требует ещё и алмазы', () => {
    const cheap = config.buildingUpgradeCost('council_hall', 4);
    const pricey = config.buildingUpgradeCost('council_hall', 6);
    assert.equal(cheap.crystals, undefined);
    assert.ok(pricey.crystals > 0, 'алмазы включаются с пятого уровня');
    // Алмазы растут линейно: экспонента на премиум-валюте сделала бы верхние
    // уровни недостижимыми.
    assert.ok(config.buildingUpgradeCost('council_hall', 7).crystals
      - pricey.crystals === pricey.crystals - config.buildingUpgradeCost('council_hall', 5).crystals);
  });

  it('techResourceCost масштабируется costScale', () => {
    const c1 = config.techResourceCost('war_drill', 1);
    const c2 = config.techResourceCost('war_drill', 2);
    assert.ok(c1.wood > 0 && c1.iron > 0);
    assert.ok(c2.wood > c1.wood, 'стоимость растёт с уровнем');
  });

  it('роут building/upgrade списывает все ресурсы казны и блочит при нехватке', async () => {
    const owner = mockUser('owner');
    owner.guildId = 'g1';
    const guild = alliance.ensureAllianceGuild(mockGuild('owner'));
    guild.gloryXp = 100000;
    // 1.9.35: улучшения стоят миллионы — казна в фикстуре подросла вместе с ними.
    guild.treasury = { wood: 10, stone: 9e8, iron: 9e8 }; // дерева мало
    const app = express();
    app.use(express.json());
    registerAllianceRoutes(app, {
      users: { owner },
      guilds: { g1: guild },
      heroPower: () => 0,
      publicState: (u) => ({ id: u.id }),
      saveDataToDisk: () => {},
      withIdempotentResult: createRequestReplay({
        withConflictRetry: async (id, fn) => fn({ owner }[id]),
        publicState: (u) => ({ id: u.id }),
      }),
      respondPersistError: (res, e) => res.status(500).json({ error: String(e?.message || e) }),
      BUILDINGS: alliance.BUILDINGS,
      TECH_TREE: alliance.TECH_TREE,
    });
    const server = await listen(app);
    try {
      const port = server.address().port;
      const denied = await fetch(`http://127.0.0.1:${port}/api/alliance/building/upgrade`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 'owner', buildingId: 'council_hall' }),
      });
      assert.equal(denied.status, 400);
      assert.equal((await denied.json()).missingResource, 'wood');
      // Пополняем дерево — апгрейд проходит и списывает все 4 ресурса.
      guild.treasury.wood = 9e8;
      const before = { ...guild.treasury };
      const ok = await fetch(`http://127.0.0.1:${port}/api/alliance/building/upgrade`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 'owner', buildingId: 'council_hall' }),
      });
      assert.equal(ok.status, 200);
      const cost = config.buildingUpgradeCost('council_hall', 2);
      assert.equal(guild.treasury.wood, before.wood - cost.wood);
      assert.equal(guild.treasury.stone, before.stone - cost.stone);
      assert.equal(guild.treasury.iron, before.iron - cost.iron);
    } finally {
      server.close();
    }
  });
});

// ── Фиксы 5/10: награды босса и dailyLimit ──

describe('publicAlliance boss — rewards × ECON_SCALE и dailyLimit из конфига (1.6.0/1.8.0)', () => {
  it('rewards совпадают с kill-формулой 1.8.0, dailyLimit = GUILD_BOSS_DAILY_MAX', () => {
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const pub = alliance.publicAlliance(guild, { u1: mockUser() }, () => 0);
    assert.equal(pub.boss.rewards.gold, (2000 + guild.boss.level * 800) * ECON_SCALE);
    assert.equal(pub.boss.rewards.crystals, 15 + guild.boss.level * 3);
    assert.equal(pub.boss.rewards.bloodRubies, 20 + guild.boss.level * 5);
    assert.equal(pub.boss.dailyLimit, config.GUILD_BOSS_DAILY_MAX);
    assert.equal(config.GUILD_BOSS_DAILY_MAX, 5);
  });
});

// ── Фикс 7: детерминированный seed боя с боссом ──

describe('guild boss attack — детерминированный seed и battleLogHash (1.6.0)', () => {
  it('seed строится из requestId, в ответе есть battleLogHash', async () => {
    // Пин даты внутри активного окна рейд-цикла (EPOCH + 1 день): иначе тест
    // календарно зависит от реальной недели — вне окна 4/7 дней босс неактивен (409).
    const realNow = Date.now;
    Date.now = () => Date.UTC(2026, 6, 13, 12, 0, 0);
    try {
    const user = mockUser('u1');
    user.guildId = 'g1';
    user.battleTeam = ['h1'];
    user.heroes = [{ uid: 'h1', name: 'h1' }];
    user.guildBossStats = { lastAt: 0, dailyCount: 0, dailyDate: '' };
    const guild = alliance.ensureAllianceGuild({
      ...mockGuild('u1'),
      boss: {
        level: 1, name: 'Boss', icon: '👹', cycle: 0,
        startsAt: Date.now() - 1000, endsAt: Date.now() + 3600e3,
        maxHp: 1000000, hp: 1000000, damageLog: {}, defeatedCount: 0, active: true,
      },
    });
    const seeds = [];
    const publicState = (u) => ({ id: u.id });
    const withConflictRetry = async (id, fn) => fn({ u1: user }[id]);
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.securityContext = { requestId: req.headers['x-request-id'] || null }; next(); });
    registerGuildRoutes(app, {
      users: { u1: user },
      guilds: { g1: guild },
      ac: { runAntiAbuseChecks: () => {}, chargeResources: () => ({ ok: true }), applyResourceChange: (u, deltas) => { u.resources.gold += deltas.gold || 0; } },
      heroPower: () => 0,
      publicState,
      saveDataToDisk: () => {},
      respondPersistError: (res, e) => res.status(500).json({ error: String(e?.message || e) }),
      withConflictRetry,
      withIdempotentResult: createRequestReplay({ withConflictRetry, publicState }),
      findUser: async () => null,
      squadPowerFor: () => 0,
      applyPassiveIncome: () => {},
      requireServerBattleTeam: () => ({ ok: true, heroUids: ['h1'] }),
      buildPlayerBattleTeam: () => ({ ok: true, team: [{ name: 'h1', stats: {}, maxHp: 100 }], heroUids: ['h1'] }),
      simulateBattle: (_a, _b, _c, opts) => { seeds.push(opts?.seed); return { winner: 'A', powerA: 100, powerB: 50, log: [] }; },
      applyBattleDmg: () => {},
      grantBossChestDrop: () => null,
    });
    const server = await listen(app);
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/guild/boss/attack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-request-id': 'boss-seed-1' },
        body: JSON.stringify({ userId: 'u1' }),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(seeds[0], 'guild_boss_u1_boss-seed-1', 'seed детерминирован requestId');
      assert.ok(body.battleLogHash, 'battleLogHash в ответе');
    } finally {
      server.close();
    }
    } finally {
      Date.now = realNow;
    }
  });
});

// ── Фикс 8: TTL help-заявок ──

describe('help-заявки — TTL 24ч и снятие завершённых (1.6.0)', () => {
  it('протухшие заявки (>24ч) вычищаются, клики по ним не проходят', () => {
    const owner = mockUser('owner');
    const helper = mockUser('helper');
    const guild = alliance.ensureAllianceGuild(mockGuild('owner'));
    guild.members.push('helper');
    const stale = alliance.createHelpRequest(owner, 'building', 'constructionQueue');
    stale.createdAt = Date.now() - 25 * 3600 * 1000;
    guild.helpRequests = [stale];
    const result = alliance.clickHelp(helper, guild, { owner, helper });
    assert.equal(result.helped, 0, 'протухшая заявка не хелпится');
    assert.equal(guild.helpRequests.length, 0, 'заявка вычищена');
  });

  it('заявка снимается, когда здание владельца уже завершено', () => {
    const owner = mockUser('owner');
    const helper = mockUser('helper');
    const guild = alliance.ensureAllianceGuild(mockGuild('owner'));
    guild.members.push('helper');
    // Нет constructionQueue — строительство завершено, заявка мёртвая.
    alliance.pushHelpRequest(owner, guild, 'building', 'constructionQueue');
    const result = alliance.clickHelp(helper, guild, { owner, helper });
    assert.equal(result.helped, 0);
    assert.equal(guild.helpRequests.length, 0, 'мёртвая заявка снята');
  });
});

// ── Фикс 9 + механика C: резолв войны обеих сторон и награды ──

describe('войны — резолв обеих сторон и награды (1.6.0)', () => {
  function mkWarringGuilds() {
    const g1 = alliance.ensureAllianceGuild({ ...mockGuild('a1'), id: 'g1', ownerId: 'a1', members: ['a1'] });
    const g2 = alliance.ensureAllianceGuild({ ...mockGuild('d1'), id: 'g2', ownerId: 'd1', members: ['d1'] });
    const war = {
      id: 'w1', attackerId: 'g1', defenderId: 'g2',
      startedAt: Date.now() - 49 * 3600e3, endsAt: Date.now() - 1000,
      points: { g1: 100, g2: 40 }, battles: [],
    };
    g1.activeWar = war;
    g2.activeWar = war;
    return { g1, g2, war };
  }

  it('publicAlliance резолвит ОБЕ стороны, победитель получает славу и сундук', () => {
    const { g1, g2 } = mkWarringGuilds();
    const users = { a1: mockUser('a1'), d1: mockUser('d1') };
    alliance.publicAlliance(g1, users, () => 0, { guilds: { g1, g2 } });
    assert.equal(g1.activeWar, null, 'победитель резолвнут');
    assert.equal(g2.activeWar, null, 'проигравший тоже резолвнут — не висит в войне');
    assert.equal(g1.gloryXp, config.WAR_WIN_GLORY, 'слава за победу');
    assert.ok(g1.chests.some((c) => c.reason === 'war_victory'), 'сундук победителя');
    assert.ok(g2.chests.some((c) => c.reason === 'war_defeat'), 'утешительный сундук');
    assert.equal(g1.warHistory.at(-1).winnerId, 'g1');
    assert.equal(g2.warHistory.at(-1).winnerId, 'g1');
  });

  it('повторный резолв не дублирует награды и историю', () => {
    const { g1, g2, war } = mkWarringGuilds();
    alliance.resolveWarIfEnded(g1, { g1, g2 });
    const chestsAfterFirst = g1.chests.length;
    const gloryAfterFirst = g1.gloryXp;
    // Имитация stale-копии войны на другом инстансе.
    g1.activeWar = war;
    g2.activeWar = war;
    alliance.resolveWarIfEnded(g2, { g1, g2 });
    assert.equal(g1.chests.length, chestsAfterFirst, 'сундуки не продублированы');
    assert.equal(g1.gloryXp, gloryAfterFirst, 'слава не продублирована');
    assert.equal(g1.warHistory.filter((w) => w.id === war.id).length, 1, 'одна запись в истории');
  });
});

// ── Механика A: звёзды активности ──

describe('звёзды активности (1.6.0)', () => {
  it('бой/босс/донат дают по звезде в день, кап 3', () => {
    const user = mockUser();
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const guilds = { g1: guild };
    user.guildId = 'g1';
    alliance.awardAllianceActivity(user, 'pve_win', guilds, 'g1');
    assert.equal(user.allianceActivity.stars, 1, 'звезда за бой');
    alliance.awardAllianceActivity(user, 'pvp_win', guilds, 'g1');
    assert.equal(user.allianceActivity.stars, 1, 'вторая боевая победа в тот же день не даёт звезду');
    alliance.awardAllianceActivity(user, 'boss_hit', guilds, 'g1');
    assert.equal(user.allianceActivity.stars, 2, 'звезда за босса/осаду');
    // 1.9.32: звезда за вклад — теперь за ресурсы в казну, славы прокачки нет.
    user.resources = { gold: 1000, wood: 0, stone: 0, iron: 0, crystals: 0 };
    alliance.donateTreasury(user, guild, { gold: 1000 });
    assert.equal(user.allianceActivity.stars, 3, 'звезда за вклад в казну');
    alliance.clickHelp(user, guild, {});
    assert.ok(user.allianceActivity.stars <= 3, 'кап 3 звезды в день');
    assert.equal(user.allianceActivity.weekStars, 3);
    assert.equal(guild.activity.stars, 3, 'звёзды капают в общий счётчик альянса');
    assert.ok(user.allianceActivity.lastSeenAt > 0);
  });

  it('новый день сбрасывает дневные звёзды, недельные сохраняются', () => {
    const user = mockUser();
    const guild = alliance.ensureAllianceGuild(mockGuild());
    user.guildId = 'g1';
    alliance.awardAllianceActivity(user, 'pve_win', { g1: guild }, 'g1');
    // «Вчера»: сдвигаем dayKey назад — следующее начисление открывает новый день.
    user.allianceActivity.dayKey = '2000-01-01';
    alliance.awardAllianceActivity(user, 'pve_win', { g1: guild }, 'g1');
    assert.equal(user.allianceActivity.stars, 1, 'дневной счётчик сброшен');
    assert.equal(user.allianceActivity.weekStars, 2, 'недельный накоплен');
  });

  it('CAS-retry (sharedApplied) не дублирует общий счётчик альянса', () => {
    const user = mockUser();
    const guild = alliance.ensureAllianceGuild(mockGuild());
    user.guildId = 'g1';
    alliance.awardAllianceActivity(user, 'pve_win', { g1: guild }, 'g1');
    const guildStars = guild.activity.stars;
    // Профиль откачен (свежая копия), повтор op с sharedApplied:
    const freshUser = mockUser();
    freshUser.guildId = 'g1';
    alliance.awardAllianceActivity(freshUser, 'pve_win', { g1: guild }, 'g1', { sharedApplied: true });
    assert.equal(freshUser.allianceActivity.stars, 1, 'user-side звезда восстановлена');
    assert.equal(guild.activity.stars, guildStars, 'общий счётчик без дубля');
  });

  it('publicAlliance отдаёт activity-контракт для фронта', () => {
    const user = mockUser('u1');
    const guild = alliance.ensureAllianceGuild(mockGuild('u1'));
    user.guildId = 'g1';
    alliance.awardAllianceActivity(user, 'pve_win', { g1: guild }, 'g1');
    const pub = alliance.publicAlliance(guild, { u1: user }, () => 0, { forUserId: 'u1' });
    assert.equal(pub.activity.myStars, 1);
    assert.equal(pub.activity.myToday, 1);
    assert.equal(pub.activity.totalStars, 1);
    assert.equal(pub.activity.target, config.ACTIVITY_WEEK_TARGET);
    assert.equal(pub.activity.chestClaimed, false);
    assert.deepEqual(pub.activity.members, [{
      userId: 'u1',
      stars: 1,
      weekStars: 1,
      starsToday: 1,
      lastSeenAt: user.allianceActivity.lastSeenAt,
    }]);
  });

  it('клейм недельного сундука: гейты, идемпотентность, сундук всем, TTL до конца недели', async () => {
    const owner = mockUser('owner');
    owner.guildId = 'g1';
    const officer = mockUser('officer');
    officer.guildId = 'g1';
    const recruit = mockUser('recruit');
    recruit.guildId = 'g1';
    const guild = alliance.ensureAllianceGuild({ ...mockGuild('owner'), members: ['owner', 'officer', 'recruit'] });
    guild.memberRoles.officer = 'officer';
    guild.memberRoles.recruit = 'recruit';
    const users = { owner, officer, recruit };
    const publicState = (u) => ({ id: u.id });
    const withConflictRetry = async (id, fn) => fn(users[id]);
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.securityContext = { requestId: req.headers['x-request-id'] || null }; next(); });
    registerAllianceRoutes(app, {
      users,
      guilds: { g1: guild },
      heroPower: () => 0,
      publicState,
      saveDataToDisk: () => {},
      withIdempotentResult: createRequestReplay({ withConflictRetry, publicState }),
      respondPersistError: (res, e) => res.status(500).json({ error: String(e?.message || e) }),
    });
    const server = await listen(app);
    const port = server.address().port;
    const claim = (userId, requestId, tierId = null) => fetch(`http://127.0.0.1:${port}/api/alliance/activity/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(requestId ? { 'x-request-id': requestId } : {}) },
      body: JSON.stringify({ userId, ...(tierId ? { tierId } : {}) }),
    });
    try {
      // Цель не достигнута — 400 ACTIVITY_NOT_READY.
      let res = await claim('owner', 'act-0');
      assert.equal(res.status, 400);
      assert.equal((await res.json()).code, 'ACTIVITY_NOT_READY');
      guild.activity.stars = guild.activity.target;
      // Рекрут — 403 (1.8.0: код ACTIVITY_NOT_MANAGER).
      res = await claim('recruit', 'act-1');
      assert.equal(res.status, 403);
      assert.equal((await res.json()).code, 'ACTIVITY_NOT_MANAGER');
      // 1.8.0: офицер тоже может клеймить — 200, сундук в общих сундуках альянса.
      res = await claim('officer', 'act-2');
      assert.equal(res.status, 200);
      const body = await res.json();
      // 1.9.22: сундуков на неделе три (бронза/серебро/золото). Без указания
      // порога отдаётся самый старший доступный — на полной цели это золото,
      // и его награда совпадает с прежним единственным сундуком.
      const chest = guild.chests.find((c) => c.reason === 'activity_week_gold');
      assert.ok(chest, 'сундук активности создан');
      assert.equal(chest.rewards.gold, 1500 * ECON_SCALE);
      // 1.8.0: TTL сундука — до конца недели, а не стандартные сутки.
      assert.equal(chest.expiresAt, alliance.activityWeekEndAt(), 'сундук живёт до конца недели');
      assert.ok(chest.expiresAt > Date.now() + config.ALLIANCE_CHEST_TTL_MS || alliance.activityWeekEndAt() - Date.now() <= config.ALLIANCE_CHEST_TTL_MS, 'TTL не короче остатка недели');
      assert.equal(body.alliance.activity.chestClaimed, true);
      // Тот же порог второй раз — 400 ACTIVITY_CLAIMED (журнал порогов).
      res = await claim('owner', 'act-3', 'gold');
      assert.equal(res.status, 400);
      assert.equal((await res.json()).code, 'ACTIVITY_CLAIMED');
      // Соседние пороги при этом ещё открыты — это и есть смысл трёх сундуков.
      res = await claim('owner', 'act-4', 'silver');
      assert.equal(res.status, 200);
      // Replay тем же requestId — кэшированный 200 без второго сундука.
      res = await claim('officer', 'act-2');
      assert.equal(res.status, 200);
      assert.equal(guild.chests.filter((c) => c.reason === 'activity_week_gold').length, 1, 'золотой сундук один');
    } finally {
      server.close();
    }
  });
});

// ── Механика B: бонусы уровней ──

describe('бонусы уровня альянса (1.6.0)', () => {
  it('таблица 1..20 монотонна и клампится', () => {
    assert.equal(config.ALLIANCE_LEVEL_BENEFITS.length, 20);
    for (let i = 1; i < 20; i += 1) {
      const prev = config.ALLIANCE_LEVEL_BENEFITS[i - 1];
      const cur = config.ALLIANCE_LEVEL_BENEFITS[i];
      assert.ok(cur.maxMembers > prev.maxMembers, 'maxMembers растёт');
      assert.ok(cur.combatPct > prev.combatPct, 'combatPct растёт');
      assert.ok(cur.incomePct > prev.incomePct, 'incomePct растёт');
    }
    assert.equal(config.levelBenefitsFor(0).level, 1, 'кламп снизу');
    assert.equal(config.levelBenefitsFor(99).level, 20, 'кламп сверху');
  });

  it('уровень реально усиливает: combat bonus и лимит членов', () => {
    const guild = alliance.ensureAllianceGuild(mockGuild());
    guild.buildings.barracks = 1;
    const bonus1 = alliance.allianceCombatBonus(guild);
    guild.level = 10; // +9% от уровня
    const bonus10 = alliance.allianceCombatBonus(guild);
    assert.equal(bonus10 - bonus1, 9, 'combatPct уровня применён');
    assert.equal(alliance.maxMembersForAlliance({ ...guild, level: 1, buildings: { council_hall: 1 } }), 20);
    assert.equal(alliance.maxMembersForAlliance({ ...guild, level: 10, buildings: { council_hall: 1 } }), 29);
  });

  it('publicAlliance.benefits — таблица с флагом current', () => {
    const guild = alliance.ensureAllianceGuild(mockGuild());
    guild.level = 3;
    const pub = alliance.publicAlliance(guild, { u1: mockUser() }, () => 0);
    assert.equal(pub.benefits.length, 20);
    assert.equal(pub.benefits.filter((b) => b.current).length, 1);
    assert.equal(pub.benefits.find((b) => b.current).level, 3);
    const row = pub.benefits[0];
    assert.deepEqual(Object.keys(row).sort(), ['combatPct', 'current', 'incomePct', 'level', 'maxMembers']);
  });
});

// ── harvest_rite: единый множитель дохода (экран == начисление) ──

describe('allianceIncomeMultFor — единая точка альянс-бонуса к доходу', () => {
  it('уровни harvest_rite 1/3/5 дают ×1.03/×1.09/×1.15', () => {
    const guild = alliance.ensureAllianceGuild(mockGuild());
    guild.level = 1; // изолируем tech от бонуса уровня (level 1 → +0%)
    const guilds = { g1: guild };
    const user = mockUser();
    user.guildId = 'g1';
    guild.tech.harvest_rite = 1;
    assert.ok(Math.abs(alliance.allianceIncomeMultFor(user, guilds) - 1.03) < 1e-9);
    guild.tech.harvest_rite = 3;
    assert.ok(Math.abs(alliance.allianceIncomeMultFor(user, guilds) - 1.09) < 1e-9);
    guild.tech.harvest_rite = 5;
    assert.ok(Math.abs(alliance.allianceIncomeMultFor(user, guilds) - 1.15) < 1e-9);
  });

  it('гильдия не в памяти / нет гильдии / нет user → 1.0 без throw', () => {
    const user = mockUser();
    assert.equal(alliance.allianceIncomeMultFor(user, {}), 1, 'без guildId');
    user.guildId = 'missing';
    assert.equal(alliance.allianceIncomeMultFor(user, {}), 1, 'гильдия не загружена');
    assert.equal(alliance.allianceIncomeMultFor(user, null), 1, 'guilds = null');
    assert.equal(alliance.allianceIncomeMultFor(null, { g1: {} }), 1, 'user = null');
  });

  it('чистый читатель: не мутирует guild blob на read-пути', () => {
    const guild = mockGuild();
    delete guild.tech; // «сырая» гильдия без ленивых полей
    const user = mockUser();
    user.guildId = 'g1';
    const mult = alliance.allianceIncomeMultFor(user, { g1: guild });
    assert.equal(mult, 1);
    assert.equal(guild.tech, undefined, 'ensureAllianceGuild на read-пути не зовётся');
  });
});

describe('territory — альянс-бонус к добыче шахт', () => {
  const { settleTerritory, calcTerritoryPassivePerSec } = require('../territory');
  const HOUR = 3600e3;
  const RATE_T1 = 10000; // шахта ур.1: 40000 за 4ч → 10000/час

  function makeHelpers(allianceMult) {
    return {
      getVipTier: () => ({ bonusIncome: 0 }),
      getResearchEffect: () => 0,
      woodCapFor: () => 1e9,
      stoneCapFor: () => 1e9,
      normalizeUserResources: (u) => { u.resources = u.resources || {}; },
      normalizeResourceKey: (k) => k,
      ...(allianceMult != null ? { getAllianceIncomeMult: () => allianceMult } : {}),
    };
  }

  function mkMineUser(now) {
    return {
      id: 'u1',
      castleLevel: 2, // autoPct 0.22
      createdAt: now - 30 * 24 * HOUR,
      resources: { gold: 0, wood: 1e9, stone: 1e9, iron: 0 },
      territory: { gold_0: { claimed: true, claimedAt: now - 2 * HOUR, resType: 'gold' } },
      territorySlots: { gold: 2, wood: 2, stone: 2, iron: 2 },
    };
  }

  it('settleTerritory: автосбор ×1.03 при harvest_rite=1', () => {
    const now = Date.now();
    const r = settleTerritory(mkMineUser(now), now, makeHelpers(1.03));
    // gross = 2ч × 10000 × 1.03 = 20600; auto = floor(20600 × 0.22) = 4532.
    assert.equal(r.autoTotal, 4532);
    const base = settleTerritory(mkMineUser(now), now, makeHelpers());
    assert.equal(base.autoTotal, 4400, 'база без множителя: 20000 × 0.22');
  });

  it('calcTerritoryPassivePerSec: превью ×1.03, совпадает с начислением', () => {
    const now = Date.now();
    const withBonus = calcTerritoryPassivePerSec(mkMineUser(now), makeHelpers(1.03));
    const base = calcTerritoryPassivePerSec(mkMineUser(now), makeHelpers());
    assert.ok(Math.abs(withBonus.gold / base.gold - 1.03) < 1e-9, 'превью = база × 1.03');
  });

  it('helpers без getAllianceIncomeMult (старые фикстуры) → множитель 1.0', () => {
    const now = Date.now();
    const r = settleTerritory(mkMineUser(now), now, makeHelpers());
    assert.equal(r.autoTotal, 4400, 'поведение прежнее, без throw');
  });
});

describe('harvest_rite: прокачка сразу видна в доходе (один инстанс)', () => {
  async function makeIncomeServer() {
    const owner = mockUser('owner');
    owner.guildId = 'g1';
    const guild = alliance.ensureAllianceGuild(mockGuild('owner'));
    guild.level = 1;
    guild.treasury = { gold: 9e8, wood: 9e8, stone: 9e8, iron: 9e8 };
    const users = { owner };
    const guilds = { g1: guild };
    // publicState мимикрирует серверную композицию: базовый доход зданий
    // (здесь фиксированная база — настоящий calcIncome живёт в неподнимаемом
    // в тестах server.js) × тот же allianceIncomeMultFor поверх того же
    // in-memory guilds, который мутирует роут прокачки.
    const BASE_INCOME = { gold: 1000, wood: 800, stone: 600, iron: 200 };
    const publicIncome = () => {
      const mult = alliance.allianceIncomeMultFor(owner, guilds);
      return Object.fromEntries(Object.entries(BASE_INCOME).map(([k, v]) => [k, v * mult]));
    };
    const publicState = (u) => ({ id: u.id });
    const withConflictRetry = async (id, fn) => fn(users[id]);
    const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.securityContext = { requestId: req.headers['x-request-id'] || null };
      next();
    });
    registerAllianceRoutes(app, {
      users,
      guilds,
      heroPower: () => 0,
      publicState,
      saveDataToDisk: () => {},
      withIdempotentResult,
      respondPersistError: (res, e) => res.status(500).json({ error: String((e && e.message) || e) }),
      BUILDINGS: alliance.BUILDINGS,
      TECH_TREE: alliance.TECH_TREE,
    });
    const server = await listen(app);
    return { server, guild, publicIncome };
  }

  it('прокачал harvest_rite → доход сразу ×1.03 (экран == начисление)', async () => {
    const { server, guild, publicIncome } = await makeIncomeServer();
    try {
      const before = publicIncome();
      assert.equal(before.gold, 1000, 'до прокачки бонуса нет');
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/alliance/tech/upgrade`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-request-id': 'hr-1' },
        body: JSON.stringify({ userId: 'owner', techId: 'harvest_rite' }),
      });
      assert.equal(res.status, 200);
      assert.equal(guild.tech.harvest_rite, 1);
      // Роут ещё и начисляет альянсу XP за улучшение (уровень растёт, а с ним
      // и incomePct уровня) — поэтому эталон считаем через независимо
      // проверенный allianceIncomeBonusPct, а не жёсткие 1.03.
      const pct = alliance.allianceIncomeBonusPct(guild);
      assert.ok(pct >= 3, `минимум +3% от harvest_rite=1 (сейчас ${pct}%, уровень ${guild.level})`);
      const after = publicIncome();
      assert.ok(Math.abs(after.gold - 1000 * (1 + pct / 100)) < 1e-9,
        'доход сразу отражает прокачку на том же in-memory guilds');
      assert.ok(after.gold > before.gold, 'доход вырос');
    } finally {
      server.close();
    }
  });
});
