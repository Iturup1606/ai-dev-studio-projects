// Гильдейский лидерборд без полного loadAllUsers (аудит, задача 1-10).
//
// Раньше /api/leaderboard/guilds грузил ВСЕХ игроков (loadAllUsers — 85-300 КБ
// на профиль) и считал мощь по профилям. Теперь борт собирается из индекса
// карточек (power/glory посчитаны при записи, карточка ~700 Б), профили
// дочитываются только для членов гильдий без годной карточки, а готовый ответ
// кэшируется shared-снимком в KV (один пересчёт на TTL на всю флоту инстансов).
//
// Ключевые кейсы (§17): карточка старой версии = карточки НЕТ → запись
// добирается из профиля; индекс недоступен → legacy-путь по профилям, а не
// «1 запись вместо 50».
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const {
  registerLeaderboardRoutes,
  leaderboardResponseCache,
} = require('../routes/leaderboard');
const { buildPlayerCard, CARD_VERSION } = require('../player-cards');

const heroPower = (u) => (u.heroes || []).length * 100;

function makeUser(id, { guildId = null, glory = 0, heroes = 1 } = {}) {
  return {
    id,
    firstName: `Лорд ${id}`,
    heroes: Array.from({ length: heroes }, () => ({ templateId: 'orc_warrior' })),
    glory,
    guildId,
    wins: 0,
    losses: 0,
    buildings: {},
    resources: {},
  };
}

function makeGuild(id, memberIds) {
  return {
    id,
    name: `Гильдия ${id}`,
    icon: '🛡️',
    members: memberIds,
    maxMembers: 20,
    boss: { level: 2, defeatedCount: 1, damageLog: {} },
  };
}

/** Storage-двойник поверх карточек; loadAllUsers считает вызовы (его быть не должно). */
function cardStorage({ cards, indexed, profiles = {}, redis = null }) {
  const s = {
    useKv: true,
    loadAllUsersCalls: 0,
    loadUsersByIdsCalls: [],
    async loadAllUsers() { s.loadAllUsersCalls += 1; return null; },
    async loadAllPlayerCards() { return cards; },
    async countIndexedUsers() { return indexed; },
    async loadUsersByIds(ids) {
      s.loadUsersByIdsCalls.push(ids);
      return Object.fromEntries(ids.filter((id) => profiles[id]).map((id) => [id, profiles[id]]));
    },
    getRedis: () => redis,
  };
  return s;
}

/** Простейший redis-двойник: строки в Map, как поведение upstash set/get. */
function fakeRedis() {
  const map = new Map();
  return {
    map,
    async get(k) { return map.has(k) ? map.get(k) : null; },
    async set(k, v) { map.set(k, v); return 'OK'; },
  };
}

function makeHarness({ users = {}, guilds = {}, storage, getGuilds = null }) {
  let guildCalls = 0;
  const routes = {};
  const app = {
    get: (p, h) => { routes[`GET ${p}`] = h; },
    post: (p, h) => { routes[`POST ${p}`] = h; },
  };
  registerLeaderboardRoutes(app, {
    users,
    getGuilds: getGuilds || (() => { guildCalls += 1; return guilds; }),
    heroPower,
    ac: {},
    publicState: (u) => u,
    saveDataToDisk: () => {},
    storage,
  });
  const makeRes = () => {
    const res = {
      statusCode: 200,
      body: null,
      status(code) { res.statusCode = code; return res; },
      json(b) { res.body = b; return res; },
    };
    return res;
  };
  return { routes, makeRes, guildCalls: () => guildCalls };
}

