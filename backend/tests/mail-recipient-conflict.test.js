// Конфликт ОДНОГО получателя не должен рушить всю рассылку.
//
// Прод, 30 июля: владелец жаловался, что рассылка не работает. Первые попытки
// отбивались 401 (мёртвая админ-сессия), но после логина пошли 503 —
// 5 штук на /api/admin/mail/send. Причина: saveDataToDisk(...batch) отдаёт
// пачку профилей в saveGameData, тот пишет их одним Promise.all, и CAS-конфликт
// ЛЮБОГО получателя (игрок, который прямо сейчас играет) отклонял запись всей
// пачки. Админ получал 503, хотя часть писем уже легла в KV — то есть рассылка
// была доставлена частично, а выглядела как полностью провалившаяся.
//
// Тот же класс, что конфликт реферера на /api/init: чужой устаревший профиль
// ломает запрос человеку, который ни при чём.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { registerAdminMailRoutes, MAIL_SAVE_BATCH } = require('../mail-system');
const { currentGameSeason } = require('../game-season');

const DRAFT = {
  type: 'news',
  title: 'Новости сервера',
  body: 'Текст новости для всех игроков.',
  expiresDays: 14,
  audience: { type: 'all' },
};

const player = (id, lastUpdate = Date.now()) => ({
  id,
  lastUpdate,
  createdAt: lastUpdate,
  resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0 },
  heroes: [],
  mailbox: [],
});

/**
 * @param {object} opts
 * @param {string[]} opts.conflictIds — чьи профили отклоняют ПЕРВУЮ запись
 * @param {string[]} [opts.hardFailIds] — чьи профили не спасает и повтор
 */
function makeHarness({ count = 12, conflictIds = [], hardFailIds = [] } = {}) {
  const kv = {};
  const users = {};
  for (let i = 0; i < count; i += 1) {
    const p = player(`guest_${String(i).padStart(3, '0')}`);
    kv[p.id] = JSON.parse(JSON.stringify(p));
    users[p.id] = p;
  }
  const pendingConflict = new Set(conflictIds);
  const hardFail = new Set(hardFailIds);
  const log = { batchSaves: [], singleSaves: [], loads: [], directWrites: [] };

  const storage = {
    useKv: true,
    loadAllPlayerCards: async () => Object.fromEntries(Object.values(kv).map((u) => [u.id, {
      __card: true, cardVersion: 3, id: u.id, name: u.id, firstName: u.id,
      lastUpdate: u.lastUpdate, createdAt: u.createdAt, power: 1,
    }])),
    countIndexedUsers: async () => Object.keys(kv).length,
    loadAllUsers: async () => kv,
    loadUsersByIds: async (ids) => Object.fromEntries(ids.filter((id) => kv[id]).map((id) => [id, users[id] || kv[id]])),
    loadUser: async (id) => {
      log.loads.push(id);
      return kv[id] ? JSON.parse(JSON.stringify(kv[id])) : null;
    },
    saveUser: async (id, u) => {
      log.directWrites.push(id);
      if (hardFail.has(id)) {
        const err = new Error(`Storage conflict for ${id}`);
        err.code = 'STORAGE_CONFLICT';
        throw err;
      }
      kv[id] = JSON.parse(JSON.stringify(u));
      return { ok: true };
    },
  };

  // Ведёт себя как настоящий saveGameData: конфликт одного id роняет весь батч.
  const saveUsersDirect = async (ids) => {
    (ids.length > 1 ? log.batchSaves : log.singleSaves).push([...ids]);
    const conflicted = ids.find((id) => pendingConflict.has(id) || hardFail.has(id));
    if (conflicted) {
      if (ids.length === 1) pendingConflict.delete(conflicted); // одиночная запись «расчищает» первый конфликт
      const err = new Error(`Storage conflict for ${conflicted}: expected v1, got v5`);
      err.code = 'STORAGE_CONFLICT';
      err.userId = conflicted;
      throw err;
    }
    for (const id of ids) kv[id] = JSON.parse(JSON.stringify(users[id]));
    return { ok: true };
  };

  const app = express();
  app.use(express.json());
  registerAdminMailRoutes(app, {
    users,
    adminAuth: (_q, _s, next) => next(), // авторизация покрыта admin-mail-auth-e2e
    adminSecret: 'test-secret',
    saveDataToDisk: async (...ids) => saveUsersDirect(ids),
    saveUsersDirect,
    currentSeason: currentGameSeason,
    storage,
  });
  return { app, users, kv, log, storage };
}

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve({
      server,
      base: `http://127.0.0.1:${server.address().port}`,
    }));
  });
}

