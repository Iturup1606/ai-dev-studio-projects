// Потеря очков войны альянсов при параллельных атаках (гонка инстансов).
// mergeWarState мержил damage/damageByUser через max: база 10000, инстанс A
// записал 15000, инстанс B (stale) — 13000, merge → max = 15000, и урон B
// (3000) исчезал — хотя бой состоялся и слава была списана.
// Фикс: трёхсторонняя дельта через synced-снапшот blob (как deltaCounter для
// boss.hp в storage.js): merge = base + ΔA + ΔB. storage.js передаёт снапшот
// третьим аргументом; без него (syncWarCopies) — прежний консервативный max.
// Run: node --test tests/alliance-war-damage-delta.test.js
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

function mkWar(damage, damageByUser = {}) {
  return {
    id: 'w1',
    attackerId: 'g1',
    defenderId: 'g2',
    declaredAt: 1000,
    startedAt: 1000,
    prepEndsAt: 2000,
    endsAt: 9000,
    damage,
    damageByUser,
    warProgress: {},
    battleLimits: {},
    recentAttackers: {},
    allies: [],
    battles: [],
  };
}

function mkGuildWithWar(war) {
  return { id: 'g1', name: 'Clan', members: ['a1', 'a2'], activeWar: war };
}

describe('war damage — трёхсторонняя дельта (юнит mergeWarState)', () => {
  it('база 10000, A→15000, B→13000 → 18000 (оба боя применены)', () => {
    const synced = mkWar({ g1: 10000, g2: 500 }, { a1: 7000 });
    const a = mkWar({ g1: 15000, g2: 500 }, { a1: 12000 }); // бой A: +5000
    const b = mkWar({ g1: 13000, g2: 900 }, { a1: 7000, a2: 3000 }); // бой B: +3000 по g1, +400 по g2
    const out = mergeWarState(a, b, synced);
    assert.equal(out.damage.g1, 18000, '10000 + 5000 + 3000 — урон B не потерян');
    assert.equal(out.damage.g2, 900, 'g2: 500 + 0 + 400');
    assert.equal(out.damageByUser.a1, 12000, 'a1 менял только A — его значение');
    assert.equal(out.damageByUser.a2, 3000, 'a2 добавлен только B — сохранён');
  });

  it('damageByUser одного игрока с двух инстансов — дельта складывается', () => {
    const synced = mkWar({}, { a1: 100 });
    const a = mkWar({}, { a1: 150 }); // +50
    const b = mkWar({}, { a1: 130 }); // +30
    const out = mergeWarState(a, b, synced);
    assert.equal(out.damageByUser.a1, 180, '100 + 50 + 30');
  });

  it('«отсутствие ключа ≠ 0»: ключ, удалённый одной стороной, выпадает; добавленный — живёт', () => {
    const synced = mkWar({ g1: 100, g2: 50 });
    const a = mkWar({ g1: 100 }); // g2 удалён локально
    const b = mkWar({ g1: 100, g2: 70, g3: 5 }); // g2 вырос на remote, g3 новый
    const out = mergeWarState(a, b, synced);
    assert.equal(out.damage.g1, 100);
    assert.equal(out.damage.g2, undefined, 'удаление одной стороной уважается');
    assert.equal(out.damage.g3, 5, 'ключ, добавленный remote, сохранён');
  });

  it('без synced-снапшота (syncWarCopies) — прежний консервативный max', () => {
    const a = mkWar({ g1: 15000 }, { a1: 150 });
    const b = mkWar({ g1: 13000 }, { a1: 130 });
    const out = mergeWarState(a, b);
    assert.equal(out.damage.g1, 15000);
    assert.equal(out.damageByUser.a1, 150);
  });

  it('synced с ДРУГОЙ войной — база пустая, счётчики новой войны суммируются', () => {
    const synced = mkWar({ g1: 99999 }); synced.id = 'w_old';
    const a = mkWar({ g1: 5000 });
    const b = mkWar({ g1: 3000 });
    const out = mergeWarState(a, b, synced);
    assert.equal(out.damage.g1, 8000, 'обе копии выросли из нуля новой войны: 0 + 5000 + 3000');
  });
});

describe('war damage — два параллельных боя через CAS-merge blob', () => {
  it('damage и damageByUser сохраняют СУММУ обоих боёв', async () => {
    const redis = makeFakeRedis();
    const A = createGuildBlobStore(redis); // «инстанс A»
    const B = createGuildBlobStore(redis); // «инстанс B»

    // Общая база v1: война w1, урон 10000, из них 7000 — от a1.
    await A.save({ g1: mkGuildWithWar(mkWar({ g1: 10000 }, { a1: 7000 })) });
    await B.load(); // B синхронизирован на v1

    // Инстанс A проводит бой: +5000 (a1 добил до 12000).
    await A.save({ g1: mkGuildWithWar(mkWar({ g1: 15000 }, { a1: 12000 })) });

    // Инстанс B (stale v1) проводит СВОЙ бой параллельно: +3000 (a2).
    const r = await B.save({ g1: mkGuildWithWar(mkWar({ g1: 13000 }, { a1: 7000, a2: 3000 })) });
    assert.equal(r.ok, true, 'CAS после merge прошёл');

    const war = readBlob(redis).g1.activeWar;
    assert.equal(war.damage.g1, 18000, 'сумма обоих боёв: 10000 + 5000 + 3000 (было бы 15000 при max)');
    assert.deepEqual(war.damageByUser, { a1: 12000, a2: 3000 }, 'вклад обоих игроков сохранён');
  });
});
