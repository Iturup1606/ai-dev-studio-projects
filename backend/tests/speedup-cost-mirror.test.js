// Цена ускорения: клиент обязан считать ТО ЖЕ, что сервер (1.9.40).
//
// Жалоба игрока: «время и алмазы в улучшениях показывают старое». В CastleTab
// жила линейная формула ~6💎/мин из 1.5.8, а сервер с 1.9.38 считает
// затухающую 120 × часы^0.75. Расхождение било в обе стороны: за шестиминутное
// ускорение клиент просил 36💎 вместо 21, за девятичасовое — 3420💎 вместо 649.
//
// Копию на клиенте убрать нельзя: цена пересчитывается каждую секунду по
// остатку таймера, запросом её не покрыть. Значит копию надо ЗАПЕРЕТЬ — этот
// тест падает, как только формулы разойдутся снова.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { speedupCost } = require('../economy');

const CLIENT_SRC = fs.readFileSync(
  path.join(__dirname, '..', '..', 'frontend', 'src', 'tabs', 'CastleTab.jsx'), 'utf8',
);

/** Клиентская функция, выдернутая из исходника — считаем ею же, чем считает игра. */
function clientSpeedupCost(secondsRemaining) {
  const m = CLIENT_SRC.match(/function speedupCostFor\(secondsRemaining\) \{([\s\S]*?)\n\}/);
  if (!m) throw new Error('speedupCostFor не найдена в CastleTab.jsx');
  // eslint-disable-next-line no-new-func
  return new Function('secondsRemaining', m[1])(secondsRemaining);
}

describe('клиент и сервер считают ускорение одинаково', () => {
  it('на всей шкале — от минуты до трёх суток', () => {
    const points = [0, 30, 60, 360, 900, 3600, 5400, 34200, 86400, 3 * 86400, 7 * 86400];
    for (const sec of points) {
      assert.equal(
        clientSpeedupCost(sec), speedupCost(sec),
        `${sec} с: клиент ${clientSpeedupCost(sec)}, сервер ${speedupCost(sec)}`,
      );
    }
  });

  it('минимум 10💎 держат оба', () => {
    assert.equal(speedupCost(0), 10);
    assert.equal(clientSpeedupCost(0), 10);
    assert.equal(clientSpeedupCost(1), 10);
  });

  it('цена растёт, но затухает — длинные стройки не стоят абсурда', () => {
    const hour = speedupCost(3600);
    const day = speedupCost(86400);
    assert.ok(day > hour, 'сутки должны стоить дороже часа');
    // Линейная цена дала бы ×24; затухающая — заметно меньше.
    assert.ok(day < hour * 24, `затухание не работает: час ${hour}, сутки ${day}`);
  });

  it('старая линейная формула больше НЕ используется в клиенте', () => {
    assert.doesNotMatch(
      CLIENT_SRC, /Math\.ceil\(\s*sec(?:Left|ondsRemaining)\s*\/\s*10\s*\)/,
      'в CastleTab вернулась линейная цена ускорения из 1.5.8',
    );
  });
});
