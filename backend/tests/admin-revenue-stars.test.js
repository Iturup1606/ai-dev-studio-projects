/**
 * Telegram Stars и аудитория Telegram в админ-панели (2.0.8).
 *
 * Владелец: «мы подключили телеграм-ап и оплату за Stars — надо, чтоб в
 * админ-панели были показаны покупки за Stars и игроки, которые зашли через
 * телеграм». До этой правки ни того, ни другого в отчёте не было: деньги за
 * звёзды сливались с ончейн-выручкой в одну сумму, а признака входа из
 * Telegram в профиле не существовало вовсе.
 */
const test = require('node:test');
const assert = require('node:assert');

const { buildRevenue, telegramAudience, payMethod, undeliveredOrders } = require('../admin-revenue');

const NOW = 1770000000000; // фиксируем «сейчас», иначе окно дней плавает
const DAY = 24 * 3600 * 1000;

function purchase(over = {}) {
  return {
    status: 'fulfilled',
    orderId: `o_${Math.random().toString(36).slice(2, 8)}`,
    productId: 'diamonds_small',
    productName: 'Горсть алмазов',
    priceUsd: 5,
    finalPriceUsd: 5,
    at: NOW - DAY,
    ...over,
  };
}

/** Покупка за звёзды: XTR, сумма списанных звёзд лежит в paidAmount. */
function starsPurchase(stars, over = {}) {
  return purchase({ currency: 'XTR', provider: 'telegram_stars', paidAmount: stars, amount: stars, ...over });
}

function cryptoPurchase(over = {}) {
  return purchase({ currency: 'USDC', provider: 'solana', paidAmount: 5, ...over });
}

test('способ оплаты определяется по валюте, а не по провайдеру', () => {
  // Историческая запись: платили звёздами, а provider записан как 'solana'
  // (жёсткая строка в recordFulfilledPurchase до 2.0.8). Валюта не врёт.
  assert.strictEqual(payMethod({ currency: 'XTR', provider: 'solana' }), 'stars');
  assert.strictEqual(payMethod({ currency: 'xtr' }), 'stars');
  assert.strictEqual(payMethod({ provider: 'telegram_stars' }), 'stars');
  assert.strictEqual(payMethod({ currency: 'USDC', provider: 'solana' }), 'crypto');
  assert.strictEqual(payMethod({}), 'crypto');
});

test('покупки за Stars отделены от крипты и несут число звёзд', () => {
  const users = {
    a: { id: 'a', firstName: 'Алекс', purchaseHistory: [starsPurchase(150), starsPurchase(500)] },
    b: { id: 'b', firstName: 'Борис', purchaseHistory: [cryptoPurchase()] },
  };
  const rep = buildRevenue(users, { days: 30, now: NOW });

  assert.strictEqual(rep.byMethod.stars.count, 2);
  assert.strictEqual(rep.byMethod.stars.stars, 650, 'звёзды складываются');
  assert.strictEqual(rep.byMethod.stars.payers, 1);
  assert.strictEqual(rep.byMethod.stars.usd, 10);
  assert.strictEqual(rep.byMethod.crypto.count, 1);
  assert.strictEqual(rep.byMethod.crypto.stars, 0, 'у крипты звёзд нет');
  // Общая выручка не изменилась: разбивка добавлена рядом, а не вместо.
  assert.strictEqual(rep.totalUsd, 15);
});

test('в списке последних Stars-покупок виден игрок, товар и звёзды', () => {
  const users = {
    a: {
      id: 'a',
      firstName: 'Алекс',
      purchaseHistory: [
        starsPurchase(150, { at: NOW - 2 * DAY, productId: 'pack_small' }),
        starsPurchase(500, { at: NOW - DAY, productId: 'pack_big' }),
        cryptoPurchase({ at: NOW - DAY }),
      ],
    },
  };
  const rep = buildRevenue(users, { days: 30, now: NOW });

  assert.strictEqual(rep.starsRecent.length, 2, 'крипта в список звёзд не попадает');
  // Свежие сверху — панель показывает последние покупки без доп. сортировки.
  assert.strictEqual(rep.starsRecent[0].productId, 'pack_big');
  assert.strictEqual(rep.starsRecent[0].stars, 500);
  assert.strictEqual(rep.starsRecent[0].userId, 'a');
  assert.ok(rep.starsRecent[0].userName, 'имя игрока нужно, чтобы узнать человека');
});

