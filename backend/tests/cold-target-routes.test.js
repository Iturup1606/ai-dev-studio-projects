// 1.9.4: роуты, мутирующие ЧУЖОЙ профиль, догружают его из KV/файла, если
// память инстанса пуста (основной прод-сценарий на serverless). До фикса:
// kick → 404 «target not found», accept заявки → 404 + ПОТЕРЯННАЯ заявка,
// email-регистрация по реф-ссылке → связь молча не привязывалась.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve(server));
  });
}

function post(base, path, body) {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
}

const passthroughIdempotent = async (_userId, _requestId, fn) => fn(null, () => {});

describe('guild kick — цель только в KV', () => {
  it('кик офлайн-игрока проходит: 200, guildId=null, tombstone, CAS-сейв цели', async () => {
    const alliance = require('../alliance');
    const { registerGuildRoutes } = require('../routes/guild');

    const magister = { id: 'u_mag', guildId: 'g1', resources: {} };
    const targetKv = { id: 'u_target', guildId: 'g1', resources: {} };
    const users = { u_mag: magister }; // цели в памяти НЕТ — только «в KV»
    const guild = alliance.ensureAllianceGuild({
      id: 'g1', name: 'Test', ownerId: 'u_mag', members: ['u_mag', 'u_target'],
      level: 1, gloryXp: 0, buildings: {}, tech: {}, treasury: {}, createdAt: Date.now(),
    });
    const secondarySaves = [];
    const findUser = async (id) => {
      if (id === 'u_target') { users[id] = targetKv; return targetKv; }
      return users[id] || null;
    };

    const app = express();
    app.use(express.json());
    registerGuildRoutes(app, {
      users,
      guilds: { g1: guild },
      heroPower: () => 0,
      publicState: (u) => u,
      saveDataToDisk: async () => ({ ok: true }),
      respondPersistError: (res, e) => res.status(503).json({ error: String(e?.message || e) }),
      withIdempotentResult: passthroughIdempotent,
      findUser,
      saveSecondaryUser: async (id, reapply) => {
        secondarySaves.push(id);
        if (typeof reapply === 'function') reapply(users[id]);
        return { ok: true };
      },
    });
    const server = await listen(app);
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const { status } = await post(base, '/api/guild/kick', { userId: 'u_mag', targetUserId: 'u_target' });
      assert.equal(status, 200, 'кик офлайн-игрока больше не 404');
      assert.deepEqual(guild.members, ['u_mag'], 'цель удалена из состава');
      assert.equal(targetKv.guildId, null, 'цель потеряла guildId');
      assert.ok(guild.kicked.u_target, 'tombstone проставлен');
      assert.deepEqual(secondarySaves, ['u_target'], 'цель сохранена через saveSecondaryUser');
    } finally {
      server.close();
    }
  });
});

