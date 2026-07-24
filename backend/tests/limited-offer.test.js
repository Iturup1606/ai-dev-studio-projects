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
  assert.deepEqual(lo.prizeForRank(1), { crystals: 5000, card: 'mythic' });
  assert.deepEqual(lo.prizeForRank(2), { crystals: 3000, card: 'legendary' });
  assert.deepEqual(lo.prizeForRank(3), { crystals: 2000, card: 'legendary' });
  assert.deepEqual(lo.prizeForRank(4), { crystals: 1500, card: null });
  assert.deepEqual(lo.prizeForRank(10), { crystals: 1500, card: null });
  assert.deepEqual(lo.prizeForRank(11), { crystals: 1000, card: null });
  assert.deepEqual(lo.prizeForRank(20), { crystals: 1000, card: null });
  assert.deepEqual(lo.prizeForRank(21), { crystals: 500, card: null });
  assert.deepEqual(lo.prizeForRank(30), { crystals: 500, card: null });
  assert.equal(lo.prizeForRank(31), null);
});

test('месячный счётчик: сброс при смене месяца', () => {
  const jan = Date.UTC(2026, 0, 15);
  const feb = Date.UTC(2026, 1, 15);
  const u = {};
  lo.bumpContestReferral(u, jan);
  lo.bumpContestReferral(u, jan);
  assert.equal(u.contestRefs, 2);
  assert.equal(lo.contestRefsFor(u, lo.monthIndex(jan)), 2);
  lo.bumpContestReferral(u, feb); // новый месяц → сброс на 0, затем +1
  assert.equal(u.contestRefs, 1);
  assert.equal(lo.contestRefsFor(u, lo.monthIndex(jan)), 0, 'прошлый месяц уже не учитывается');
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

test('автораздача: идемпотентна, ранжирует завершённый месяц', () => {
  const now = Date.UTC(2026, 3, 2); // апрель → раздаём за март
  const marchMid = lo.monthIndex(now) - 1;
  const users = {
    a: { id: 'a', contestMonth: marchMid, contestRefs: 40 },
    b: { id: 'b', contestMonth: marchMid, contestRefs: 20 },
  };
  const state = {};
  const awarded = [];
  const res = lo.distributeContestPrizes(users, (pool) => pool[0], (u, p) => awarded.push({ id: u.id, ...p }), state, now);
  assert.equal(res.distributed, true);
  assert.equal(res.month, marchMid);
  assert.equal(awarded.length, 2);
  assert.equal(awarded[0].crystals, 5000);
  assert.ok(awarded[0].heroId, 'первому — миф-карта');
  // Повторный вызов — ничего (идемпотентно).
  const res2 = lo.distributeContestPrizes(users, (pool) => pool[0], (u, p) => awarded.push({ id: u.id, ...p }), state, now);
  assert.equal(res2.distributed, false);
});
