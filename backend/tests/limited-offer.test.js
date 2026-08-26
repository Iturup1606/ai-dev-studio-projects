// Лимит-оффер + конкурс «Кровавый Призыв»: детерминированная ротация, месячный
// счётчик рефералов, лидерборд, призы топ-30, комиссия 5%, автораздача.
const test = require('node:test');
const assert = require('node:assert/strict');
const lo = require('../limited-offer');

test('недельный оффер: 3 легендарки, детерминированно, цена 30/якорь 60/−50%', () => {
  const now = lo.OFFER_EPOCH + 3 * 7 * 86400000 + 1000; // 4-я неделя
  const a = lo.currentWeeklyOffer(now);
  const b = lo.currentWeeklyOffer(now + 1000); // та же неделя → тот же набор
  assert.equal(a.heroes.length, 3);
  assert.deepEqual(a.heroes, b.heroes, 'внутри недели набор стабилен');
  assert.ok(a.heroes.every((id) => lo.LEGENDARY_IDS.includes(id)), 'только легендарки');
  assert.equal(new Set(a.heroes).size, 3, 'без дублей');
  assert.equal(a.priceUsd, 30);
  assert.equal(a.anchorUsd, 60);
  assert.equal(a.discountPercent, 50);
  // Следующая неделя — как правило другой набор.
  const next = lo.currentWeeklyOffer(now + 7 * 86400000);
  assert.notDeepEqual(next.heroes, a.heroes);
});

test('призы топ-30 по рангам', () => {
  // 2.0.28 (постановка владельца): «15к за первое место, второе 10к и так
  // вниз». Первые два числа заданы им, остальные пересчитаны от прежней формы
  // лестницы — соотношения между местами сохранены, выросла вся шкала.
  assert.deepEqual(lo.prizeForRank(1), { crystals: 15000, card: 'mythic' });
  assert.deepEqual(lo.prizeForRank(2), { crystals: 10000, card: 'legendary' });
  assert.deepEqual(lo.prizeForRank(3), { crystals: 7000, card: 'legendary' });
  assert.deepEqual(lo.prizeForRank(4), { crystals: 4000, card: null });
  assert.deepEqual(lo.prizeForRank(10), { crystals: 4000, card: null });
  assert.deepEqual(lo.prizeForRank(11), { crystals: 2500, card: null });
  assert.deepEqual(lo.prizeForRank(20), { crystals: 2500, card: null });
  assert.deepEqual(lo.prizeForRank(21), { crystals: 1500, card: null });
  assert.deepEqual(lo.prizeForRank(30), { crystals: 1500, card: null });
  assert.equal(lo.prizeForRank(31), null);
});

test('лестница идёт только вниз — место ниже не платит больше', () => {
  let prev = Infinity;
  for (let rank = 1; rank <= 30; rank += 1) {
    const p = lo.prizeForRank(rank);
    assert.ok(p, `место ${rank} обязано быть призовым`);
    assert.ok(p.crystals <= prev, `место ${rank}: ${p.crystals} больше, чем у ${rank - 1} (${prev})`);
    prev = p.crystals;
  }
});

test('верхний приз пролезает в письмо', () => {
  /**
   * Призы уезжают победителям через deliverRewardMail, а тот режет всё по
   * REWARD_LIMITS. На призах рейтингов эта связка уже чуть не сорвала выдачу:
   * первое место не пролезало в потолок, и раздача упала бы на ПЕРВОМ же
   * победителе. Две таблицы живут в разных файлах и меняются в разное время —
   * держим их связанными тестом.
   */
  const { REWARD_LIMITS } = require('../mail-system');
  for (let rank = 1; rank <= 30; rank += 1) {
    const p = lo.prizeForRank(rank);
    assert.ok(
      p.crystals <= REWARD_LIMITS.crystals,
      `место ${rank}: ${p.crystals}💎 выше лимита письма ${REWARD_LIMITS.crystals}`,
    );
  }
});

