// Слава — рейтинг игрока и альянса (1.9.32).
//
// Правила задал владелец: слава капает за победу в PvP, рейтинг альянса — сумма
// славы участников, а победитель войны забирает 10% славы проигравшей стороны и
// делит её по урону (первая тройка больше, последняя меньше).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const glory = require('../glory');

describe('слава за победу в PvP', () => {
  // 1.9.37 (решение владельца): сильнее — 3, ровня — 2, слабее — 1.
  it('победа над более сильным даёт 3 славы', () => {
    assert.equal(glory.gloryForPvpWin(1000, 1200), glory.GLORY_PVP_WIN_STRONGER);
    assert.equal(glory.gloryForPvpWin(1000, 100000), glory.GLORY_PVP_WIN_STRONGER, 'надбавки за «супер-апсет» нет');
  });

  it('ровня даёт 2 славы — мелкая разница рейтинга не считается перевесом', () => {
    assert.equal(glory.gloryForPvpWin(1000, 1000), glory.GLORY_PVP_WIN_EVEN);
    assert.equal(glory.gloryForPvpWin(1000, 1000 + glory.GLORY_EVEN_BAND), glory.GLORY_PVP_WIN_EVEN);
    assert.equal(glory.gloryForPvpWin(1000, 1000 - glory.GLORY_EVEN_BAND), glory.GLORY_PVP_WIN_EVEN);
  });

  it('победа над слабым даёт 1 славу, но не отнимает', () => {
    assert.equal(glory.gloryForPvpWin(2000, 800), glory.GLORY_PVP_WIN_WEAKER);
    assert.ok(glory.gloryForPvpWin(2000, 800) > 0);
  });

  it('начисление не принимает мусор', () => {
    const u = {};
    assert.equal(glory.addPlayerGlory(u, 0), 0);
    assert.equal(glory.addPlayerGlory(u, -5), 0);
    assert.equal(glory.addPlayerGlory(u, 'много'), 0);
    assert.equal(glory.playerGlory(u), 0);
    glory.addPlayerGlory(u, 20);
    assert.equal(glory.playerGlory(u), 20);
  });
});

describe('рейтинг альянса — сумма славы участников', () => {
  it('складывает всех, включая тех, у кого славы нет', () => {
    const members = [{ glory: 500 }, { glory: 250 }, {}, { glory: 0 }];
    assert.equal(glory.allianceGlory(members), 750);
  });
});

describe('передача славы по итогам войны', () => {
  const losers = [
    { userId: 'l1', glory: 1000 },
    { userId: 'l2', glory: 500 },
    { userId: 'l3', glory: 300 },
    { userId: 'l4', glory: 200 },
    { userId: 'l5', glory: 0 },
  ];
  const winners = [
    { userId: 'w1', damage: 1000 },
    { userId: 'w2', damage: 800 },
    { userId: 'w3', damage: 600 },
    { userId: 'w4', damage: 400 },
    { userId: 'w5', damage: 200 },
    { userId: 'w6', damage: 100 },
  ];

  it('пул — 10% славы проигравшей стороны', () => {
    const plan = glory.planWarGloryTransfer({ losers, winners });
    const total = losers.reduce((s, r) => s + r.glory, 0);
    assert.equal(plan.pool, Math.floor(total * glory.WAR_GLORY_TRANSFER_PCT));
  });

  it('сколько сняли — столько и раздали, без потерь и без печати славы', () => {
    const plan = glory.planWarGloryTransfer({ losers, winners });
    const taken = Object.values(plan.from).reduce((a, b) => a + b, 0);
    const paid = Object.values(plan.to).reduce((a, b) => a + b, 0);
    assert.equal(taken, plan.pool);
    assert.equal(paid, plan.pool);
  });

  it('никто не уходит в минус, у кого славы нет — не платит', () => {
    const plan = glory.planWarGloryTransfer({ losers, winners });
    for (const row of losers) {
      assert.ok((plan.from[row.userId] || 0) <= row.glory, `${row.userId} ушёл в минус`);
    }
    assert.equal(plan.from.l5, undefined);
  });

  it('первая тройка получает больше, последняя — меньше', () => {
    const plan = glory.planWarGloryTransfer({ losers, winners });
    // Сравниваем при РАВНОМ уроне, иначе сравнение мест бессмысленно.
    const even = glory.planWarGloryTransfer({
      losers,
      winners: Array.from({ length: 7 }, (_, i) => ({ userId: `e${i}`, damage: 100 })),
    });
    const vals = Object.values(even.to);
    const top = vals.slice(0, glory.TOP_COUNT);
    const middle = vals.slice(glory.TOP_COUNT, vals.length - glory.BOTTOM_COUNT);
    const bottom = vals.slice(-glory.BOTTOM_COUNT);
    assert.ok(Math.min(...top) > Math.max(...middle), 'топ-3 должен получать больше середины');
    assert.ok(Math.max(...bottom) < Math.min(...middle), 'последние 3 — меньше середины');
    // И при этом сумма по-прежнему равна пулу.
    assert.equal(vals.reduce((a, b) => a + b, 0), even.pool);
    assert.ok(plan.to.w1 > plan.to.w6, 'больше урона — больше славы');
  });

  it('кто не бил — не получает', () => {
    const plan = glory.planWarGloryTransfer({
      losers,
      winners: [{ userId: 'w1', damage: 500 }, { userId: 'w2', damage: 0 }],
    });
    assert.ok(plan.to.w1 > 0);
    assert.equal(plan.to.w2, undefined);
  });

  it('нечего забирать — плана нет', () => {
    assert.equal(glory.planWarGloryTransfer({ losers: [], winners }).pool, 0);
    assert.equal(glory.planWarGloryTransfer({ losers, winners: [] }).pool, 0);
  });

  it('в маленькой войне топ-3 и низ-3 не накладываются друг на друга', () => {
    // Четыре участника: первые три — «топ», четвёртый — «низ». Проверяем, что
    // выплаты не ушли в отрицательные веса и сумма сошлась.
    const plan = glory.planWarGloryTransfer({
      losers,
      winners: [
        { userId: 'a', damage: 100 },
        { userId: 'b', damage: 100 },
        { userId: 'c', damage: 100 },
        { userId: 'd', damage: 100 },
      ],
    });
    const paid = Object.values(plan.to).reduce((a, b) => a + b, 0);
    assert.equal(paid, plan.pool);
    assert.ok(plan.to.d < plan.to.a);
  });
});

