// Индекс карточек игроков (1.8.3): компактная проекция для списков и поиска.
//
// Профиль ~85 КБ, карточка ~350 Б. Любой список (админка, друзья, рефералы,
// конкурс) читал полные профили ВСЕХ игроков — 22 МБ на запрос при 250 игроках.
//
// Главное в этих тестах — СТОИМОСТЬ: карточка обязана писаться только когда
// реально изменилась. Иначе каждое сохранение (сбор ресурсов, таймеры) стоило бы
// лишнюю KV-запись на игрока.
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const {
  buildPlayerCard, cardHash, updatePlayerCard, backfillPlayerCards, loadPlayerCards,
  registerCardBackfillDeps,
} = require('../player-cards');

const heroPower = (u) => (u.heroes || []).length * 1000;

function makeUser(n, overrides = {}) {
  return {
    id: `guest_1000000${n}`,
    firstName: `Лорд ${n}`,
    username: `nick${n}`,
    email: `p${n}@example.com`,
    emailLower: `p${n}@example.com`,
    lordLevel: n,
    heroes: [{ templateId: 'orc_warrior' }, { templateId: 'candle_acolyte' }],
    resources: { crystals: n * 10, gold: 1, wood: 1, stone: 1, iron: 1 },
    arenaRating: 1000 + n,
    seasonPoints: n,
    winsByMode: { pvp: n },
    wins: n * 2,
    losses: n,
    pveTier: n,
    towerFloor: n * 3,
    castleLevel: 2,
    gender: 'male',
    createdAt: 1_700_000_000_000 + n,
    lastUpdate: 1_700_000_100_000 + n,
    referredBy: null,
    purchaseHistory: [],
    buildings: {},
    ...overrides,
  };
}

/** Хранилище-двойник: считает КАЖДУЮ операцию записи. */
function fakeStorage() {
  const cards = new Map();
  const calls = { savePlayerCard: 0, savePlayerCards: 0, deletePlayerCard: 0, loadAllPlayerCards: 0 };
  return {
    cards,
    calls,
    useKv: true,
    async savePlayerCard(id, card) { calls.savePlayerCard += 1; cards.set(id, card); return { ok: true }; },
    async savePlayerCards(map) {
      calls.savePlayerCards += 1;
      for (const [id, card] of Object.entries(map)) cards.set(id, card);
      return { ok: true, count: Object.keys(map).length };
    },
    async deletePlayerCard(id) { calls.deletePlayerCard += 1; cards.delete(id); return { ok: true }; },
    async loadAllPlayerCards() {
      calls.loadAllPlayerCards += 1;
      return cards.size ? Object.fromEntries(cards) : null;
    },
  };
}

describe('buildPlayerCard — проекция профиля', () => {
  it('карточка содержит поля, которыми пользуются списки, и НЕ тащит профиль', () => {
    const card = buildPlayerCard(makeUser(7), heroPower);
    assert.equal(card.id, 'guest_10000007');
    assert.equal(card.name, 'Лорд 7');
    assert.equal(card.firstName, 'Лорд 7', 'firstName-алиас для displayLordName-потребителей');
    assert.equal(card.username, 'nick7');
    assert.equal(card.lordLevel, 7);
    assert.equal(card.heroesCount, 2);
    assert.equal(card.power, 2000);
    assert.equal(card.arenaRating, 1007);
    assert.equal(card.winsPvp, 7);
    assert.equal(card.crystals, 70);
    assert.equal(card.createdAt, 1_700_000_000_007);
    // Тяжёлых полей профиля в карточке нет.
    assert.equal(card.heroes, undefined);
    assert.equal(card.resources, undefined);
    assert.equal(card.purchaseHistory, undefined);
    assert.equal(card.security, undefined);
    assert.equal(card.mailbox, undefined);
    // Размер карточки — сотни байт, а не десятки килобайт.
    assert.ok(JSON.stringify(card).length < 1000, `карточка ${JSON.stringify(card).length} Б`);
  });

  it('битый heroPower не ломает карточку (мощь 0)', () => {
    const card = buildPlayerCard(makeUser(1), () => { throw new Error('boom'); });
    assert.equal(card.power, 0);
    assert.equal(card.id, 'guest_10000001');
  });

  it('деньги и покупки считаются только по fulfilled', () => {
    const card = buildPlayerCard(makeUser(2, {
      purchaseHistory: [
        { status: 'fulfilled', priceUsd: 40, at: 100 },
        { status: 'fulfilled', priceUsd: 18, at: 300 },
        { status: 'pending', priceUsd: 999, at: 400 },
      ],
      lifetimeCrystalsPurchased: 1234,
    }), heroPower);
    assert.equal(card.realMoneyUsd, 58);
    assert.equal(card.purchasesCount, 2);
    assert.equal(card.lifetimeDiamonds, 1234);
    assert.equal(card.lastPurchaseAt, 300);
  });
});

