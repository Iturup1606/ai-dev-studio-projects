// Масштабирование payout мирового босса (аудит: N+1 — таймаут-бомба).
//
// Было: каждый участник рейтинга читался и сохранялся по одному — 300 мест =
// 600 последовательных round-trip'ов в KV, заход не влезал в таймаут лямбды
// и умирал посередине, а следующий начинал с нуля.
//
// Стало (KV-путь payoutClosedRankings):
//  • чтение — одним батчем (loadUsersBatch / mget), промахи батча добираются
//    одиночным loadUser, чтобы дыра чанка не записала живого в user_gone;
//  • запись — пачками по SAVE_CHUNK через CAS с идемпотентным reapply;
//  • чекпоинт прогресса — после каждой пачки, повторный запуск продолжает
//    с места обрыва, а не с нуля.
//
// Тесты гоняют KV-путь через инжектируемые deps (loadUsersBatch / saveUserCas
// / checkpoint) поверх фейкового KV с JSON-снимками — как настоящее
// хранилище, где каждая копия отделена от другой.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const wb = require('../world-boss');
const {
  payoutClosedRankings, alreadyPaid, markPaid, SAVE_CHUNK,
} = require('../world-boss-payout');
const { deliverRewardMail } = require('../mail-system');

const D = (iso) => Date.parse(iso);
const DAY = '2026-08-26';

function worldWithClosedDay(ids) {
  const world = {};
  wb.ensureWorldBossState(world, D(`${DAY}T10:00:00Z`));
  const damage = {};
  ids.forEach((id, i) => { damage[id] = (ids.length - i) * 1000; });
  world.current.damage = damage;
  wb.ensureWorldBossState(world, D('2026-08-27T00:00:01Z')); // сутки перевернулись
  return world;
}

const storedUser = (store, id) => (store.has(id) ? JSON.parse(store.get(id)) : null);

/**
 * Фейковое KV + deps батч-пути. store: id → JSON (копии отделены, как в Redis).
 * crashAfter: номер сохранения (1-based), начиная с которого saveUserCas
 * бросает — симуляция замёрзшей посреди захода лямбды.
 */
function makeKvDeps(ids, { crashAfter = Infinity, batchHoleFor = null, store = null, cpData = null } = {}) {
  // store/cpData можно разделить между двумя наборами deps — так два захода
  // выглядят как две лямбды над одним KV.
  if (!store) {
    store = new Map();
    for (const id of ids) store.set(id, JSON.stringify({ id }));
  }
  if (!cpData) cpData = new Map();
  const stats = { batchCalls: [], loadCalls: [], saves: [], cpSaves: [] };
  let saveCalls = 0;

  const casSave = async (id, user, reapply) => {
    saveCalls += 1;
    if (saveCalls >= crashAfter) throw new Error('LAMBDA_TIMEOUT');
    const cur = storedUser(store, id);
    const curVer = cur?._storageVersion ?? 0;
    const expVer = user._storageVersion ?? 0;
    if (curVer !== expVer) {
      // CAS-конфликт: перечитали свежее, накладываем reapply (§18).
      if (!reapply(cur)) return { ok: true, parallel: true };
      store.set(id, JSON.stringify({ ...cur, _storageVersion: curVer + 1 }));
      stats.saves.push(id);
      return { ok: true, retried: true };
    }
    store.set(id, JSON.stringify({ ...user, _storageVersion: expVer + 1 }));
    stats.saves.push(id);
    return { ok: true };
  };

  const deps = {
    store,
    cpData,
    stats,
    casSave,
    saveUserCas: casSave,
    loadUsersBatch: async (batchIds) => {
      stats.batchCalls.push([...batchIds]);
      const out = {};
      for (const id of batchIds) {
        if (id === batchHoleFor) continue; // дыра упавшего чанка mget
        const u = storedUser(store, id);
        if (u) out[id] = u;
      }
      return out;
    },
    loadUser: async (id) => {
      stats.loadCalls.push(id);
      return storedUser(store, id);
    },
    saveUser: async () => { throw new Error('KV-путь не должен звать построчный saveUser'); },
    deliverRewardMail,
    checkpoint: {
      load: async (date) => cpData.get(date) || null,
      save: async (date, cp) => { stats.cpSaves.push({ date, count: cp.processed.length }); cpData.set(date, cp); },
    },
    now: D('2026-08-27T00:00:02Z'),
  };
  return deps;
}

