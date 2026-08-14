// fix/order-consistency-guards. Два сценария, по аналогии с
// combat-report-stale-power.test.js (тот же класс бага — устаревшее чтение
// между serverless-инстансами, только там findUser/users[], здесь
// getOrder/ordersById):
//
//  1. markStarsOrderConfirmed теперь проверяет результат saveShopOrder и не
//     делает вид, что подтверждение устойчиво, если запись не удалась.
//  2. getOrder({fresh}) — freshness-гейт по аналогии с findUser({fresh}):
//     мутирующие функции (noteRecoveryAttempt и т.д.) больше не перезаписывают
//     свежее состояние заказа устаревшей локальной копией.
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const storage = require('../storage');

// shop-orders.js persistOrdersToDisk() пишет НАСТОЯЩИЙ файл на диске (не
// стабится) — он переживает отдельные `it`, и в общем прогоне это тот же
// физический файл, что использует telegram-webhook.test.js/shop-stars-order.
// test.js. Без очистки loadOrdersFromDisk() в fresh-модуле следующего теста
// подхватывает заказы предыдущего запуска (ord_3 «просачивался» именно так).
const ORDERS_FILE = path.join(__dirname, '..', 'shop-orders-data.json');
function removeOrdersFile() { try { fs.rmSync(ORDERS_FILE, { force: true }); } catch { /* ignore */ } }

// "KV" — источник истины, как kv в combat-report-stale-power.test.js. Пишем
// напрямую в обход per-инстанс кэша shop-orders.js — имитирует запись ДРУГИМ
// инстансом/запросом.
let KV = {};
// Переключатель поведения saveShopOrder. ВАЖНО: shop-orders.js делает
// `const { saveShopOrder } = require('./storage')` — деструктуризация захватывает
// ссылку НА МОМЕНТ require. Переприсвоение storage.saveShopOrder ПОСЛЕ того, как
// shop-orders уже загружен, на уже захваченную ссылку не повлияет. Поэтому стаб —
// один и тот же на весь тест, а поведение переключается через эту переменную.
// null → успех; { error } → genuine-сбой (KV настроен); {} → {ok:false} без error
// (KV не настроен). Срабатывает РОВНО ОДИН раз — реалистичная переходная
// заминка записи, а не постоянный отказ KV — и это нужно тесту на весь
// вебхук-поток: markOrderNeedsReview делает СВОЙ отдельный saveShopOrder сразу
// следующим шагом, и его запись обязана устоять, иначе needs_review было бы
// нечем подтвердить в KV.
let saveShopOrderFailure = null;
// Тот же приём для loadShopOrder — например, чтобы симулировать локальный
// режим без KV (там оно возвращает null безусловно), не трогая при этом
// storage.loadShopOrder напрямую посреди теста.
let loadShopOrderReturnsNull = false;

function installStorageStubs() {
  removeOrdersFile();
  KV = {};
  saveShopOrderFailure = null;
  loadShopOrderReturnsNull = false;
  storage.loadShopOrder = async (orderId) => {
    if (loadShopOrderReturnsNull) return null;
    return KV[orderId] ? { ...KV[orderId] } : null;
  };
  storage.saveShopOrder = async (order) => {
    if (saveShopOrderFailure) {
      const failure = saveShopOrderFailure;
      saveShopOrderFailure = null;
      return { ok: false, ...failure };
    }
    KV[order.orderId] = { ...order };
    return { ok: true };
  };
}

// Свежий модуль shop-orders.js на каждый тест — чистый per-инстанс ordersById,
// как отдельный «холодный» инстанс (тот же приём, что и delete require.cache
// в combat-report-stale-power.test.js для findUser-зависимых роутов).
function freshShopOrders() {
  delete require.cache[require.resolve('../shop-orders')];
  return require('../shop-orders');
}

