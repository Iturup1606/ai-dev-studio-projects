const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('fs');
const path = require('path');

const ORDERS_FILE = path.join(__dirname, '..', 'shop-orders-data.json');

const { createStarsOrder, getOrder } = require('../shop-orders');
const { registerTelegramWebhook } = require('../telegram-webhook');
const { grantPersistVerify } = require('../shop-routes');
const { applyResourceChange } = require('../anti-cheat/resource-ledger');
const { shopPaymentRefKey } = require('../storage');

const SECRET = 'test-webhook-secret';

describe('POST /api/telegram/webhook', () => {
  let server;
  let base;
  const realLog = console.log;
  const realErr = console.error;
  const savedEnv = {};

  const users = {
    guest_w: { id: 'guest_w', lordLevel: 10, resources: {} },
  };

  // Фейк answerPreCheckoutQuery: захватывает ответы боту.
  const preCheckoutAnswers = [];
  const fakeAnswer = async (args) => { preCheckoutAnswers.push(args); return { ok: true }; };

  // Фейк claimPaymentRef: SET NX семантика на реальных ключах.
  const claimed = {};
  const fakeClaim = async (prefix, ref, orderId) => {
    const key = shopPaymentRefKey(prefix, ref);
    if (claimed[key] == null) { claimed[key] = orderId; return { ok: true, orderId }; }
    if (claimed[key] === orderId) return { ok: true, orderId, alreadyOurs: true };
    return { ok: false, conflict: true, orderId: claimed[key] };
  };

  // grantPersistVerify подменяемый в рантайме (для кейса сбоя выдачи).
  let grantImpl = (...args) => grantPersistVerify(...args);

  async function postWebhook(update, secret = SECRET) {
    const resp = await fetch(`${base}/api/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': secret,
      },
      body: JSON.stringify(update),
    });
    return { status: resp.status, body: await resp.json() };
  }

  async function newOrder(productId = 'diamonds_100') {
    const r = await createStarsOrder({ userId: 'guest_w', productId });
    assert.equal(r.ok, true);
    return r.order;
  }

  before(async () => {
    console.log = () => {};
    console.error = () => {};
    for (const k of ['TELEGRAM_WEBHOOK_SECRET', 'TELEGRAM_BOT_TOKEN']) {
      savedEnv[k] = process.env[k];
    }
    process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;
    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';

    const app = express();
    app.use(express.json());
    registerTelegramWebhook(app, {
      users,
      saveDataToDisk: async () => {},
      publicState: (u) => ({ id: u.id }),
      antiCheat: {
        applyResourceChange,
        recordClaim() {},
        assertNotClaimed() { return { ok: true }; },
      },
      getVipProgress: () => null,
      rewardDeps: {},
      saveSecondaryUser: async () => {},
      findUser: async (id) => users[id] || null,
      answerPreCheckout: fakeAnswer,
      claimPaymentRef: fakeClaim,
      grantPersistVerify: (...args) => grantImpl(...args),
    });
    await new Promise((r) => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((r) => {
    console.log = realLog;
    console.error = realErr;
    for (const k of Object.keys(savedEnv)) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    try { fs.rmSync(ORDERS_FILE, { force: true }); } catch { /* ignore */ }
    return server ? server.close(r) : r();
  }));

  it('неверный секрет → 401, апдейт не обрабатывается', async () => {
    const order = await newOrder();
    const before = preCheckoutAnswers.length;
    const { status } = await postWebhook({
      pre_checkout_query: { id: 'q_bad', currency: 'XTR', total_amount: 100, invoice_payload: order.orderId },
    }, 'wrong-secret');
    assert.equal(status, 401);
    assert.equal(preCheckoutAnswers.length, before, 'pre_checkout не дошёл до обработчика');
  });

  it('pre_checkout: валидный заказ → ok: true', async () => {
    const order = await newOrder();
    const { status } = await postWebhook({
      pre_checkout_query: { id: 'q_ok', currency: 'XTR', total_amount: 100, invoice_payload: order.orderId },
    });
    assert.equal(status, 200);
    const ans = preCheckoutAnswers[preCheckoutAnswers.length - 1];
    assert.equal(ans.queryId, 'q_ok');
    assert.equal(ans.ok, true);
  });

  it('pre_checkout: чужая сумма или несуществующий заказ → ok: false', async () => {
    const order = await newOrder();
    await postWebhook({
      pre_checkout_query: { id: 'q_amt', currency: 'XTR', total_amount: 999, invoice_payload: order.orderId },
    });
    let ans = preCheckoutAnswers[preCheckoutAnswers.length - 1];
    assert.equal(ans.ok, false);
    assert.ok(ans.errorMessage);

    await postWebhook({
      pre_checkout_query: { id: 'q_unknown', currency: 'XTR', total_amount: 100, invoice_payload: 'ord_missing' },
    });
    ans = preCheckoutAnswers[preCheckoutAnswers.length - 1];
    assert.equal(ans.ok, false);
  });

  it('successful_payment начисляет ровно один раз при двойной доставке', async () => {
    const user = users.guest_w;
    const before = user.resources.crystals || 0;
    const order = await newOrder();
    const update = {
      message: {
        successful_payment: {
          currency: 'XTR', total_amount: 100,
          invoice_payload: order.orderId,
          telegram_payment_charge_id: `chg_${order.orderId}`,
        },
      },
    };
    const r1 = await postWebhook(update);
    assert.equal(r1.status, 200);
    assert.equal((user.resources.crystals || 0) - before, 130, 'первое начисление');
    let stored = await getOrder(order.orderId);
    assert.equal(stored.status, 'fulfilled');
    assert.equal(stored.telegramPaymentChargeId, `chg_${order.orderId}`);

    const r2 = await postWebhook(update); // ретрай Telegram
    assert.equal(r2.status, 200);
    assert.equal((user.resources.crystals || 0) - before, 130, 'повторная доставка не дублирует выдачу');
    stored = await getOrder(order.orderId);
    assert.equal(stored.status, 'fulfilled');
  });

  it('charge id, привязанный к другому заказу, → 200 и ничего не делает', async () => {
    const user = users.guest_w;
    const before = user.resources.crystals || 0;
    const order = await newOrder();
    await fakeClaim('tgcharge', 'chg_taken', 'ord_someone_else');
    const { status } = await postWebhook({
      message: {
        successful_payment: {
          currency: 'XTR', total_amount: 100,
          invoice_payload: order.orderId,
          telegram_payment_charge_id: 'chg_taken',
        },
      },
    });
    assert.equal(status, 200);
    assert.equal(user.resources.crystals || 0, before, 'выдачи не было');
    const stored = await getOrder(order.orderId);
    assert.equal(stored.status, 'pending', 'заказ не подтверждён чужим платежом');
  });

  it('сбой выдачи не теряет платёж: confirmed + needs_review, ответ 200', async () => {
    const user = users.guest_w;
    const before = user.resources.crystals || 0;
    const order = await newOrder();
    grantImpl = async () => ({ ok: false, code: 'TEST_GRANT_FAIL' });
    try {
      const { status } = await postWebhook({
        message: {
          successful_payment: {
            currency: 'XTR', total_amount: 100,
            invoice_payload: order.orderId,
            telegram_payment_charge_id: `chg_fail_${order.orderId}`,
          },
        },
      });
      assert.equal(status, 200, 'всегда 200 — Telegram не ретраит');
    } finally {
      grantImpl = (...args) => grantPersistVerify(...args);
    }
    const stored = await getOrder(order.orderId);
    assert.equal(stored.status, 'confirmed', 'платёж подтверждён, не failed');
    assert.equal(stored.recoveryStatus, 'needs_review', 'помечен для ручного разбора');
    assert.equal(stored.lastReconcileErrorCode, 'TEST_GRANT_FAIL');
    assert.equal(user.resources.crystals || 0, before, 'ничего не начислено');
  });

  it('successful_payment с неверной суммой → needs_review, выдачи нет', async () => {
    const user = users.guest_w;
    const before = user.resources.crystals || 0;
    const order = await newOrder();
    const { status } = await postWebhook({
      message: {
        successful_payment: {
          currency: 'XTR', total_amount: 777,
          invoice_payload: order.orderId,
          telegram_payment_charge_id: `chg_mismatch_${order.orderId}`,
        },
      },
    });
    assert.equal(status, 200);
    const stored = await getOrder(order.orderId);
    assert.equal(stored.status, 'pending');
    assert.equal(stored.recoveryStatus, 'needs_review');
    assert.equal(stored.lastReconcileErrorCode, 'STARS_AMOUNT_MISMATCH');
    assert.equal(user.resources.crystals || 0, before);
  });
});

describe('POST /api/telegram/webhook — /start (гибридная доставка картинки)', () => {
  let server;
  let base;
  const realLog = console.log;
  const realErr = console.error;
  const savedEnv = {};

  // Хранилище file_id в тестах — простая переменная вместо реального KV.
  let storedFileId = null;
  const fakeGetStartPhotoFileId = async () => storedFileId;
  const fakeSetStartPhotoFileId = async (fileId) => { storedFileId = fileId; return { ok: true }; };

  const photoCalls = [];
  const textCalls = [];
  // По умолчанию — успешная отправка, тест «сбой» подменяет на лету.
  let sendPhotoImpl = async ({ photo, caption, replyMarkup }) => {
    photoCalls.push({ photo, caption, replyMarkup });
    return { ok: true, fileId: 'file_from_telegram_biggest_size' };
  };
  let sendMessageImpl = async ({ text, replyMarkup }) => {
    textCalls.push({ text, replyMarkup });
    return { ok: true };
  };

  const SECRET = 'test-webhook-secret-start';
  const START_PHOTO_URL = 'https://ageofblood.net/images/start-banner.jpg';

  async function postStart(chatId = 777) {
    const resp = await fetch(`${base}/api/telegram/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-telegram-bot-api-secret-token': SECRET,
      },
      body: JSON.stringify({ message: { chat: { id: chatId }, text: '/start' } }),
    });
    return { status: resp.status, body: await resp.json() };
  }

  before(async () => {
    console.log = () => {};
    console.error = () => {};
    for (const k of ['TELEGRAM_WEBHOOK_SECRET', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_START_PHOTO_URL']) {
      savedEnv[k] = process.env[k];
    }
    process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;
    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
    process.env.TELEGRAM_START_PHOTO_URL = START_PHOTO_URL;

    const app = express();
    app.use(express.json());
    registerTelegramWebhook(app, {
      users: {},
      saveDataToDisk: async () => {},
      publicState: (u) => ({ id: u.id }),
      findUser: async () => null,
      answerPreCheckout: async () => ({ ok: true }),
      claimPaymentRef: async () => ({ ok: true }),
      grantPersistVerify: async () => ({ ok: true }),
      sendPhoto: (...args) => sendPhotoImpl(...args),
      sendMessage: (...args) => sendMessageImpl(...args),
      getStartPhotoFileId: fakeGetStartPhotoFileId,
      setStartPhotoFileId: fakeSetStartPhotoFileId,
    });
    await new Promise((r) => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((r) => {
    console.log = realLog;
    console.error = realErr;
    for (const k of Object.keys(savedEnv)) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    return server ? server.close(r) : r();
  }));

  it('первый /start: нет сохранённого file_id → отправка по URL, ответ сохраняет file_id', async () => {
    storedFileId = null;
    photoCalls.length = 0;
    const { status } = await postStart();
    assert.equal(status, 200);
    assert.equal(photoCalls.length, 1, 'sendPhoto вызван ровно один раз');
    assert.equal(photoCalls[0].photo, START_PHOTO_URL, 'первый раз шлём по прямому URL');
    assert.match(photoCalls[0].caption, /Age of Blood/);
    assert.deepEqual(photoCalls[0].replyMarkup, {
      inline_keyboard: [[{ text: '▶️ Играть', web_app: { url: 'https://ageofblood.net' } }]],
    });
    assert.equal(storedFileId, 'file_from_telegram_biggest_size', 'file_id из ответа Telegram сохранён в KV');
  });

  it('второй /start: использует сохранённый file_id, за URL не ходит', async () => {
    storedFileId = 'file_from_telegram_biggest_size'; // как будто уже сохранён предыдущим /start
    photoCalls.length = 0;
    const { status } = await postStart();
    assert.equal(status, 200);
    assert.equal(photoCalls.length, 1, 'sendPhoto вызван ровно один раз');
    assert.equal(photoCalls[0].photo, 'file_from_telegram_biggest_size', 'второй раз шлём сохранённым file_id, не URL');
  });

  it('sendPhoto по URL падает → текстовый fallback, /start не молчит', async () => {
    storedFileId = null; // сохранённого file_id ещё нет — сразу пойдём в URL-ветку
    photoCalls.length = 0;
    textCalls.length = 0;
    const originalSendPhoto = sendPhotoImpl;
    sendPhotoImpl = async ({ photo, caption, replyMarkup }) => {
      photoCalls.push({ photo, caption, replyMarkup });
      return { ok: false, error: 'простая заглушка недоступна' };
    };
    try {
      const { status } = await postStart();
      assert.equal(status, 200, 'вебхук всё равно отвечает 200 — Telegram не должен ретраить');
      assert.equal(photoCalls.length, 1, 'попытка sendPhoto по URL была');
      assert.equal(textCalls.length, 1, 'ушёл текстовый fallback');
      assert.match(textCalls[0].text, /Age of Blood/);
      assert.deepEqual(textCalls[0].replyMarkup, {
        inline_keyboard: [[{ text: '▶️ Играть', web_app: { url: 'https://ageofblood.net' } }]],
      });
      assert.equal(storedFileId, null, 'file_id не сохраняется — успешной отправки картинки не было');
    } finally {
      sendPhotoImpl = originalSendPhoto;
    }
  });
});
