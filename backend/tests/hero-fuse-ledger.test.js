// 1.5.2: /api/hero/fuse списывал пыль/кристаллы прямой мутацией мимо
// resource-ledger — без аудита и без requestId-дедупа. Теперь списание идёт
// через ac.chargeResources(actionType 'hero_fuse'), идемпотентность выдачи
// сохранена обёрткой withIdempotentResult.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chargeResources } = require('../anti-cheat/resource-ledger');

describe('контракт server.js: hero/fuse списывает через леджер', () => {
  const src = fs.readFileSync(require.resolve('../server.js'), 'utf8');
  const start = src.indexOf("app.post('/api/hero/fuse'");
  // Граница роута — следующий app.post, чтобы не цеплять /api/backpack/destroy
  // (там прямая мутация heroDust легальна: выдача пыли, а не списание).
  const end = src.indexOf('app.post(', start + 10);
  const chunk = src.slice(start, end > start ? end : start + 4000);

  it('списание пыли/кристаллов идёт через ac.chargeResources(hero_fuse)', () => {
    assert.ok(start >= 0, 'роут /api/hero/fuse не найден');
    assert.ok(chunk.includes('ac.chargeResources(user, cost,'), 'нет chargeResources в роуте');
    assert.ok(chunk.includes("actionType: 'hero_fuse'"), 'списание без actionType hero_fuse');
  });

  it('прямой мутации heroDust/crystals в роуте больше нет', () => {
    assert.ok(!chunk.includes('user.heroDust ='), 'осталась прямая мутация heroDust');
    assert.ok(!chunk.includes('user.resources.crystals ='), 'осталась прямая мутация crystals');
  });

  it('идемпотентность выдачи сохранена (withIdempotentResult)', () => {
    assert.ok(chunk.includes('await withIdempotentResult('), 'роут должен быть под replay-кэшем');
  });
});

describe('hero_fuse charge — поведение леджера', () => {
  function makeUser() {
    return {
      id: 'fuse-user',
      heroDust: 500,
      resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 300, summonCards: 0 },
    };
  }

  it('списывает пыль и кристаллы одной записью, как в роуте', () => {
    const user = makeUser();
    // Форма cost из /api/hero/fuse: вся пыль + докупка нехватки кристаллами.
    const charge = chargeResources(user, { heroDust: 500, crystals: 120 }, {
      actionType: 'hero_fuse',
      requestId: 'fuse-req-1',
      meta: { heroUid: 'h1', stars: 6 },
    });
    assert.equal(charge.ok, true);
    assert.equal(user.heroDust, 0);
    assert.equal(user.resources.crystals, 180);
  });

  it('повтор с тем же requestId — no-op (двойного списания нет)', () => {
    const user = makeUser();
    const ctx = { actionType: 'hero_fuse', requestId: 'fuse-req-2' };
    const first = chargeResources(user, { heroDust: 200, crystals: 50 }, ctx);
    assert.equal(first.ok, true);
    assert.equal(user.heroDust, 300);
    assert.equal(user.resources.crystals, 250);

    const second = chargeResources(user, { heroDust: 200, crystals: 50 }, ctx);
    assert.equal(second.ok, true);
    assert.equal(second.idempotentReplay, true);
    assert.equal(user.heroDust, 300, 'пыль не списалась повторно');
    assert.equal(user.resources.crystals, 250, 'кристаллы не списались повторно');
  });

  it('нехватка пыли — отказ без частичного списания', () => {
    const user = makeUser();
    const charge = chargeResources(user, { heroDust: 999, crystals: 10 }, {
      actionType: 'hero_fuse',
      requestId: 'fuse-req-3',
    });
    assert.equal(charge.ok, false);
    assert.equal(user.heroDust, 500, 'пыль не тронута');
    assert.equal(user.resources.crystals, 300, 'кристаллы не тронуты');
  });
});