describe('alliance application/resolve — заявитель только в KV', () => {
  const alliance = require('../alliance');
  const { registerAllianceRoutes } = require('../routes/alliance');

  function makeApp({ users, guild, findUser, secondarySaves }) {
    const app = express();
    app.use(express.json());
    registerAllianceRoutes(app, {
      users,
      guilds: { g1: guild },
      heroPower: () => 0,
      publicState: (u) => u,
      saveDataToDisk: async () => ({ ok: true }),
      withIdempotentResult: passthroughIdempotent,
      respondPersistError: (res, e) => res.status(503).json({ error: String(e?.message || e) }),
      findUser,
      saveSecondaryUser: async (id, reapply) => {
        secondarySaves.push(id);
        if (typeof reapply === 'function') reapply(users[id]);
        return { ok: true };
      },
    });
    return app;
  }

  function makeGuild() {
    return alliance.ensureAllianceGuild({
      id: 'g1', name: 'Test', ownerId: 'u_officer', members: ['u_officer'],
      level: 1, gloryXp: 0, buildings: { council_hall: 1 }, tech: {}, treasury: {},
      applications: [{ userId: 'u_applicant', at: Date.now() }],
      createdAt: Date.now(),
    });
  }

  it('приём заявителя из KV: 200, член добавлен, заявка вырезана, guildId персистится', async () => {
    const officer = { id: 'u_officer', guildId: 'g1', resources: {} };
    const applicantKv = { id: 'u_applicant', resources: {} };
    const users = { u_officer: officer }; // заявителя в памяти НЕТ
    const guild = makeGuild();
    const secondarySaves = [];
    const findUser = async (id) => {
      if (id === 'u_applicant') { users[id] = applicantKv; return applicantKv; }
      return users[id] || null;
    };
    const server = await listen(makeApp({ users, guild, findUser, secondarySaves }));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const { status } = await post(base, '/api/alliance/application/resolve', {
        userId: 'u_officer', applicantId: 'u_applicant', accept: true,
      });
      assert.equal(status, 200, 'приём заявителя из KV больше не 404');
      assert.ok(guild.members.includes('u_applicant'), 'заявитель в составе');
      assert.equal(guild.applications.length, 0, 'заявка вырезана');
      assert.equal(applicantKv.guildId, 'g1', 'заявитель получил guildId');
      assert.deepEqual(secondarySaves, ['u_applicant'], 'заявитель сохранён через saveSecondaryUser');
    } finally {
      server.close();
    }
  });

  it('заявитель удалён и из KV: 404, но заявка НЕ теряется', async () => {
    const officer = { id: 'u_officer', guildId: 'g1', resources: {} };
    const users = { u_officer: officer };
    const guild = makeGuild();
    const secondarySaves = [];
    const findUser = async () => null; // нет нигде
    const server = await listen(makeApp({ users, guild, findUser, secondarySaves }));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const { status } = await post(base, '/api/alliance/application/resolve', {
        userId: 'u_officer', applicantId: 'u_applicant', accept: true,
      });
      assert.equal(status, 404);
      assert.equal(guild.applications.length, 1, 'заявка на месте — не вырезана до проверки');
      assert.deepEqual(guild.members, ['u_officer'], 'состав не изменился');
    } finally {
      server.close();
    }
  });
});

describe('email-регистрация — реферер только в KV', () => {
  it('реф-связь привязывается по KV-проверке, память пустая', async () => {
    const { registerAccountRoutes } = require('../auth/accounts');
    const { signSession } = require('../auth/session');
    const referrerKv = { id: 'ref_kv', resources: {} };
    const users = {}; // память пустая — реферер только «в KV»
    const app = express();
    app.use(express.json());
    registerAccountRoutes(app, {
      users,
      ensureUser: (id, profile = {}) => {
        users[id] = users[id] || { id, resources: {}, heroes: [], ...profile };
        return users[id];
      },
      ensureStarterHeroes: () => {},
      publicState: (u) => ({ id: u.id }),
      signSession,
      saveDataToDisk: () => {},
      storage: {
        useKv: true,
        loadUser: async (id) => (id === 'ref_kv' ? referrerKv : null),
        setEmailIndex: async () => {},
        mintPlayerId: async () => 'p_test_1',
      },
    });
    const server = await listen(app);
    const base = `http://127.0.0.1:${server.address().port}`;
    const realLog = console.log;
    console.log = () => {}; // issueVerificationCode пишет код в stdout
    try {
      const { status } = await post(base, '/api/auth/register', {
        email: 'new_player@example.com', password: 'secret-pass-123', ref: 'ref_kv',
      });
      assert.equal(status, 200);
      const created = Object.values(users).find((u) => u.emailLower === 'new_player@example.com');
      assert.ok(created, 'аккаунт создан');
      assert.equal(created.referredBy, 'ref_kv', 'реф-связь привязана по KV-проверке');
      assert.equal(created.referralPending, true);
    } finally {
      console.log = realLog;
      server.close();
    }
  });
});
