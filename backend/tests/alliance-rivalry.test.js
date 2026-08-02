// Соперничество альянсов (1.9.40).
//
// Альянс сделан всерьёз — война, форты, босс, технологии, казна. Но
// соревнование между альянсами рядовому игроку не видно: чтобы узнать своё
// место, надо идти в рейтинг, а узнав — не понять, сколько до следующей
// строчки. Социальные связи держат дольше любых одиночных систем, поэтому
// разрыв «до следующего места» и вклад участников выведены на видное место.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const r = require('../alliance-rivalry');

const MON = Date.parse('2026-08-03T10:00:00Z');
const NEXT_MON = Date.parse('2026-08-10T10:00:00Z');

const board = [
  { id: 'g1', name: 'Первые', glory: 1000, rank: 1 },
  { id: 'g2', name: 'Вторые', glory: 700, rank: 2 },
  { id: 'g3', name: 'Третьи', glory: 250, rank: 3 },
];

describe('место и разрыв', () => {
  it('показывает КОНКРЕТНЫЙ разрыв до следующего места, а не просто ранг', () => {
    const st = r.standingFor(board, 'g2');
    assert.equal(st.rank, 2);
    assert.equal(st.ahead.gap, 300, 'ради этого числа всё и затевалось');
    assert.equal(st.ahead.name, 'Первые');
  });

  it('показывает и отрыв от преследователя', () => {
    const st = r.standingFor(board, 'g2');
    assert.equal(st.behind.gap, 450);
    assert.equal(st.behind.name, 'Третьи');
  });

  it('у первого места нет строчки выше', () => {
    const st = r.standingFor(board, 'g1');
    assert.equal(st.ahead, null);
    assert.equal(st.behind.gap, 300);
  });

  it('у последнего нет преследователя', () => {
    assert.equal(r.standingFor(board, 'g3').behind, null);
  });

  it('альянса нет в таблице — не падаем', () => {
    const st = r.standingFor(board, 'нет-такого');
    assert.equal(st.rank, null);
  });

  it('пустой рейтинг не роняет', () => {
    assert.equal(r.standingFor(null, 'g1').rank, null);
    assert.equal(r.standingFor([], 'g1').rank, null);
  });
});

describe('вклад участников за неделю', () => {
  it('копится и сортируется по убыванию', () => {
    const g = { id: 'g1' };
    r.addContribution(g, 'u1', 50, MON);
    r.addContribution(g, 'u2', 120, MON);
    r.addContribution(g, 'u1', 30, MON);
    const rows = r.weeklyContributions(g, MON);
    assert.deepEqual(rows.map((x) => x.userId), ['u2', 'u1']);
    assert.equal(rows[0].points, 120);
    assert.equal(rows[1].points, 80);
  });

  it('общий счёт альянса равен сумме вкладов', () => {
    const g = { id: 'g1' };
    r.addContribution(g, 'u1', 50, MON);
    r.addContribution(g, 'u2', 70, MON);
    assert.equal(r.weeklyGoalState(g, MON).raw, 120);
  });

  it('новая неделя обнуляет вклад', () => {
    const g = { id: 'g1' };
    r.addContribution(g, 'u1', 500, MON);
    assert.deepEqual(r.weeklyContributions(g, NEXT_MON), []);
    assert.equal(r.weeklyGoalState(g, NEXT_MON).raw, 0);
  });

  it('нулевой и отрицательный вклад не засчитывается', () => {
    const g = { id: 'g1' };
    r.addContribution(g, 'u1', 0, MON);
    r.addContribution(g, 'u1', -100, MON);
    assert.equal(r.weeklyGoalState(g, MON).raw, 0);
  });

  it('мусор на входе не роняет', () => {
    assert.equal(r.addContribution(null, 'u1', 10, MON), null);
    const g = { id: 'g1' };
    assert.ok(r.addContribution(g, null, 10, MON) === null || r.weeklyGoalState(g, MON).raw === 0);
  });
});

describe('общая цель недели', () => {
  it('закрывается по суммарному вкладу — одиночная активность становится командной', () => {
    const g = { id: 'g1' };
    const need = r.ALLIANCE_WEEKLY_GOAL.target;
    r.addContribution(g, 'u1', need, MON);
    const st = r.weeklyGoalState(g, MON);
    assert.equal(st.complete, true);
    assert.equal(st.progress, need, 'прогресс не должен переваливать за цель');
  });

  it('пока не набрано — не закрыта', () => {
    const g = { id: 'g1' };
    r.addContribution(g, 'u1', 10, MON);
    assert.equal(r.weeklyGoalState(g, MON).complete, false);
  });
});

describe('витрина целиком', () => {
  it('собирает место, вклад и цель в один блок', () => {
    const g = { id: 'g2' };
    r.addContribution(g, 'u1', 40, MON);
    const view = r.publicRivalry(g, board, MON);
    assert.equal(view.standing.rank, 2);
    assert.equal(view.standing.ahead.gap, 300);
    assert.equal(view.contributions[0].userId, 'u1');
    assert.equal(view.goal.raw, 40);
  });

  it('без альянса витрины нет', () => {
    assert.equal(r.publicRivalry(null, board, MON), null);
  });

  it('неделя альянса совпадает с неделей личных целей', () => {
    const { weekKey } = require('../weekly-goals');
    assert.equal(r.publicRivalry({ id: 'g1' }, board, MON).week, weekKey(MON));
  });
});
