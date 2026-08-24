// 1.9.9: desync ростера (кейс Demskii02). Гильдия ЖИВА, а записи в members
// нет — dangling-heal в join/create раньше стирал guildId из профиля и
// добивал привязку. Теперь членство восстанавливается; guildId стирается
// только если гильдия реально пропала.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const alliance = require('../alliance');
const { registerGuildRoutes } = require('../routes/guild');
const { registerAdminAllianceRoutes } = require('../admin-alliances');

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

function mkGuild() {
  return alliance.ensureAllianceGuild({
    id: 'g1', name: 'Союз Ночи', ownerId: 'u_owner', members: ['u_owner'],
    level: 3, gloryXp: 0, buildings: {}, tech: {}, treasury: {},
    createdAt: Date.now(),
  });
}

function makeGuildApp({ users, guilds }) {
  const app = express();
  app.use(express.json());
  registerGuildRoutes(app, {
    users,
    guilds,
    heroPower: () => 100,
    publicState: (u) => ({ id: u.id }),
    saveDataToDisk: async () => ({ ok: true }),
    respondPersistError: (res, e) => res.status(503).json({ error: String(e?.message || e) }),
    withConflictRetry: async (_id, fn) => {
      const r = await fn(users[_id] || Object.values(users)[0]);
      return typeof r === 'object' && r.status ? r : { status: 200, body: r };
    },
    withIdempotentResult: async (_u, _r, fn) => fn(null, () => {}),
    findUser: async (id) => users[id] || null,
    ac: { chargeResources: () => ({ ok: true }) },
  });
  return app;
}

describe('dangling-heal: гильдия жива, игрок выпал из members (desync)', () => {
  it('join: членство ВОССТАНАВЛИВАЕТСЯ, guildId не стирается', async () => {
    const user = { id: 'u_desync', guildId: 'g1', resources: {} };
    const guild = mkGuild(); // u_desync в members НЕТ (как после clobber)
    const users = { u_desync: user, u_owner: { id: 'u_owner', guildId: 'g1', resources: {} } };
    const server = await listen(makeGuildApp({ users, guilds: { g1: guild } }));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const { status, body } = await post(base, '/api/guild/join', { userId: 'u_desync', guildId: 'g1' });
      assert.equal(status, 400);
      assert.equal(body.code, 'GUILD_MEMBERSHIP_RESTORED');
      assert.equal(user.guildId, 'g1', 'привязка профиля сохранена');
      assert.ok(guild.members.includes('u_desync'), 'игрок возвращён в members');
      assert.equal(guild.memberRoles.u_desync, 'recruit', 'роль восстановлена');
      assert.ok(guild.memberStats.u_desync?.joinedAt, 'memberStats создан');
    } finally {
      server.close();
    }
  });

  it('join: гильдия ПРОПАЛА — guildId стирается (старое поведение)', async () => {
    const user = { id: 'u_ghost', guildId: 'g_dead', resources: {} };
    const guild = mkGuild();
    const users = { u_ghost: user, u_owner: { id: 'u_owner', guildId: 'g1', resources: {} } };
    const server = await listen(makeGuildApp({ users, guilds: { g1: guild } }));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      // Вступает в живую g1: его висячий guildId=g_dead чистится, вступление проходит.
      const { status } = await post(base, '/api/guild/join', { userId: 'u_ghost', guildId: 'g1' });
      assert.equal(status, 200);
      assert.equal(user.guildId, 'g1', 'вступил в живую гильдию');
      assert.ok(guild.members.includes('u_ghost'));
    } finally {
      server.close();
    }
  });

  it('join: tombstone kicked — привязка стирается, восстановления нет', async () => {
    const user = { id: 'u_kicked', guildId: 'g1', resources: {} };
    const guild = mkGuild();
    guild.kicked.u_kicked = Date.now();
    const users = { u_kicked: user, u_owner: { id: 'u_owner', guildId: 'g1', resources: {} } };
    const server = await listen(makeGuildApp({ users, guilds: { g1: guild } }));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const { status } = await post(base, '/api/guild/join', { userId: 'u_kicked', guildId: 'g1' });
      assert.equal(status, 403);
      assert.equal(user.guildId, null, 'привязка стёрта (как при кике)');
      assert.ok(!guild.members.includes('u_kicked'), 'в members не вернулся');
    } finally {
      server.close();
    }
  });
});

