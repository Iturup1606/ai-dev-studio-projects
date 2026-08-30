// Аудит 1-9: kill-раздача гильд-босса раньше тянула профиль КАЖДОГО участника
// damageLog отдельным findUser (до 50 round-trip'ов KV на одно убийство), а
// сохраняла чужие профили общим saveDataToDisk со stale-копии (откат чужого
// прогресса, §18). Фикс: одна батч-загрузка loadUsersByIds + сохранение через
// saveSecondaryUser (CAS + идемпотентный reapply), батчами по 25.
// Run: node --test tests/guild-boss-kill-batch.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const storage = require('../storage');
const { registerGuildRoutes } = require('../routes/guild');
const { simulateBattle } = require('../combat-engine');
const { createRequestReplay } = require('../request-replay');
const { applyResourceChange } = require('../anti-cheat/resource-ledger');
const { ECON_SCALE } = require('../economy');
const alliance = require('../alliance');

const RAID_BOSS_CYCLE_MS = 7 * 24 * 60 * 60 * 1000;
const RAID_BOSS_ACTIVE_MS = 4 * 24 * 60 * 60 * 1000;
const RAID_BOSS_EPOCH = Date.UTC(2026, 6, 12);

// Босс активен 4 дня из 7-дневного цикла — фиксируем «сейчас» в активном окне,
// как в guild-boss-attack.test.js.
const FIXED_NOW = RAID_BOSS_EPOCH + 24 * 60 * 60 * 1000;
const RealDate = Date;
class FixedDate extends RealDate {
  constructor(...args) { super(...(args.length ? args : [FIXED_NOW])); }
  static now() { return FIXED_NOW; }
}
global.Date = FixedDate;

function mkBoss(level = 3) {
  const cycle = Math.max(0, Math.floor((Date.now() - RAID_BOSS_EPOCH) / RAID_BOSS_CYCLE_MS));
  const startsAt = RAID_BOSS_EPOCH + cycle * RAID_BOSS_CYCLE_MS;
  return {
    level,
    name: 'Вархан, Кровавый Колосс',
    icon: '/images/alliance/boss/varkhan-battle.webp',
    cycle,
    startsAt,
    endsAt: startsAt + RAID_BOSS_ACTIVE_MS,
    maxHp: 10000000,
    hp: 10, // добивается одним ударом
    damageLog: {},
    defeatedCount: 0,
  };
}

function mkUser(id) {
  return {
    id,
    firstName: 'Tester',
    resources: { gold: 0, crystals: 0 },
    buildings: { kazarma: { level: 1 } },
    heroes: ['h1', 'h2', 'h3'].map((uid) => ({ uid: `${id}_${uid}`, name: uid })),
    battleTeam: [`${id}_h1`, `${id}_h2`, `${id}_h3`],
    territory: {},
    guildId: 'g1',
    guildBossStats: { lastAt: 0, dailyCount: 0, dailyDate: '' },
    allianceActivity: { dayKey: '', stars: 0, kinds: {}, weekKey: '', weekStars: 0, lastSeenAt: Date.now() },
  };
}

function mkGuild(owner) {
  const guild = {
    id: 'g1',
    name: 'Test Guild',
    icon: '🛡️',
    ownerId: owner.id,
    members: [owner.id],
    createdAt: Date.now(),
    level: 1,
    gloryXp: 0,
    buildings: { council_hall: 1, barracks: 1, treasury: 1, academy: 1 },
    tech: {},
    memberRoles: { [owner.id]: 'magister' },
    memberStats: { [owner.id]: { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() } },
    applications: [],
    treasury: { gold: 0, wood: 0, stone: 0, iron: 0 },
    helpRequests: [],
    chests: [],
    activeWar: null,
    warHistory: [],
    boss: mkBoss(),
  };
  return alliance.ensureAllianceGuild(guild);
}