describe('getOrder({fresh}) — freshness-гейт по аналогии с findUser({fresh})', () => {
  beforeEach(() => installStorageStubs());

  it('без fresh — отдаёт закэшированную (устаревшую) копию инстанса', async () => {
    const shopOrders = freshShopOrders();
    KV.ord_1 = { orderId: 'ord_1', status: 'pending' };

    const cached = await shopOrders.getOrder('ord_1'); // кладёт в ordersById этого инстанса
    assert.equal(cached.status, 'pending');

    // Другой инстанс/запрос подтвердил заказ — пишем прямо в KV, этот инстанс
    // про это ничего не знает (ordersById всё ещё держит 'pending').
    KV.ord_1 = { orderId: 'ord_1', status: 'confirmed', confirmedAt: 12345 };

    const stale = await shopOrders.getOrder('ord_1');
    assert.equal(stale.status, 'pending', 'без fresh — устаревший кэш инстанса, это и был баг');
  });

  it('с fresh:true — всегда идёт в KV, видит актуальное состояние', async () => {
    const shopOrders = freshShopOrders();
    KV.ord_2 = { orderId: 'ord_2', status: 'pending' };
    await shopOrders.getOrder('ord_2'); // прогреваем кэш инстанса 'pending'-копией

    KV.ord_2 = { orderId: 'ord_2', status: 'confirmed', confirmedAt: 99999 };

    const fresh = await shopOrders.getOrder('ord_2', { fresh: true });
    assert.equal(fresh.status, 'confirmed', 'fresh:true обязан увидеть актуальное состояние из KV');
    assert.equal(fresh.confirmedAt, 99999);
  });

  it('fresh:true при пустом ответе KV не теряет реальный заказ — фолбэк на кэш инстанса', async () => {
    const shopOrders = freshShopOrders();
    KV.ord_3 = { orderId: 'ord_3', status: 'pending' };
    const cached = await shopOrders.getOrder('ord_3'); // прогревает кэш инстанса
    assert.equal(cached.status, 'pending');

    // Локальный режим без KV (storage.js: !useKv → loadShopOrder всегда null) —
    // fresh:true не должен трактовать это как «заказа не существует» и терять
    // уже известный кэш инстанса.
    loadShopOrderReturnsNull = true;

    const fresh = await shopOrders.getOrder('ord_3', { fresh: true });
    assert.ok(fresh, 'fresh:true не должен вернуть null для реально существующего (закэшированного) заказа');
    assert.equal(fresh.status, 'pending', 'откат на кэш инстанса, раз KV ничего не вернул');
  });
});

describe('noteRecoveryAttempt — не затирает confirmed устаревшей локальной копией', () => {
  beforeEach(() => installStorageStubs());

  it('заказ, подтверждённый другим инстансом во время скана, не откатывается обратно в pending', async () => {
    const shopOrders = freshShopOrders();
    KV.ord_4 = { orderId: 'ord_4', status: 'pending' };

    // recoverPendingOrders получает `order` из getOrder(id) без fresh (кандидатный
    // цикл сканирует список ДО долгого RPC-похода) — воспроизводим это: инстанс
    // закэшировал 'pending'-копию до начала скана.
    const staleOrderRef = await shopOrders.getOrder('ord_4');
    assert.equal(staleOrderRef.status, 'pending');

    // Пока идёт скан (или просто прошло время), вебхук на ДРУГОМ инстансе
    // подтвердил заказ — пишем прямо в KV.
    KV.ord_4 = { orderId: 'ord_4', status: 'confirmed', confirmedAt: 55555 };

    await shopOrders.noteRecoveryAttempt(staleOrderRef, 'NO_ONCHAIN_PAYMENT');

    assert.equal(KV.ord_4.status, 'confirmed', 'confirmed не затёрт устаревшей pending-копией — это и есть фикс');
    assert.equal(KV.ord_4.confirmedAt, 55555, 'остальные поля свежей записи тоже сохранены');
    assert.equal(KV.ord_4.reconcileAttempts, 1, 'попытка восстановления всё равно зафиксирована');
    assert.equal(KV.ord_4.recoveryStatus, 'searching');

    // Объект, который держит вызывающий код (recoverPendingOrders), тоже
    // обновлён — иначе он вывел бы в out[] устаревшие attempts/recoveryStatus.
    assert.equal(staleOrderRef.status, 'confirmed', 'ссылка вызывающего кода синхронизирована со свежими данными');
    assert.equal(staleOrderRef.reconcileAttempts, 1);
  });

  it('контроль: слепая перезапись устаревшей ссылкой без freshness-гейта воспроизводит баг (документирует регрессию)', async () => {
    // Старое поведение noteRecoveryAttempt: мутирует и сохраняет ИМЕННО тот
    // объект, что был передан, без похода в KV за актуальной копией.
    KV.ord_5 = { orderId: 'ord_5', status: 'pending' };
    const staleOrder = { ...KV.ord_5 }; // то, что держал вызывающий код ДО этого фикса
    KV.ord_5 = { orderId: 'ord_5', status: 'confirmed', confirmedAt: 77777 }; // другой инстанс подтвердил

    staleOrder.reconcileAttempts = 1;
    await storage.saveShopOrder(staleOrder); // старое поведение: сохраняем то, что на руках

    assert.equal(KV.ord_5.status, 'pending', 'старое поведение стирает confirmed устаревшей копией — ровно так и застрял реальный заказ');
  });

  it('markPlayerClaimed — та же защита: не затирает confirmed отметкой claim поверх устаревшей копии', async () => {
    const shopOrders = freshShopOrders();
    KV.ord_6 = { orderId: 'ord_6', status: 'pending' };
    const staleOrderRef = await shopOrders.getOrder('ord_6');

    KV.ord_6 = { orderId: 'ord_6', status: 'confirmed', confirmedAt: 11111 };

    await shopOrders.markPlayerClaimed(staleOrderRef);

    assert.equal(KV.ord_6.status, 'confirmed', 'confirmed не затёрт отметкой playerClaimedAt поверх устаревшей копии');
    assert.ok(KV.ord_6.playerClaimedAt, 'при этом сама отметка claim записана');
    assert.equal(staleOrderRef.status, 'confirmed', 'ссылка вызывающего кода синхронизирована');
  });
});