test('счётчик цикла: сброс при смене 30-дневного цикла', () => {
  // Эпоха конкурса — 20 июля 2026; берём даты в разных 30-дневных циклах.
  const p1 = Date.UTC(2026, 6, 25); // цикл 0 (Jul 20 – Aug 19)
  const p2 = Date.UTC(2026, 8, 1);  // цикл 1 (Aug 19 – Sep 18)
  assert.notEqual(lo.monthIndex(p1), lo.monthIndex(p2));
  const u = {};
  lo.bumpContestReferral(u, p1);
  lo.bumpContestReferral(u, p1);
  assert.equal(u.contestRefs, 2);
  assert.equal(lo.contestRefsFor(u, lo.monthIndex(p1)), 2);
  lo.bumpContestReferral(u, p2); // новый цикл → сброс на 0, затем +1
  assert.equal(u.contestRefs, 1);
  assert.equal(lo.contestRefsFor(u, lo.monthIndex(p1)), 0, 'прошлый цикл уже не учитывается');
});

test('лидерборд: сортировка по рефералам за текущий месяц + призы', () => {
  const now = Date.UTC(2026, 2, 10);
  const mid = lo.monthIndex(now);
  const users = {
    a: { id: 'a', lordNick: 'A', contestMonth: mid, contestRefs: 12 },
    b: { id: 'b', lordNick: 'B', contestMonth: mid, contestRefs: 30 },
    c: { id: 'c', lordNick: 'C', contestMonth: mid - 1, contestRefs: 99 }, // прошлый месяц — не в счёт
    d: { id: 'd', lordNick: 'D', contestMonth: mid, contestRefs: 0 },
  };
  const lb = lo.contestLeaderboard(users, now);
  assert.equal(lb.rows[0].userId, 'b');
  assert.equal(lb.rows[0].rank, 1);
  assert.equal(lb.rows[0].prize.card, 'mythic');
  assert.equal(lb.rows[1].userId, 'a');
  assert.ok(!lb.rows.find((r) => r.userId === 'c'), 'прошлый месяц не попадает');
  assert.ok(!lb.rows.find((r) => r.userId === 'd'), 'нулевые не попадают');
});

test('комиссия 5% алмазами', () => {
  assert.equal(lo.referralCommissionCrystals(30), 150); // 5% от $30 = $1.5 × 100💎
  assert.equal(lo.referralCommissionCrystals(10), 50);
  assert.equal(lo.referralCommissionCrystals(0), 0);
});

test('автораздача: идемпотентна, ранжирует завершённый цикл', () => {
  const now = Date.UTC(2026, 9, 1); // октябрь → цикл ≥2, раздаём за прошлый цикл
  const prevMid = lo.monthIndex(now) - 1;
  assert.ok(prevMid >= 1, 'прошлый цикл — положительный индекс');
  const users = {
    a: { id: 'a', contestMonth: prevMid, contestRefs: 40 },
    b: { id: 'b', contestMonth: prevMid, contestRefs: 20 },
  };
  const state = {};
  const awarded = [];
  const res = lo.distributeContestPrizes(users, (pool) => pool[0], (u, p) => awarded.push({ id: u.id, ...p }), state, now);
  assert.equal(res.distributed, true);
  assert.equal(res.month, prevMid);
  assert.equal(awarded.length, 2);
  // Число берём из САМОЙ таблицы: она меняется по решению владельца, и
  // дублировать литерал здесь значит ловить чужую правку как «поломку».
  assert.equal(awarded[0].crystals, lo.prizeForRank(1).crystals);
  assert.ok(awarded[0].heroId, 'первому — миф-карта');
  // Повторный вызов — ничего (идемпотентно).
  const res2 = lo.distributeContestPrizes(users, (pool) => pool[0], (u, p) => awarded.push({ id: u.id, ...p }), state, now);
  assert.equal(res2.distributed, false);
});
