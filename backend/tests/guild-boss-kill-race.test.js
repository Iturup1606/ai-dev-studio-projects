// Гонка убийства гильд-босса: два инстанса/запроса добивают босса одновременно
// (оба видели boss.active=true и вошли в ветку boss.hp <= 0), а mergeGuildBoss
// сливает их без конфликта → kill-награда всем участникам damageLog ×2.
// Per-user KV-lock не помогает: атакуют РАЗНЫЕ игроки.
// Фикс: атомарный claim цикла убийства (SET NX в KV; WeakSet по объекту босса
// в file-mode) ДО раздачи наград — проигравший claim сохраняет только урон.
// Run: node --test tests/guild-boss-kill-race.test.js
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { registerGuildRoutes } = require('../routes/guild');
const { simulateBattle } = require('../combat-engine');
const { createRequestReplay } = require('../request-replay');
const { applyResourceChange } = require('../anti-cheat/resource-ledger');
const { ECON_SCALE } = require('../economy');
const alliance = require('../alliance');
const {
  createBossKillClaim,
  claimGuildBossKill,
  releaseGuildBossKill,
} = require('../storage');

const RAID_BOSS_CYCLE_MS = 7 * 24 * 60 * 60 * 1000;
const RAID_BOSS_ACTIVE_MS = 4 * 24 * 60 * 60 * 1000;
const RAID_BOSS_EPOCH = Date.UTC(2026, 6, 12);

// Босс активен только 4 дня из 7-дневного цикла — фиксируем «сейчас» внутри
// активного окна цикла 0, как в guild-boss-attack.test.js.
const FIXED_NOW = RAID_BOSS_EPOCH + 24 * 60 * 60 * 1000;
const RealDate = Date;
class FixedDate extends RealDate {
  constructor(...args) { super(...(args.length ? args : [FIXED_NOW])); }
  static now() { return FIXED_NOW; }
}
global.Date = FixedDate;

// ── Юнит: сам claim (KV-семантика на fake redis + file-mode WeakSet) ──
function makeFakeRedis() {
  const data = new Map();
  return {
    data,
    async set(k, v, opts = {}) {
      if (opts.nx && data.has(k)) return null;
      data.set(k, v);
      return 'OK';
    },
    async del(k) { data.delete(k); return 1; },
  };
}

describe('boss-kill claim — дедуп-ключ цикла убийства', () => {
  it('KV SET NX: гонка двух claim одного ключа → побеждает ровно один', async () => {
    const claim = createBossKillClaim(makeFakeRedis());
    const [a, b] = await Promise.all([claim('g1:0'), claim('g1:0')]);
    assert.equal((a.claimed ? 1 : 0) + (b.claimed ? 1 : 0), 1, 'ровно один claim прошёл');
    const loser = a.claimed ? b : a;
    assert.equal(loser.alreadyExists, true);
    // Другой цикл — другой ключ: следующий рейд не блокируется.
    const next = await claim('g1:1');
    assert.equal(next.claimed, true);
  });

  it('file-mode: claim по ссылке на объект босса, release освобождает', async () => {
    const bossA = { id: 'boss-a' };
    const bossB = { id: 'boss-b' }; // новый цикл/свежая копия — НОВЫЙ объект
    const first = await claimGuildBossKill('g_unit', 0, { bossRef: bossA });
    assert.equal(first.claimed, true);
    const dup = await claimGuildBossKill('g_unit', 0, { bossRef: bossA });
    assert.equal(dup.claimed, false, 'повторный kill того же босса заблокирован');
    // Свежий объект босса (новый цикл, перезагрузка blob) прошлым claim'ом
    // не блокируется — иначе убийство нового рейда осталось бы без наград.
    const fresh = await claimGuildBossKill('g_unit', 0, { bossRef: bossB });
    assert.equal(fresh.claimed, true, 'новый объект босса — новый claim');
    await releaseGuildBossKill('g_unit', 0, { bossRef: bossA });
    const afterRelease = await claimGuildBossKill('g_unit', 0, { bossRef: bossA });
    assert.equal(afterRelease.claimed, true, 'после release ключ свободен');
  });
});