async function getGuildBoard(h) {
  const res = h.makeRes();
  await h.routes['GET /api/leaderboard/guilds']({ query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.mode, 'guilds');
  return res.body.leaderboard;
}

describe('гильдейский лидерборд по карточкам', () => {
  beforeEach(() => leaderboardResponseCache.clear());

  it('борт собирается из карточек БЕЗ loadAllUsers: числа и порядок по славе верные', async () => {
    // Гильдия A: 2 члена (слава 6+4=10, мощь 100+200=300).
    // Гильдия B: 2 члена (слава 1+1=2, мощь 300+300=600) — мощнее, но ниже по славе.
    const a1 = makeUser('a1', { guildId: 'ga', glory: 6, heroes: 1 });
    const a2 = makeUser('a2', { guildId: 'ga', glory: 4, heroes: 2 });
    const b1 = makeUser('b1', { guildId: 'gb', glory: 1, heroes: 3 });
    const b2 = makeUser('b2', { guildId: 'gb', glory: 1, heroes: 3 });
    const cards = Object.fromEntries(
      [a1, a2, b1, b2].map((u) => [u.id, buildPlayerCard(u, heroPower)]),
    );
    const storage = cardStorage({ cards, indexed: 4 });
    const h = makeHarness({
      guilds: { ga: makeGuild('ga', ['a1', 'a2']), gb: makeGuild('gb', ['b1', 'b2']) },
      storage,
    });

    const board = await getGuildBoard(h);
    assert.equal(storage.loadAllUsersCalls, 0, 'полный снапшот профилей не грузился');
    assert.equal(storage.loadUsersByIdsCalls.length, 0, 'все члены покрыты карточками — добора нет');
    assert.equal(board.length, 2);
    assert.equal(board[0].id, 'ga', 'сортировка по славе, не по мощи');
    assert.equal(board[0].glory, 10);
    assert.equal(board[0].totalPower, 300, 'мощь — сумма card.power членов');
    assert.equal(board[0].memberCount, 2);
    assert.equal(board[1].id, 'gb');
    assert.equal(board[1].glory, 2);
    assert.equal(board[1].totalPower, 600);
  });

  it('карточка старой версии = карточки НЕТ: член добирается из профиля', async () => {
    const m1 = makeUser('m1', { guildId: 'g1', glory: 5, heroes: 2 });
    const m2 = makeUser('m2', { guildId: 'g1', glory: 7, heroes: 3 });
    const fresh = buildPlayerCard(m1, heroPower);
    // Карточка m2 лежит в индексе прежней схемы — читатель обязан её игнорировать.
    const stale = { ...buildPlayerCard(m2, heroPower), cardVersion: CARD_VERSION - 1 };
    const storage = cardStorage({
      cards: { m1: fresh, m2: stale },
      indexed: 2, // 1 годная из 2 = ровно порог полноты (floor(2*0.98)=1) — индекс «полный»
      profiles: { m2 },
    });
    const h = makeHarness({ guilds: { g1: makeGuild('g1', ['m1', 'm2']) }, storage });

    const board = await getGuildBoard(h);
    assert.equal(storage.loadAllUsersCalls, 0, 'fallback на профили точечный, не полным снапшотом');
    assert.deepEqual(storage.loadUsersByIdsCalls, [['m2']], 'дочитан только член без годной карточки');
    assert.equal(board.length, 1, 'гильдия не потерялась из-за битой карточки');
    assert.equal(board[0].glory, 12, 'слава: 5 из карточки + 7 из профиля');
    assert.equal(board[0].totalPower, 500, 'мощь: 200 из карточки + 300 из профиля (heroPower)');
    assert.equal(board[0].memberCount, 2);
  });

  it('индекс карточек недоступен → legacy-путь по профилям (не «1 запись вместо 50»)', async () => {
    const p1 = makeUser('p1', { guildId: 'g1', glory: 3, heroes: 1 });
    const p2 = makeUser('p2', { guildId: 'g1', glory: 2, heroes: 1 });
    const p3 = makeUser('p3', { guildId: 'g2', glory: 9, heroes: 1 });
    const profiles = { p1, p2, p3 };
    const storage = cardStorage({ cards: null, indexed: 0 });
    storage.loadAllUsers = async () => { storage.loadAllUsersCalls += 1; return profiles; };
    const h = makeHarness({
      guilds: { g1: makeGuild('g1', ['p1', 'p2']), g2: makeGuild('g2', ['p3']) },
      storage,
    });

    const board = await getGuildBoard(h);
    assert.equal(storage.loadAllUsersCalls, 1, 'индекса нет — честный fallback на снапшот');
    assert.equal(board.length, 2, 'обе гильдии на месте');
    assert.equal(board[0].id, 'g2');
    assert.equal(board[0].glory, 9);
    assert.equal(board[1].id, 'g1');
    assert.equal(board[1].totalPower, 200);
  });

  it('shared-кэш в KV: второй инстанс отдаёт снимок без пересчёта', async () => {
    const redis = fakeRedis();
    const u1 = makeUser('u1', { guildId: 'g1', glory: 4, heroes: 2 });
    const cards = { u1: buildPlayerCard(u1, heroPower) };
    const storage = cardStorage({ cards, indexed: 1, redis });

    // Первый «инстанс»: считает борт и пишет shared-снимок в KV.
    const h1 = makeHarness({ guilds: { g1: makeGuild('g1', ['u1']) }, storage });
    const board1 = await getGuildBoard(h1);
    assert.equal(h1.guildCalls(), 1, 'первый запрос пересчитал борт');
    assert.ok(redis.map.has('aob:lb:guilds:30'), 'снимок записан в KV');

    // Второй «инстанс»: своя пустая in-memory карта кэша, тот же redis.
    leaderboardResponseCache.clear();
    const h2 = makeHarness({
      storage,
      getGuilds: () => { throw new Error('getGuilds не должен вызываться — есть shared-кэш'); },
    });
    const board2 = await getGuildBoard(h2);
    assert.deepEqual(board2, board1, 'второй инстанс отдал тот же борт из KV');
    assert.equal(storage.loadAllUsersCalls, 0);
  });
});
