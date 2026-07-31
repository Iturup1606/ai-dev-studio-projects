// 1.9.7: троттлинг догрузки состава — per-instance, не из blob.
// Регрессия: timestamp _membersLoadedAt жил на объекте гильдии, персистился
// в guild blob и блокировал догрузку на ВСЕХ остальных инстансах — холодный
// инстанс показывал неполный состав («4 члена, видно 1»).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const alliance = require('../alliance');

function listen(app) {
  return new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
}

describe('ensureGuildMembersLoaded — per-instance троттлинг', () => {
  it('легаси _membersLoadedAt из blob НЕ блокирует догрузку холодного инстанса и удаляется', async () => {
    // Гильдия, как она приехала из blob: свежий timestamp выставил ДРУГОЙ инстанс.
    const guild = { id: 'g_legacy', members: ['u1', 'u2', 'u3'], _membersLoadedAt: Date.now() };
    const users = { u1: { id: 'u1' } }; // память холодного инстанса
    const loaded = [];
    const findUser = async (uid) => { loaded.push(uid); users[uid] = { id: uid }; return users[uid]; };

    await alliance.ensureGuildMembersLoaded(guild, users, findUser);

    assert.deepEqual(loaded.sort(), ['u2', 'u3'], 'все недостающие профили догружены');
    assert.ok(guild.members.every((uid) => users[uid]), 'состав полон для publicAlliance');
    assert.equal(guild._membersLoadedAt, undefined, 'легаси-поле вымыто из гильдии');
  });

  it('per-instance троттлинг работает: повтор в окне 45с не грузит заново', async () => {
    const guild = { id: 'g_throttle', members: ['u1', 'u2'] };
    const users = {};
    let calls = 0;
    const findUser = async (uid) => { calls += 1; users[uid] = { id: uid }; return users[uid]; };

    await alliance.ensureGuildMembersLoaded(guild, users, findUser);
    assert.equal(calls, 2, 'первая догрузка загрузила всех');

    // Профиль «выпал» из памяти (другой код почистил) — повторный вызов в окне
    // троттлинга не должен перечитывать KV.
    delete users.u2;
    await alliance.ensureGuildMembersLoaded(guild, users, findUser);
    assert.equal(calls, 2, 'в окне 45с повторная загрузка пропущена (троттлинг)');
  });

  it('/api/guild/mine на холодном инстансе отдаёт ПОЛНЫЙ состав (blob с протухшим timestamp)', async () => {
    const { registerGuildRoutes } = require('../routes/guild');
    const memberKv = {
      u1: { id: 'u1', guildId: 'g1', resources: {}, heroes: [] },
      u2: { id: 'u2', guildId: 'g1', resources: {}, heroes: [] },
      u3: { id: 'u3', guildId: 'g1', resources: {}, heroes: [] },
    };
    // Гильдия из blob: timestamp «свежий» — выставлен другим инстансом секунду назад.
    const guild = alliance.ensureAllianceGuild({
      id: 'g1', name: 'Test', ownerId: 'u1', members: ['u1', 'u2', 'u3'],
      level: 1, gloryXp: 0, buildings: {}, tech: {}, treasury: {},
      _membersLoadedAt: Date.now(), createdAt: Date.now(),
    });
    const users = { u1: memberKv.u1 }; // память холодного инстанса: только автор запроса
    const findUser = async (id) => {
      if (memberKv[id]) { users[id] = memberKv[id]; return memberKv[id]; }
      return null;
    };
    const app = express();
    app.use(express.json());
    registerGuildRoutes(app, {
      users,
      guilds: { g1: guild },
      heroPower: () => 100,
      publicState: (u) => ({ id: u.id }),
      saveDataToDisk: async () => ({ ok: true }),
      respondPersistError: (res, e) => res.status(503).json({ error: String(e?.message || e) }),
      withIdempotentResult: async (_u, _r, fn) => fn(null, () => {}),
      findUser,
    });
    const server = await listen(app);
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const res = await fetch(`${base}/api/guild/mine/u1`);
      assert.equal(res.status, 200);
      const body = await res.json();
      const ids = (body.guild.members || []).map((m) => m.id).sort();
      assert.deepEqual(ids, ['u1', 'u2', 'u3'],
        'холодный инстанс обязан показать полный состав несмотря на timestamp из blob');
    } finally {
      server.close();
    }
  });
});
