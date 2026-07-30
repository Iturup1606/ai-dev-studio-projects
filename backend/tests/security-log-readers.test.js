// Читатели журналов безопасности после выноса globalResourceLog в KV-список.
//
// До правки глобальный журнал ресурсов не читал НИКТО: он копился в блобе
// (10 000 записей ≈ 5 МБ) и уезжал в KV на каждом мутирующем запросе. Теперь он
// в Redis LIST, и у него наконец есть читатель — админ-роут. Проверяем, что:
//  1) новый роут закрыт adminAuth (как остальные security-роуты) и фильтрует;
//  2) прежний читатель событий (/api/admin/security/events) работает как раньше;
//  3) per-user журнал ресурсов на профиле (его и смотрит админ по конкретному
//     игроку) не затронут — это ДРУГОЙ журнал, кап 200 на профиле.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

process.env.ADMIN_API_KEY = process.env.ADMIN_API_KEY || 'test-admin-key';
const ADMIN_KEY = process.env.ADMIN_API_KEY;

const { registerAntiCheat, createGameSecurityState } = require('../anti-cheat');
const { logSuspiciousEvent, logGlobalResource } = require('../anti-cheat/suspicious-log');
const { applyResourceChange } = require('../anti-cheat/resource-ledger');
const { ensureSecurityProfile } = require('../anti-cheat/security-profile');

const entry = (i, userId) => ({
  userId, actionType: 'territory_collect_all', deltas: { gold: 100 },
  before: {}, after: {}, createdAt: 1785420000000 + i, requestId: `req_${i}`,
  transactionId: `tx_${i}`, meta: null,
});

/** Двойник storage: журнал в памяти, интерфейс как у настоящего. */
function fakeStorage() {
  const list = [];
  return {
    list,
    async pushResourceLog(entries) { list.push(...entries); return { ok: true }; },
    async loadResourceLog({ limit = 100, userId = null } = {}) {
      const all = [...list].reverse();
      return (userId ? all.filter((e) => e.userId === userId) : all).slice(0, limit);
    },
  };
}

function startServer({ storage = fakeStorage(), gameSecurity = createGameSecurityState(), users = {} } = {}) {
  const app = express();
  app.use(express.json());
  registerAntiCheat(app, {
    gameSecurity, users, storage, saveDataToDisk: () => {}, publicState: (u) => u,
  });
  const server = app.listen(0);
  return { app, server, storage, gameSecurity, users, port: server.address().port };
}

