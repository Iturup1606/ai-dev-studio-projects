// Аудит 3-1: kill-награды гильд-босса начислялись прямым `m.resources.crystals +=`
// мимо anti-cheat ledger — без аудит-записи и с обходом единого дневного капа
// алмазов (capRewardCrystals, 500/день). Фикс: выдача через ac.applyResourceChange
// (actionType 'guild_boss_kill') + кап у каждого получателя; reapply в
// saveSecondaryUser и CAS-retry атакующего не дублируют выдачу.
// Run: node --test tests/guild-boss-kill-ledger.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const storage = require('../storage');
const { registerGuildRoutes } = require('../routes/guild');
const { simulateBattle } = require('../combat-engine');
const { createRequestReplay } = require('../request-replay');
const { createConflictRetry } = require('../save-retry');
const { applyResourceChange } = require('../anti-cheat/resource-ledger');
const { economyDayKey, ECON_DAY_CRYSTAL_CAP_TOTAL } = require('../economy-limits');
const alliance = require('../alliance');

const RAID_BOSS_CYCLE_MS = 7 * 24 * 60 * 60 * 1000;
const RAID_BOSS_ACTIVE_MS = 4 * 24 * 60 * 60 * 1000;
const RAID_BOSS_EPOCH = Date.UTC(2026, 6, 12);

// Босс активен 4 дня из 7-дневного цикла — фиксируем «сейчас» в активном окне,
// как в guild-boss-kill-batch.test.js.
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

