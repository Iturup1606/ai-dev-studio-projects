// Жалоба на игрока мутирует ЧУЖОЙ профиль — значит, подчиняется §18 AGENTS.md:
// цель на serverless-инстансе обычно НЕ в памяти, а запись идёт через
// saveSecondaryUser с идемпотентным reapply.
//
// Проверяем ровно прод-сценарий, на котором горели соседние роуты: профиля
// нарушителя в users нет, он только «в KV».
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const moderation = require('../chat-moderation');
const { registerChatModerationRoutes } = require('../routes/chat-moderation');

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

function setup({ conflictOnce = false } = {}) {
  const reporter = { id: 'u_reporter' };
  const targetKv = { id: 'u_target' };          // цели в памяти НЕТ
  const users = { u_reporter: reporter };
  const loads = [];
  const secondarySaves = [];
  let conflictLeft = conflictOnce ? 1 : 0;

  const app = express();
  app.use(express.json());
  registerChatModerationRoutes(app, {
    users,
    saveDataToDisk: async () => ({ ok: true }),
    findUser: async (id) => {
      loads.push(id);
      if (id === 'u_target') { users[id] = targetKv; return targetKv; }
      return users[id] || null;
    },
    saveSecondaryUser: async (id, reapply) => {
      secondarySaves.push(id);
      if (conflictLeft > 0) {
        conflictLeft -= 1;
        // Эмулируем CAS-конфликт: профиль перечитан СВЕЖИМ (без нашей жалобы),
        // и reapply обязан наложить её заново.
        users[id] = { id };
        if (typeof reapply === 'function') reapply(users[id]);
      }
      return { ok: true };
    },
  });
  return { app, users, reporter, targetKv, loads, secondarySaves };
}

describe('жалоба на игрока — цель только в KV', () => {
  beforeEach(() => moderation.__resetReportCooldowns());

  it('профиль нарушителя догружается и сохраняется через saveSecondaryUser', async () => {
    const ctx = setup();
    const server = await listen(ctx.app);
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const { status, body } = await post(base, '/api/social/report', {
        userId: 'u_reporter', targetId: 'u_target', messageId: 'w1', channel: 'world', reason: 'spam', text: 'спам',
      });
      assert.equal(status, 200);
      assert.equal(body.ok, true);
      assert.ok(ctx.loads.includes('u_target'), 'цель догружена, а не взята из пустой памяти');
      assert.deepEqual(ctx.secondarySaves, ['u_target'], 'чужой профиль сохранён вторичным сейвом');
      assert.equal(ctx.users.u_target.moderation.reports.length, 1);
      assert.equal(ctx.users.u_target.moderation.reports[0].by, 'u_reporter');
    } finally { server.close(); }
  });

  it('CAS-конфликт: жалоба накладывается на свежий профиль, а не теряется', async () => {
    const ctx = setup({ conflictOnce: true });
    const server = await listen(ctx.app);
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const { status } = await post(base, '/api/social/report', {
        userId: 'u_reporter', targetId: 'u_target', messageId: 'w1', channel: 'world',
      });
      assert.equal(status, 200);
      // Профиль в users — тот, что перечитан после конфликта: жалоба должна быть в НЁМ.
      assert.equal(ctx.users.u_target.moderation.reports.length, 1, 'reapply не потерял жалобу');
      assert.equal(ctx.users.u_target.moderation.reports[0].messageId, 'w1');
    } finally { server.close(); }
  });

  it('reapply идемпотентен: повторное наложение не задваивает жалобу', () => {
    // Именно этого требует §18.3 — reapply выполняется повторно при конфликте.
    const target = { id: 'u_target' };
    const built = moderation.buildReport({ id: 'u_reporter' }, target, { messageId: 'w1' });
    moderation.applyReport(target, built.entry);
    const again = moderation.applyReport(target, built.entry);
    assert.equal(again.duplicate, true);
    assert.equal(target.moderation.reports.length, 1);
  });

  it('несуществующая цель — честный 404, а не молчаливый успех', async () => {
    const ctx = setup();
    const server = await listen(ctx.app);
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const { status } = await post(base, '/api/social/report', { userId: 'u_reporter', targetId: 'u_ghost' });
      assert.equal(status, 404);
      assert.deepEqual(ctx.secondarySaves, [], 'ничего не сохраняем, если цели нет');
    } finally { server.close(); }
  });

  it('«скрыть» пишет только свой профиль — чужой не трогаем', async () => {
    const ctx = setup();
    const server = await listen(ctx.app);
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const { status, body } = await post(base, '/api/social/mute', {
        userId: 'u_reporter', targetId: 'u_target', muted: true,
      });
      assert.equal(status, 200);
      assert.deepEqual(body.muted, ['u_target']);
      assert.deepEqual(ctx.secondarySaves, [], 'чёрный список — личный, вторичный сейв не нужен');
      assert.equal(ctx.users.u_target?.moderation, undefined);
    } finally { server.close(); }
  });
});
