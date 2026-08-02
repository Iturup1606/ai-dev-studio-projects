// Ковка снаряжения (1.9.38) — долгий сток, которого в игре не было.
//
// Аудит показал перекос: застройка съедала всё, герои были недостижимы, а
// легендарный предмет стоил полтора дня ресурсного дохода. Ковка добавляет
// лестницу поверх редкости: +1…+10, редкий материал и риск неудачи.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const f = require('../gear-forging');

describe('лестница ковки', () => {
  it('первые три уровня — гарантия: новичок не упирается в рандом', () => {
    for (let l = 0; l < f.GUARANTEED_UNTIL; l += 1) {
      assert.equal(f.forgeSuccessChance(l), 1, `+${l} должен быть гарантированным`);
      const r = f.attemptForge(l, () => 0.99); // худший бросок
      assert.equal(r.success, true, 'гарантия не зависит от броска');
      assert.equal(r.newLevel, l + 1);
    }
  });

  it('дальше шанс падает и никогда не растёт обратно', () => {
    let prev = 1;
    for (let l = f.GUARANTEED_UNTIL; l < f.MAX_FORGE_LEVEL; l += 1) {
      const c = f.forgeSuccessChance(l);
      assert.ok(c < prev, `+${l}: шанс должен падать`);
      assert.ok(c >= 0.3, `+${l}: ниже 30% не опускаемся`);
      prev = c;
    }
  });

  it('провал сжигает попытку, но НЕ откатывает уровень', () => {
    const r = f.attemptForge(7, () => 0.99);
    assert.equal(r.success, false);
    assert.equal(r.newLevel, 7, 'уровень остался прежним — теряется попытка, не прогресс');
  });

  it('успех поднимает ровно на один уровень', () => {
    const r = f.attemptForge(7, () => 0.01);
    assert.equal(r.success, true);
    assert.equal(r.newLevel, 8);
  });

  it('выше +10 ковать нельзя', () => {
    const r = f.attemptForge(f.MAX_FORGE_LEVEL, () => 0.01);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'FORGE_MAXED');
  });
});

describe('цена ковки', () => {
  it('главный барьер — редкий материал, а не мягкая валюта', () => {
    const low = f.forgeCost(0, 'epic');
    const high = f.forgeCost(9, 'epic');
    assert.equal(low.materials[f.TEMPER_MATERIAL], 1);
    assert.ok(high.materials[f.TEMPER_MATERIAL] > low.materials[f.TEMPER_MATERIAL]);
    assert.ok(high.iron > low.iron);
  });

  it('алмазы включаются только с +6 — верх лестницы осознанный', () => {
    assert.equal(f.forgeCost(5, 'epic').crystals, undefined);
    assert.ok(f.forgeCost(6, 'epic').crystals > 0);
    assert.ok(f.forgeCost(9, 'epic').crystals > f.forgeCost(6, 'epic').crystals);
  });

  it('редкость предмета удорожает ковку', () => {
    const rare = f.forgeCost(4, 'rare').iron;
    const epic = f.forgeCost(4, 'epic').iron;
    const legendary = f.forgeCost(4, 'legendary').iron;
    assert.ok(epic > rare && legendary > epic);
  });
});

describe('бонус от ковки', () => {
  it('+4% за уровень, +40% на максимуме', () => {
    assert.equal(f.forgeStatMultiplier(0), 1);
    assert.ok(Math.abs(f.forgeStatMultiplier(5) - 1.2) < 1e-9);
    assert.ok(Math.abs(f.forgeStatMultiplier(10) - 1.4) < 1e-9);
  });

  it('за максимум множитель не растёт', () => {
    assert.equal(f.forgeStatMultiplier(99), f.forgeStatMultiplier(f.MAX_FORGE_LEVEL));
  });
});
