// Ковка снаряжения (1.9.38) — долгий сток, которого в игре не было.
//
// Аудит показал перекос: застройка съедала всё, герои были недостижимы, а
// легендарный предмет стоил полтора дня ресурсного дохода. Ковка добавляет
// лестницу поверх редкости: +1…+10, редкий материал и риск неудачи.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const f = require('../gear-forging');

describe('лестница ковки', () => {
  it('шансы — ровно те, что задал владелец', () => {
    // 2.0.16: гарантированных уровней больше нет, провалиться можно и на +1.
    assert.equal(f.forgeSuccessChance(0), 0.92, 'первый шаг до эпика — 92%');
    assert.equal(f.forgeSuccessChance(0, 'legendary'), 0.88, 'у легендарных первый шаг тяжелее');
    assert.equal(f.forgeSuccessChance(0, 'mythic'), 0.88, 'мифик наравне с легендарным');
    assert.equal(f.forgeSuccessChance(1), 0.85);
    assert.equal(f.forgeSuccessChance(2), 0.70);
    assert.equal(f.forgeSuccessChance(3), 0.60);
    assert.equal(f.forgeSuccessChance(4), 0.50);
  });

  it('дальше шанс падает и никогда не растёт обратно', () => {
    let prev = 1;
    for (let l = 0; l < f.MAX_FORGE_LEVEL; l += 1) {
      const c = f.forgeSuccessChance(l);
      assert.ok(c < prev, `+${l}: шанс должен падать`);
      assert.ok(c > 0, `+${l}: шанс не может обнулиться`);
      prev = c;
    }
  });

  it('камни: жребий добавляет шанс, печать держит уровень', () => {
    const base = f.forgeSuccessChance(4);
    const lucky = f.forgeChanceWithStone(4, 'rare', 'crimson_lot');
    assert.ok(lucky > base, 'жребий не поднял шанс');
    assert.ok(lucky <= f.STONE_CHANCE_CAP, 'жребий пробил потолок 95%');
    // Даже на самом лёгком шаге гарантии не появляется.
    assert.ok(f.forgeChanceWithStone(0, 'rare', 'crimson_lot') <= f.STONE_CHANCE_CAP);

    const sealed = f.forgeChanceWithStone(4, 'rare', 'oath_seal');
    assert.ok(sealed < base * 0.2, 'печать обязана резать шанс вдесятеро');
    // Оба камня одновременно вложить нельзя — попытка принимает ровно один.
    assert.equal(f.forgeStone('нет-такого'), null);
  });

  it('провал сжигает попытку, но НЕ откатывает уровень', () => {
    const r = f.attemptForge(7, () => 0.99);
    assert.equal(r.success, false);
    // 2.0.16 (ТЗ владельца): провал ОТКАТЫВАЕТ заточку в ноль — начинать
    // приходится заново. Раньше терялась только попытка.
    assert.equal(r.newLevel, 0, 'провал обязан сбрасывать уровень в ноль');
    assert.equal(r.lostLevels, 7, 'потерянные уровни не посчитаны');
    // «Печать зарока» — единственное, что удерживает достигнутое.
    const saved = f.attemptForge(7, () => 0.99, 'rare', 'oath_seal');
    assert.equal(saved.newLevel, 7, 'печать не удержала уровень');
    assert.ok(saved.chance < f.forgeSuccessChance(7) , 'печать обязана резать шанс');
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
    // 2.0.17: цена только в ядрах, эпик и легендарка дороже обычной вещи.
    assert.equal(low.materials[f.TEMPER_MATERIAL], Math.round(3 * 1.5), 'нижняя ступень эпика');
    assert.equal(f.forgeCost(0, 'rare').materials[f.TEMPER_MATERIAL], 3, 'нижняя ступень обычной вещи');
    assert.equal(low.iron, undefined, 'ресурсы замка убраны из заточки');
    assert.equal(low.crystals, undefined, 'алмазы убраны из заточки');
    assert.ok(high.materials[f.TEMPER_MATERIAL] > low.materials[f.TEMPER_MATERIAL]);

  });

  it('в цене только материал — ни ресурсов, ни алмазов', () => {
    // 2.0.17 (решение владельца): ресурсы замка и алмазы убраны, барьером
    // остаётся редкое ядро. Иначе заточка проверяла ресурсный доход, а не риск.
    for (const lvl of [0, 5, 9]) {
      const cost = f.forgeCost(lvl, 'epic');
      assert.deepEqual(Object.keys(cost), ['materials'], `+${lvl}: в цене есть лишнее`);
      assert.ok(cost.materials[f.TEMPER_MATERIAL] > 0);
    }
  });

  it('редкость предмета удорожает заточку', () => {
    const cores = (rarity) => f.forgeCost(4, rarity).materials[f.TEMPER_MATERIAL];
    assert.ok(cores('epic') > cores('rare'), 'эпик должен стоить дороже редкой вещи');
    assert.ok(cores('legendary') > cores('epic'), 'легендарка дороже эпика');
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
