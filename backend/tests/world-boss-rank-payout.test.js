// Награды суточного рейтинга мирового босса выдаются САМИ (2.0.22).
//
// Жалоба владельца: «награды за рейтинг мирового боса не выдаются».
//
// Причина: выдача висела на ручной кнопке, а кнопка была заперта навсегда.
// Клиент включал её по ranking.closed, но publicWorldBoss отдаёт этот флаг из
// world.current, а current.closed не бывает истиной НИ В ОДНУ секунду суток:
// закрытие наступает ровно тогда, когда календарная дата уже сменилась, и тот
// же вызов ensureWorldBossState уводит закрытое состояние в previous, положив
// на его место новое с closed:false.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const wb = require('../world-boss');
const { payoutClosedRankings, payoutPending, alreadyPaid } = require('../world-boss-payout');
const { deliverRewardMail } = require('../mail-system');

const D = (iso) => Date.parse(iso);

function worldWithClosedDay() {
  const world = {};
  wb.ensureWorldBossState(world, D('2026-08-26T10:00:00Z'));
  world.current.damage = { u1: 9000, u2: 5000, u3: 100 };
  wb.ensureWorldBossState(world, D('2026-08-27T00:00:01Z')); // сутки перевернулись
  return world;
}

function makeDeps(profiles) {
  const saved = [];
  return {
    saved,
    loadUser: async (id) => profiles[id] || null,
    saveUser: async (id) => { saved.push(id); },
    deliverRewardMail,
    now: D('2026-08-27T00:00:02Z'),
  };
}

describe('окно ручной выдачи', () => {
  it('current.closed не истинен ни в одну секунду суток', () => {
    const world = {};
    wb.ensureWorldBossState(world, D('2026-08-26T10:00:00Z'));
    world.current.damage = { u1: 100 };
    const probes = [
      '2026-08-26T12:00:00Z', '2026-08-26T23:00:00Z', '2026-08-26T23:59:59Z',
      '2026-08-27T00:00:00Z', '2026-08-27T00:00:01Z', '2026-08-27T06:00:00Z',
    ];
    for (const t of probes) {
      wb.ensureWorldBossState(world, D(t));
      assert.equal(world.current.closed, false, `в ${t} появилось окно для ручной кнопки`);
    }
    // ...при том что рейтинг посчитан и лежит готовым.
    assert.equal(wb.rankOf(world.previous, 'u1'), 1, 'вчерашний рейтинг потерян');
  });
});

