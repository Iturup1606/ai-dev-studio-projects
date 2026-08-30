// Цена ускорения: клиент обязан считать ТО ЖЕ, что сервер (1.9.40).
//
// Жалоба игрока: «время и алмазы в улучшениях показывают старое». В CastleTab
// жила линейная формула ~6💎/мин из 1.5.8, а сервер с 1.9.38 считает
// затухающую 120 × часы^0.75. Расхождение било в обе стороны: за шестиминутное
// ускорение клиент просил 36💎 вместо 21, за девятичасовое — 3420💎 вместо 649.
// Потом та же линейная копия всплыла в IsoTownMap (окно подтверждения стройки),
// а в попапе ускорения жила вторая inline-копия затухающей формулы.
//
// Копию на клиенте убрать нельзя: цена пересчитывается каждую секунду по
// остатку таймера, запросом её не покрыть. Значит копия должна быть ОДНА —
// speedupCostFor в frontend/src/app/gameUiShared.js (2.0.28) — и ЗАПЕРТА:
// этот тест падает, как только формулы разойдутся или у компонента снова
// появится своя.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { speedupCost } = require('../economy');

const SHARED_SRC = fs.readFileSync(
  path.join(__dirname, '..', '..', 'frontend', 'src', 'app', 'gameUiShared.js'), 'utf8',
);
const CASTLE_TAB_SRC = fs.readFileSync(
  path.join(__dirname, '..', '..', 'frontend', 'src', 'tabs', 'CastleTab.jsx'), 'utf8',
);
const ISO_TOWN_SRC = fs.readFileSync(
  path.join(__dirname, '..', '..', 'frontend', 'src', 'components', 'IsoTownMap.jsx'), 'utf8',
);

/** Клиентская функция, выдернутая из исходника — считаем ею же, чем считает игра. */
function clientSpeedupCost(secondsRemaining) {
  const m = SHARED_SRC.match(/function speedupCostFor\(secondsRemaining\) \{([\s\S]*?)\n\}/);
  if (!m) throw new Error('speedupCostFor не найдена в gameUiShared.js');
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
    for (const [name, src] of [['CastleTab.jsx', CASTLE_TAB_SRC], ['IsoTownMap.jsx', ISO_TOWN_SRC]]) {
      assert.doesNotMatch(
        src, /Math\.ceil\(\s*(?:sec(?:Left|ondsRemaining)|dur|leftSec)\s*\/\s*10\s*\)/,
        `в ${name} вернулась линейная цена ускорения из 1.5.8`,
      );
    }
  });

  it('клиентская копия ОДНА: компоненты импортируют speedupCostFor из gameUiShared', () => {
    // Формула живёт только в gameUiShared.js — появление второй копии (120 ×
    // часы^0.75 или SPEEDUP_SOFT_CAP в компоненте) снова разведёт числа.
    for (const [name, src] of [['CastleTab.jsx', CASTLE_TAB_SRC], ['IsoTownMap.jsx', ISO_TOWN_SRC]]) {
      assert.match(
        src, /import \{[^}]*\bspeedupCostFor\b[^}]*\} from '[^']*gameUiShared'/,
        `${name} должен импортировать speedupCostFor из gameUiShared`,
      );
      assert.doesNotMatch(
        src, /120\s*\*\s*Math\.pow|SPEEDUP_SOFT_CAP\s*=/,
        `в ${name} появилась своя копия формулы ускорения`,
      );
    }
  });
});