describe('updatePlayerCard — стоимость записи', () => {
  let storage;
  beforeEach(() => { storage = fakeStorage(); });

  it('первая запись — одна KV-операция, карточка в индексе', async () => {
    const u = makeUser(1);
    const r = await updatePlayerCard(u, heroPower, storage);
    assert.equal(r.written, true);
    assert.equal(storage.calls.savePlayerCard, 1);
    assert.ok(u._cardHash, 'отпечаток записан в профиль');
    assert.equal(storage.cards.get(u.id).name, 'Лорд 1');
  });

  it('карточка НЕ меняется → повторные сохранения не пишут в KV (главное про стоимость)', async () => {
    const u = makeUser(1);
    await updatePlayerCard(u, heroPower, storage);
    assert.equal(storage.calls.savePlayerCard, 1);

    // 20 «обычных» сохранений подряд: ничего из карточки не изменилось.
    for (let i = 0; i < 20; i += 1) {
      const r = await updatePlayerCard(u, heroPower, storage);
      assert.equal(r.written, false);
    }
    assert.equal(storage.calls.savePlayerCard, 1, 'ни одной лишней записи на 20 сейвов');
  });

  it('изменения, не попадающие в карточку (ресурсы/таймеры), KV не трогают', async () => {
    const u = makeUser(1);
    await updatePlayerCard(u, heroPower, storage);
    // Сбор ресурсов, пассивка, служебные поля — в карточке их нет.
    u.resources.gold += 100000;
    u.resources.wood += 5000;
    u.updatedAt = Date.now();
    u._storageVersion = (u._storageVersion || 0) + 1;
    u.dungeonEnergy = 5;
    const r = await updatePlayerCard(u, heroPower, storage);
    assert.equal(r.written, false, 'ресурсы и таймеры не повод писать карточку');
    assert.equal(storage.calls.savePlayerCard, 1);
  });

  it('значимое изменение → ровно одна новая запись', async () => {
    const u = makeUser(1);
    await updatePlayerCard(u, heroPower, storage);

    u.arenaRating = 1500;                       // рейтинг арены
    await updatePlayerCard(u, heroPower, storage);
    assert.equal(storage.calls.savePlayerCard, 2);
    assert.equal(storage.cards.get(u.id).arenaRating, 1500);

    u.heroes.push({ templateId: 'ash_village_archer' }); // мощь + число героев
    await updatePlayerCard(u, heroPower, storage);
    assert.equal(storage.calls.savePlayerCard, 3);
    assert.equal(storage.cards.get(u.id).power, 3000);
    assert.equal(storage.cards.get(u.id).heroesCount, 3);

    u.firstName = 'Новый Ник';                  // переименование
    await updatePlayerCard(u, heroPower, storage);
    assert.equal(storage.calls.savePlayerCard, 4);
    assert.equal(storage.cards.get(u.id).name, 'Новый Ник');
  });

  it('сбой записи не помечает карточку синхронизированной — повтор на следующем сейве', async () => {
    const u = makeUser(1);
    let fail = true;
    const flaky = {
      ...fakeStorage(),
      async savePlayerCard() { return fail ? { ok: false, error: 'kv down' } : { ok: true }; },
    };
    const r1 = await updatePlayerCard(u, heroPower, flaky);
    assert.equal(r1.written, false);
    assert.equal(u._cardHash, undefined, 'отпечаток НЕ записан при сбое');
    fail = false;
    const r2 = await updatePlayerCard(u, heroPower, flaky);
    assert.equal(r2.written, true, 'следующий сейв дописал карточку');
  });

  it('cardHash различает содержимое и стабилен для одинакового', () => {
    const a = buildPlayerCard(makeUser(1), heroPower);
    const b = buildPlayerCard(makeUser(1), heroPower);
    assert.equal(cardHash(a), cardHash(b));
    const c = buildPlayerCard(makeUser(1, { arenaRating: 2000 }), heroPower);
    assert.notEqual(cardHash(a), cardHash(c));
  });
});

