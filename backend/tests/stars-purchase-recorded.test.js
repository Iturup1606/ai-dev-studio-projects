// Покупка за Telegram Stars должна ПОПАДАТЬ в реестр и в кассу (2.0.22).
//
// Жалоба владельца: «панель не показывает купленные Stars, хотя игроки
// покупают». Причина — recordPermanentPurchase принимал только Solana:
//
//   if (!order || order.provider !== 'solana') return;
//   if (!['SOL', 'USDC'].includes(order.currency)) return;
//
// Заказ за звёзды (provider: telegram_stars, currency: XTR) отсекался первой
// же строкой. Товар игроку выдавался — выдача идёт РАНЬШЕ и через другой код,
// — а записи о платеже не оставалось: ни в истории покупок, ни в реестре, ни
// в счётчике купленных алмазов. Для панели такой платёж не существовал.
//
// Тест держит обе половины починки:
//   1) запись создаётся — для всех будущих оплат;
//   2) касса добирает оплаченные заказы из KV — для тех, что прошли ДО неё.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { recordPermanentPurchase } = require('../shop-fulfillment');
const { buildRevenue } = require('../admin-revenue');

const starsOrder = (over = {}) => ({
  orderId: 'ord_stars_1',
  userId: 'u1',
  productId: 'gems_small',
  productName: 'Горсть алмазов',
  category: 'gems',
  provider: 'telegram_stars',
  currency: 'XTR',
  amount: 250,
  priceUsd: 4.99,
  finalPriceUsd: 4.99,
  telegramPaymentChargeId: 'chg_abc',
  confirmedAt: Date.now(),
  status: 'fulfilled',
  fulfilledAt: Date.now(),
  ...over,
});

const solanaOrder = (over = {}) => ({
  orderId: 'ord_sol_1',
  userId: 'u1',
  productId: 'gems_small',
  provider: 'solana',
  currency: 'USDC',
  amount: '4.99',
  priceUsd: 4.99,
  finalPriceUsd: 4.99,
  status: 'fulfilled',
  ...over,
});

describe('реестр покупок: оплата звёздами', () => {
  it('оплата звёздами попадает в историю покупок', () => {
    const user = { id: 'u1' };
    recordPermanentPurchase(user, starsOrder(), { name: 'Горсть алмазов' }, { crystals: 500 });

    const row = (user.purchaseHistory || []).find((p) => p.orderId === 'ord_stars_1');
    assert.ok(row, 'покупка за звёзды не записана в purchaseHistory');
    assert.equal(row.currency, 'XTR');
    assert.equal(row.provider, 'telegram_stars', 'провайдер подменён крипто-значением');
    assert.equal(row.paidAmount, 250, 'списанные звёзды не сохранены');
  });

  it('в записи есть id списания Telegram — иначе возврат делать нечем', () => {
    const user = { id: 'u1' };
    recordPermanentPurchase(user, starsOrder(), {}, {});
    assert.equal(user.purchaseHistory[0].telegramPaymentChargeId, 'chg_abc');
  });

  it('счётчик купленных алмазов растёт и на звёздах', () => {
    const user = { id: 'u1' };
    recordPermanentPurchase(user, starsOrder(), {}, { crystals: 500 });
    assert.equal(user.purchasedDiamonds, 500, 'платёж звёздами не дошёл до счётчика');
  });

  it('крипто-оплата пишется как прежде', () => {
    const user = { id: 'u1' };
    recordPermanentPurchase(user, solanaOrder(), {}, { crystals: 500 });
    assert.equal(user.purchaseHistory.length, 1);
    assert.equal(user.purchaseHistory[0].currency, 'USDC');
  });

  it('внутренняя выдача без заказа в реестр не попадает', () => {
    const user = { id: 'u1' };
    recordPermanentPurchase(user, null, {}, { crystals: 500 });
    recordPermanentPurchase(user, { orderId: 'gift', provider: 'admin_gift' }, {}, { crystals: 500 });
    recordPermanentPurchase(user, { orderId: 'promo', provider: 'telegram_stars', currency: 'RUB' }, {}, {});
    assert.equal((user.purchaseHistory || []).length, 0, 'бесплатная выдача попала в деньги');
  });

  it('повторный вызов по тому же заказу не удваивает деньги', () => {
    const user = { id: 'u1' };
    recordPermanentPurchase(user, starsOrder(), {}, { crystals: 500 });
    recordPermanentPurchase(user, starsOrder(), {}, { crystals: 500 });
    assert.equal(user.purchaseHistory.length, 1, 'покупка задвоилась');
    assert.equal(user.purchasedDiamonds, 500, 'алмазы посчитаны дважды');
  });
});

describe('касса добирает оплаченное из заказов', () => {
  it('выданный заказ за звёзды виден, даже если в профиле записи нет', () => {
    const users = { u1: { id: 'u1', purchaseHistory: [] } };
    const r = buildRevenue(users, { days: 30, orders: [starsOrder()] });
    assert.equal(r.byMethod.stars.count, 1, 'оплаченный заказ не виден в кассе');
    assert.equal(r.byMethod.stars.stars, 250, 'звёзды не посчитаны');
    assert.equal(r.byMethod.stars.payers, 1, 'плательщик не найден');
  });

  it('видно, КТО заплатил', () => {
    const users = { u1: { id: 'u1', purchaseHistory: [] } };
    const r = buildRevenue(users, { days: 30, orders: [starsOrder()] });
    const row = (r.starsRecent || [])[0];
    assert.ok(row, 'список последних покупок за звёзды пуст');
    assert.equal(row.userId, 'u1');
    assert.equal(row.stars, 250);
  });

  it('заказ, уже записанный в профиль, не считается дважды', () => {
    const users = {
      u1: {
        id: 'u1',
        purchaseHistory: [{
          orderId: 'ord_stars_1',
          status: 'fulfilled',
          provider: 'telegram_stars',
          currency: 'XTR',
          paidAmount: 250,
          at: Date.now(),
        }],
      },
    };
    const r = buildRevenue(users, { days: 30, orders: [starsOrder()] });
    assert.equal(r.byMethod.stars.count, 1, 'покупка задвоилась между профилем и заказом');
    assert.equal(r.byMethod.stars.stars, 250, 'звёзды задвоились');
  });

  it('невыданный заказ в кассу выданного не идёт — он в «оплачено, но не выдано»', () => {
    const users = { u1: { id: 'u1', purchaseHistory: [] } };
    const pending = starsOrder({ orderId: 'ord_stars_2', status: 'confirmed', fulfilledAt: null });
    const r = buildRevenue(users, { days: 30, orders: [pending] });
    assert.equal(r.byMethod.stars.count, 0, 'невыданный заказ попал в выручку по выданному');
  });
});
