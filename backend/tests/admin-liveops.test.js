// Live-ops: онлайн сейчас, здоровье инстанса, алерты (1.8.1).
//
// Панель показывала только историю — «сколько людей в игре прямо сейчас и всё
// ли работает» посмотреть было негде, а оплаченный-но-невыданный заказ искали
// руками. Здесь проверяем именно те инварианты, на которые смотрит дежурный.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { buildLiveops, buildAlerts, countOnline, _counters, _bump } = require('../admin-liveops');

const MIN = 60 * 1000;
const NOW = 1_800_000_000_000;

function player(id, extra = {}) {
  return { id, lastUpdate: NOW, purchaseHistory: [], ...extra };
}

describe('онлайн-счётчик', () => {
  it('считает игроков по свежести активности, а не всех подряд', () => {
    const users = {
      a: player('a', { lastUpdate: NOW - 1 * MIN }),   // онлайн
      b: player('b', { lastUpdate: NOW - 4 * MIN }),   // онлайн
      c: player('c', { lastUpdate: NOW - 20 * MIN }),  // был недавно
      d: player('d', { lastUpdate: NOW - 40 * 60 * MIN }), // давно
    };
    assert.equal(countOnline(users, 5, NOW), 2, 'за 5 минут — двое');
    assert.equal(countOnline(users, 30, NOW), 3, 'за 30 минут — трое');
  });

  it('профиль без отметки времени за онлайн не считается', () => {
    assert.equal(countOnline({ x: { id: 'x' } }, 5, NOW), 0);
  });

  it('берёт updatedAt, если lastUpdate не проставлен', () => {
    const users = { u: { id: 'u', updatedAt: NOW - MIN } };
    assert.equal(countOnline(users, 5, NOW), 1);
  });
});

describe('алерты', () => {
  it('оплаченный, но невыданный заказ — красный алерт с деталями', () => {
    const users = {
      u1: player('u1', {
        purchaseHistory: [
          { orderId: 'o1', productId: 'crystals_10', status: 'paid', finalPriceUsd: 10, at: NOW },
          { orderId: 'o2', productId: 'crystals_5', status: 'fulfilled', finalPriceUsd: 5, at: NOW },
        ],
      }),
    };
    const alerts = buildAlerts(users, NOW);
    const payment = alerts.find((a) => a.code === 'PAYMENT_NOT_FULFILLED');
    assert.ok(payment, 'невыданная оплата должна поднимать алерт');
    assert.equal(payment.level, 'danger');
    assert.equal(payment.count, 1, 'выданный заказ в алерт не попадает');
    assert.equal(payment.items[0].orderId, 'o1');
    assert.equal(payment.items[0].usd, 10);
  });

  it('когда всё выдано — алерта об оплате нет', () => {
    const users = {
      u1: player('u1', { purchaseHistory: [{ orderId: 'o1', status: 'fulfilled', finalPriceUsd: 10 }] }),
    };
    assert.equal(buildAlerts(users, NOW).some((a) => a.code === 'PAYMENT_NOT_FULFILLED'), false);
  });

  it('блокировки за сутки видны, старые — нет', () => {
    const users = {
      fresh: player('fresh', { security: { adminBanAt: NOW - 3600 * 1000, adminBanReason: 'чит' } }),
      old: player('old', { security: { adminBanAt: NOW - 5 * 24 * 3600 * 1000 } }),
    };
    const alert = buildAlerts(users, NOW).find((a) => a.code === 'BANNED_TODAY');
    assert.ok(alert, 'свежий бан должен попасть в сводку');
    assert.equal(alert.count, 1, 'бан пятидневной давности не считается');
    assert.equal(alert.items[0].reason, 'чит');
  });

  it('всплеск 5xx поднимает алерт', () => {
    for (let i = 0; i < 6; i += 1) _bump(_counters.errors, NOW);
    const alert = buildAlerts({}, NOW).find((a) => a.code === 'ERROR_SPIKE');
    assert.ok(alert, '6 ошибок за 5 минут — это алерт');
    assert.equal(alert.level, 'danger');
    _counters.errors.clear();
  });

  it('без ошибок алерта о всплеске нет', () => {
    _counters.errors.clear();
    assert.equal(buildAlerts({}, NOW).some((a) => a.code === 'ERROR_SPIKE'), false);
  });
});

describe('сводка live-ops', () => {
  it('отдаёт онлайн, счётчики инстанса и статус KV', async () => {
    _counters.requests.clear();
    _counters.errors.clear();
    _bump(_counters.requests, NOW);
    _bump(_counters.requests, NOW);

    const users = { a: player('a'), b: player('b', { lastUpdate: NOW - 10 * MIN }) };
    const storage = { pingStorage: async () => ({ ok: true, mode: 'kv', latencyMs: 42 }) };
    const data = await buildLiveops(users, { storage, now: NOW });

    assert.equal(data.online5m, 1);
    assert.equal(data.online30m, 2);
    assert.equal(data.totalPlayers, 2);
    assert.equal(data.instance.requests1m, 2, 'запросы считаются');
    assert.equal(data.kv.latencyMs, 42, 'задержка KV прокинута');
    assert.ok(Array.isArray(data.alerts));
  });

  it('недоступное хранилище не роняет сводку', async () => {
    const storage = { pingStorage: async () => { throw new Error('KV down'); } };
    const data = await buildLiveops({ a: player('a') }, { storage, now: NOW });
    assert.equal(data.kv.ok, false, 'сбой KV показываем, но сводку отдаём');
    assert.equal(data.online5m, 1);
  });
});