// ── Роут: два параллельных добивающих удара → награда выдана один раз ──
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
    hp: 100, // добивается первым же ударом — оба запроса попадают в kill-ветку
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

function mkGuild(members) {
  const guild = {
    id: 'g1',
    name: 'Test Guild',
    icon: '🛡️',
    ownerId: members[0].id,
    members: members.map((u) => u.id),
    createdAt: Date.now(),
    level: 1,
    gloryXp: 0,
    buildings: { council_hall: 1, barracks: 1, treasury: 1, academy: 1 },
    tech: {},
    memberRoles: Object.fromEntries(members.map((u) => [u.id, 'magister'])),
    memberStats: Object.fromEntries(members.map((u) => [u.id, { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() }])),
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

function mkApp(users, guild, { refreshGuilds } = {}) {
  const publicState = (u) => ({ id: u.id });
  const withConflictRetry = async (id, fn) => fn(users[id]);
  const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.securityContext = { requestId: req.headers['x-request-id'] || null };
    next();
  });
  registerGuildRoutes(app, {
    users,
    guilds: { [guild.id]: guild },
    refreshGuilds,
    ac: {
      runAntiAbuseChecks: () => {},
      applyResourceChange: (u, deltas, ctx) => applyResourceChange(u, deltas, ctx || {}),
    },
    heroPower: () => 100,
    publicState,
    saveDataToDisk: async () => ({ ok: true }),
    respondPersistError: (res, e) => res.status(500).json({ error: String(e && e.message || e) }),
    withConflictRetry,
    withIdempotentResult,
    findUser: async (uid) => users[uid] || null,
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
  return app;
}

describe('гонка убийства босса двумя игроками', () => {
  it('два параллельных добивающих удара → kill-награда выдана один раз', async () => {
    const u1 = mkUser('u1');
    const u2 = mkUser('u2');
    const users = { u1, u2 };
    const guild = mkGuild([u1, u2]);
    // Барьер на 2 вызова: refreshGuilds — первая await-точка op (в проде это
    // сетевой KV-refresh). Здесь она отдаёт управление, пока ОБА запроса не
    // войдут в обработчик — иначе на микротасках первый запрос добил бы босса
    // до старта второго, и гонка не воспроизвелась бы (второй честно словил 409).
    let entered = 0;
    let openGate;
    const gate = new Promise((r) => { openGate = r; });
    const refreshGuilds = async () => {
      entered += 1;
      if (entered >= 2) openGate();
      await gate;
    };
    const app = mkApp(users, guild, { refreshGuilds });
    const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const attack = (userId, reqId) => fetch(`${base}/api/guild/boss/attack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-request-id': reqId },
      body: JSON.stringify({ userId }),
    }).then(async (r) => ({ status: r.status, body: await r.json() }));
    try {
      const [r1, r2] = await Promise.all([attack('u1', 'race-1'), attack('u2', 'race-2')]);
      assert.equal(r1.status, 200, `u1: ${JSON.stringify(r1.body).slice(0, 200)}`);
      assert.equal(r2.status, 200, `u2: ${JSON.stringify(r2.body).slice(0, 200)}`);

      const rewards = [r1.body.rewardAll, r2.body.rewardAll].filter(Boolean);
      assert.equal(rewards.length, 1, 'rewardAll посчитан ровно в одном ответе');
      assert.equal(guild.boss.defeatedCount, 1, 'убийство засчитано один раз');
      assert.equal(guild.boss.active, false);
      assert.ok(r1.body.defeated && r2.body.defeated, 'оба ответа — о победе');

      // Деньги: обоим — личная награда за удар (hitGold), kill-награда — один раз.
      const hitGold = (300 + 100 * 3) * ECON_SCALE;
      const killGold = Math.round(rewards[0].gold * 1.5); // победитель — топ-1 ×1.5
      const totalGold = u1.resources.gold + u2.resources.gold;
      assert.equal(totalGold, hitGold * 2 + killGold,
        'суммарное золото = 2×hitGold + ОДНА kill-выплата (без гонки было бы ×2)');
    } finally {
      server.close();
    }
  });
});