describe('журнал славы применяется игроком самостоятельно', () => {
  const entry = () => ({ warId: 'w_1', at: Date.now(), pool: 100, from: { u2: 40 }, to: { u1: 100 } });

  it('победитель получает свою долю ровно один раз', () => {
    const guild = {};
    glory.pushGloryLedger(guild, entry());
    const user = { id: 'u1', glory: 10 };
    assert.equal(glory.applyPendingGlory(user, guild), 100);
    assert.equal(user.glory, 110);
    // Повторный заход ничего не добавляет.
    assert.equal(glory.applyPendingGlory(user, guild), 0);
    assert.equal(user.glory, 110);
  });

  it('проигравший теряет свою долю и не уходит в минус', () => {
    const guild = {};
    glory.pushGloryLedger(guild, entry());
    const user = { id: 'u2', glory: 10 };
    glory.applyPendingGlory(user, guild);
    assert.equal(user.glory, 0, 'списание больше имеющегося обнуляет, а не уводит в минус');
  });

  it('одна и та же война не попадает в журнал дважды', () => {
    const guild = {};
    glory.pushGloryLedger(guild, entry());
    glory.pushGloryLedger(guild, entry());
    assert.equal(guild.gloryLedger.length, 1);
  });

  it('журнал не растёт бесконечно', () => {
    const guild = {};
    for (let i = 0; i < 12; i += 1) {
      glory.pushGloryLedger(guild, { warId: `w_${i}`, from: {}, to: {} });
    }
    assert.equal(guild.gloryLedger.length, 5);
  });
});

describe('война начисляет славу через резолв', () => {
  const war2 = require('../alliance-war');

  function setup() {
    const now = Date.now();
    const users = {
      a1: { id: 'a1', guildId: 'gA', glory: 0 },
      a2: { id: 'a2', guildId: 'gA', glory: 0 },
      d1: { id: 'd1', guildId: 'gD', glory: 600 },
      d2: { id: 'd2', guildId: 'gD', glory: 400 },
    };
    const gA = { id: 'gA', name: 'A', members: ['a1', 'a2'], memberRoles: {}, memberStats: {} };
    const gD = { id: 'gD', name: 'D', members: ['d1', 'd2'], memberRoles: {}, memberStats: {} };
    const war = {
      id: 'war_test_1',
      attackerId: 'gA',
      defenderId: 'gD',
      endsAt: now - 1000,
      damage: { gA: 500, gD: 100 },
      damageByUser: { a1: 400, a2: 100, d1: 100 },
      allies: [],
      battles: [],
    };
    gA.activeWar = war;
    gD.activeWar = war;
    return { users, guilds: { gA, gD }, now };
  }

  it('победитель забирает 10% славы проигравшего, побеждённые её теряют', () => {
    const { users, guilds, now } = setup();
    const result = war2.resolveWarIfEnded(guilds.gA, guilds, now, users);
    assert.equal(result.winnerId, 'gA');
    assert.equal(result.gloryPool, 100, '10% от 1000 славы защитников');

    // Каждый применяет своё сам — как это делает /api/guild/mine.
    for (const id of ['a1', 'a2']) glory.applyPendingGlory(users[id], guilds.gA);
    for (const id of ['d1', 'd2']) glory.applyPendingGlory(users[id], guilds.gD);

    const gained = users.a1.glory + users.a2.glory;
    const lost = 1000 - (users.d1.glory + users.d2.glory);
    assert.equal(gained, 100, 'победителям пришло ровно столько, сколько снято');
    assert.equal(lost, 100, 'у проигравших списано ровно столько же');
    assert.ok(users.a1.glory > users.a2.glory, 'кто нанёс больше урона — получил больше');
  });

  it('повторный резолв не начисляет славу второй раз', () => {
    const { users, guilds, now } = setup();
    war2.resolveWarIfEnded(guilds.gA, guilds, now, users);
    // Вторая сторона резолвится своим запросом — журнал уже есть, дубля нет.
    guilds.gA.activeWar = null;
    assert.equal((guilds.gA.gloryLedger || []).length, 1);
    for (const id of ['a1', 'a2']) glory.applyPendingGlory(users[id], guilds.gA);
    const first = users.a1.glory;
    for (const id of ['a1', 'a2']) glory.applyPendingGlory(users[id], guilds.gA);
    assert.equal(users.a1.glory, first);
  });

  it('ничья славу не двигает', () => {
    const { users, guilds, now } = setup();
    guilds.gA.activeWar.damage = { gA: 100, gD: 100 };
    guilds.gD.activeWar.damage = { gA: 100, gD: 100 };
    const result = war2.resolveWarIfEnded(guilds.gA, guilds, now, users);
    assert.equal(result.winnerId, null);
    assert.equal(result.gloryPool, 0);
    assert.equal(guilds.gA.gloryLedger, undefined);
  });
});
