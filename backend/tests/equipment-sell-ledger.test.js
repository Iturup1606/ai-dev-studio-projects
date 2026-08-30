// 2.0.21 (аудит): /api/equipment/sell начислял золото прямой мутацией
// user.resources.gold мимо resource-ledger — продажа экипировки обходила
// журнал экономики и анти-чит-агрегаты. Теперь начисление идёт через
// ac.applyResourceChange(actionType 'equipment_sell').
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { applyResourceChange } = require('../anti-cheat/resource-ledger');

describe('контракт server.js: equipment/sell начисляет через леджер', () => {
  const src = fs.readFileSync(require.resolve('../server.js'), 'utf8');
  const start = src.indexOf("app.post('/api/equipment/sell'");
  // Граница роута — следующий app.post, чтобы не цеплять соседние роуты.
  const end = src.indexOf('app.post(', start + 10);
  const chunk = src.slice(start, end > start ? end : start + 6000);

  it('золото за продажу идёт через ac.applyResourceChange(equipment_sell)', () => {
    assert.ok(start >= 0, 'роут /api/equipment/sell не найден');
    assert.ok(chunk.includes('ac.applyResourceChange(user, { gold }'), 'нет applyResourceChange в роуте');
    assert.ok(chunk.includes("actionType: 'equipment_sell'"), 'начисление без actionType equipment_sell');
  });

  it('прямой мутации золота в роуте больше нет', () => {
    assert.ok(!chunk.includes('user.resources.gold ='), 'осталась прямая мутация gold в обход леджера');
  });

  it('идемпотентность продажи сохранена (withIdempotentResult)', () => {
    assert.ok(chunk.includes('await withIdempotentResult('), 'роут должен быть под replay-кэшем');
  });
});

describe('equipment_sell — поведение леджера', () => {
  function makeUser() {
    return {
      id: 'sell-user',
      resources: { gold: 1000, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0 },
    };
  }

  it('начисляет золото и пишет запись в журнал ресурсов', () => {
    const user = makeUser();
    // Форма вызова из /api/equipment/sell: золото за предмет + мета предмета.
    applyResourceChange(user, { gold: 2500 }, {
      actionType: 'equipment_sell',
      requestId: 'sell-req-1',
      meta: { itemId: 'it1', recipeId: 'r1' },
    });
    assert.equal(user.resources.gold, 3500);
    const entry = user.security.resourcesLog[0];
    assert.equal(entry.actionType, 'equipment_sell');
    assert.equal(entry.deltas.gold, 2500);
    assert.equal(entry.before.gold, 1000);
    assert.equal(entry.after.gold, 3500);
    assert.equal(entry.requestId, 'sell-req-1');
    assert.deepEqual(entry.meta, { itemId: 'it1', recipeId: 'r1' });
  });
});
