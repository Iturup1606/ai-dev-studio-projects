// Время постройки как главный ограничитель (1.9.38).
//
// До этого релиза стройка занимала минуты и ничего не ограничивала: после
// выравнивания кривых аудитом экономики копить на улучшение стало полдня, то
// есть лимита не осталось вовсе. Теперь упирается игрок во время, как в
// референсах (Clash of Clans: шахта 15-го уровня строится 2 дня 18 часов).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const bt = require('../build-time');
const { speedupCost } = require('../economy');

describe('кривая времени постройки', () => {
  it('первое улучшение — минута: новичка не тормозим', () => {
    assert.equal(bt.buildingUpgradeDuration(1), 60);
  });

  it('время строго растёт с уровнем', () => {
    let prev = 0;
    for (let l = 1; l <= 19; l += 1) {
      const s = bt.buildingUpgradeDuration(l);
      assert.ok(s > prev, `на уровне ${l} время должно расти`);
      prev = s;
    }
  });

  it('ранние уровни — минуты, поздние — сутки', () => {
    assert.ok(bt.buildingUpgradeDuration(5) < 15 * 60, 'ур. 5 быстрее 15 минут');
    assert.ok(bt.buildingUpgradeDuration(10) < 3 * 3600, 'ур. 10 быстрее трёх часов');
    const last = bt.buildingUpgradeDuration(19);
    assert.ok(last > 2 * 86400 && last < 5 * 86400, `последнее улучшение ${(last / 86400).toFixed(1)} сут вне коридора 2–5`);
  });

  it('замок дороже по времени обычного здания того же уровня', () => {
    for (const l of [1, 5, 10, 15]) {
      assert.ok(bt.castleUpgradeDuration(l) > bt.buildingUpgradeDuration(l), `замок на ур. ${l}`);
    }
  });

  it('вся программа сезона НЕ помещается в два слота за 30 дней', () => {
    let total = 0;
    for (let i = 0; i < 10; i += 1) for (let l = 1; l < 20; l += 1) total += bt.buildingUpgradeDuration(l);
    const slotDays = total / 86400;
    assert.ok(slotDays > 60, `программа ${slotDays.toFixed(0)} слото-суток должна превышать бюджет 60`);
  });
});

describe('цена ускорения — затухающая', () => {
  it('короткое ускорение стоит копейки, длинное — в пределах игровой шкалы', () => {
    assert.ok(speedupCost(6 * 60) <= 50, 'шесть минут — до 50 алмазов');
    assert.ok(speedupCost(86400) < 2000, 'сутки — меньше 2000');
    const threeDays = speedupCost(3 * 86400);
    assert.ok(threeDays < 5000, `трое суток ${threeDays}💎 — не дороже легендарного крафта по порядку`);
  });

  it('цена растёт медленнее, чем время: вдвое дольше — меньше чем вдвое дороже', () => {
    const a = speedupCost(3600);
    const b = speedupCost(7200);
    assert.ok(b > a, 'дольше — дороже');
    assert.ok(b < a * 2, 'но не линейно');
  });

  it('минимум 10 алмазов даже у почти готовой стройки', () => {
    assert.equal(speedupCost(0), 10);
    assert.equal(speedupCost(1), 10);
  });
});
