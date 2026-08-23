// Приз конкурса «Кровавый Призыв» уходит игроку ОДИН раз за цикл.
//
// У asiAevoLelaD в ящике лежало десять одинаковых писем по 1500 кристаллов за
// один и тот же конкурс — 15 000 кристаллов из воздуха. Виноваты две ошибки
// сразу, и обе стирали защиту от повторной выдачи:
//
//   1. `Number(u.contestPrizeCycle) || -1` — у ПЕРВОГО цикла индекс 0, а
//      `0 || -1` даёт -1, то есть «приз не выдавался». Отметка в профиле
//      обнуляла сама себя.
//   2. setMaintenance писал maintenance-блоб «с нуля» и стирал соседнюю
//      отметку contestLastMonth — общую защиту на всех.
//
// Каждый холодный старт после переключения обслуживания слал ещё одно письмо.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SERVER_SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

/** Та же проверка, что стоит в раздаче призов. */
function alreadyPaid(user, prevMonth) {
  const rawCycle = user.contestPrizeCycle;
  const paidCycle = rawCycle == null || !Number.isFinite(Number(rawCycle)) ? -1 : Number(rawCycle);
  return paidCycle >= prevMonth;
}

describe('приз конкурса выдаётся один раз', () => {
  it('нулевой цикл считается выданным, а не «не выдавался»', () => {
    assert.equal(alreadyPaid({ contestPrizeCycle: 0 }, 0), true, 'повтор за цикл 0 — тот самый баг');
    assert.equal(alreadyPaid({ contestPrizeCycle: 0 }, 1), false, 'следующий цикл выдать можно');
  });

  it('профиль без отметки получает приз', () => {
    assert.equal(alreadyPaid({}, 0), false);
    assert.equal(alreadyPaid({ contestPrizeCycle: null }, 0), false);
  });

  it('в server.js не осталось `|| -1` на этой отметке', () => {
    assert.ok(
      !/Number\(u\.contestPrizeCycle\)\s*\|\|\s*-1/.test(SERVER_SRC),
      'вернулась ошибка «0 || -1»: первый цикл снова будет раздаваться повторно',
    );
    assert.match(SERVER_SRC, /rawCycle == null \|\| !Number\.isFinite\(Number\(rawCycle\)\)/);
  });
});
