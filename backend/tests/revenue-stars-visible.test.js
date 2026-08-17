// Покупки за Telegram Stars не должны пропадать из отчёта (2.0.20).
//
// Жалоба владельца: «положили звёзды, но в админ-панели не отображается и не
// видно, кто вложил». Строка отбрасывалась при нулевой цене в долларах — а у
// платежей через Telegram доллары хранятся только для аудита и у части товаров
// не проставлены. Покупка выпадала целиком: ни в кассе, ни среди плательщиков.
// Деньги при этом списаны, товар выдан — не видно было только администрации.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buildRevenue } = require('../admin-revenue');

const starsPurchase = (over = {}) => ({
  status: 'fulfilled',
  provider: 'telegram_stars',
  currency: 'XTR',
  amount: 250,
  paidAmount: 250,
  productId: 'gems_small',
  productName: 'Алмазы',
  at: Date.now(),
  ...over,
});

describe('касса по звёздам', () => {
  it('покупка без долларовой цены остаётся в отчёте', () => {
    const users = { u1: { id: 'u1', purchaseHistory: [starsPurchase()] } };
    const r = buildRevenue(users, { days: 30 });
    assert.equal(r.byMethod.stars.count, 1, 'покупка за звёзды снова выпала из кассы');
    assert.equal(r.byMethod.stars.stars, 250, 'списанные звёзды не посчитаны');
    assert.equal(r.byMethod.stars.payers, 1, 'плательщик не учтён');
  });

  it('видно, КТО вложил — покупка попадает в список последних', () => {
    const users = { u1: { id: 'u1', purchaseHistory: [starsPurchase()] } };
    const r = buildRevenue(users, { days: 30 });
    const row = (r.starsRecent || [])[0];
    assert.ok(row, 'список последних покупок за звёзды пуст');
    assert.equal(row.userId, 'u1', 'в строке нет идентификатора плательщика');
    assert.equal(row.stars, 250);
  });

  it('крипта с нулевой суммой по-прежнему отсекается — там доллар и есть платёж', () => {
    const users = {
      u2: {
        id: 'u2',
        purchaseHistory: [{
          status: 'fulfilled', provider: 'solana', currency: 'USDC',
          priceUsd: 0, amount: 0, productId: 'x', at: Date.now(),
        }],
      },
    };
    const r = buildRevenue(users, { days: 30 });
    assert.equal(r.byMethod.crypto.count, 0, 'порченая крипто-строка просочилась в отчёт');
  });
});

describe('зависшие оплаты звёздами', () => {
  it('оплаченный, но не выданный Stars-заказ виден отдельным списком', () => {
    // Жалоба владельца: «не отображаются купленные Stars» — при том что рядом
    // висело «5 заказов оплачено, но не выдано». Касса считает только выданное,
    // поэтому живые платежи выглядели нулём, и «никто не покупал» было не
    // отличить от «выдача упала». Разница — игроки со списанными звёздами.
    const orders = [{
      orderId: 'o1', userId: 'u9', provider: 'telegram_stars', currency: 'XTR',
      amount: 250, status: 'confirmed', telegramPaymentChargeId: 'ch1',
      confirmedAt: Date.now(), productId: 'gems',
    }];
    const r = buildRevenue({}, { days: 30, orders });
    assert.equal((r.starsPending || []).length, 1, 'зависшая оплата звёздами не показана');
    assert.equal(r.starsPending[0].userId, 'u9', 'не видно, чей это платёж');
    assert.equal(r.starsPending[0].stars, 250, 'не видно, сколько звёзд списано');
  });

  it('крипто-заказы в этот список не попадают — у них свой разбор', () => {
    const orders = [{
      orderId: 'o2', userId: 'u8', provider: 'solana', currency: 'USDC',
      status: 'confirmed', transactionSignature: 'sig', confirmedAt: Date.now(),
    }];
    const r = buildRevenue({}, { days: 30, orders });
    assert.equal((r.starsPending || []).length, 0);
  });
});
