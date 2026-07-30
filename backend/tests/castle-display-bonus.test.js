// Бонус витрины замка (1.9.1).
//
// Выставленный в слот герой отдаёт боевому отряду часть своей характеристики.
// Было /3: легендарка на витрине добавляла КАЖДОМУ бойцу треть своего стата —
// один выставленный герой стоил больше, чем прокачка самого отряда. Стало /10:
// витрина остаётся заметной (2 слота), но перестаёт решать бой.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SERVER_SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const CASTLE_TAB_SRC = fs.readFileSync(
  path.join(__dirname, '..', '..', 'frontend', 'src', 'tabs', 'CastleTab.jsx'), 'utf8',
);

function divisorFrom(src, label) {
  const match = src.match(/DISPLAY_BONUS_DIVISOR\s*=\s*(\d+)/);
  assert.ok(match, `${label}: делитель бонуса витрины не найден`);
  return Number(match[1]);
}

describe('бонус витрины замка', () => {
  it('делитель поднят: витрина даёт около 10% стата, а не треть', () => {
    const divisor = divisorFrom(SERVER_SRC, 'server.js');
    assert.ok(divisor >= 8, `делитель ${divisor} — бонус снова слишком большой`);
    assert.equal(divisor, 10);
  });

  it('клиент считает бонус тем же делителем, что и сервер', () => {
    // Иначе игрок видит в замке одну цифру, а в бою получает другую.
    assert.equal(divisorFrom(CASTLE_TAB_SRC, 'CastleTab.jsx'), divisorFrom(SERVER_SRC, 'server.js'));
  });

  it('бонус считается только по открытым слотам и не более 2 героев', () => {
    // Ограничения не менялись — фиксируем их, чтобы смягчение делителя не
    // компенсировали втихую увеличением числа слотов.
    assert.match(SERVER_SRC, /const MAX_DISPLAY_HEROES = 2;/);
    assert.match(SERVER_SRC, /if \(idx >= unlocked\) return;/);
  });

  it('в бою бонус витрины прибавляется к статам и к HP через выносливость', () => {
    const idx = SERVER_SRC.indexOf('function applyDisplayBonus');
    const fn = SERVER_SRC.slice(idx, idx + 500);
    assert.match(fn, /maxHp: f\.maxHp \+ \(b\.sta \|\| 0\) \* 40/);
  });
});
