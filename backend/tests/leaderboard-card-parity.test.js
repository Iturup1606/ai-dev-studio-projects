// Паритет гидрации: КАРТОЧКА против ПРОФИЛЯ на одних данных.
//
// Гидрация топа лидерборда переведена на карточки (~700 Б вместо 85-300 КБ на
// игрока). Мапперы читают производные через аксессоры, а не пересчитывают из
// сырых heroes/buildings/mapProgress — значит любое расхождение проекции и
// профиля тихо испортит рейтинг. Этот тест и есть страховка: борта обязаны
// совпасть ЗАПИСЬ В ЗАПИСЬ, включая фильтр eligible и порядок.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const storage = require('../storage');
const LB = require('../leaderboards');
const { buildPlayerCard } = require('../player-cards');

const heroPower = (u) => (u.heroes || []).reduce((s, h) => s + (h.power || 100), 0);

const BOARDS = ['power', 'floors', 'wins', 'prosperity', 'aphrodites', 'pvp'];

/** Профиль с разбросом по всем полям, которые читают мапперы. */
function makeProfile(n, overrides = {}) {
  const heroCount = 1 + (n % 5);
  return {
    id: `guest_3000${String(n).padStart(4, '0')}`,
    firstName: `Лорд ${n}`,
    gender: n % 3 === 0 ? 'female' : 'male',
    heroes: Array.from({ length: heroCount }, (_, i) => ({
      templateId: i === 0 ? 'bloodline_militia_spearman' : `hero_${i}`,
      power: 100 + n,
    })),
    lordAvatarTemplateId: n % 4 === 0 ? 'velvet_blood_oracle' : null,
    wins: n * 3,
    losses: n,
    winsByMode: { pvp: n * 2 },
    seasonPvpWins: n,
    seasonPvpLosses: Math.floor(n / 2),
    arenaRating: 900 + n * 7,
    seasonPoints: n * 11,
    pveTier: (n * 13) % 37,
    towerFloor: (n * 3) % 51,
    mapProgress: { forest: n % 10, desert: (n % 7) - 1, winter: (n % 4) - 1 },
    castleLevel: 1 + (n % 15),
    buildings: {
      kazarma: { level: 1 + (n % 12) },
      arena: { level: 1 + (n % 9) },
      akademiya: { level: 1 + (n % 7) },
      kuznitsa: { level: 1 + (n % 5) },
    },
    resources: { crystals: n, gold: 0, wood: 0, stone: 0, iron: 0 },
    lastUpdate: 1_700_000_000_000 + n,
    createdAt: 1_600_000_000_000,
    purchaseHistory: [],
    ...overrides,
  };
}

/**
 * Набор: 60 обычных + краевые случаи, на которых должен сработать eligible.
 */
function makePopulation() {
  const profiles = {};
  for (let n = 1; n <= 60; n += 1) {
    const p = makeProfile(n);
    profiles[p.id] = p;
  }
  // Краевые: без героев, тестовый аккаунт, нулевое процветание, пустая карта.
  const noHeroes = makeProfile(101, { heroes: [] });
  const testAcc = makeProfile(102, { id: 'guest_test_00000102' });
  const zeroPros = makeProfile(103, {
    buildings: {}, castleLevel: 1,
  });
  const noMap = makeProfile(104, { mapProgress: null });
  for (const p of [noHeroes, testAcc, zeroPros, noMap]) profiles[p.id] = p;
  return profiles;
}

function cardsOf(profiles) {
  const out = {};
  for (const p of Object.values(profiles)) out[p.id] = buildPlayerCard(p, heroPower);
  return out;
}

async function fillBoards(profiles) {
  for (const board of BOARDS) await storage.zclearLeaderboard(board);
  for (const p of Object.values(profiles)) {
    const scores = LB.leaderboardScores(p, heroPower);
    for (const board of BOARDS) {
      if (scores[board] == null) continue;
      await storage.zaddLeaderboard(board, p.id, scores[board]);
    }
  }
  for (const board of BOARDS) await storage.markLeaderboardBackfilled(board);
}

