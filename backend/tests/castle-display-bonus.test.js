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

  it('клиент НЕ держит свою копию делителя — берёт его у сервера', () => {
    // 1.9.73: раньше в CastleTab лежала константа-зеркало, и после каждой
    // правки баланса витрина показывала одно, а бой давал другое. Теперь
    // делитель приходит в displayInfo, в коде остаётся только фолбэк.
    assert.match(CASTLE_TAB_SRC, /displayInfo\?\.divisor/);
    assert.ok(
      !/const DISPLAY_BONUS_DIVISOR = \d+;/.test(CASTLE_TAB_SRC),
      'в клиенте снова появилась своя константа делителя',
    );
  });

  it('бонус считается только по открытым слотам', () => {
    assert.match(SERVER_SRC, /if \(idx >= unlocked\) return;/);
  });

  it('число выставленных героев ограничено открытыми слотами (1.9.73)', () => {
    // Прежний жёсткий предел в двоих убран осознанно: слоты открывались на 10 и
    // 13 уровне замка, а ставить в них было некого.
    assert.ok(!/const MAX_DISPLAY_HEROES = \d/.test(SERVER_SRC), 'жёсткий предел вернулся');
    assert.match(SERVER_SRC, /function displayHeroLimit\(user\) \{\s*return displaySlotsUnlocked\(user\);/);
  });

  it('в бою бонус витрины прибавляется к статам и к HP через выносливость', () => {
    const idx = SERVER_SRC.indexOf('function applyDisplayBonus');
    // Окно с запасом: в 2.0.6 функция подросла — к статам добавилась защита.
    const fn = SERVER_SRC.slice(idx, idx + 1200);
    assert.match(fn, /maxHp: f\.maxHp \+ \(b\.sta \|\| 0\) \* 40/);
  });

  it('слот защиты даёт ЗАЩИТУ, а не вторую выносливость (2.0.6)', () => {
    // Жалоба игрока: в баффах замка две выносливости, набор характеристик
    // неполный. Слот defence обязан идти в defensePct, иначе он дубль.
    assert.match(SERVER_SRC, /\{ id: 'slot_def', boost: 'def' \}/);
    const idx = SERVER_SRC.indexOf('function applyDisplayBonus');
    assert.match(SERVER_SRC.slice(idx, idx + 1200), /defensePct/);
  });
});
