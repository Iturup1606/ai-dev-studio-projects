// 1.9.10: «призраки» множественного членства (кейс Zver — members трёх кланов).
// 1) guildId виден в админ-выдаче players.
// 2) remove-member вычищает призрака/мусор из конкретного клана (с аудитом).
// 3) При вступлении/восстановлении игрок вычищается из members ДРУГИХ кланов.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const alliance = require('../alliance');
const { registerAdminAllianceRoutes } = require('../admin-alliances');
const { registerAdminPlayerRoutes } = require('../admin-players');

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

function mkGuild(id, ownerId) {
  return alliance.ensureAllianceGuild({
    id, name: `Guild ${id}`, ownerId, members: [ownerId],
    level: 1, gloryXp: 0, buildings: {}, tech: {}, treasury: {}, createdAt: Date.now(),
  });
}

// ── Шаг 1: guildId в players list/detail ──
describe('admin players: guildId в выдаче', () => {
  it('list и detail отдают guildId', async () => {
    const users = {
      guest_1: { id: 'guest_1', guildId: 'g1', resources: {}, heroes: [] },
      guest_2: { id: 'guest_2', resources: {}, heroes: [] },
    };
    const app = express();
    app.use(express.json());
    registerAdminPlayerRoutes(app, {
      users,
      adminAuth: (_req, _res, next) => next(),
      ac: {},
      saveDataToDisk: () => {},
      storage: { useKv: false, loadAllUsers: async () => users, loadPlayerCards: async () => null },
      getVipProgress: () => null,
      addHeroToUser: () => {},
      heroTemplates: [],
    });
    const server = await listen(app);
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const list = await (await fetch(`${base}/api/admin/players`)).json();
      const row1 = list.players.find((p) => p.id === 'guest_1');
      const row2 = list.players.find((p) => p.id === 'guest_2');
      assert.equal(row1.guildId, 'g1', 'в списке видно членство');
      assert.equal(row2.guildId, null, 'бесклановый — null');
      const detail = await (await fetch(`${base}/api/admin/players/guest_1`)).json();
      assert.equal(detail.guildId, 'g1', 'в деталях видно членство');
    } finally {
      server.close();
    }
  });
});

// ── Шаг 2: remove-member ──
describe('admin alliances remove-member', () => {
  function makeApp({ users, guild, auditLog }) {
    const app = express();
    app.use(express.json());
    registerAdminAllianceRoutes(app, {
      adminAuth: (_req, _res, next) => next(),
      getGuilds: () => ({ g1: guild }),
      users,
      storage: { useKv: false },
      saveDataToDisk: () => {},
      gate: () => (_req, _res, next) => next(),
      audit: (req, action, target, meta) => auditLog.push({ action, target, meta }),
    });
    return app;
  }

  it('вычищает members/roles/stats/kicked/applications, damageLog — только по флагу', async () => {
    const guild = mkGuild('g1', 'u_owner');
    guild.members.push('u_ghost');
    guild.memberRoles.u_ghost = 'recruit';
    guild.memberStats.u_ghost = { gloryDonated: 5, gloryEarned: 0, joinedAt: 1 };
    guild.kicked.u_ghost = 42;
    guild.applications = [{ userId: 'u_ghost', at: 3 }];
    guild.boss = { level: 1, damageLog: { u_ghost: 999 } };
    const auditLog = [];
    const server = await listen(makeApp({ users: {}, guild, auditLog }));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      // Без флага — damageLog не трогаем (исторический урон).
      const r1 = await post(base, '/api/admin/alliances/g1/remove-member', {
        userId: 'u_ghost', reason: 'призрак множественного членства',
      });
      assert.equal(r1.status, 200);
      assert.ok(!guild.members.includes('u_ghost'));
      assert.equal(guild.memberRoles.u_ghost, undefined);
      assert.equal(guild.memberStats.u_ghost, undefined);
      assert.equal(guild.kicked.u_ghost, undefined);
      assert.equal(guild.applications.length, 0);
      assert.equal(guild.boss.damageLog.u_ghost, 999, 'урон сохранён без флага');
      assert.equal(auditLog[0].action, 'alliance.remove_member');

      // Повтор — нечего чистить.
      const r2 = await post(base, '/api/admin/alliances/g1/remove-member', {
        userId: 'u_ghost', reason: 'повтор',
      });
      assert.equal(r2.body.nothingToRemove, true);
    } finally {
      server.close();
    }
  });
});

// ── Шаг 3: хук очистки других кланов ──
describe('removeFromOtherGuilds — призраки не появляются впредь', () => {
  it('join в новый клан вычищает из members старого, tombstone старого не трогает', () => {
    const gA = mkGuild('gA', 'u_a');
    gA.members.push('u_x');
    gA.memberRoles.u_x = 'veteran';
    gA.memberStats.u_x = { gloryDonated: 1, gloryEarned: 0, joinedAt: 1 };
    gA.kicked.u_y = 123; // чужой tombstone — не трогаем
    const gB = mkGuild('gB', 'u_b');
    const guilds = { gA, gB };

    const touched = alliance.removeFromOtherGuilds(guilds, 'u_x', 'gB');
    assert.deepEqual(touched, ['gA']);
    assert.ok(!gA.members.includes('u_x'), 'вычищен из старого клана');
    assert.equal(gA.memberRoles.u_x, undefined);
    assert.equal(gA.memberStats.u_x, undefined);
    assert.equal(gA.kicked.u_y, 123, 'чужой tombstone цел');
    assert.ok(gB.members.includes('u_b'), 'новый клан не пострадал');
  });

  it('restore-member в admin-роуте вычищает призрака из других кланов', async () => {
    const gOld = mkGuild('g_old', 'u_o1');
    gOld.members.push('u_zver');
    const gNew = mkGuild('g_new', 'u_o2');
    const users = { u_zver: { id: 'u_zver', resources: {} } };
    const auditLog = [];
    const app = express();
    app.use(express.json());
    registerAdminAllianceRoutes(app, {
      adminAuth: (_req, _res, next) => next(),
      getGuilds: () => ({ g_old: gOld, g_new: gNew }),
      users,
      storage: { useKv: false },
      saveDataToDisk: () => {},
      gate: () => (_req, _res, next) => next(),
      audit: (req, action, target, meta) => auditLog.push({ action, target, meta }),
    });
    const server = await listen(app);
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const r = await post(base, '/api/admin/alliances/g_new/restore-member', {
        userId: 'u_zver', reason: 'возврат в настоящий клан',
      });
      assert.equal(r.status, 200);
      assert.ok(gNew.members.includes('u_zver'), 'в настоящем клане');
      assert.ok(!gOld.members.includes('u_zver'), 'из старого вычищен');
      assert.equal(users.u_zver.guildId, 'g_new');
    } finally {
      server.close();
    }
  });
});
