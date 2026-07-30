// Админ-отчёты на карточках: паритет с профилями + защита от старой схемы.
//
// Live-ops — часто обновляемый дашборд, читать для него профили всей базы
// (85-300 КБ на игрока) слишком дорого. Всё нужное посчитано в карточке при
// записи. Здесь проверяется, что сводка совпадает с профильным путём, и что
// карточки ПРЕЖНЕЙ схемы не ломают отчёт (см. AGENTS.md §17).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { buildLiveops, buildAlerts, countOnline } = require('../admin-liveops');
const { computeSegments } = require('../admin-alliances');
const { buildOverviewStats } = require('../admin-stats');
const { buildPlayerCard, CARD_VERSION, isUsableCard } = require('../player-cards');

const heroPower = (u) => (u.heroes || []).length * 100;
const NOW = 1_785_000_000_000;
const MIN = 60 * 1000;
const DAY = 24 * 3600 * 1000;

function makeProfile(n, extra = {}) {
  return {
    id: `guest_4000${String(n).padStart(4, '0')}`,
    firstName: `Лорд ${n}`,
    heroes: [{ templateId: 'orc_warrior' }],
    resources: { crystals: n, gold: 0, wood: 0, stone: 0, iron: 0 },
    lordLevel: 1 + (n % 20),
    // Разная давность активности: онлайн, полчаса назад, сутки, месяц.
    lastUpdate: NOW - [2 * MIN, 20 * MIN, 12 * 3600 * 1000, 10 * DAY, 40 * DAY][n % 5],
    createdAt: NOW - (n % 40) * DAY,
    buildings: {},
    purchaseHistory: [],
    security: {},
    supportTickets: [],
    ...extra,
  };
}

/** Население с проблемными кейсами, ради которых liveops и существует. */
function population() {
  const profiles = {};
  for (let n = 1; n <= 40; n += 1) { const p = makeProfile(n); profiles[p.id] = p; }

  // Заплатил, награду не получил — два зависших заказа.
  const stuck = makeProfile(101, {
    purchaseHistory: [
      { orderId: 'ord_a', productId: 'founder_pack', status: 'confirmed', priceUsd: 40, at: NOW - MIN },
      { orderId: 'ord_b', productId: 'diamonds_2000', status: 'pending', priceUsd: 18, at: NOW - 2 * MIN },
      { orderId: 'ord_c', productId: 'starter', status: 'fulfilled', priceUsd: 5, at: NOW - 3 * MIN },
    ],
  });
  // Забанен сегодня.
  const banned = makeProfile(102, {
    security: { adminBanned: true, adminBanUntil: null, adminBanAt: NOW - 3 * 3600 * 1000, adminBanReason: 'мультиакк' },
  });
  // Забанен давно — в суточный алерт попадать не должен.
  const oldBan = makeProfile(103, {
    security: { adminBanned: true, adminBanUntil: null, adminBanAt: NOW - 5 * DAY, adminBanReason: 'старое' },
  });
  // Платящий с открытым обращением.
  const payer = makeProfile(104, {
    purchaseHistory: [{ orderId: 'ord_d', productId: 'founder_pack', status: 'fulfilled', priceUsd: 60, at: NOW - DAY }],
    supportTickets: [{ id: 't1', subject: 'где награда', status: 'open', at: NOW - DAY }],
  });
  for (const p of [stuck, banned, oldBan, payer]) profiles[p.id] = p;
  return profiles;
}

const cardsOf = (profiles) => Object.fromEntries(
  Object.values(profiles).map((p) => [p.id, buildPlayerCard(p, heroPower)]),
);

describe('liveops: карточки === профили', () => {
  it('полная сводка совпадает (онлайн, всего игроков, алерты)', async () => {
    const profiles = population();
    const cards = cardsOf(profiles);

    const viaProfiles = await buildLiveops(profiles, { now: NOW });
    const viaCards = await buildLiveops(cards, { now: NOW });

    // instance-счётчики per-instance и от источника не зависят — сравниваем всё
    // остальное.
    const strip = ({ instance, ...rest }) => rest;
    assert.deepStrictEqual(strip(viaCards), strip(viaProfiles));
  });

  it('онлайн по окнам считается одинаково', () => {
    const profiles = population();
    const cards = cardsOf(profiles);
    for (const minutes of [5, 30, 60 * 24]) {
      assert.equal(
        countOnline(cards, minutes, NOW),
        countOnline(profiles, minutes, NOW),
        `окно ${minutes} мин разошлось`,
      );
    }
    assert.ok(countOnline(profiles, 5, NOW) > 0, 'в наборе есть онлайн-игроки');
  });

  it('алерт о невыданных оплатах: точный счётчик и те же позиции', () => {
    const profiles = population();
    const cards = cardsOf(profiles);
    const a = buildAlerts(profiles, NOW).find((x) => x.code === 'PAYMENT_NOT_FULFILLED');
    const b = buildAlerts(cards, NOW).find((x) => x.code === 'PAYMENT_NOT_FULFILLED');
    assert.ok(a, 'алерт на профилях есть');
    assert.equal(b.count, a.count, 'счётчик точный (в карточке урезаны только детали)');
    assert.equal(b.count, 2, 'два зависших заказа');
    assert.deepStrictEqual(b.items, a.items, 'состав позиций совпал');
    assert.equal(b.items[0].usd, 40);
  });

  it('алерт о банах за сутки: только свежие, с причиной', () => {
    const profiles = population();
    const cards = cardsOf(profiles);
    const a = buildAlerts(profiles, NOW).find((x) => x.code === 'BANNED_TODAY');
    const b = buildAlerts(cards, NOW).find((x) => x.code === 'BANNED_TODAY');
    assert.deepStrictEqual(b, a);
    assert.equal(a.count, 1, 'старый бан в суточный алерт не попал');
    assert.equal(a.items[0].reason, 'мультиакк');
  });

  it('обзорная статистика (регистрации) совпадает', () => {
    const profiles = population();
    const cards = cardsOf(profiles);
    assert.deepStrictEqual(
      buildOverviewStats(cards, [], NOW),
      buildOverviewStats(profiles, [], NOW),
    );
  });

  it('сегменты игроков совпадают, «киты» не схлопнулись', () => {
    const profiles = population();
    const cards = cardsOf(profiles);
    const a = computeSegments(profiles, NOW);
    const b = computeSegments(cards, NOW);
    assert.deepStrictEqual(b, a);
    const whales = a.find((s) => s.id === 'whales');
    // Платящих двое: явный payer ($60) и «зависший» игрок, у которого одна
    // покупка всё же дошла до fulfilled ($5).
    assert.equal(whales.count, 2, 'платящие найдены по сумме покупок');
    assert.ok(whales.userIds.includes('guest_40000104'));
    const bigWhales = a.find((s) => s.id === 'big_whales');
    assert.equal(bigWhales.count, 1, '$50+ только один');
    assert.equal(bigWhales.userIds[0], 'guest_40000104');
  });
});

