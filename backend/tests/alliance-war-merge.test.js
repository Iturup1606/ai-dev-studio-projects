/**
 * Сброс урона войны между serverless-инстансами (1.8.1) — deep-merge
 * activeWar при CAS-merge guild blob (storage.js) через mergeWarState
 * (alliance-war.js).
 *
 * Сценарий бага: война — shared-объект в blob ОБЕИХ гильдий. Два инстанса
 * мутируют ОДНУ гильдию (два члена бьют в одной войне): инстанс A записал
 * свежий урон, инстанс B (stale in-memory копия) при конфликте затирал его
 * старой копией — по-гильдейный last-write-wins. Теперь activeWar мержится:
 * damage — max на сторону, прогресс/лимиты/союзники — union, timestamps — max.
 *
 * Тесты гоняют createGuildBlobStore на in-memory «Redis» (как
 * guild-blob-cas.test.js): два store над одним хранилищем = два инстанса.
 * Run: node --test tests/alliance-war-merge.test.js
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGuildBlobStore } = require('../storage');
const { mergeWarState } = require('../alliance-war');

const GUILDS_KEY = 'aob:guilds';
const GUILDS_VER_KEY = 'aob:guilds:ver';

function makeFakeRedis() {
  const data = new Map();
  return {
    data,
    async get(k) {
      return data.has(k) ? data.get(k) : null;
    },
    async set(k, v, opts = {}) {
      if (opts.nx && data.has(k)) return null;
      data.set(k, v);
      return 'OK';
    },
    // Реализация ровно той Lua-семантики, что использует CAS-скрипт blob'а.
    async eval(_script, keys, args) {
      const [dataKey, verKey] = keys;
      const [expected, payload] = args;
      const current = parseInt(data.get(verKey) ?? '0', 10) || 0;
      if (current !== Number(expected)) return 0;
      data.set(dataKey, payload);
      data.set(verKey, String(Number(expected) + 1));
      return 1;
    },
  };
}

function readBlob(redis) {
  const raw = redis.data.get(GUILDS_KEY);
  return raw ? JSON.parse(raw) : null;
}

// Базовая война w1 в гильдии g1 (урон 100:50).
function mkGuildWithWar(overrides = {}) {
  return {
    id: 'g1',
    name: 'Clan',
    members: ['a1', 'a2'],
    activeWar: {
      id: 'w1',
      attackerId: 'g1',
      defenderId: 'g2',
      declaredAt: 1000,
      startedAt: 1000,
      prepEndsAt: 2000,
      endsAt: 9000,
      damage: { g1: 100, g2: 50 },
      damageByUser: {},
      warProgress: {},
      battleLimits: {},
      recentAttackers: { g1: {}, g2: {} },
      allies: [],
      battles: [],
      ...overrides,
    },
  };
}

describe('war-merge — CAS-конфликт blob не сбрасывает урон войны', () => {
  it('два инстанса мутируют одну гильдию: урон — дельта-сумма боёв, прогресс — union', async () => {
    const redis = makeFakeRedis();
    const A = createGuildBlobStore(redis); // «инстанс A»
    const B = createGuildBlobStore(redis); // «инстанс B»

    // Общая база v1: g1 с войной w1 (урон 100:50).
    await A.save({ g1: mkGuildWithWar() });
    await B.load(); // B синхронизирован на v1

    // A записывает свежий урон по своей стороне (v2).
    const aGuild = mkGuildWithWar({
      damage: { g1: 1000, g2: 50 },
      damageByUser: { a1: 900 },
      warProgress: { a1: { beatenIds: ['b1'], cycle: 0 } },
      recentAttackers: { g1: { a1: 5000 }, g2: {} },
      battles: [{ userId: 'a1', side: 'g1', targetUserId: 'b1', damage: 900, won: true, at: 5000 }],
    });
    await A.save({ g1: aGuild });

    // B (stale v1) записывает СВОЙ урон той же войны: меньше по g1 (400 < 1000),
    // больше по g2 (200 > 50), свой прогресс/лимит/союзник.
    const bGuild = mkGuildWithWar({
      damage: { g1: 400, g2: 200 },
      damageByUser: { a2: 300 },
      warProgress: { a2: { beatenIds: ['b2'], cycle: 1 } },
      battleLimits: { a2: { windowStart: 6000, count: 3 } },
      recentAttackers: { g1: { a2: 6000 }, g2: {} },
      allies: [{ userId: 'ally1', side: 'g1', at: 6000 }],
      battles: [{ userId: 'a2', side: 'g1', targetUserId: 'b2', damage: 300, won: false, at: 6000 }],
    });
    const r = await B.save({ g1: bGuild });
    assert.equal(r.ok, true, 'CAS после merge прошёл');

    const war = readBlob(redis).g1.activeWar;
    // 1.9.x: max → трёхсторонняя дельта (осознанное изменение поведения):
    // A добавил 100→1000 (+900), B добавил 100→400 (+300) — это ДВА РАЗНЫХ
    // боя, оба обязаны примениться: 100 + 900 + 300 = 1300. Прежний max (1000)
    // молча терял бой B (300 урона), хотя бой и слава были списаны.
    assert.equal(war.damage.g1, 1300, 'урон обоих инстансов СЛОЖЕН дельтой (бой B не потерян)');
    assert.equal(war.damage.g2, 200, 'по второй стороне — дельта урона B');
    assert.deepEqual(war.damageByUser, { a1: 900, a2: 300 }, 'damageByUser — union');
    assert.deepEqual(war.warProgress.a1.beatenIds, ['b1'], 'прогресс A сохранён');
    assert.deepEqual(war.warProgress.a2, { beatenIds: ['b2'], cycle: 1 }, 'прогресс B сохранён');
    assert.deepEqual(war.battleLimits.a2, { windowStart: 6000, count: 3 }, 'лимит боёв не обнулён');
    assert.deepEqual(war.recentAttackers.g1, { a1: 5000, a2: 6000 }, 'recentAttackers — union');
    assert.deepEqual(war.allies, [{ userId: 'ally1', side: 'g1', at: 6000 }], 'союзники — union');
    assert.equal(war.battles.length, 2, 'журнал боёв объединён');
    assert.equal(war.battles[0].userId, 'a1', 'журнал отсортирован по времени');
  });

  it('гильдия без войны на одной стороне — merge не ломает локальную версию', async () => {
    const redis = makeFakeRedis();
    const A = createGuildBlobStore(redis);
    const B = createGuildBlobStore(redis);

    await A.save({ g1: { id: 'g1', gloryXp: 0, activeWar: null } });
    await B.load();

    // A завершает войну (activeWar = null) и пишет; B (stale) донатит gloryXp.
    await A.save({ g1: { id: 'g1', gloryXp: 0, activeWar: null, warHistory: [{ id: 'w1' }] } });
    const r = await B.save({ g1: { id: 'g1', gloryXp: 500, activeWar: null } });
    assert.equal(r.ok, true);
    assert.equal(readBlob(redis).g1.gloryXp, 500, 'локальная мутация B применена');
  });
});

describe('war-merge — mergeWarState (юнит)', () => {
  it('timestamps — max; damage — max на сторону', () => {
    const a = { id: 'w1', declaredAt: 100, startedAt: 100, prepEndsAt: 200, endsAt: 900, damage: { g1: 10, g2: 500 } };
    const b = { id: 'w1', declaredAt: 100, startedAt: 150, prepEndsAt: 300, endsAt: 950, damage: { g1: 700, g2: 20 } };
    const out = mergeWarState(a, b);
    assert.equal(out.startedAt, 150);
    assert.equal(out.prepEndsAt, 300);
    assert.equal(out.endsAt, 950);
    assert.deepEqual(out.damage, { g1: 700, g2: 500 });
  });

  it('разные войны (id не совпал) — побеждает свежая', () => {
    const oldWar = { id: 'w_old', declaredAt: 100, damage: { g1: 99999 } };
    const newWar = { id: 'w_new', declaredAt: 200, damage: { g1: 5 } };
    assert.equal(mergeWarState(oldWar, newWar).id, 'w_new');
    assert.equal(mergeWarState(newWar, oldWar).id, 'w_new');
  });

  it('warProgress: union beatenIds, max cycle; battleLimits: max count', () => {
    const a = {
      id: 'w1',
      warProgress: { u1: { beatenIds: ['x'], cycle: 0 } },
      battleLimits: { u1: { windowStart: 100, count: 2 } },
    };
    const b = {
      id: 'w1',
      warProgress: { u1: { beatenIds: ['x', 'y'], cycle: 3 } },
      battleLimits: { u1: { windowStart: 100, count: 5 } },
    };
    const out = mergeWarState(a, b);
    assert.deepEqual(out.warProgress.u1.beatenIds.sort(), ['x', 'y']);
    assert.equal(out.warProgress.u1.cycle, 3);
    assert.equal(out.battleLimits.u1.count, 5, 'лимит не откатывается на меньший');
  });

  it('allies: union по userId, дубль — запись с max at; battles: дедуп + хронология + кап 50', () => {
    const a = {
      id: 'w1',
      allies: [{ userId: 'al1', side: 'g1', at: 100 }],
      battles: [{ userId: 'u1', targetUserId: 't1', damage: 10, at: 100 }],
    };
    const b = {
      id: 'w1',
      allies: [{ userId: 'al1', side: 'g2', at: 200 }, { userId: 'al2', side: 'g1', at: 150 }],
      battles: [
        { userId: 'u1', targetUserId: 't1', damage: 10, at: 100 }, // дубль
        { userId: 'u2', targetUserId: 't2', damage: 20, at: 50 },
      ],
    };
    const out = mergeWarState(a, b);
    assert.equal(out.allies.length, 2);
    assert.equal(out.allies.find((x) => x.userId === 'al1').at, 200);
    assert.equal(out.battles.length, 2, 'дубль боя слит');
    assert.equal(out.battles[0].at, 50, 'хронология');
  });

  it('null/undefined войны: возвращается живая сторона', () => {
    const war = { id: 'w1' };
    assert.equal(mergeWarState(null, war), war);
    assert.equal(mergeWarState(war, null), war);
    assert.equal(mergeWarState(null, null), null);
  });
});
