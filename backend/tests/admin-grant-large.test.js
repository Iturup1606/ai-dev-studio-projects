// Выдача ресурсов игроку из админки (1.9.71).
//
// Жалоба владельца: «не получается начислить алмазы, ресурсы игрокам».
// Причина: админ-роут разрешает до 10 млн любого ресурса, а письмо-награда
// ограничено REWARD_LIMITS (алмазы 10 000, карты призыва 100). Всё, что выше,
// роняло deliverRewardMail исключением — роут отвечал 500, и игрок не получал
// НИЧЕГО. Здесь проверяется, что крупная выдача больше не теряется.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { registerAdminPlayerRoutes } = require('../admin-players');
const { REWARD_LIMITS, deliverRewardMail, ensureMailbox } = require('../mail-system');

function makeApp(user, { failMail = false } = {}) {
  const app = express();
  app.use(express.json());
  const applied = [];
  registerAdminPlayerRoutes(app, {
    users: { [user.id]: user },
    adminAuth: (_req, _res, next) => next(),
    requireRole: () => (_req, _res, next) => next(),
    ROLES: { support: 1, admin: 2 },
    adminAudit: { record: () => {} },
    ac: {
      applyResourceChange: (u, deltas) => {
        applied.push(deltas);
        for (const [k, v] of Object.entries(deltas)) {
          u.resources[k] = Math.max(0, (u.resources[k] || 0) + v);
        }
      },
      makeRequestId: () => 'req_test',
    },
    saveDataToDisk: () => {},
    storage: null,
    getVipProgress: () => ({}),
    addHeroToUser: null,
    heroTemplates: [],
    deliverRewardMail: failMail
      ? () => { throw new Error('почта недоступна'); }
      : deliverRewardMail,
  });
  return { app, applied };
}

function makeUser() {
  return {
    id: 'u1',
    resources: {
      gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0,
    },
    mailbox: [],
    heroes: [],
  };
}

async function grant(app, resources, reason = 'компенсация') {
  const server = app.listen(0);
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/admin/players/u1/grant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resources, reason }),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  } finally {
    server.close();
  }
}

describe('выдача ресурсов игроку', () => {
  it('алмазы сверх лимита письма больше не роняют выдачу', async () => {
    const user = makeUser();
    const { app } = makeApp(user);
    const res = await grant(app, { crystals: 50_000 });
    assert.equal(res.status, 200, `ожидали 200, пришло ${res.status}`);
    const inMail = ensureMailbox(user)
      .reduce((sum, m) => sum + Number(m.rewards?.crystals || 0), 0);
    assert.equal(inMail + Number(user.resources.crystals || 0), 50_000, 'выдача не должна теряться');
  });

  it('крупная награда режется на несколько писем по лимиту', async () => {
    const user = makeUser();
    const { app } = makeApp(user);
    await grant(app, { crystals: REWARD_LIMITS.crystals * 3 });
    const mails = ensureMailbox(user);
    assert.equal(mails.length, 3, `ожидали три письма, пришло ${mails.length}`);
    for (const m of mails) {
      assert.ok(m.rewards.crystals <= REWARD_LIMITS.crystals, 'письмо не должно превышать лимит');
    }
  });

  it('если почта отказала — ресурсы начисляются напрямую, а не пропадают', async () => {
    const user = makeUser();
    const { app } = makeApp(user, { failMail: true });
    const res = await grant(app, { crystals: 5_000 });
    assert.equal(res.status, 200);
    assert.equal(user.resources.crystals, 5_000, 'выдача обязана дойти любым путём');
    assert.equal(ensureMailbox(user).length, 0);
  });

  it('обычная выдача по-прежнему приходит письмом, а не в обход', async () => {
    const user = makeUser();
    const { app } = makeApp(user);
    const res = await grant(app, { crystals: 500 });
    assert.equal(res.status, 200);
    assert.equal(res.body.mailed, true);
    assert.equal(user.resources.crystals, 0, 'до «Забрать» ресурсы не начисляются');
    assert.equal(ensureMailbox(user)[0].rewards.crystals, 500);
  });

  it('списание (отрицательная дельта) применяется напрямую', async () => {
    const user = makeUser();
    user.resources.crystals = 1000;
    const { app } = makeApp(user);
    const res = await grant(app, { crystals: -400 });
    assert.equal(res.status, 200);
    assert.equal(user.resources.crystals, 600);
  });

  it('несколько ресурсов разом не теряют ни один', async () => {
    const user = makeUser();
    const { app } = makeApp(user);
    await grant(app, { crystals: 25_000, summonCards: 250, gold: 1_000_000 });
    const mails = ensureMailbox(user);
    const sum = (key) => mails.reduce((s, m) => s + Number(m.rewards?.[key] || 0), 0)
      + Number(user.resources[key] || 0);
    assert.equal(sum('crystals'), 25_000);
    assert.equal(sum('summonCards'), 250);
    assert.equal(sum('gold'), 1_000_000);
  });
});
