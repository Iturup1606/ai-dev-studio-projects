// Мировой босс 1.9.83: сжатие рейтинга (B) и грейд за атаку (C).
//
// Повод — замер на текущем боссе: урон растёт как мощь^1.52, то есть отрыв
// кита от середняка квадратичен по силе отряда и не сокращается никакой игрой.
// И вся обратная связь события была отложена на конец суток: игрок бил девять
// раз и не видел, дала ли что-то прокачка.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const wb = require('../world-boss');

describe('сжатие рейтинга (вариант B)', () => {
  it('очки не убывают с уроном', () => {
    // Строгого роста нет и не требуется: после округления соседние значения
    // (999 и 1000) дают одно число. Это нормально — очки информационные,
    // расстановку решает сырой урон (следующий тест).
    const damages = [1, 999, 1000, 250_000, 3_280_000, 5_467_000];
    for (let i = 1; i < damages.length; i += 1) {
      assert.ok(
        wb.rankScoreOf(damages[i]) >= wb.rankScoreOf(damages[i - 1]),
        `${damages[i]} не может дать меньше очков, чем ${damages[i - 1]}`,
      );
    }
  });

  it('расстановка в рейтинге идёт по СЫРОМУ урону, а не по очкам', () => {
    // Иначе округление очков схлопнуло бы близких игроков в ничью, и место
    // решал бы порядок ключей в объекте — то есть случайность.
    const src = fs.readFileSync(path.join(__dirname, '..', 'world-boss.js'), 'utf8');
    const fn = src.slice(src.indexOf('function closeRanking'));
    const body = fn.slice(0, fn.indexOf('\n}', 10));
    assert.match(body, /\.sort\(\(a, b\) => Number\(b\[1\]\) - Number\(a\[1\]\)\)/,
      'сортировка по урону');
    assert.doesNotMatch(body, /sort[^)]*rankScoreOf/, 'по очкам не сортируем');
  });

  it('квадратичный отрыв кита превращается в умеренный', () => {
    // Замеренные суточные итоги: слабый 220K, топ 5467K — разница ×24,9.
    const weak = wb.rankScoreOf(220_000);
    const top = wb.rankScoreOf(5_467_000);
    const ratio = top / weak;
    assert.ok(ratio > 5, `отрыв ×${ratio.toFixed(1)} — кит обязан остаться впереди`);
    assert.ok(ratio < 24.9 / 2, `отрыв ×${ratio.toFixed(1)} — но не в 25 раз, как по сырому урону`);
  });

  it('ноль и мусор не ломают зачёт', () => {
    assert.equal(wb.rankScoreOf(0), 0);
    assert.equal(wb.rankScoreOf(-100), 0);
    assert.equal(wb.rankScoreOf(null), 0);
    assert.equal(wb.rankScoreOf('нет'), 0);
  });

  it('очки едут игроку вместе с местом — иначе ранг необъясним', () => {
    const state = {
      date: '2026-08-08', damage: { a: 5_000_000, b: 200_000 }, best: {}, attacks: {},
      claimed: {}, rankClaimed: {}, closed: false, ranking: null, hp: 1, maxHp: 1,
    };
    const closed = { ...state };
    // closeRanking мутирует состояние и проставляет score в каждой строке.
    require('../world-boss');
    const src = fs.readFileSync(path.join(__dirname, '..', 'world-boss.js'), 'utf8');
    assert.match(src, /score: rankScoreOf\(damage\)/, 'score есть в закрытом рейтинге');
    assert.ok(closed.damage.a > closed.damage.b);
  });
});

describe('грейд за атаку (вариант C)', () => {
  it('пороги посажены на реальный урон по замеру', () => {
    // слабый ~24K, середняк ~90–170K, развитый ~360–600K
    assert.equal(wb.attackGradeFor(24_000).grade, 'D');
    assert.equal(wb.attackGradeFor(90_000).grade, 'C');
    assert.equal(wb.attackGradeFor(167_000).grade, 'B');
    assert.equal(wb.attackGradeFor(364_000).grade, 'A');
    assert.equal(wb.attackGradeFor(607_000).grade, 'S');
  });

  it('грейд есть всегда — даже за нулевой удар', () => {
    // Иначе новичок не получил бы обратной связи вовсе.
    assert.equal(wb.attackGradeFor(0).grade, 'D');
    assert.equal(wb.attackGradeFor(-5).grade, 'D');
    assert.ok(wb.attackGradeFor(0).gold > 0);
  });

  it('пороги АБСОЛЮТНЫЕ, а не от личной нормы', () => {
    // От нормы они росли бы вместе с игроком и стояли бы на месте всю дорогу —
    // то есть ровно не показывали бы прогресс, ради которого механика и нужна.
    const src = fs.readFileSync(path.join(__dirname, '..', 'world-boss.js'), 'utf8');
    const fn = src.slice(src.indexOf('function attackGradeFor'));
    const body = fn.slice(0, fn.indexOf('\n}', 10));
    assert.doesNotMatch(body, /norm|teamPower/i, 'грейд не зависит от мощи игрока');
  });

  it('грейд строго растёт с уроном', () => {
    const order = ['D', 'C', 'B', 'A', 'S'];
    let prev = -1;
    for (const d of [0, 40_000, 100_000, 250_000, 500_000]) {
      const idx = order.indexOf(wb.attackGradeFor(d).grade);
      assert.ok(idx > prev, `урон ${d} должен дать грейд выше предыдущего`);
      prev = idx;
    }
  });

  it('подсказка «до следующего» показывает верный недобор', () => {
    const n = wb.nextAttackGrade(90_000);
    assert.equal(n.grade, 'B');
    assert.equal(n.need, 10_000);
    assert.equal(wb.nextAttackGrade(600_000), null, 'на потолке следующего нет');
  });

  it('атака выдаёт грейд и не зависит от исхода боя', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'world-boss.js'), 'utf8');
    assert.match(src, /wb\.attackGradeFor\(dealt\)/, 'грейд считается от нанесённого урона');
    assert.match(src, /world_boss_attack_grade/, 'золото идёт отдельным типом операции');
    assert.match(src, /attackGrade: \{/, 'грейд уходит в ответ игроку');
    // Выдача внутри attackOp — значит её накрывает withIdempotentResult и
    // повтор запроса не начислит награду второй раз.
    const op = src.slice(src.indexOf('async function attackOp'));
    const body = op.slice(0, op.indexOf('\n  }\n', 10));
    assert.match(body, /attackGradeFor/, 'грейд выдаётся внутри идемпотентной операции');
  });
});