/** storage-двойник: гидрация ТОЛЬКО профилями. */
function profileStorage(profiles, counters) {
  return {
    zcardLeaderboard: (b) => storage.zcardLeaderboard(b),
    ztopLeaderboard: (b, n) => storage.ztopLeaderboard(b, n),
    isLeaderboardBackfilled: async () => true,
    markLeaderboardBackfilled: async () => ({ ok: true }),
    loadUsersByIds: async (ids) => {
      counters.profileBatches += 1;
      counters.profileIds += ids.length;
      return Object.fromEntries(ids.map((id) => [id, profiles[id]]).filter(([, u]) => u));
    },
  };
}

/** storage-двойник: гидрация ТОЛЬКО карточками (профили читать запрещено). */
function cardStorage(cards, counters) {
  return {
    zcardLeaderboard: (b) => storage.zcardLeaderboard(b),
    ztopLeaderboard: (b, n) => storage.ztopLeaderboard(b, n),
    isLeaderboardBackfilled: async () => true,
    markLeaderboardBackfilled: async () => ({ ok: true }),
    loadPlayerCardsByIds: async (ids) => {
      counters.cardBatches += 1;
      counters.cardIds += ids.length;
      return Object.fromEntries(ids.map((id) => [id, cards[id]]).filter(([, c]) => c));
    },
    loadUsersByIds: async (ids) => {
      counters.profileBatches += 1;
      return Object.fromEntries(ids.map((id) => [id, undefined]).filter(([, u]) => u));
    },
  };
}

