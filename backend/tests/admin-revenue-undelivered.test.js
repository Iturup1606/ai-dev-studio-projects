// Оплачено, но не выдано (1.9.39).
//
// Жалоба владельца: «кошелёк снимает деньги, но не отправляет, и в админ-панели
// не указывается, сколько купил». Второе — прямое следствие первого: запись в
// user.purchaseHistory создаётся ТОЛЬКО в момент успешной выдачи и сразу со
// статусом fulfilled, а paidPurchases его же и фильтрует. Заказ, деньги по
// которому уже ушли on-chain, но выдача сорвалась, не оставлял в отчёте по
// деньгам никакого следа: владелец не видел ни платежа, ни самой проблемы.
//
// Тесты держат ровно это: деньги, которые пришли, видны, даже когда товар не
// доехал, и при этом «выручка» не раздувается недоставленным.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buildRevenue, undeliveredOrders } = require('../admin-revenue');

const NOW = 1785700000000;
const DAY = 24 * 3600 * 1000;

const paidOrder = (over = {}) => ({
  orderId: 'o1', userId: 'guest_10000464', productId: 'starter_summon_10',
  status: 'confirmed', txSignature: 'sig_abc', priceUsd: 10,
  currency: 'USDC', confirmedAt: NOW - DAY, ...over,
});

const payer = (over = {}) => ({
  id: 'guest_1', createdAt: NOW - 10 * DAY,
  purchaseHistory: [{ productId: 'diamonds_1000', priceUsd: 10, status: 'fulfilled', at: NOW - DAY }],
  ...over,
});

describe('отбор недоставленных', () => {
  it('заказ с подписью транзакции и без выдачи — недоставлен', () => {
    const rows = undeliveredOrders([paidOrder()], { now: NOW });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].userId, 'guest_10000464');
    assert.equal(rows[0].usd, 10);
    assert.equal(rows[0].kind, 'paid');
  });

  it('выданный заказ в список не попадает', () => {
    assert.deepEqual(undeliveredOrders([paidOrder({ status: 'fulfilled' })], { now: NOW }), []);
  });

  it('заказ БЕЗ подписи — это неоплаченная корзина, а не потерянные деньги', () => {
    const rows = undeliveredOrders([paidOrder({ txSignature: null, status: 'pending' })], { now: NOW });
    assert.deepEqual(rows, [], 'игрок просто не заплатил — тревожить владельца нечем');
  });

  it('спорный заказ (игрок платил, платёж не найден) виден отдельным видом', () => {
    // Реальный случай: сервер искал платёж on-chain пять раз и не нашёл, а
    // игрок написал в поддержку. Подписи нет, но это обращение, а не корзина.
    const rows = undeliveredOrders([paidOrder({
      txSignature: null, status: 'pending', recoveryStatus: 'needs_review', reconcileAttempts: 5,
    })], { now: NOW });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, 'disputed');
    assert.equal(rows[0].attempts, 5);
  });

  it('спорный заказ НЕ считается пришедшими деньгами', () => {
    const r = buildRevenue({}, {
      days: 30, now: NOW,
      orders: [paidOrder({ txSignature: null, status: 'pending', recoveryStatus: 'needs_review' })],
    });
    assert.equal(r.undelivered.disputedCount, 1);
    assert.equal(r.undelivered.paidCount, 0);
    assert.equal(r.undelivered.usd, 0, 'денег не приходило — в сумму не идёт');
    assert.equal(r.paidTotalUsd, 0);
  });

  it('старый ключ transactionSignature тоже считается оплатой', () => {
    const o = paidOrder({ txSignature: undefined, transactionSignature: 'sig_old' });
    assert.equal(undeliveredOrders([o], { now: NOW }).length, 1);
  });

  it('статус failed при живой оплате — тоже потерянные деньги', () => {
    assert.equal(undeliveredOrders([paidOrder({ status: 'failed' })], { now: NOW }).length, 1);
  });

  it('за пределами окна не показываем', () => {
    const old = paidOrder({ confirmedAt: NOW - 90 * DAY });
    assert.deepEqual(undeliveredOrders([old], { now: NOW, days: 30 }), []);
  });

  it('пустой и битый вход не роняют отчёт', () => {
    assert.deepEqual(undeliveredOrders(null, { now: NOW }), []);
    assert.deepEqual(undeliveredOrders([null, undefined], { now: NOW }), []);
  });
});

describe('отчёт по деньгам', () => {
  const users = { guest_1: payer() };

  it('без снимка заказов отчёт прежний — блок просто пуст', () => {
    const r = buildRevenue(users, { days: 30, now: NOW });
    assert.equal(r.totalUsd, 10);
    assert.equal(r.undelivered.count, 0);
    assert.equal(r.paidTotalUsd, 10);
  });

  it('недоставленное НЕ раздувает выручку, но видно отдельно', () => {
    const r = buildRevenue(users, { days: 30, now: NOW, orders: [paidOrder()] });
    assert.equal(r.totalUsd, 10, 'выручка остаётся «по выданному» — графики не должны поехать');
    assert.equal(r.undelivered.count, 1);
    assert.equal(r.undelivered.usd, 10);
    assert.equal(r.paidTotalUsd, 20, 'денег пришло вдвое больше, чем доехало до игроков');
  });

  it('в строке есть полный userId — по нему поддержка добивает выдачу', () => {
    const r = buildRevenue(users, { days: 30, now: NOW, orders: [paidOrder()] });
    assert.equal(r.undelivered.orders[0].userId, 'guest_10000464');
    assert.equal(r.undelivered.orders[0].orderId, 'o1');
    assert.equal(r.undelivered.orders[0].productId, 'starter_summon_10');
  });

  it('расхождение видно даже когда выданных покупок нет вовсе', () => {
    const r = buildRevenue({ guest_1: payer({ purchaseHistory: [] }) }, {
      days: 30, now: NOW, orders: [paidOrder()],
    });
    assert.equal(r.totalUsd, 0);
    assert.equal(r.paidTotalUsd, 10, 'иначе панель показала бы ноль при реально пришедших деньгах');
  });
});