describe('новый роут журнала ресурсов', () => {
  let ctx; let base;
  before(() => {
    ctx = startServer();
    base = `http://127.0.0.1:${ctx.port}`;
    for (let i = 0; i < 5; i += 1) ctx.storage.list.push(entry(i, i % 2 ? 'guest_B' : 'guest_A'));
  });
  after(() => ctx.server.close());

  it('без админ-ключа не отдаётся', async () => {
    const r = await fetch(`${base}/api/admin/security/resource-log`);
    assert.ok(r.status === 401 || r.status === 403, `ожидали отказ, получили ${r.status}`);
  });

  it('с админ-ключом отдаёт записи, свежие сверху', async () => {
    const r = await fetch(`${base}/api/admin/security/resource-log`, {
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.entries.length, 5);
    assert.equal(body.entries[0].requestId, 'req_4');
  });

  it('фильтр по userId работает', async () => {
    const r = await fetch(`${base}/api/admin/security/resource-log?userId=guest_A`, {
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    const body = await r.json();
    assert.ok(body.entries.length > 0);
    assert.ok(body.entries.every((e) => e.userId === 'guest_A'), 'чужих записей нет');
  });

  it('limit ограничен сверху 200', async () => {
    for (let i = 5; i < 400; i += 1) ctx.storage.list.push(entry(i, 'guest_C'));
    const r = await fetch(`${base}/api/admin/security/resource-log?limit=9999`, {
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    const body = await r.json();
    assert.ok(body.entries.length <= 200, `отдали ${body.entries.length}, кап 200`);
  });

  it('без storage роут не падает, а честно говорит, что журнал недоступен', async () => {
    const bare = startServer({ storage: null });
    try {
      const r = await fetch(`http://127.0.0.1:${bare.port}/api/admin/security/resource-log`, {
        headers: { 'x-admin-key': ADMIN_KEY },
      });
      assert.equal(r.status, 200);
      const body = await r.json();
      assert.equal(body.available, false);
      assert.deepEqual(body.entries, []);
    } finally {
      bare.server.close();
    }
  });
});

describe('прежние читатели не сломаны', () => {
  let ctx; let base;
  before(() => {
    ctx = startServer();
    base = `http://127.0.0.1:${ctx.port}`;
    logSuspiciousEvent(ctx.gameSecurity, { userId: 'guest_A', action: 'spike', reason: 'gold' });
    logSuspiciousEvent(ctx.gameSecurity, { userId: 'guest_B', action: 'spike', reason: 'wood' });
  });
  after(() => ctx.server.close());

  it('/api/admin/security/events отдаёт события и фильтрует по игроку', async () => {
    const all = await (await fetch(`${base}/api/admin/security/events`, {
      headers: { 'x-admin-key': ADMIN_KEY },
    })).json();
    assert.equal(all.total, 2);

    const mine = await (await fetch(`${base}/api/admin/security/events?userId=guest_A`, {
      headers: { 'x-admin-key': ADMIN_KEY },
    })).json();
    assert.equal(mine.events.length, 1);
    assert.equal(mine.events[0].userId, 'guest_A');
  });

  it('per-user журнал ресурсов на профиле не тронут (кап 200)', async () => {
    const user = { id: 'guest_A', resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0 } };
    // Начисление идёт через ledger — он пишет И в профиль, И в глобальный буфер.
    applyResourceChange(user, { gold: 500 }, { actionType: 'test_grant' }, ctx.gameSecurity);
    const s = ensureSecurityProfile(user);
    assert.equal(s.resourcesLog.length, 1, 'запись в профиле игрока осталась');
    assert.equal(s.resourcesLog[0].deltas.gold, 500);
    assert.equal(ctx.gameSecurity.pendingResourceLog.length, 1, 'и в буфере для LIST');
    assert.equal(ctx.gameSecurity.globalResourceLog, undefined, 'в блоб ничего не пишется');
  });

  it('/api/admin/security/user/:userId по-прежнему отдаёт журнал профиля', async () => {
    const user = { id: 'guest_Z', resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0 } };
    ctx.users.guest_Z = user;
    applyResourceChange(user, { gold: 42 }, { actionType: 'test_grant' }, ctx.gameSecurity);
    const r = await fetch(`${base}/api/admin/security/user/guest_Z`, {
      headers: { 'x-admin-key': ADMIN_KEY },
    });
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.security.resourcesLog.length, 1);
    assert.equal(body.security.resourcesLog[0].deltas.gold, 42);
  });
});

describe('ledger по-прежнему пишет обе стороны аудита', () => {
  it('запись уходит и в профиль, и в буфер глобального журнала', () => {
    const gs = createGameSecurityState();
    const user = { id: 'guest_1', resources: { gold: 100, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0 } };
    applyResourceChange(user, { gold: -50 }, { actionType: 'build_upgrade' }, gs);
    assert.equal(user.resources.gold, 50, 'списание применилось');
    assert.equal(ensureSecurityProfile(user).resourcesLog.length, 1);
    assert.equal(gs.pendingResourceLog.length, 1);
    assert.equal(gs.pendingResourceLog[0].actionType, 'build_upgrade');
  });

  it('без gameSecurity ledger работает (глобальный журнал опционален)', () => {
    const user = { id: 'guest_1', resources: { gold: 100, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0 } };
    assert.doesNotThrow(() => applyResourceChange(user, { gold: 10 }, { actionType: 'x' }));
    assert.equal(user.resources.gold, 110);
  });
});

describe('логирование глобального журнала', () => {
  it('logGlobalResource не создаёт легаси-поле даже на пустом состоянии', () => {
    const gs = {};
    logGlobalResource(gs, entry(1, 'guest_1'));
    assert.equal(gs.globalResourceLog, undefined);
    assert.equal(gs.pendingResourceLog.length, 1);
  });
});