describe('автоматическая выдача', () => {
  it('награды уходят почтой всем, кто попал в рейтинг', async () => {
    const world = worldWithClosedDay();
    const profiles = { u1: { id: 'u1' }, u2: { id: 'u2' }, u3: { id: 'u3' } };
    const deps = makeDeps(profiles);

    assert.equal(payoutPending(world), true, 'разбор не увидел невыданные награды');
    const out = await payoutClosedRankings(world, deps);

    assert.equal(out.paid.length, 3, 'награды получили не все');
    assert.deepEqual(out.paid.map((p) => p.rank), [1, 2, 3], 'места перепутаны');
    for (const id of ['u1', 'u2', 'u3']) {
      assert.equal((profiles[id].mailbox || []).length, 1, `${id} остался без письма`);
    }
    assert.deepEqual(deps.saved.sort(), ['u1', 'u2', 'u3'], 'профили не сохранены');
  });

  it('в письме первого места — алмазы, осколки и все четыре ресурса', async () => {
    const world = worldWithClosedDay();
    const profiles = { u1: { id: 'u1' } };
    await payoutClosedRankings(world, makeDeps(profiles));

    const mail = profiles.u1.mailbox[0];
    const top = wb.rankRewardFor(1);
    assert.equal(mail.rewards.crystals, top.crystals, 'алмазы не те, что в таблице наград');
    assert.equal(mail.materials.world_boss_shard, top.shards, 'осколки не доехали');
    for (const res of ['gold', 'wood', 'stone', 'iron']) {
      assert.equal(mail.rewards[res], top.res, `ресурс ${res} не выдан`);
    }
  });

  it('повторный разбор не выдаёт награду дважды', async () => {
    const world = worldWithClosedDay();
    const profiles = { u1: { id: 'u1' }, u2: { id: 'u2' }, u3: { id: 'u3' } };
    await payoutClosedRankings(world, makeDeps(profiles));
    const second = await payoutClosedRankings(world, makeDeps(profiles));

    assert.equal(second.paid.length, 0, 'награда выдана повторно');
    assert.equal(profiles.u1.mailbox.length, 1, 'у игрока два письма за одни сутки');
    assert.equal(payoutPending(world), false, 'разбор считает, что выдавать ещё есть что');
  });

  it('отметка живёт в профиле — потерянное состояние события не удваивает выдачу', async () => {
    const world = worldWithClosedDay();
    const profiles = { u1: { id: 'u1' } };
    await payoutClosedRankings(world, makeDeps(profiles));
    assert.equal(alreadyPaid(profiles.u1, world.previous.date), true, 'в профиле нет отметки о выдаче');

    // Состояние события «откатилось» — журнал внутри него пуст.
    world.previous.rankClaimed = {};
    const again = await payoutClosedRankings(world, makeDeps(profiles));
    assert.equal(again.paid.length, 0, 'выдача повторилась после отката состояния');
    assert.equal(profiles.u1.mailbox.length, 1, 'у игрока два письма за одни сутки');
  });

  it('упавшее сохранение НЕ помечает награду выданной', async () => {
    const world = worldWithClosedDay();
    const profiles = { u1: { id: 'u1' }, u2: { id: 'u2' }, u3: { id: 'u3' } };
    const failing = {
      ...makeDeps(profiles),
      saveUser: async (id) => { if (id === 'u2') throw new Error('STORAGE_CONFLICT'); },
    };
    const out = await payoutClosedRankings(world, failing);

    assert.equal(out.failed.length, 1, 'сбой сохранения не отмечен');
    assert.equal(out.failed[0].userId, 'u2');
    assert.equal(world.previous.rankClaimed.u2, undefined, 'потерянная награда помечена выданной');
    assert.equal(payoutPending(world), true, 'следующий заход не станет повторять выдачу');

    // Соседей сбой не задел.
    assert.equal(out.paid.length, 2, 'один сбой унёс за собой чужие награды');
  });

  it('исчезнувший профиль не запирает очередь', async () => {
    const world = worldWithClosedDay();
    const profiles = { u1: { id: 'u1' }, u3: { id: 'u3' } }; // u2 удалён
    const out = await payoutClosedRankings(world, makeDeps(profiles));

    assert.equal(out.paid.length, 2);
    assert.ok(out.skipped.some((s) => s.userId === 'u2' && s.reason === 'user_gone'));
    assert.equal(payoutPending(world), false, 'удалённый профиль оставил очередь незакрытой');
  });

  it('пока рейтинг не закрыт, никто ничего не получает', async () => {
    const world = {};
    wb.ensureWorldBossState(world, D('2026-08-26T10:00:00Z'));
    world.current.damage = { u1: 9000 };
    const profiles = { u1: { id: 'u1' } };

    assert.equal(payoutPending(world), false, 'разбор сработал по идущим суткам');
    const out = await payoutClosedRankings(world, makeDeps(profiles));
    assert.equal(out.paid.length, 0, 'награда выдана до закрытия рейтинга');
    assert.equal(profiles.u1.mailbox, undefined);
  });

  it('игроки с нулевым уроном в рейтинг не попадают и наград не получают', async () => {
    const world = {};
    wb.ensureWorldBossState(world, D('2026-08-26T10:00:00Z'));
    world.current.damage = { u1: 500, u2: 0 };
    wb.ensureWorldBossState(world, D('2026-08-27T00:00:01Z'));
    const profiles = { u1: { id: 'u1' }, u2: { id: 'u2' } };
    const out = await payoutClosedRankings(world, makeDeps(profiles));

    assert.equal(out.paid.length, 1);
    assert.equal(out.paid[0].userId, 'u1');
    assert.equal(profiles.u2.mailbox, undefined, 'нулевой урон получил награду');
  });
});
