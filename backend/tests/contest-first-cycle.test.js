// Призы ПЕРВОГО цикла «Кровавого Призыва» доходят до игроков (2.0.21).
//
// Найдено за сутки до закрытия первого конкурса. Проверка «не роздан ли уже
// этот цикл» читала отметку как `state.lastDistributedMonth || 0`, а индекс
// первого цикла — ровно 0. Отсутствие отметки было неотличимо от «цикл 0 уже
// роздан», и условие 0 >= 0 гасило раздачу само: призы за самый первый конкурс
// (5000 💎 и мифический герой за первое место) не ушли бы НИКОГДА, молча.
//
// Тест идёт от момента закрытия первого цикла — то есть проверяет ровно тот
// сценарий, который случится на бою.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const lo = require('../limited-offer');

/** Момент сразу после закрытия цикла с указанным индексом. */
const justAfterCycle = (idx) => lo.monthBounds(idx).endAt + 60000;

const makeUsers = () => ({
  u1: { id: 'u1', contestMonth: 0, contestRefs: 7 },
  u2: { id: 'u2', contestMonth: 0, contestRefs: 3 },
});

function run(state, now) {
  const awarded = [];
  const res = lo.distributeContestPrizes(
    makeUsers(), (pool) => pool[0], (u, prize) => awarded.push({ id: u.id, ...prize }), state, now,
  );
  return { res, awarded };
}

describe('раздача призов конкурса', () => {
  it('первый цикл раздаётся, хотя отметки о прошлых раздачах ещё нет', () => {
    const { res, awarded } = run({}, justAfterCycle(0));
    assert.equal(res.distributed, true, 'призы первого конкурса обязаны уйти');
    assert.equal(res.month, 0);
    assert.equal(awarded.length, 2, 'оба участника должны получить приз');
    // Число берём из САМОЙ таблицы призов: она меняется по решению владельца
    // (2.0.28: 5000 → 15000), и литерал здесь ловил бы правку как «поломку».
    assert.equal(awarded[0].crystals, lo.prizeForRank(1).crystals, 'первое место — приз из таблицы');
    assert.ok(awarded[0].heroId, 'первое место — ещё и герой');
  });

  it('повторный запуск того же цикла ничего не выдаёт', () => {
    // Иначе каждый холодный старт сервера раздавал бы призы заново.
    const state = {};
    run(state, justAfterCycle(0));
    const { res } = run(state, justAfterCycle(0));
    assert.equal(res.distributed, false);
  });

  it('до конца цикла призы не уходят', () => {
    const mid = lo.monthBounds(0).startAt + 5 * 86400000;
    assert.equal(run({}, mid).res.distributed, false, 'конкурс ещё идёт — раздавать нечего');
  });

  it('следующий цикл раздаётся после первого', () => {
    const state = {};
    run(state, justAfterCycle(0));
    const { res } = run(state, justAfterCycle(1));
    assert.equal(res.distributed, true, 'второй конкурс не должен блокироваться первым');
    assert.equal(res.month, 1);
  });
});