// Харнес — как в guild-boss-kill-batch.test.js, плюс опции:
// failFirstSave — первый saveDataToDisk падает STORAGE_CONFLICT (CAS-retry
// атакующего через настоящий createConflictRetry, профиль перечитывается
// pristine-копией); pristine — снимок атакующего для этого перечтения.
function mkApp(user, guild, { kv = {}, conflictIds = new Set(), failFirstSave = false, pristine = null } = {}) {
  const users = { [user.id]: user };
  const saves = [];
  const secondarySaves = [];
  const publicState = (u) => ({ id: u.id });
  let withConflictRetry = async (id, fn) => fn(users[id]);
  if (failFirstSave) {
    const snap = pristine || user;
    withConflictRetry = createConflictRetry({
      users,
      storage: { async loadUser() { return JSON.parse(JSON.stringify(snap)); } },
      migratePlayerProfile: () => {},
    });
  }
  const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });

  const realLoadUsersByIds = storage.loadUsersByIds;
  storage.loadUsersByIds = async (ids) => {
    const out = {};
    for (const id of ids) if (kv[id]) out[id] = JSON.parse(JSON.stringify(kv[id]));
    return out;
  };

  // CAS-фейк saveSecondaryUser (семантика server.js): при конфликте — свежая
  // копия из kv БЕЗ награды, reapply накладывает её заново.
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

  let saveCalls = 0;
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
    saveDataToDisk: (...ids) => {
      saveCalls += 1;
      saves.push(ids);
      if (failFirstSave && saveCalls === 1) {
        const err = new Error('save conflict');
        err.code = 'STORAGE_CONFLICT';
        throw err;
      }
    },
    respondPersistError: (res, e) => res.status(500).json({ error: String(e && e.message || e) }),
    withConflictRetry,
    withIdempotentResult,
    findUser: async (uid) => {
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
  app.locals.secondarySaves = secondarySaves;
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

function killLogEntries(user) {
  return (user.security?.resourcesLog || []).filter((e) => e.actionType === 'guild_boss_kill');
}

test('kill-награда идёт через ledger и дневной кап 500/день обрезает алмазы', async () => {
  const user = mkUser('u1');
  // День почти выбран: осталось 10 из 500. Kill-награда топ-1 хотела бы 36💎.
  user.econCrystalDay = { day: economyDayKey(), total: ECON_DAY_CRYSTAL_CAP_TOTAL - 10 };
  const guild = mkGuild(user);
  const app = mkApp(user, guild);
  try {
    const { status, body } = await attack(app, {}, { 'x-request-id': 'kill-cap-1' });
    assert.equal(status, 200);
    assert.equal(body.defeated, true, 'босс добит');
    assert.equal(body.rewardAll.crystals, 15 + 3 * 3, 'объявленная награда — полная (24 за 3 уровень)');

    // Атакующий единственный в damageLog → топ-1 ×1.5 = 36💎 хотелось, 10 выдано.
    assert.equal(user.resources.crystals, 10, 'сверх дневного капа не выдаётся — излишек сгорает');
    assert.equal(user.econCrystalDay.total, ECON_DAY_CRYSTAL_CAP_TOTAL, 'дневной счётчик добит до капа');

    // Выдача прошла через ledger: аудит-запись с фактическими (капнутыми) суммами.
    const entries = killLogEntries(user);
    assert.equal(entries.length, 1, 'ровно одна ledger-запись guild_boss_kill');
    assert.equal(entries[0].deltas.crystals, 10, 'в журнале — капнутая сумма, не обещанная');
    assert.equal(entries[0].deltas.gold, Math.round(body.rewardAll.gold * 1.5), 'золото тоже через ledger');
    // На балансе — kill-золото плюс личная награда за удар (hitGold).
    assert.equal(user.resources.gold, Math.round(body.rewardAll.gold * 1.5) + body.reward.gold);
  } finally {
    app.locals.restoreStorage();
  }
});

test('kill-раздача при CAS-конфликте: reapply на свежей копии — выдача и кап ровно один раз', async () => {
  const user = mkUser('u1');
  const guild = mkGuild(user);
  const kv = { u2: mkUser('u2') };
  kv.u2.resources.gold = 777;
  kv.u2.resources.crystals = 3;
  kv.u2.econCrystalDay = { day: economyDayKey(), total: ECON_DAY_CRYSTAL_CAP_TOTAL - 5 };
  guild.members.push('u2');
  guild.memberStats.u2 = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
  guild.boss.damageLog = { u2: 5000 }; // u2 — топ-1 (×1.5), атакующий добьёт 10 урона
  const app = mkApp(user, guild, { kv, conflictIds: new Set(['u2']) });
  try {
    const { status, body } = await attack(app, {}, { 'x-request-id': 'kill-cap-2' });
    assert.equal(status, 200);
    assert.equal(body.defeated, true);
    const save = app.locals.secondarySaves.find((s) => s.id === 'u2');
    assert.ok(save?.retried, 'конфликт пошёл по ветке свежая-копия + reapply');

    const fresh = app.locals.users.u2;
    // Топ-1 хотел бы 36💎, остаток дня — 5. Ровно один reapply: не 10, не 36.
    assert.equal(fresh.resources.crystals, 3 + 5, 'кап применён один раз на свежей копии');
    assert.equal(fresh.econCrystalDay.total, ECON_DAY_CRYSTAL_CAP_TOTAL);
    assert.equal(fresh.resources.gold, 777 + Math.round(body.rewardAll.gold * 1.5), 'золото один раз поверх своего прогресса');
    assert.equal(killLogEntries(fresh).length, 1, 'одна ledger-запись, без дубля от reapply');
  } finally {
    app.locals.restoreStorage();
  }
});

test('CAS-retry атакующего (sharedApplied): kill-награда доначисляется один раз с капом', async () => {
  const pristine = mkUser('u1');
  pristine.econCrystalDay = { day: economyDayKey(), total: ECON_DAY_CRYSTAL_CAP_TOTAL - 10 };
  // Рабочая копия в users — отдельный объект, как в проде после загрузки.
  const user = JSON.parse(JSON.stringify(pristine));
  const guild = mkGuild(user);
  const app = mkApp(user, guild, { failFirstSave: true, pristine });
  try {
    const { status, body } = await attack(app, {}, { 'x-request-id': 'kill-cap-3' });
    assert.equal(status, 200, 'retry завершился успехом');
    assert.equal(body.defeated, true, 'итог боя восстановлен из маркера');

    const finalUser = app.locals.users.u1;
    // Профиль на retry перечитан pristine (без выдачи первой попытки) —
    // доначисление ровно одно: 10 (кап), а не 20 и не 36.
    assert.equal(finalUser.resources.crystals, 10, 'награда не задублировалась между попытками');
    assert.equal(finalUser.econCrystalDay.total, ECON_DAY_CRYSTAL_CAP_TOTAL);
    assert.equal(finalUser.resources.gold, Math.round(body.rewardAll.gold * 1.5) + body.reward.gold);
    assert.equal(killLogEntries(finalUser).length, 1, 'одна ledger-запись в финальном профиле');
  } finally {
    app.locals.restoreStorage();
  }
});
