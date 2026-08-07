// Витрина замка (1.9.73): редкость множит бонус, комплект по стихии, лимит
// растёт вместе со слотами.
//
// Постановка владельца: «чем выше редкость поставленного героя, тем бонус
// выше», плюс из разбора — открытие пятого и шестого слота не давало ничего,
// потому что выставить всё равно можно было только двоих.
//
// Логика живёт в server.js, который поднимает listen и потому не требуется в
// тестах напрямую. Проверяем контракт по исходнику и считаем формулы отдельно —
// как это уже сделано в spend-endpoints-retry и research-closed.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const src = fs.readFileSync(require.resolve('../server.js'), 'utf8');

/** Множители из исходника — тест не должен держать свою копию чисел. */
function rarityMultTable() {
  const block = src.match(/const DISPLAY_RARITY_MULT = \{([\s\S]*?)\};/);
  assert.ok(block, 'таблица множителей редкости не найдена');
  const out = {};
  for (const [, key, val] of block[1].matchAll(/(\w+):\s*([\d.]+)/g)) out[key] = Number(val);
  return out;
}

describe('множитель редкости на витрине', () => {
  const mult = rarityMultTable();

  it('заведён для всех редкостей игры', () => {
    for (const rarity of ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic']) {
      assert.ok(mult[rarity] > 0, `нет множителя для ${rarity}`);
    }
  });

  it('растёт с редкостью и нигде не падает', () => {
    const order = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];
    for (let i = 1; i < order.length; i += 1) {
      assert.ok(mult[order[i]] > mult[order[i - 1]], `${order[i]} должен быть выше ${order[i - 1]}`);
    }
  });

  it('обычный герой не штрафуется — его множитель ровно 1', () => {
    assert.equal(mult.common, 1);
  });

  it('мифик не даёт больше чем вдвое — витрина не должна решать бой', () => {
    assert.ok(mult.mythic <= 2, `мифик даёт ×${mult.mythic}`);
  });

  it('множитель применяется к вкладу слота, а не к сумме', () => {
    assert.match(src, /\/ DISPLAY_BONUS_DIVISOR\) \* displayRarityMult\(hero\)/);
  });
});

describe('комплект витрины по стихии', () => {
  it('нужны минимум два выставленных героя', () => {
    assert.match(src, /if \(els\.length < 2 \|\| els\.length !== placedHeroes\.length\) return 1;/);
  });

  it('усиливает всю витрину, а не отдельный слот', () => {
    const idx = src.indexOf('const setMult = displaySetMultiplier(placed);');
    assert.ok(idx > 0, 'комплект не считается в computeDisplayBonus');
    const after = src.slice(idx, idx + 300);
    assert.ok(after.includes('for (const k of Object.keys(bonus))'), 'комплект должен множить весь бонус');
  });

  it('прибавка объявлена отдельной константой, а не вшита числом', () => {
    assert.match(src, /const DISPLAY_SAME_ELEMENT_BONUS = 0\.\d+;/);
  });
});

describe('лимит выставленных героев', () => {
  it('равен числу открытых слотов, а не жёсткой двойке', () => {
    assert.match(src, /function displayHeroLimit\(user\) \{\s*return displaySlotsUnlocked\(user\);/);
    assert.ok(!/const MAX_DISPLAY_HEROES = \d/.test(src), 'старый жёсткий предел должен быть убран');
  });

  it('роут проверяет лимит по замку игрока', () => {
    const idx = src.indexOf("app.post('/api/castle/display'");
    const body = src.slice(idx, idx + 2000);
    assert.ok(body.includes('const limit = displayHeroLimit(user);'), 'роут считает лимит сам');
    assert.ok(body.includes("code: 'DISPLAY_LIMIT'"), 'отказ должен быть с понятным кодом');
  });
});

describe('сводка витрины для экрана', () => {
  it('сервер отдаёт готовые числа — клиент их не считает', () => {
    assert.match(src, /function publicDisplayInfo\(user\)/);
    for (const field of ['heroLimit', 'rarityMult', 'sameElementBonus', 'sameElementActive', 'divisor']) {
      assert.ok(src.includes(`${field}:`), `в сводке нет поля ${field}`);
    }
  });

  it('сводка уходит в publicState', () => {
    assert.match(src, /displayInfo: publicDisplayInfo\(user\)/);
  });
});