describe('admin alliances raw + restore-member', () => {
  function makeAdminApp({ users, guild, auditLog = [], kvProfiles = {} }) {
    const app = express();
    app.use(express.json());
    registerAdminAllianceRoutes(app, {
      adminAuth: (_req, _res, next) => next(),
      getGuilds: () => ({ g1: guild }),
      users,
      storage: {
        useKv: true,
        loadUser: async (id) => kvProfiles[id] || users[id] || null,
      },
      saveDataToDisk: () => {},
      gate: () => (_req, _res, next) => next(),
      audit: (req, action, target, meta) => auditLog.push({ action, target, meta }),
    });
    return app;
  }

  it('raw: отдаёт kicked, memberStats, applications, damageLog', async () => {
    const guild = mkGuild();
    guild.kicked.u_old = 12345;
    guild.memberStats.u_old = { gloryDonated: 10, gloryEarned: 5, joinedAt: 111 };
    guild.applications = [{ userId: 'u_appl', at: 222 }];
    guild.boss = { level: 1, damageLog: { u_owner: 777 } };
    const server = await listen(makeAdminApp({ users: {}, guild }));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const res = await fetch(`${base}/api/admin/alliances/g1/raw`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.kicked.u_old, 12345);
      assert.equal(body.memberStats.u_old.joinedAt, 111);
      assert.deepEqual(body.applications, [{ userId: 'u_appl', at: 222 }]);
      assert.equal(body.bossDamageLog.u_owner, 777);
    } finally {
      server.close();
    }
  });

  it('restore-member: возвращает в members, чистит tombstone, СОХРАНЯЕТ старую memberStats', async () => {
    const guild = mkGuild();
    guild.kicked.u_desync = 999; // «фантомный» tombstone от union-merge
    guild.memberStats.u_desync = { gloryDonated: 600, gloryEarned: 50, joinedAt: 1710000000000 };
    const kvProfiles = { u_desync: { id: 'u_desync', resources: {} } }; // в памяти нет, только KV
    const auditLog = [];
    const server = await listen(makeAdminApp({ users: {}, guild, auditLog, kvProfiles }));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const { status, body } = await post(base, '/api/admin/alliances/g1/restore-member', {
        userId: 'u_desync', reason: 'desync после clobber, кейс Demskii02',
      });
      assert.equal(status, 200);
      assert.equal(body.restored, true);
      assert.equal(body.hadTombstone, true);
      assert.equal(body.statsKept, true);
      assert.equal(body.joinedAt, 1710000000000, 'дата вступления сохранена');
      assert.ok(guild.members.includes('u_desync'));
      assert.equal(guild.kicked.u_desync, undefined, 'tombstone снят');
      assert.equal(kvProfiles.u_desync.guildId, 'g1', 'привязка в профиле');
      assert.equal(auditLog[0].action, 'alliance.restore_member');
      // Идемпотентность:
      const again = await post(base, '/api/admin/alliances/g1/restore-member', {
        userId: 'u_desync', reason: 'повтор',
      });
      assert.equal(again.body.alreadyMember, true);
    } finally {
      server.close();
    }
  });

  it('restore-member: в ростере есть, но guildId в профиле потерян — лечит профиль', async () => {
    // Обратный десинк (прод 2026-08-24, guest_10000195): игрок в members,
    // а /api/guild/mine для него отдаёт { guild: null }. alreadyMember-путь
    // обязан восстановить привязку, иначе ручка отвечает ok, ничего не чиня.
    const guild = mkGuild();
    guild.members.push('u_ghost');
    const kvProfiles = { u_ghost: { id: 'u_ghost', resources: {} } }; // guildId нет
    const auditLog = [];
    const server = await listen(makeAdminApp({ users: {}, guild, auditLog, kvProfiles }));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const { status, body } = await post(base, '/api/admin/alliances/g1/restore-member', {
        userId: 'u_ghost', reason: 'обратный десинк: в members, guildId=null',
      });
      assert.equal(status, 200);
      assert.equal(body.alreadyMember, true, 'в ростере он и так был');
      assert.equal(body.healedProfile, true, 'профиль вылечен');
      assert.equal(kvProfiles.u_ghost.guildId, 'g1', 'привязка восстановлена');
      assert.equal(auditLog[0].action, 'alliance.restore_member');
      // Повтор — уже ничего не чинит:
      const again = await post(base, '/api/admin/alliances/g1/restore-member', {
        userId: 'u_ghost', reason: 'повтор',
      });
      assert.equal(again.body.healedProfile, false);
    } finally {
      server.close();
    }
  });
});