// Харнес: реальный express + registerGuildRoutes. kv — «хранилище» профилей,
// чьи запросы не попадали на этот инстанс; батч-загрузка стубится шпионом на
// storage.loadUsersByIds, сохранение — фейком saveSecondaryUser с CAS-
// семантикой server.js (первая попытка по users-карте, при конфликте —
// свежая копия из kv + reapply).
function mkApp(user, guild, { kv = {}, conflictIds = new Set() } = {}) {
  const users = { [user.id]: user };
  const saves = [];
  const findUserCalls = [];
  const secondarySaves = [];
  const batchCalls = [];
  const publicState = (u) => ({ id: u.id });
  const withConflictRetry = async (id, fn) => fn(users[id]);
  const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });

  // Шпион батч-загрузки: отдаёт КОПИИ профилей из «KV» (реальный mget+parse
  // тоже возвращает новые объекты — мутация копии не трогает хранилище)
  // и помнит каждый вызов.
  const realLoadUsersByIds = storage.loadUsersByIds;
  storage.loadUsersByIds = async (ids) => {
    batchCalls.push([...ids]);
    const out = {};
    for (const id of ids) if (kv[id]) out[id] = JSON.parse(JSON.stringify(kv[id]));
    return out;
  };

  // CAS-фейк saveSecondaryUser (семантика server.js): без конфликта — запись
  // текущей users-копии; при конфликте — свежая копия из kv БЕЗ награды,
  // reapply накладывает её заново (именно это лечит stale-запись).
  const saveSecondaryUser = (id, reapply) => {
    if (conflictIds.has(id)) {
      const fresh = JSON.parse(JSON.stringify(kv[id]));
      users[id] = fresh;
      if (typeof reapply === 'function') reapply(fresh);
      secondarySaves.push({ id, retried: true });
      return Promise.resolve({ ok: true, retried: true });
    }
    secondarySaves.push({ id, retried: false });
    return Promise.resolve({ ok: true });
  };

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.securityContext = { requestId: req.headers['x-request-id'] || null };
    next();
  });
  registerGuildRoutes(app, {
    users,
    guilds: { [guild.id]: guild },
    ac: {
      runAntiAbuseChecks: () => {},
      applyResourceChange: (u, deltas, ctx) => applyResourceChange(u, deltas, ctx || {}),
    },
    heroPower: () => 100,
    publicState,
    saveDataToDisk: (...ids) => { saves.push(ids); },
    respondPersistError: (res, e) => res.status(500).json({ error: String(e && e.message || e) }),
    withConflictRetry,
    withIdempotentResult,
    findUser: async (uid) => {
      findUserCalls.push(uid);
      if (users[uid]) return users[uid];
      if (kv[uid]) { users[uid] = kv[uid]; return users[uid]; }
      return null;
    },
    saveSecondaryUser,
    squadPowerFor: () => 0,
    applyPassiveIncome: () => {},
    requireServerBattleTeam: (u) => {
      const uids = u.battleTeam || [];
      if (!uids.length) return { ok: false, status: 400, error: 'no team', code: 'TEAM_EMPTY' };
      return { ok: true, heroUids: [...uids] };
    },
    buildPlayerBattleTeam: (u, { heroUids } = {}) => {
      const team = (heroUids || [])
        .map((uid) => u.heroes.find((h) => h.uid === uid))
        .filter(Boolean)
        .map((h) => ({
          name: h.name,
          stats: { str: 100000, int: 20, sta: 45, agi: 25, acc: 25 },
          maxHp: 800,
          role: 'warrior',
          level: 10,
          skills: [],
        }));
      if (!team.length) return { ok: false, status: 400, error: 'no heroes selected' };
      return { ok: true, team, heroUids };
    },
    simulateBattle,
    applyBattleDmg: () => {},
    grantBossChestDrop: () => null,
  });
  app.locals.saves = saves;
  app.locals.findUserCalls = findUserCalls;
  app.locals.secondarySaves = secondarySaves;
  app.locals.batchCalls = batchCalls;
  app.locals.users = users;
  app.locals.restoreStorage = () => { storage.loadUsersByIds = realLoadUsersByIds; };
  return app;
}

async function attack(app, body, headers = {}) {
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/guild/boss/attack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ userId: 'u1', ...body }),
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