// Второй найденный по итогам поиска "getOrder без fresh → потом безусловная
// перезапись целого объекта" случай (помимо noteRecoveryAttempt/markPlayerClaimed):
// grantPersistVerify (shop-routes.js) на неудачной выдаче сам делает
// storage.saveShopOrder(order) целиком, а order приходит от вызывающего кода —
// например, reconcileUserOrders (лёгкий путь на /api/init) читает заказы через
// getOrder(id) БЕЗ {fresh:true}.
describe('grantPersistVerify — partial-grant save тоже не затирает confirmed устаревшей копией', () => {
  beforeEach(() => installStorageStubs());

  it('fulfillRealShopOrder падает (нет addHeroToUser) → partialGrant сохраняется, confirmed/остальные поля не затёрты', async () => {
    const shopOrders = freshShopOrders();
    delete require.cache[require.resolve('../shop-routes')];
    const { grantPersistVerify } = require('../shop-routes');
    const { getRealShopProduct } = require('../shop-catalog');

    KV.ord_10 = {
      orderId: 'ord_10', userId: 'u1', status: 'pending',
      productId: 'starter_epic_bundle', reward: { epicHero: true, epicEquipment: true },
    };
    // Кандидатный цикл reconcileUserOrders читает БЕЗ fresh — воспроизводим это:
    // инстанс закэшировал 'pending'-копию.
    const staleOrderRef = await shopOrders.getOrder('ord_10');
    assert.equal(staleOrderRef.status, 'pending');

    // Другой инстанс/запрос подтвердил заказ, пока эта копия лежала в кэше.
    KV.ord_10 = {
      orderId: 'ord_10', userId: 'u1', status: 'confirmed', confirmedAt: 22222,
      productId: 'starter_epic_bundle', reward: { epicHero: true, epicEquipment: true },
    };

    const product = getRealShopProduct('starter_epic_bundle');
    const user = { id: 'u1' };
    const ac = { applyResourceChange() {}, recordClaim() {} };
    // rewardDeps: {} — намеренно без addHeroToUser, чтобы fulfillRealShopOrder
    // детерминированно упал на epicHero-ветке (см. shop-fulfillment.js) и
    // grantPersistVerify дошёл до своего saveShopOrder(order) на неудаче.
    const done = await grantPersistVerify(
      staleOrderRef, product, user,
      { antiCheat: ac, saveDataToDisk: async () => {}, rewardDeps: {} },
      {},
    );

    assert.equal(done.ok, false, 'fulfillRealShopOrder обязан упасть без addHeroToUser в rewardDeps');
    assert.equal(KV.ord_10.status, 'confirmed', 'confirmed не затёрт устаревшей pending-копией через partialGrant-сохранение');
    assert.equal(KV.ord_10.confirmedAt, 22222, 'остальные поля свежей записи тоже сохранены');
  });
});

describe('markStarsOrderConfirmed — проверяет результат saveShopOrder, не отбрасывает молча', () => {
  beforeEach(() => installStorageStubs());

  it('saveShopOrder упал с genuine-ошибкой (KV настроен, запись не устояла) → ok:false, ORDER_CONFIRM_SAVE_FAILED', async () => {
    saveShopOrderFailure = { error: 'ECONNRESET' }; // симулируем сбой записи ДО require — см. комментарий у переменной
    const shopOrders = freshShopOrders();
    KV.ord_7 = { orderId: 'ord_7', status: 'pending', expectedAmount: '100' };

    const r = await shopOrders.markStarsOrderConfirmed('ord_7', { chargeId: 'ch_1', receivedAmount: 100 });
    assert.equal(r.ok, false, 'вызывающий код должен узнать о сбое, а не считать подтверждение устойчивым');
    assert.equal(r.code, 'ORDER_CONFIRM_SAVE_FAILED');
  });

  it('KV не настроен ({ok:false} без error, локальный режим) — НЕ считается сбоем, подтверждение проходит', async () => {
    // Ключевой нюанс: storage.saveShopOrder возвращает {ok:false} БЕЗ поля
    // error и в штатном локальном режиме без KV (persistOrdersToDisk — источник
    // истины там) — эскалация обязана отличать это от genuine-ошибки записи,
    // иначе фикс сломал бы весь локальный dev/тесты без KV.
    saveShopOrderFailure = {}; // как реально ведёт себя storage.js без useKv — {ok:false}, без error
    const shopOrders = freshShopOrders();
    KV.ord_8 = { orderId: 'ord_8', status: 'pending', expectedAmount: '100' };

    const r = await shopOrders.markStarsOrderConfirmed('ord_8', { chargeId: 'ch_2', receivedAmount: 100 });
    assert.equal(r.ok, true, 'локальный режим без KV — штатный случай, не сбой');
    assert.equal(r.order.status, 'confirmed');
  });

  it('saveShopOrder устоял (регрессия) → ok:true, заказ подтверждён в KV', async () => {
    const shopOrders = freshShopOrders();
    KV.ord_9 = { orderId: 'ord_9', status: 'pending', expectedAmount: '100' };

    const r = await shopOrders.markStarsOrderConfirmed('ord_9', { chargeId: 'ch_3', receivedAmount: 100 });
    assert.equal(r.ok, true);
    assert.equal(KV.ord_9.status, 'confirmed');
    assert.equal(KV.ord_9.telegramPaymentChargeId, 'ch_3');
  });
});

