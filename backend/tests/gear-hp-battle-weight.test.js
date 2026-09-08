// Жалоба владельца: «в реальном бою 2-3 раунда живут герои, уроны со всеми
// усилениями большие, а здоровья и защиты не хватает».
//
// Причина оказалась не в балансе, а в несовпадении единиц. Свойство легендарки
// даёт «450-625 очков», и одно и то же число ложится на статы с РАЗНОЙ базой:
// у героя 40 уровня атака 177, здоровье 4543. Очко в атаку — это +350%, в
// здоровье — +12%. Полный набор давал атаку ×19.6 при здоровье ×1.4.
//
// Комментарий к HP_POINT_SCALE обещал, что вес здоровья компенсирован «на
// стороне перевода бонуса в статы», но в коде этого не было. Здесь сторожим,
// что компенсация есть и что она живёт ТОЛЬКО в бою.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  combatBonusToFighterMods, HP_BATTLE_WEIGHT, HP_POINT_SCALE,
  rollEquipmentItem, gearBonusForWearer,
} = require('../equipment-roll');

describe('боевой вес здоровья со снаряжения', () => {
  it('очко HP весит в бою больше, чем в карточке', () => {
    assert.ok(HP_BATTLE_WEIGHT > 1, 'без веса очко HP даёт +12% там, где очко атаки даёт +350%');
    assert.equal(combatBonusToFighterMods({ hp: 1000 }).flatHp, 1000 * HP_BATTLE_WEIGHT);
  });

  it('вес НЕ трогает сами вещи: ролл и значения свойств прежние', () => {
    // Требование владельца: «не трогай шмотки». Значение предмета и то, что
    // видит игрок в карточке, остаются в прежней шкале — вес применяется
    // только при переводе бонуса в боевые статы.
    assert.equal(HP_POINT_SCALE, 1, 'шкала значения HP у предмета менялась бы в карточке');
    // Ролл без сида флакал: в ~30% прогонов вещь выпадала без hp-свойства и
    // проверка падала на случайности, а не на регрессии. Роллим с фиксированным
    // PRNG до первой вещи с hp (она обязана выпасть — иначе сломан сам ролл),
    // и уже у неё проверяем инвариант «hp — то самое число из карточки».
    let s = 0x9e3779b9;
    const rng = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 0x100000000;
    };
    const wearer = { str: 177, int: 100, sta: 164, agi: 60, acc: 70, hp: 4543, atk: 177, def: 0, spd: 60, crit: 5 };
    let bonus = null;
    for (let attempt = 0; attempt < 50 && !Number.isFinite(bonus?.hp); attempt += 1) {
      const roll = rollEquipmentItem({ id: 'test_ring', slot: 'ring', rarity: 'legendary', color: 'red' }, rng);
      bonus = gearBonusForWearer(roll, wearer);
    }
    assert.ok(Number.isFinite(bonus?.hp), 'бонус вещи по-прежнему несёт hp одним числом (50 сидированных роллов без hp — сломан ролл)');
  });

  it('остальные статы веса НЕ получают', () => {
    const m = combatBonusToFighterMods({ atk: 500, def: 300, spd: 40, int: 200, crit: 10 });
    assert.equal(m.stats.str, 500);
    assert.equal(m.stats.sta, 300);
    assert.equal(m.stats.agi, 40);
    assert.equal(m.stats.int, 200);
    assert.equal(m.stats.acc, 10);
  });

  it('зеркало на клиенте расходится НАМЕРЕННО и это записано рядом с кодом', () => {
    // Копия формулы на клиенте — известная первопричина багов «интерфейс врёт».
    // Здесь расхождение осознанное (карточка и бой считают HP по-разному, ровно
    // как BATTLE_HP_MULT), поэтому оно обязано быть объяснено в самом зеркале —
    // иначе следующий человек «синхронизирует» его обратно и вернёт баг.
    const mirror = fs.readFileSync(
      path.join(__dirname, '..', '..', 'frontend', 'src', 'utils', 'gearBonus.js'), 'utf8',
    );
    assert.match(mirror, /HP_BATTLE_WEIGHT/, 'зеркало не объясняет расхождение по здоровью');
    assert.match(mirror, /намеренное расхождение|НЕ забытая синхронизация/i);
  });
});