describe('backfill и чтение', () => {
  it('backfill наполняет индекс одним пакетом и идемпотентен', async () => {
    const storage = fakeStorage();
    const usersMap = {};
    for (let i = 1; i <= 50; i += 1) { const u = makeUser(i); usersMap[u.id] = u; }

    const r1 = await backfillPlayerCards(usersMap, heroPower, storage);
    assert.equal(r1.count, 50);
    assert.equal(storage.calls.savePlayerCards, 1, 'один пакетный вызов, не 50 отдельных');
    assert.equal(storage.cards.size, 50);

    const r2 = await backfillPlayerCards(usersMap, heroPower, storage);
    assert.equal(r2.count, 50);
    assert.equal(storage.cards.size, 50, 'повтор не плодит дубликатов');
  });

  it('loadPlayerCards отдаёт карточки, а при пустом индексе — null (фолбэк на профили)', async () => {
    const storage = fakeStorage();
    assert.equal(await loadPlayerCards(storage), null, 'пустой индекс → null');
    await updatePlayerCard(makeUser(3), heroPower, storage);
    const cards = await loadPlayerCards(storage);
    assert.ok(cards && cards.guest_10000003);
    assert.equal(cards.guest_10000003.name, 'Лорд 3');
  });

  it('сбой чтения индекса не бросает — возвращает null', async () => {
    const broken = { useKv: true, loadAllPlayerCards: async () => { throw new Error('kv down'); } };
    assert.equal(await loadPlayerCards(broken), null);
  });

  // Ключевое для корректности: карточка появляется при сохранении, а неактивный
  // игрок мог не сохраняться месяц. Если читатель предпочтёт НЕПОЛНЫЙ индекс
  // профилям, такой игрок молча выпадет из списков.
  it('индекс отстал от базы → null (читаем профили) + фоновое самозалечивание', async () => {
    const storage = fakeStorage();
    // В базе 100 игроков, карточек только 50.
    const usersMap = {};
    for (let i = 1; i <= 100; i += 1) { const u = makeUser(i); usersMap[u.id] = u; }
    const half = Object.fromEntries(Object.entries(usersMap).slice(0, 50));
    await backfillPlayerCards(half, heroPower, storage);
    storage.countIndexedUsers = async () => 100;

    let healCalls = 0;
    registerCardBackfillDeps({
      loadAllUsers: async () => { healCalls += 1; return usersMap; },
      heroPowerFn: heroPower,
    });

    const cards = await loadPlayerCards(storage);
    assert.equal(cards, null, 'неполный индекс не выдаётся за полный');

    // Самозалечивание фоновое — дождёмся его и проверим, что индекс догнал базу.
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(healCalls, 1, 'снапшот прочитан один раз');
    assert.equal(storage.cards.size, 100, 'индекс догнал базу');

    const after = await loadPlayerCards(storage);
    assert.ok(after && Object.keys(after).length === 100, 'теперь карточки отдаются');
    registerCardBackfillDeps(null);
  });

  it('полный индекс отдаётся сразу, лечение не запускается', async () => {
    const storage = fakeStorage();
    const usersMap = {};
    for (let i = 1; i <= 20; i += 1) { const u = makeUser(i); usersMap[u.id] = u; }
    await backfillPlayerCards(usersMap, heroPower, storage);
    storage.countIndexedUsers = async () => 20;
    let healCalls = 0;
    registerCardBackfillDeps({ loadAllUsers: async () => { healCalls += 1; return usersMap; }, heroPowerFn: heroPower });

    const cards = await loadPlayerCards(storage);
    assert.equal(Object.keys(cards).length, 20);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(healCalls, 0, 'полный индекс не вызывает backfill');
    registerCardBackfillDeps(null);
  });
});

describe('storage: реальные операции карточек (file-mode)', () => {
  const storage = require('../storage');

  it('save/load/delete карточки без KV работают на локальном фолбэке', async () => {
    const card = buildPlayerCard(makeUser(9), heroPower);
    await storage.savePlayerCard(card.id, card);
    const all = await storage.loadAllPlayerCards();
    assert.ok(all[card.id], 'карточка читается');
    assert.equal(all[card.id].name, 'Лорд 9');

    await storage.deletePlayerCard(card.id);
    const after = await storage.loadAllPlayerCards();
    assert.ok(!after || !after[card.id], 'карточка удалена вместе с аккаунтом');
  });
});
