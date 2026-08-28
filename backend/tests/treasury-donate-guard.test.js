// Гард client-trust на донате в казну (прод, 28.08): алмазный вклад и
// «внести всё» с алмазами падали с CLIENT_TRUST_VIOLATION — crystals
// забыли в ROUTE_FIELD_ALLOWLIST, хотя донат алмазами легален
// (donateTreasury: кап TREASURY_CRYSTAL_CAP + проверка баланса).
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { rejectUntrustedClientFields } = require('../anti-cheat/client-guard');

let server;
let base;

test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use(rejectUntrustedClientFields);
  app.post('/api/alliance/treasury/donate', (_req, res) => res.json({ ok: true }));
  app.post('/api/other/thing', (_req, res) => res.json({ ok: true }));
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server && server.close());

const post = (path, body) => fetch(`${base}${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

test('донат пропускает все легальные ресурсы, включая crystals', async () => {
  const { status } = await post('/api/alliance/treasury/donate', {
    userId: 'u1', gold: 1000, wood: 500, stone: 200, iron: 100, crystals: 50,
  });
  assert.equal(status, 200, 'полный донат (в т.ч. алмазы) не должен отклоняться гардом');
});

test('донат только алмазами проходит', async () => {
  const { status } = await post('/api/alliance/treasury/donate', { userId: 'u1', crystals: 100 });
  assert.equal(status, 200);
});

test('crystals по-прежнему запрещены на обычных роутах', async () => {
  const { status, body } = await post('/api/other/thing', { crystals: 100 });
  assert.equal(status, 400);
  assert.equal(body.code, 'CLIENT_TRUST_VIOLATION');
});

test('стороннее поле-награда на донате отклоняется', async () => {
  const { status, body } = await post('/api/alliance/treasury/donate', { userId: 'u1', rewardAmount: 999 });
  assert.equal(status, 400);
  assert.equal(body.code, 'CLIENT_TRUST_VIOLATION');
  assert.ok(body.rejectedFields.includes('rewardAmount'));
});