describe('старая схема карточек не ломает отчёты (§17)', () => {
  it('карточка прежней версии считается непригодной', () => {
    const fresh = buildPlayerCard(makeProfile(1), heroPower);
    assert.equal(isUsableCard(fresh), true);
    assert.equal(isUsableCard({ ...fresh, cardVersion: CARD_VERSION - 1 }), false);
    assert.equal(isUsableCard({ ...fresh, __card: undefined }), false);
    assert.equal(isUsableCard({ id: 'guest_1', name: 'X' }), false);
    assert.equal(isUsableCard(null), false);
  });

  it('loadAdminCards на старых карточках уходит в профили, отчёт корректен', async () => {
    const { loadAdminCards } = require('../admin-users-source');
    const { registerCardBackfillDeps } = require('../player-cards');
    registerCardBackfillDeps(null); // фоновое лечение в тесте не нужно

    const profiles = population();
    // Индекс отдаёт карточки ПРЕЖНЕЙ схемы: без маркера и новых агрегатов.
    const stale = Object.fromEntries(Object.values(profiles).map((p) => [p.id, {
      id: p.id, name: p.firstName, firstName: p.firstName, power: 1, lastUpdate: p.lastUpdate,
    }]));

    const src = await loadAdminCards({
      useKv: true,
      loadAllPlayerCards: async () => stale,
      countIndexedUsers: async () => Object.keys(profiles).length,
      loadAllUsers: async () => profiles,
      getAllUsersMeta: () => ({
        indexed: Object.keys(profiles).length, loaded: Object.keys(profiles).length,
        failedChunks: 0, complete: true,
      }),
    }, {}, 'test.stale');

    assert.equal(src.source, 'kv', 'источник — профили, а не мусорный индекс');
    const viaStale = await buildLiveops(src.map, { now: NOW });
    const viaProfiles = await buildLiveops(profiles, { now: NOW });
    const strip = ({ instance, ...rest }) => rest;
    assert.deepStrictEqual(strip(viaStale), strip(viaProfiles), 'сводка не схлопнулась');
    assert.ok(viaStale.totalPlayers > 40, `игроки на месте: ${viaStale.totalPlayers}`);
  });
});

describe('бюджет размера карточки', () => {
  it('типичный игрок — под 1 КБ', () => {
    const card = buildPlayerCard(makeProfile(7), heroPower);
    const size = Buffer.byteLength(JSON.stringify(card));
    assert.ok(size < 1024, `типичная карточка ${size} Б, порог 1024`);
  });

  it('худший случай (3 зависшие оплаты + бан с длинной причиной) — под 1,5 КБ', () => {
    const worst = makeProfile(9, {
      heroes: Array.from({ length: 40 }, (_, i) => ({ templateId: `hero_${i}` })),
      purchaseHistory: [
        { orderId: 'ord_1', productId: 'offer_w1_ironblood_marshal', status: 'confirmed', priceUsd: 30, at: NOW },
        { orderId: 'ord_2', productId: 'battle_pass_premium', status: 'pending', priceUsd: 18, at: NOW },
        { orderId: 'ord_3', productId: 'founder_pack', status: 'verifying', priceUsd: 40, at: NOW },
        { orderId: 'ord_4', productId: 'diamonds_2000', status: 'pending', priceUsd: 20, at: NOW },
      ],
      security: {
        adminBanned: true, adminBanAt: NOW, adminBanUntil: null,
        adminBanReason: 'Ж'.repeat(300), // максимум, который допускает setAdminBan
      },
      buildings: Object.fromEntries(
        ['kazarma', 'arena', 'akademiya', 'kuznitsa', 'sawmill', 'quarry', 'iron_mine', 'gold_mine']
          .map((id) => [id, { level: 20 }]),
      ),
      supportTickets: [{ id: 't1', status: 'open' }, { id: 't2', status: 'open' }],
    });
    const card = buildPlayerCard(worst, heroPower);
    const size = Buffer.byteLength(JSON.stringify(card));
    assert.ok(size < 1536, `худшая карточка ${size} Б, порог 1536`);
    // Детали урезаны до 3, счётчик точный.
    assert.equal(card.pendingPurchases.length, 3);
    assert.equal(card.pendingPurchasesCount, 4);
    assert.equal(card.openTickets, 2);
    assert.equal(card.banActive, true);
  });
});