describe('handleSuccessfulPayment (telegram-webhook) — эскалирует ORDER_CONFIRM_SAVE_FAILED, не проглатывает молча', () => {
  const express = require('express');
  const { applyResourceChange } = require('../anti-cheat/resource-ledger');
  const SECRET = 'test-webhook-secret-consistency';
  let server;
  let base;
  let shopOrders;
  const users = { guest_conf_fail: { id: 'guest_conf_fail', lordLevel: 10, resources: {} } };
  const savedEnv = {};
  const realErr = console.error;

  beforeEach(async () => {
    installStorageStubs();
    shopOrders = freshShopOrders();
    delete require.cache[require.resolve('../telegram-webhook')];
    console.error = () => {};
    for (const k of ['TELEGRAM_WEBHOOK_SECRET', 'TELEGRAM_BOT_TOKEN']) savedEnv[k] = process.env[k];
    process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;
    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';

    const app = express();
    app.use(express.json());
    const { registerTelegramWebhook: freshRegister } = require('../telegram-webhook');
    freshRegister(app, {
      users,
      saveDataToDisk: async () => {},
      publicState: (u) => ({ id: u.id }),
      antiCheat: { applyResourceChange, recordClaim() {}, assertNotClaimed() { return { ok: true }; } },
      getVipProgress: () => null,
      rewardDeps: {},
      saveSecondaryUser: async () => {},
      findUser: async (id) => users[id] || null,
      answerPreCheckout: async () => ({ ok: true }),
      claimPaymentRef: async (prefix, ref, orderId) => ({ ok: true, orderId }),
    });
    await new Promise((r) => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  function cleanup() {
    console.error = realErr;
    if (savedEnv.TELEGRAM_WEBHOOK_SECRET === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET;
    else process.env.TELEGRAM_WEBHOOK_SECRET = savedEnv.TELEGRAM_WEBHOOK_SECRET;
    if (savedEnv.TELEGRAM_BOT_TOKEN === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = savedEnv.TELEGRAM_BOT_TOKEN;
    return new Promise((r) => (server ? server.close(r) : r()));
  }

  it('saveShopOrder падает с genuine-ошибкой → заказ помечен needs_review, не пропадает молча', async (t) => {
    t.after(cleanup);
    const created = await shopOrders.createStarsOrder({ userId: 'guest_conf_fail', productId: 'diamonds_100' });
    assert.equal(created.ok, true);
    const orderId = created.order.orderId;

    // Заказ создан успешно (saveShopOrderFailure ещё null), теперь переключаем
    // на genuine-сбой ИМЕННО для confirm-шага — тот же стаб читает флаг заново
    // на каждый вызов, в отличие от переприсвоения storage.saveShopOrder.
    saveShopOrderFailure = { error: 'ECONNRESET' };

    const resp = await fetch(`${base}/api/telegram/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': SECRET },
      body: JSON.stringify({
        message: {
          from: { id: 555 },
          successful_payment: {
            currency: 'XTR',
            total_amount: created.order.amount,
            invoice_payload: orderId,
            telegram_payment_charge_id: 'tgcharge_fail_1',
          },
        },
      }),
    });
    assert.equal(resp.status, 200, 'вебхук всегда 200 для Telegram — иначе бесконечные ретраи апдейта');

    const after = await shopOrders.getOrder(orderId, { fresh: true });
    assert.equal(after.status, 'pending', 'confirm не устоял — статус остался pending (честно, не ложный confirmed)');
    assert.equal(after.recoveryStatus, 'needs_review', 'но заказ отмечен needs_review — не пропал молча');
    assert.equal(after.lastReconcileErrorCode, 'ORDER_CONFIRM_SAVE_FAILED');
  });

  afterEach(removeOrdersFile);
});
