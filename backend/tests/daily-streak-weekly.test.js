// Серия входов и недельные цели (1.9.40).
//
// СЕРИЯ. Было `loginStreak = (loginStreak % 7) + 1` — счётчик ходил по кругу
// 1…7 вечно, и на восьмой день игрок получал ровно то же, что на первый.
// Длинная серия не значила ничего: самый дешёвый удерживающий инструмент был
// просто выключен.
//
// НЕДЕЛЯ. Весь долгий горизонт — семь дневных заданий «сделай X один раз»,
// закрываются за минуты. Повода зайти в среду не было.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const st = require('../daily-streak');
const wg = require('../weekly-goals');

describe('серия входов больше не ходит по кругу', () => {
  it('день восьмой продолжает серию, а не начинает заново', () => {
    const u = { loginStreak: 7, lastLoginDay: '2026-08-01' };
    st.touchStreak(u, '2026-08-02', '2026-08-01');
    assert.equal(u.loginStreak, 8, 'раньше здесь была единица');
  });

  it('пропуск дня обрывает серию', () => {
    const u = { loginStreak: 30, lastLoginDay: '2026-07-20' };
    const r = st.touchStreak(u, '2026-08-02', '2026-08-01');
    assert.equal(u.loginStreak, 1);
    assert.equal(r.broken, true);
  });

  it('повторный вход в тот же день ничего не меняет', () => {
    const u = { loginStreak: 5, lastLoginDay: '2026-08-02' };
    const r = st.touchStreak(u, '2026-08-02', '2026-08-01');
    assert.equal(r.changed, false);
    assert.equal(u.loginStreak, 5);
  });

  it('рекорд серии запоминается даже после обрыва', () => {
    const u = { loginStreak: 40, loginStreakBest: 40, lastLoginDay: '2026-07-01' };
    st.touchStreak(u, '2026-08-02', '2026-08-01');
    assert.equal(u.loginStreak, 1);
    assert.equal(u.loginStreakBest, 40);
  });

  it('таблица наград остаётся семидневной для серии любой длины', () => {
    assert.equal(st.cycleDay(1), 1);
    assert.equal(st.cycleDay(7), 7);
    assert.equal(st.cycleDay(8), 1);
    assert.equal(st.cycleDay(100), 2);
  });
});

describe('множитель за длину серии', () => {
  it('первая неделя идёт по базовой таблице', () => {
    for (let d = 1; d <= 7; d += 1) assert.equal(st.streakMultiplier(d), 1);
  });

  it('дальше растёт', () => {
    assert.ok(st.streakMultiplier(14) > 1);
    assert.ok(st.streakMultiplier(20) > st.streakMultiplier(14));
  });

  it('упирается в потолок — иначе на 300-й день вход кормил бы больше игры', () => {
    assert.equal(st.streakMultiplier(1000), st.STREAK_MULT_CAP);
    assert.ok(st.streakMultiplier(60) <= st.STREAK_MULT_CAP);
  });

  it('мусор на входе не ломает расчёт', () => {
    for (const bad of [0, -5, null, undefined, NaN, 'десять']) {
      const m = st.streakMultiplier(bad);
      assert.ok(m >= 1 && m <= st.STREAK_MULT_CAP, `множитель ${m} вне диапазона`);
    }
  });
});

describe('вехи серии', () => {
  it('веха выдаётся один раз', () => {
    const u = { loginStreak: 14, streakMilestones: [] };
    const first = st.pendingMilestone(u);
    assert.equal(first.day, 14);
    st.markMilestone(u, 14);
    assert.equal(st.pendingMilestone(u), null);
  });

  it('на длинной серии выдаются по очереди, а не все разом', () => {
    const u = { loginStreak: 100, streakMilestones: [] };
    const seen = [];
    for (let i = 0; i < 10; i += 1) {
      const m = st.pendingMilestone(u);
      if (!m) break;
      seen.push(m.day);
      st.markMilestone(u, m.day);
    }
    assert.deepEqual(seen, [14, 30, 60, 100]);
  });

  it('обрыв серии открывает вехи заново', () => {
    const u = { loginStreak: 30, streakMilestones: [14, 30], lastLoginDay: '2026-07-01' };
    st.touchStreak(u, '2026-08-02', '2026-08-01');
    assert.deepEqual(u.streakMilestones, []);
  });
});

describe('недельные цели', () => {
  const MON = Date.parse('2026-08-03T10:00:00Z'); // понедельник
  const WED = Date.parse('2026-08-05T10:00:00Z');
  const NEXT_MON = Date.parse('2026-08-10T10:00:00Z');

  it('неделя начинается в понедельник UTC и одинакова для всех', () => {
    assert.equal(wg.weekKey(MON), '2026-08-03');
    assert.equal(wg.weekKey(WED), '2026-08-03');
    assert.equal(wg.weekKey(Date.parse('2026-08-09T23:59:00Z')), '2026-08-03', 'воскресенье — та же неделя');
    assert.equal(wg.weekKey(NEXT_MON), '2026-08-10');
  });

  it('прогресс копится и цель закрывается', () => {
    const u = {};
    for (let i = 0; i < 30; i += 1) wg.weeklyProgress(u, 'battles', 1, MON);
    const g = wg.publicWeeklyGoals(u, MON).goals.find((x) => x.metric === 'battles');
    assert.equal(g.complete, true);
    assert.equal(g.progress, g.target);
  });

  it('награда забирается один раз', () => {
    const u = {};
    wg.weeklyProgress(u, 'battles', 30, MON);
    const first = wg.claimWeeklyGoal(u, 'battles30', MON);
    assert.equal(first.ok, true);
    const second = wg.claimWeeklyGoal(u, 'battles30', MON);
    assert.equal(second.ok, false);
    assert.equal(second.code, 'WEEKLY_GOAL_CLAIMED');
  });

  it('невыполненную цель забрать нельзя', () => {
    const u = {};
    wg.weeklyProgress(u, 'battles', 5, MON);
    const r = wg.claimWeeklyGoal(u, 'battles30', MON);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'WEEKLY_GOAL_INCOMPLETE');
  });

  it('новая неделя обнуляет прогресс и забранное', () => {
    const u = {};
    wg.weeklyProgress(u, 'battles', 30, MON);
    wg.claimWeeklyGoal(u, 'battles30', MON);
    const next = wg.publicWeeklyGoals(u, NEXT_MON).goals.find((x) => x.metric === 'battles');
    assert.equal(next.progress, 0);
    assert.equal(next.claimed, false);
  });

  it('цели используют метрики дневных заданий — один бой двигает обе', () => {
    const daily = require('../daily-quests');
    const metrics = new Set(daily.DAILY_QUEST_DEFS.map((d) => d.metric));
    for (const g of wg.WEEKLY_GOAL_DEFS) {
      assert.ok(metrics.has(g.metric), `метрика ${g.metric} не считается дневными заданиями`);
    }
  });

  it('недельные цели заметно крупнее дневных', () => {
    const daily = require('../daily-quests');
    for (const g of wg.WEEKLY_GOAL_DEFS) {
      const d = daily.DAILY_QUEST_DEFS.find((x) => x.metric === g.metric);
      if (!d) continue;
      assert.ok(g.target > d.target * 3, `${g.id}: цель ${g.target} слишком близка к дневной ${d.target}`);
    }
  });

  it('неизвестная цель отбивается', () => {
    assert.equal(wg.claimWeeklyGoal({}, 'нет-такой', MON).code, 'WEEKLY_GOAL_UNKNOWN');
  });
});