async function sendCampaign(base) {
  const post = (p, body) => fetch(`${base}${p}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

  const preview = await post('/api/admin/mail/preview', DRAFT);
  assert.equal(preview.status, 200, `предпросмотр: ${JSON.stringify(preview.body)}`);
  const send = await post('/api/admin/mail/send', {
    draft: preview.body.draft,
    previewToken: preview.body.previewToken,
  });
  return { preview, send };
}

describe('рассылка переживает конфликт получателя', () => {
  it('конфликт одного игрока НЕ роняет отправку — 200 и письма у всех', async () => {
    const h = makeHarness({ count: 12, conflictIds: ['guest_005'] });
    const { server, base } = await listen(h.app);
    try {
      const { send } = await sendCampaign(base);

      assert.equal(send.status, 200, `отправка: ${JSON.stringify(send.body)}`);
      assert.equal(send.body.result.unsaved, 0, 'все получатели записаны');
      assert.ok(send.body.result.delivered >= 12);

      // Конфликтный профиль перечитан и записан повторно — с письмом.
      assert.ok(h.log.loads.includes('guest_005'), 'свежая копия перечитана');
      assert.ok(h.log.directWrites.includes('guest_005'), 'повторная запись сделана');
      assert.equal(h.kv.guest_005.mailbox.length, 1, 'письмо в KV у конфликтного игрока');
      assert.equal(h.kv.guest_005.mailbox[0].title, DRAFT.title);
      // И у остальных из той же пачки письмо тоже доехало.
      assert.equal(h.kv.guest_000.mailbox.length, 1);
      assert.equal(h.kv.guest_011.mailbox.length, 1);
    } finally { server.close(); }
  });

  it('быстрый путь остаётся батчевым: поштучно разбирается только упавшая пачка', async () => {
    const h = makeHarness({ count: MAIL_SAVE_BATCH * 3, conflictIds: ['guest_000'] });
    const { server, base } = await listen(h.app);
    try {
      await sendCampaign(base);
      assert.ok(h.log.batchSaves.length >= 3, `батчей было ${h.log.batchSaves.length}`);
      // Поштучно разобрана ровно одна пачка — та, где конфликт.
      assert.equal(h.log.singleSaves.length, MAIL_SAVE_BATCH, 'разобрана одна пачка, а не вся база');
    } finally { server.close(); }
  });

  it('кого не спасли даже повтором — попадает в ответ числом, а не теряется молча', async () => {
    const h = makeHarness({ count: 12, hardFailIds: ['guest_007'] });
    const { server, base } = await listen(h.app);
    try {
      const { send } = await sendCampaign(base);
      assert.equal(send.status, 200, 'рассылка всё равно завершилась');
      assert.equal(send.body.result.unsaved, 1);
      assert.deepEqual(send.body.result.unsavedUserIds, ['guest_007']);
      // Остальные не пострадали.
      assert.equal(h.kv.guest_006.mailbox.length, 1);
      assert.equal(h.kv.guest_008.mailbox.length, 1);
    } finally { server.close(); }
  });

  it('повторная отправка того же письма добивает остаток и не дублирует', async () => {
    const h = makeHarness({ count: 6, hardFailIds: ['guest_003'] });
    const { server, base } = await listen(h.app);
    try {
      const first = await sendCampaign(base);
      assert.equal(first.send.body.result.unsaved, 1);

      // «Починили» игрока и отправили ТУ ЖЕ кампанию заново — тем же токеном
      // предпросмотра: campaignId выводится из него, и только он делает повтор
      // идемпотентным (новый расчёт — это уже другое письмо, так и задумано).
      h.storage.saveUser = async (id, u) => { h.kv[id] = JSON.parse(JSON.stringify(u)); return { ok: true }; };
      const second = await fetch(`${base}/api/admin/mail/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draft: first.preview.body.draft,
          previewToken: first.preview.body.previewToken,
        }),
      }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

      assert.equal(second.status, 200);
      assert.equal(second.body.result.unsaved, 0, 'остаток дописан');
      assert.equal(second.body.result.delivered, 0, 'повторно никому не доставлено');
      // Письмо у всех ровно одно: гейт по campaignId держит идемпотентность.
      for (const id of Object.keys(h.kv)) {
        assert.ok(h.kv[id].mailbox.length <= 1, `${id}: писем ${h.kv[id].mailbox.length}`);
      }
    } finally { server.close(); }
  });

  it('не-CAS ошибка сохранения по-прежнему видна, а не проглатывается', async () => {
    const h = makeHarness({ count: 4 });
    const app = express();
    app.use(express.json());
    registerAdminMailRoutes(app, {
      users: h.users,
      adminAuth: (_q, _s, next) => next(),
      adminSecret: 'test-secret',
      saveDataToDisk: async () => { throw new Error('KV недоступен'); },
      saveUsersDirect: async () => { throw new Error('KV недоступен'); },
      currentSeason: currentGameSeason,
      storage: h.storage,
    });
    const { server, base } = await listen(app);
    try {
      const post = (p, body) => fetch(`${base}${p}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
      const preview = await post('/api/admin/mail/preview', DRAFT);
      const send = await post('/api/admin/mail/send', {
        draft: preview.body.draft, previewToken: preview.body.previewToken,
      });
      assert.equal(send.status, 400);
      assert.match(send.body.error, /KV недоступен/);
    } finally { server.close(); }
  });
});