test('окно дней отделено от суммарных чисел', () => {
  const users = {
    a: {
      id: 'a',
      purchaseHistory: [
        starsPurchase(100, { at: NOW - 2 * DAY }),   // в окне
        starsPurchase(900, { at: NOW - 90 * DAY }),  // за окном
      ],
    },
  };
  const rep = buildRevenue(users, { days: 30, now: NOW });
  assert.strictEqual(rep.byMethod.stars.stars, 1000, 'всего за всё время');
  assert.strictEqual(rep.byMethod.stars.windowStars, 100, 'за 30 дней');
  assert.strictEqual(rep.byMethod.stars.windowCount, 1);
});

test('оплаченный Stars-заказ без выдачи — «деньги в казне», а не спор', () => {
  const orders = [{
    orderId: 'o1',
    userId: 'a',
    productId: 'pack_big',
    status: 'confirmed',
    currency: 'XTR',
    provider: 'telegram_stars',
    amount: 500,
    priceUsd: 9.99,
    finalPriceUsd: 9.99,
    // У Stars нет подписи транзакции: платёж подтверждает charge id.
    telegramPaymentChargeId: 'tg_charge_123',
    createdAt: NOW - DAY,
  }];
  const rows = undeliveredOrders(orders, { now: NOW, days: 30 });

  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].kind, 'paid', 'звёзды с игрока уже списаны');
  assert.strictEqual(rows[0].method, 'stars');
  assert.strictEqual(rows[0].stars, 500);
});

test('брошенная Stars-корзина в разбор не попадает', () => {
  // Заказ заводится при нажатии «купить», ещё до оплаты: без charge id денег
  // нет, и раздувать ими красную плашку нельзя.
  const orders = [{
    orderId: 'o2', userId: 'a', status: 'pending', currency: 'XTR',
    provider: 'telegram_stars', amount: 500, createdAt: NOW - DAY,
  }];
  assert.strictEqual(undeliveredOrders(orders, { now: NOW, days: 30 }).length, 0);
});

test('аудитория Telegram считается по метке входа, а не по форме userId', () => {
  const users = {
    // Числовой id, но в Telegram человек не заходил (перенос/ручное заведение).
    '777': { id: '777', firstName: 'Без метки' },
    guest_1: {
      id: 'guest_1',
      firstName: 'Гость',
      tgAuth: { id: '111', username: 'gost', firstAt: NOW - 5 * DAY, lastAt: NOW - DAY },
      purchaseHistory: [starsPurchase(500)],
    },
    guest_2: {
      id: 'guest_2',
      firstName: 'Старожил',
      tgAuth: { id: '222', firstAt: NOW - 200 * DAY, lastAt: NOW - 60 * DAY },
    },
    guest_3: { id: 'guest_3', firstName: 'Веб' },
  };
  const a = telegramAudience(users, { now: NOW, days: 30 });

  assert.strictEqual(a.players, 4);
  assert.strictEqual(a.telegram, 2, 'считаем только помеченных');
  assert.strictEqual(a.newInWindow, 1, 'старожил пришёл 200 дней назад');
  assert.strictEqual(a.activeWeek, 1, 'заходил на неделе только один');
  assert.strictEqual(a.payers, 1);
  assert.strictEqual(a.stars, 500);
  assert.strictEqual(a.sharePct, 50);
  // Свежие сверху: панель показывает, кто заходил последним.
  assert.strictEqual(a.recent[0].userId, 'guest_1');
  assert.strictEqual(a.recent[0].tgUsername, 'gost');
});

test('отчёт по деньгам несёт аудиторию Telegram', () => {
  const users = {
    a: {
      id: 'a',
      tgAuth: { id: '1', firstAt: NOW - DAY, lastAt: NOW - DAY },
      purchaseHistory: [starsPurchase(300)],
    },
  };
  const rep = buildRevenue(users, { days: 30, now: NOW });
  assert.strictEqual(rep.telegramAudience.telegram, 1);
  assert.strictEqual(rep.telegramAudience.stars, 300);
});

test('пустая база не роняет ни одну из новых веток', () => {
  const rep = buildRevenue({}, { days: 30, now: NOW });
  assert.strictEqual(rep.byMethod.stars.count, 0);
  assert.strictEqual(rep.starsRecent.length, 0);
  assert.strictEqual(rep.telegramAudience.telegram, 0);
  assert.strictEqual(rep.telegramAudience.sharePct, 0);
  assert.strictEqual(rep.telegramAudience.conversionPct, 0);
});