test('kill-раздача: получатели грузятся ОДНИМ батчем и сохраняются через saveSecondaryUser', async () => {
  const user = mkUser('u1');
  const guild = mkGuild(user);
  // Пять участников рейда только в «KV» — раньше каждый стоил round-trip.
  const kv = {};
  const dmg = { u2: 5000, u3: 3000, u4: 1000, u5: 500, u6: 100 };
  for (const uid of Object.keys(dmg)) {
    kv[uid] = mkUser(uid);
    guild.members.push(uid);
    guild.memberStats[uid] = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
  }
  guild.boss.damageLog = { ...dmg };
  const app = mkApp(user, guild, { kv });
  try {
    const { status, body } = await attack(app, {});
    assert.equal(status, 200);
    assert.equal(body.defeated, true, 'босс добит');

    // ОДИН батч-вызов на всех получателей, findUser за ними не ходил.
    assert.equal(app.locals.batchCalls.length, 1, `ожидался 1 батч, было ${app.locals.batchCalls.length}`);
    assert.deepEqual(
      [...app.locals.batchCalls[0]].sort(),
      ['u2', 'u3', 'u4', 'u5', 'u6'],
      'батч накрывает всех получателей разом',
    );
    assert.equal(app.locals.findUserCalls.length, 0, 'поштучный findUser за получателями не вызывался');

    // Каждый получатель сохранён через CAS (saveSecondaryUser), не общим saveDataToDisk.
    const savedIds = app.locals.secondarySaves.map((s) => s.id).sort();
    assert.deepEqual(savedIds, ['u2', 'u3', 'u4', 'u5', 'u6'], 'все получатели ушли через saveSecondaryUser');
    const lastSave = app.locals.saves.at(-1) || [];
    assert.ok(lastSave.includes('u1'), 'атакующий сохранён общим saveDataToDisk');
    for (const uid of Object.keys(dmg)) {
      assert.ok(!lastSave.includes(uid), `${uid} не дублируется в saveDataToDisk — уже сохранён через CAS`);
    }

    // Награды начислены по местам: u2 топ-1 ×1.5, u3/u4 топ-2-3 ×1.25, u5/u6 база.
    // Проверяем копии в users-карте — именно они ушли в CAS-запись (в проде
    // saveSecondaryUser пишет users[id] через storage.saveUser).
    const paid = app.locals.users;
    const base = body.rewardAll;
    assert.equal(paid.u2.resources.gold, Math.round(base.gold * 1.5), 'топ-1 +50%');
    assert.equal(paid.u3.resources.gold, Math.round(base.gold * 1.25), 'топ-2 +25%');
    assert.equal(paid.u5.resources.gold, base.gold, 'остальные — базовая награда');
    assert.ok(paid.u6.resources.crystals > 0, 'алмазы начислены');
  } finally {
    app.locals.restoreStorage();
  }
});

test('kill-раздача при CAS-конфликте: reapply накладывает награду на свежую копию ровно один раз', async () => {
  const user = mkUser('u1');
  const guild = mkGuild(user);
  const kv = { u2: mkUser('u2') };
  kv.u2.resources.gold = 777; // у игрока был свой прогресс — не должен сгореть
  guild.members.push('u2');
  guild.memberStats.u2 = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
  guild.boss.damageLog = { u2: 5000 };
  const app = mkApp(user, guild, { kv, conflictIds: new Set(['u2']) });
  try {
    const { status, body } = await attack(app, {});
    assert.equal(status, 200);
    assert.equal(body.defeated, true);
    const save = app.locals.secondarySaves.find((s) => s.id === 'u2');
    assert.ok(save?.retried, 'конфликт пошёл по ветке свежая-копия + reapply');
    // Награда u2 (топ-1 ×1.5) применена к свежей копии ровно один раз, поверх
    // его собственного золота — stale-запись прогресс не откатила.
    const fresh = app.locals.users.u2;
    assert.equal(fresh.resources.gold, 777 + Math.round(body.rewardAll.gold * 1.5), 'награда один раз поверх свежей копии');
  } finally {
    app.locals.restoreStorage();
  }
});