describe('паритет гидрации: карточка === профиль', () => {
  it('все шесть бортов совпадают запись в запись', async () => {
    const profiles = makePopulation();
    const cards = cardsOf(profiles);
    await fillBoards(profiles);

    for (const board of BOARDS) {
      const cProf = { profileBatches: 0, profileIds: 0, cardBatches: 0, cardIds: 0 };
      const viaProfiles = await LB.getZsetLeaderboard(board, {
        users: {}, loadAllUsers: async () => profiles, heroPowerFn: heroPower,
        storage: profileStorage(profiles, cProf), limit: 50,
      });

      const cCard = { profileBatches: 0, profileIds: 0, cardBatches: 0, cardIds: 0 };
      const viaCards = await LB.getZsetLeaderboard(board, {
        users: {}, loadAllUsers: async () => profiles, heroPowerFn: heroPower,
        storage: cardStorage(cards, cCard), limit: 50,
      });

      assert.ok(viaProfiles && viaProfiles.length, `борт ${board}: профильный путь пуст`);
      assert.deepStrictEqual(viaCards, viaProfiles, `борт ${board}: карточки расходятся с профилями`);
      // Карточный путь профили не читал вовсе.
      assert.equal(cCard.cardBatches, 1, `борт ${board}: ожидали один HMGET карточек`);
      assert.equal(cCard.profileBatches, 0, `борт ${board}: профили не должны читаться`);
    }
  });

  it('eligible фильтрует одних и тех же (без героев, тестовый, нулевое процветание)', async () => {
    const profiles = makePopulation();
    const cards = cardsOf(profiles);
    await fillBoards(profiles);

    for (const board of BOARDS) {
      const cProf = { profileBatches: 0, profileIds: 0, cardBatches: 0, cardIds: 0 };
      const cCard = { profileBatches: 0, profileIds: 0, cardBatches: 0, cardIds: 0 };
      const a = await LB.getZsetLeaderboard(board, {
        users: {}, loadAllUsers: async () => profiles, heroPowerFn: heroPower,
        storage: profileStorage(profiles, cProf), limit: 100,
      });
      const b = await LB.getZsetLeaderboard(board, {
        users: {}, loadAllUsers: async () => profiles, heroPowerFn: heroPower,
        storage: cardStorage(cards, cCard), limit: 100,
      });
      const idsA = (a || []).map((r) => r.id);
      const idsB = (b || []).map((r) => r.id);
      assert.deepStrictEqual(idsB, idsA, `борт ${board}: состав участников разошёлся`);
      // Тестовый аккаунт не попадает НИКУДА.
      assert.ok(!idsA.includes('guest_test_00000102'), `борт ${board}: тестовый аккаунт не попадает`);
      if (board === 'prosperity') {
        // Процветание героев не требует, зато требует ненулевые очки.
        assert.ok(!idsA.includes('guest_30000103'), 'нулевое процветание не попадает');
        assert.ok(idsA.includes('guest_30000101'), 'без героев, но с застройкой — в борте процветания есть');
      } else {
        assert.ok(!idsA.includes('guest_30000101'), `борт ${board}: без героев не попадает`);
      }
      if (board === 'aphrodites') {
        assert.ok(idsA.every((id) => profiles[id].gender === 'female'), 'только женские персонажи');
      }
    }
  });

  it('leaderboardScores по карточке равны скорам по профилю', () => {
    const profiles = makePopulation();
    for (const p of Object.values(profiles)) {
      const card = buildPlayerCard(p, heroPower);
      assert.deepStrictEqual(
        LB.leaderboardScores(card, heroPower),
        LB.leaderboardScores(p, heroPower),
        `скоры разошлись у ${p.id}`,
      );
    }
  });

  it('нет карточки у участника топа → строка гидрируется профилем, результат тот же', async () => {
    const profiles = makePopulation();
    const cards = cardsOf(profiles);
    await fillBoards(profiles);

    const cProf = { profileBatches: 0, profileIds: 0, cardBatches: 0, cardIds: 0 };
    const expected = await LB.getZsetLeaderboard('power', {
      users: {}, loadAllUsers: async () => profiles, heroPowerFn: heroPower,
      storage: profileStorage(profiles, cProf), limit: 50,
    });

    // У лидера борта карточки нет — должен подхватиться профиль.
    const leaderId = expected[0].id;
    const partial = { ...cards };
    delete partial[leaderId];
    const counters = { profileBatches: 0, profileIds: 0, cardBatches: 0, cardIds: 0 };
    const mixed = {
      zcardLeaderboard: (b) => storage.zcardLeaderboard(b),
      ztopLeaderboard: (b, n) => storage.ztopLeaderboard(b, n),
      isLeaderboardBackfilled: async () => true,
      markLeaderboardBackfilled: async () => ({ ok: true }),
      loadPlayerCardsByIds: async (ids) => {
        counters.cardBatches += 1;
        return Object.fromEntries(ids.map((id) => [id, partial[id]]).filter(([, c]) => c));
      },
      loadUsersByIds: async (ids) => {
        counters.profileBatches += 1;
        counters.profileIds += ids.length;
        return Object.fromEntries(ids.map((id) => [id, profiles[id]]).filter(([, u]) => u));
      },
    };
    const rows = await LB.getZsetLeaderboard('power', {
      users: {}, loadAllUsers: async () => profiles, heroPowerFn: heroPower, storage: mixed, limit: 50,
    });
    assert.deepStrictEqual(rows, expected, 'смешанная гидрация даёт тот же борт');
    assert.equal(counters.cardBatches, 1);
    assert.equal(counters.profileBatches, 1, 'профили дочитаны одним батчем');
    assert.equal(counters.profileIds, 1, 'дочитан ровно один профиль — тот, у кого нет карточки');
  });

  // Регрессия прода: в KV лежали карточки ПРЕЖНЕЙ схемы (без маркера и новых
  // полей). Аксессоры приняли их за профиль, heroCount вышел 0, eligible выбросил
  // почти всех — рейтинг отдал 1 запись вместо 50.
  it('карточки чужой схемы игнорируются: борт собирается по профилям', async () => {
    const profiles = makePopulation();
    await fillBoards(profiles);

    const cProf = { profileBatches: 0, profileIds: 0, cardBatches: 0, cardIds: 0 };
    const expected = await LB.getZsetLeaderboard('power', {
      users: {}, loadAllUsers: async () => profiles, heroPowerFn: heroPower,
      storage: profileStorage(profiles, cProf), limit: 50,
    });

    // Индекс отдаёт карточки старого формата: есть id/name, но нет маркера
    // схемы и производных полей.
    const staleCards = {};
    for (const p of Object.values(profiles)) {
      staleCards[p.id] = {
        id: p.id, name: p.firstName, firstName: p.firstName, avatar: 'velvet_blood_oracle',
        power: 999, wins: p.wins, losses: p.losses, arenaRating: p.arenaRating,
      };
    }
    const counters = { profileBatches: 0, profileIds: 0, cardBatches: 0, cardIds: 0 };
    const staleStorage = {
      zcardLeaderboard: (b) => storage.zcardLeaderboard(b),
      ztopLeaderboard: (b, n) => storage.ztopLeaderboard(b, n),
      isLeaderboardBackfilled: async () => true,
      markLeaderboardBackfilled: async () => ({ ok: true }),
      loadPlayerCardsByIds: async (ids) => {
        counters.cardBatches += 1;
        return Object.fromEntries(ids.map((id) => [id, staleCards[id]]).filter(([, c]) => c));
      },
      loadUsersByIds: async (ids) => {
        counters.profileBatches += 1;
        counters.profileIds += ids.length;
        return Object.fromEntries(ids.map((id) => [id, profiles[id]]).filter(([, u]) => u));
      },
    };

    const rows = await LB.getZsetLeaderboard('power', {
      users: {}, loadAllUsers: async () => profiles, heroPowerFn: heroPower,
      storage: staleStorage, limit: 50,
    });
    assert.deepStrictEqual(rows, expected, 'борт полный и совпадает с профильным путём');
    assert.equal(counters.profileBatches, 1, 'профили дочитаны вместо непригодных карточек');
    assert.equal(counters.profileIds, expected.length > 0 ? counters.profileIds : 0);
    assert.ok(counters.profileIds >= 50, `дочитаны все участники топа, было ${counters.profileIds}`);
  });

  it('loadPlayerCards отбрасывает карточки чужой схемы (индекс считается неполным)', async () => {
    const { loadPlayerCards, registerCardBackfillDeps } = require('../player-cards');
    const stale = { guest_1: { id: 'guest_1', name: 'X' }, guest_2: { id: 'guest_2', name: 'Y' } };
    registerCardBackfillDeps(null); // лечение в этом тесте не запускаем
    const res = await loadPlayerCards({
      useKv: true,
      loadAllPlayerCards: async () => stale,
      countIndexedUsers: async () => 2,
    });
    assert.equal(res, null, 'старые карточки не выдаются за рабочий индекс');
  });

  it('карточка не раздулась: под 1 КБ даже у прокачанного игрока', () => {
    const fat = makeProfile(60, {
      heroes: Array.from({ length: 40 }, (_, i) => ({ templateId: `hero_${i}`, power: 900 })),
      buildings: Object.fromEntries(
        ['kazarma', 'arena', 'akademiya', 'kuznitsa', 'sawmill', 'quarry', 'iron_mine', 'gold_mine']
          .map((id) => [id, { level: 20 }]),
      ),
      purchaseHistory: Array.from({ length: 20 }, () => ({ status: 'fulfilled', priceUsd: 40, at: 1 })),
    });
    const card = buildPlayerCard(fat, heroPower);
    const size = Buffer.byteLength(JSON.stringify(card));
    assert.ok(size < 1024, `карточка ${size} Б — превысила бюджет 1 КБ`);
    // И все поля, нужные мапперам, на месте.
    for (const key of ['heroesCount', 'power', 'prosperity', 'mapStages', 'topBuildings',
      'winsPvp', 'seasonPvpWins', 'seasonPvpLosses', 'arenaRating', 'castleLevel', 'gender', 'frame']) {
      assert.ok(card[key] !== undefined, `в карточке нет поля ${key}`);
    }
  });

  // Рамка портрета в рейтингах (запрос игроков): карточка несёт equippedFrame,
  // записи борта — поле frame; без рамки у игрока читается 'frame_none'.
  it('рамка портрета проходит из профиля в карточку и в записи борта', async () => {
    const framed = makeProfile(201, { equippedFrame: 'frame_gold' });
    const plain = makeProfile(202);
    const profiles = { [framed.id]: framed, [plain.id]: plain };
    const card = buildPlayerCard(framed, heroPower);
    assert.equal(card.frame, 'frame_gold');
    assert.equal(buildPlayerCard(plain, heroPower).frame, 'frame_none');

    await fillBoards(profiles);
    const counters = { profileBatches: 0, profileIds: 0, cardBatches: 0, cardIds: 0 };
    const rows = await LB.getZsetLeaderboard('power', {
      users: {}, loadAllUsers: async () => profiles, heroPowerFn: heroPower,
      storage: cardStorage(cardsOf(profiles), counters), limit: 50,
    });
    assert.equal(rows.find((r) => r.id === framed.id)?.frame, 'frame_gold');
    assert.equal(rows.find((r) => r.id === plain.id)?.frame, 'frame_none');
  });
});