describe('батч-путь payout (KV)', () => {
  it('60 игроков: все выплаты ровно один раз, чтение одним батчем, чекпоинт по пачкам', async () => {
    const ids = Array.from({ length: 60 }, (_, i) => `p${i + 1}`);
    const world = worldWithClosedDay(ids);
    const deps = makeKvDeps(ids);

    const out = await payoutClosedRankings(world, deps);

    assert.equal(out.paid.length, 60, 'награды получили не все');
    assert.equal(out.failed.length, 0);
    assert.deepEqual(deps.stats.batchCalls, [ids], 'профили прочитаны не одним батчем');
    assert.equal(deps.stats.loadCalls.length, 0, 'батч-путь не должен дёргать одиночный loadUser');
    assert.equal(new Set(deps.stats.saves).size, 60, 'кому-то сохранили дважды');
    // Чекпоинт пишется после КАЖДОЙ пачки SAVE_CHUNK + финальный снимок.
    assert.deepEqual(
      deps.stats.cpSaves.map((s) => s.count),
      [SAVE_CHUNK, SAVE_CHUNK * 2, 60, 60],
      'чекпоинт не фиксирует прогресс по пачкам',
    );
    for (const id of ids) {
      const u = storedUser(deps.store, id);
      assert.equal((u.mailbox || []).length, 1, `${id}: письмо не одно`);
      assert.ok(alreadyPaid(u, DAY), `${id}: нет профильной отметки`);
    }

    // Повторный заход: чекпоинт отсекает всех ДО чтения профилей.
    const again = await payoutClosedRankings(world, deps);
    assert.equal(again.paid.length, 0, 'повторная выплата');
    assert.equal(deps.stats.batchCalls.length, 1, 'разобранных чекпоинтом перечитали');
    for (const id of ids) {
      assert.equal((storedUser(deps.store, id).mailbox || []).length, 1, `${id}: письмо-дубль`);
    }
  });

  it('обрыв посреди захода: повторный запуск доводит до конца без двойных выплат', async () => {
    const ids = Array.from({ length: 60 }, (_, i) => `p${i + 1}`);
    const crashAt = SAVE_CHUNK + 6; // лямбда замерзла на 31-м сохранении
    const deps = makeKvDeps(ids, { crashAfter: crashAt });

    const world = worldWithClosedDay(ids);
    const first = await payoutClosedRankings(world, deps);
    assert.equal(first.paid.length, crashAt - 1, 'оплачено ровно до обрыва');
    assert.equal(first.failed.length, ids.length - (crashAt - 1), 'хвост не отмечен сломанным');
    assert.equal(deps.stats.saves.length, crashAt - 1);

    // «Следующий заход» (другая лямбда над тем же KV и чекпоинтом): доводит
    // до конца. Батч читает ТОЛЬКО неразобранных — оплаченные сидят в чекпоинте.
    const healthy = makeKvDeps(ids, { store: deps.store, cpData: deps.cpData });
    const second = await payoutClosedRankings(world, healthy);

    assert.equal(second.paid.length, ids.length - (crashAt - 1), 'хвост не доплачен');
    assert.equal(second.failed.length, 0);
    assert.deepEqual(
      healthy.stats.batchCalls[0].sort(),
      ids.filter((id) => !first.paid.some((p) => p.userId === id)).sort(),
      'повторный заход перечитывал оплаченных до обрыва',
    );
    // Каждый профиль сохранён РОВНО один раз и в каждом РОВНО одно письмо.
    const allSaves = [...deps.stats.saves, ...healthy.stats.saves];
    assert.equal(allSaves.length, ids.length, 'есть двойные сохранения');
    assert.equal(new Set(allSaves).size, ids.length, 'кого-то сохранили дважды');
    for (const id of ids) {
      const u = storedUser(deps.store, id);
      assert.equal(u._storageVersion, 1, `${id}: профиль записан не один раз`);
      assert.equal((u.mailbox || []).length, 1, `${id}: письмо-дубль после обрыва`);
      assert.ok(alreadyPaid(u, DAY));
    }
  });

  it('CAS-конфликт: параллельный инстанс уже выдал — reapply не дублирует письмо', async () => {
    const ids = ['u1', 'u2'];
    const world = worldWithClosedDay(ids);
    const deps = makeKvDeps(ids);
    let parallelPaid = false;
    deps.saveUserCas = async (id, user, reapply) => {
      if (id === 'u1' && !parallelPaid) {
        // Параллельный инстанс опередил: выдал награду и сохранил профиль.
        parallelPaid = true;
        const cur = storedUser(deps.store, id);
        deliverRewardMail(cur, {
          title: 'Мировой босс · 1 место', rewards: { crystals: 300 },
          source: 'world_boss_rank', now: deps.now,
        });
        markPaid(cur, DAY);
        cur._storageVersion = (cur._storageVersion ?? 0) + 1;
        deps.store.set(id, JSON.stringify(cur));
      }
      return deps.casSave(id, user, reapply);
    };

    const out = await payoutClosedRankings(world, deps);

    assert.deepEqual(out.paid.map((p) => p.userId), ['u2'], 'u1 выдан поверх параллельной выдачи');
    assert.ok(out.skipped.some((s) => s.userId === 'u1' && s.reason === 'already_paid'));
    const u1 = storedUser(deps.store, 'u1');
    assert.equal((u1.mailbox || []).length, 1, 'reapply продублировал письмо');
    assert.equal(world.previous.rankClaimed.u1, true, 'state-флаг не проставлен');
  });

  it('дыра батча (упавший чанк mget) добирается loadUser и не становится user_gone', async () => {
    const ids = ['u1', 'u2'];
    const world = worldWithClosedDay(ids);
    const deps = makeKvDeps(ids, { batchHoleFor: 'u2' });

    const out = await payoutClosedRankings(world, deps);

    assert.equal(out.paid.length, 2, 'игрок из дыры чанка потерян');
    assert.deepEqual(deps.stats.loadCalls, ['u2'], 'дыра батча не добрана одиночным чтением');
    assert.ok(!out.skipped.some((s) => s.reason === 'user_gone'), 'живой игрок записан в user_gone');
    assert.equal((storedUser(deps.store, 'u2').mailbox || []).length, 1);
  });
});
