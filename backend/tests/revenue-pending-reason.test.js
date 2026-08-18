// Причина неотданной покупки видна в отчёте (2.0.21, находка аудита).
//
// Заказ, у которого сорвалась выдача, получает recoveryStatus 'needs_review' и
// код причины: BACKPACK_FULL — у игрока нет свободных слотов, STARS_USER_NOT_FOUND
// — профиль не нашёлся, и так далее. В отчёт код не попадал: панель показывала
// «требуют разбора: 5» и ни намёка, что с ними делать. Список был тупиком.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buildRevenue } = require('../admin-revenue');

const starsOrder = (extra = {}) => ({
  orderId: 'order_1',
  userId: 'u1',
  productId: 'stars_pack',
  status: 'confirmed',
  provider: 'telegram_stars',
  currency: 'XTR',
  amount: 250,
  // Признак «звёзды списаны»: без него заказ считается брошенной корзиной.
  telegramPaymentChargeId: 'charge_1',
  recoveryStatus: 'needs_review',
  needsReviewAt: Date.now(),
  confirmedAt: Date.now(),
  priceUsd: 5,
  ...extra,
});

const users = { u1: { id: 'u1', purchaseHistory: [] } };

describe('отчёт о деньгах: почему покупка не выдана', () => {
  it('код причины доезжает до списка звёздных заказов', () => {
    const rev = buildRevenue(users, { orders: [starsOrder({ lastReconcileErrorCode: 'BACKPACK_FULL' })] });
    const [row] = rev.starsPending;
    assert.ok(row, 'оплаченный, но не выданный заказ обязан попасть в список');
    assert.equal(row.errorCode, 'BACKPACK_FULL', 'без причины список бесполезен поддержке');
    assert.equal(row.stars, 250, 'списанные звёзды должны быть видны');
  });

  it('заказ без причины не ломает отчёт', () => {
    // Причина появляется только после неудачной попытки выдачи: у свежего
    // заказа её ещё нет, и это нормально.
    const rev = buildRevenue(users, { orders: [starsOrder()] });
    assert.equal(rev.starsPending[0].errorCode, null);
  });

  it('счётчик «требуют разбора» считает тот же заказ', () => {
    const rev = buildRevenue(users, { orders: [starsOrder({ lastReconcileErrorCode: 'STARS_GRANT_FAILED' })] });
    assert.equal(rev.undelivered.count, 1);
    assert.equal(rev.undelivered.paidCount, 1, 'деньги получены — заказ обязан считаться оплаченным');
  });
});
