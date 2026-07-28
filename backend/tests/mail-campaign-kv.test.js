const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const {
  registerAdminMailRoutes,
  MAIL_SAVE_BATCH,
  MAX_CAMPAIGN_RECIPIENTS,
} = require('../mail-system');
const { currentGameSeason } = require('../game-season');

function kvUser(id, lastUpdate = Date.now()) {
  return {
    id,
    lastUpdate,
    createdAt: lastUpdate,
    resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0 },
    heroes: [],
    mailbox: [],
  };
}

const DRAFT = {
  type: 'news',
  title: 'Новости сервера',
  body: 'Текст новости для всех игроков.',
  expiresDays: 14,
  audience: { type: 'all' },
};

let server;
let base;
let users; // in-memory карта инстанса (на serverless почти пустая)
let kvMap; // «KV» — полная база игроков
let saveCalls; // массив вызовов saveDataToDisk (по батчу id на вызов)
let loadAllCalls;

async function start(kvCount) {
  if (server) await new Promise((resolve) => server.close(resolve)); // не копим слушающие серверы
  const app = express();
  app.use(express.json());
  users = { mem_only: kvUser('mem_only') }; // в памяти инстанса только «прогретый»
  kvMap = {};
  for (let i = 0; i < kvCount; i += 1) kvMap[`guest_${i}`] = kvUser(`guest_${i}`);
  saveCalls = [];
  loadAllCalls = 0;
  registerAdminMailRoutes(app, {
    users,
    adminAuth: (_req, _res, next) => next(),
    adminSecret: 'test-secret',
    saveDataToDisk: (...ids) => { saveCalls.push(ids); return Promise.resolve(); },
    currentSeason: currentGameSeason,
    storage: {
      useKv: true,
      loadAllUsers: async () => { loadAllCalls += 1; return kvMap; },
    },
  });
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
}

after(() => server && server.close());

const post = (p, body) => fetch(`${base}${p}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
}).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

describe('admin mail campaign — recipients come from KV, not instance memory', () => {
  it('preview and send see all KV players although memory holds only one', async () => {
    await start(40);
    const preview = await post('/api/admin/mail/preview', DRAFT);
    assert.equal(preview.status, 200);
    // 40 из «KV» + 1 «прогретый» in-memory — раньше находило только in-memory.
    assert.equal(preview.body.preview.recipientCount, 41);
    assert.equal(preview.body.preview.overLimit, false);
    assert.equal(preview.body.preview.maxRecipients, MAX_CAMPAIGN_RECIPIENTS);

    const send = await post('/api/admin/mail/send', {
      draft: preview.body.draft,
      previewToken: preview.body.previewToken,
    });
    assert.equal(send.status, 200);
    assert.equal(send.body.result.delivered, 41);

    // Письмо реально легло в ящики KV-игроков, а не только «прогретого».
    assert.equal(kvMap.guest_0.mailbox.length, 1);
    assert.equal(kvMap.guest_39.mailbox.length, 1);
    assert.equal(users.mem_only.mailbox.length, 1);

    // Сохранение пошло батчами по MAIL_SAVE_BATCH, а не одним вызовом на всех.
    assert.ok(saveCalls.length >= 2, `ожидали батчи, вызовов: ${saveCalls.length}`);
    for (const batch of saveCalls) assert.ok(batch.length <= MAIL_SAVE_BATCH);
    assert.equal(saveCalls.flat().length, 41);

    // Повторная отправка той же кампании идемпотентна (дедуп по campaignId).
    const again = await post('/api/admin/mail/send', {
      draft: preview.body.draft,
      previewToken: preview.body.previewToken,
    });
    assert.equal(again.status, 200);
    assert.equal(again.body.result.delivered, 0);
    assert.equal(again.body.result.alreadyDelivered, 41);
  });

  it('falls back to in-memory recipients when KV is unavailable', async () => {
    await start(0);
    kvMap = null; // loadAllUsers «упал»
    const preview = await post('/api/admin/mail/preview', DRAFT);
    assert.equal(preview.status, 200);
    assert.equal(preview.body.preview.recipientCount, 1); // только mem_only
  });

  it('blocks a campaign above the recipient limit without explicit confirmation', async () => {
    await start(MAX_CAMPAIGN_RECIPIENTS + 10);
    const preview = await post('/api/admin/mail/preview', DRAFT);
    assert.equal(preview.status, 200);
    assert.equal(preview.body.preview.overLimit, true);

    const send = await post('/api/admin/mail/send', {
      draft: preview.body.draft,
      previewToken: preview.body.previewToken,
    });
    assert.equal(send.status, 400);
    assert.equal(send.body.code, 'LARGE_CAMPAIGN_CONFIRM_REQUIRED');
    assert.equal(saveCalls.length, 0, 'без подтверждения ничего не сохраняем');

    const confirmed = await post('/api/admin/mail/send', {
      draft: preview.body.draft,
      previewToken: preview.body.previewToken,
      confirmLargeCampaign: true,
    });
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.body.result.delivered, MAX_CAMPAIGN_RECIPIENTS + 11);
  });
});
