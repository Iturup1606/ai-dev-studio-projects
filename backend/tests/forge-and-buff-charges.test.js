// Две починки 1.9.81, обе из разряда «интерфейс обещает, сервер не делает».
//
// 1. Ковка. forgeStatMultiplier была написана, экспортирована и НЕ ВЫЗЫВАЛАСЬ
//    ниоткуда: игрок тратил закалочные ядра, видел «+N%» в карточке, а статы
//    не менялись. Ровно жалоба «в ковке не засчитывается процент».
// 2. Заряды баффов. consumeCraftBuffBattle звалась в одном месте и только при
//    ПОБЕДЕ, а мировой босс не звал её вовсе — бафф висел сутками.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  forgeStatMultiplier, applyForgeToBonus, FORGE_STAT_BONUS_PER_LEVEL, MAX_FORGE_LEVEL,
} = require('../gear-forging');
const { equipmentStatPower } = require('../hero-power');
const { calcEquipStatBonus } = require('../equipment-data');
const { ensureCraftBuffs, consumeCraftBuffBattle } = require('../crafted-items');

const BACKEND = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(BACKEND, p), 'utf8');

describe('ковка: процент доезжает до статов', () => {
  it('множитель растёт ровно на заявленные +4% за уровень', () => {
    assert.equal(forgeStatMultiplier(0), 1);
    assert.equal(Math.round(forgeStatMultiplier(1) * 100) / 100, 1 + FORGE_STAT_BONUS_PER_LEVEL);
    assert.equal(
      Math.round(forgeStatMultiplier(MAX_FORGE_LEVEL) * 100) / 100,
      Math.round((1 + MAX_FORGE_LEVEL * FORGE_STAT_BONUS_PER_LEVEL) * 100) / 100,
    );
  });

  it('интерфейс обещает те же 4% за уровень, что и сервер', () => {
    // Витрина считает «+lvl × 4%» у себя. Пока это так, расхождение с сервером
    // возможно молча — тест ловит рассинхрон обещания и механики.
    const ui = read('../frontend/src/components/ForgingSection.jsx');
    assert.match(ui, /\{lvl \* 4\}%/, 'витрина показывает +4% за уровень');
    assert.equal(FORGE_STAT_BONUS_PER_LEVEL, 0.04, 'сервер даёт ровно столько же');
  });

  it('множитель ПРИМЕНЯЕТСЯ при сборке надетой вещи, а не лежит без дела', () => {
    // Единственное место, где собирается боевой бонус надетого предмета.
    const src = read('server.js');
    const fn = src.slice(src.indexOf('function getHeroGearItems'));
    const body = fn.slice(0, fn.indexOf('\nfunction ', 10));
    assert.match(body, /applyForgeToBonus\(/, 'ковка входит в бонус предмета');
    assert.match(src, /require\('\.\/gear-forging'\)/, 'модуль ковки импортирован');
  });

  it('прибавка доходит до МОЩИ, а не только до цифр в бонусе', () => {
    // Главная проверка: считаем вклад предмета в мощь теми же функциями, что
    // и игра. Без неё «процент применён» может значить что угодно.
    const raw = { hp: 520, atk: 310, def: 120, spd: 40, crit: 6 };
    const powerOf = (lvl) => equipmentStatPower(
      calcEquipStatBonus({ weapon: { bonus: applyForgeToBonus(raw, lvl) } }),
    );
    const base = powerOf(0);
    assert.ok(base > 0, 'без ковки предмет уже что-то даёт');
    for (const lvl of [1, 3, 5, MAX_FORGE_LEVEL]) {
      const gain = powerOf(lvl) / base - 1;
      const promised = lvl * FORGE_STAT_BONUS_PER_LEVEL;
      assert.ok(
        Math.abs(gain - promised) < 0.01,
        `+${lvl}: прибавка ${(gain * 100).toFixed(1)}%, обещано ${(promised * 100).toFixed(0)}%`,
      );
    }
  });

  it('нечисловые поля бонуса ковка не портит', () => {
    const b = applyForgeToBonus({ atk: 100, text: '+100 ATK', exclusive: true }, 5);
    assert.equal(b.atk, 120);
    assert.equal(b.text, '+100 ATK');
    assert.equal(b.exclusive, true);
  });

  it('уровень выше потолка не разгоняет статы бесконечно', () => {
    assert.equal(forgeStatMultiplier(999), forgeStatMultiplier(MAX_FORGE_LEVEL));
    assert.equal(forgeStatMultiplier(-5), 1);
    assert.equal(forgeStatMultiplier(null), 1);
  });
});

describe('заряды баффов сгорают за бой', () => {
  const withBuff = (battles) => {
    const u = { craftBuffs: [{ id: 'b1', battlesLeft: battles }] };
    ensureCraftBuffs(u);
    return u;
  };

  it('заряд тратится за бой', () => {
    const u = withBuff(3);
    consumeCraftBuffBattle(u);
    assert.equal(u.craftBuffs[0].battlesLeft, 2);
  });

  it('последний заряд убирает бафф из списка', () => {
    const u = withBuff(1);
    consumeCraftBuffBattle(u);
    assert.deepEqual(u.craftBuffs, []);
  });

  it('обычный бой списывает заряд и при поражении', () => {
    // Раньше стояло `if (won && …)`: проигранный бой был бесплатным, и бафф
    // «на 5 боёв» держался сколько угодно, пока игрок проигрывал.
    const src = read('routes/battle.js');
    const fn = src.slice(src.indexOf('function finalizeBattleConsumables'));
    const body = fn.slice(0, fn.indexOf('\n  }', 10));
    assert.match(body, /if \(consumeCraftBuffBattle\) consumeCraftBuffBattle\(user\)/);
    assert.doesNotMatch(body, /won && consumeCraftBuffBattle/, 'списание не зависит от исхода');
  });

  it('атака по мировому боссу тоже сжигает заряд', () => {
    const src = read('routes/world-boss.js');
    assert.match(src, /consumeCraftBuffBattle,/, 'зависимость проброшена в маршрут');
    assert.match(src, /if \(consumeCraftBuffBattle\) consumeCraftBuffBattle\(user\)/,
      'атака по боссу списывает заряд');
    // И она действительно подключена при регистрации маршрута.
    assert.match(read('server.js'), /consumeCraftBuffBattle,\n {2}applyPassiveIncome,/,
      'consumeCraftBuffBattle передан в registerWorldBossRoutes');
  });
});
