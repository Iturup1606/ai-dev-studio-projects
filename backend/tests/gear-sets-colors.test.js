// Цвета снаряжения, комплекты и качество ролла (1.9.0).
//
// Три вещи, на которых это ломается:
//   1) цвет должен быть у КАЖДОГО предмета и ровно один на слот+редкость —
//      иначе «1 из 3» в кузнице перестаёт быть выбором между цветами;
//   2) комплект считается по ОДНОМУ герою (иначе красные шмотки разных бойцов
//      слиплись бы в один сет) и только при совпадении цвета И редкости;
//   3) эпик и легенда обязаны давать разные проценты (требование владельца).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  GEAR_COLOR, COLOR_META, SET_BONUS_PCT, setBonusPct, activeGearSets, gearSetMultipliers,
} = require('../gear-sets');
const { CRAFT_RECIPES, RECIPE_BY_ID, enrichRecipe, calcEquipStatBonus } = require('../equipment-data');
const { rollEquipmentItem, rollQuality } = require('../equipment-roll');

describe('цвета каталога', () => {
  it('цвет есть у каждого предмета и он из трёх допустимых', () => {
    for (const r of CRAFT_RECIPES) {
      assert.ok(r.color, `${r.id}: цвет не проставлен`);
      assert.ok(COLOR_META[r.color], `${r.id}: неизвестный цвет ${r.color}`);
    }
  });

  it('на каждую пару слот+редкость — ровно три предмета трёх разных цветов', () => {
    const groups = new Map();
    for (const r of CRAFT_RECIPES) {
      const key = `${r.slot}|${r.rarity}`;
      groups.set(key, [...(groups.get(key) || []), r.color]);
    }
    for (const [key, colors] of groups) {
      assert.deepEqual(colors.slice().sort(), ['gold', 'red', 'violet'], `${key}: цвета кандидатов`);
    }
  });

  it('карта цветов не содержит предметов вне каталога', () => {
    for (const id of Object.keys(GEAR_COLOR)) {
      assert.ok(RECIPE_BY_ID[id], `${id}: цвет задан, а рецепта нет`);
    }
  });
});

describe('бонус за комплект', () => {
  const item = (id) => ({ ...enrichRecipe(RECIPE_BY_ID[id]), bonus: { atk: 100, hp: 100, def: 100, spd: 100, int: 100 } });

  it('одна вещь комплекта не даёт', () => {
    assert.deepEqual(activeGearSets([item('godslayer')]), []);
  });

  it('две золотые легендарки → +3% к HP и защите (пример владельца)', () => {
    const sets = activeGearSets([item('godslayer'), item('titan_plate')]);
    assert.equal(sets.length, 1);
    assert.equal(sets[0].color, 'gold');
    assert.equal(sets[0].pieces, 2);
    assert.equal(sets[0].pct, 3);
    assert.deepEqual(sets[0].stats, ['hp', 'def']);
  });

  it('три одинаковых → +5%, пять → +12%', () => {
    assert.equal(setBonusPct('legendary', 3), 5);
    assert.equal(setBonusPct('legendary', 5), 12);
  });

  it('эпик и легенда дают разные проценты на любом количестве', () => {
    for (let pieces = 2; pieces <= 5; pieces += 1) {
      assert.notEqual(
        setBonusPct('epic', pieces), setBonusPct('legendary', pieces),
        `${pieces} предметов: эпик и легенда совпали`,
      );
    }
    assert.notDeepEqual(SET_BONUS_PCT.epic, SET_BONUS_PCT.legendary);
  });

  it('разные цвета или разные редкости комплект не собирают', () => {
    assert.deepEqual(activeGearSets([item('godslayer'), item('phoenix_mail')]), [], 'золото + красное');
    assert.deepEqual(activeGearSets([item('godslayer'), item('dragon_fang')]), [], 'легенда + эпик');
  });

  it('множители применяются только к статам своего цвета', () => {
    const mult = gearSetMultipliers([item('godslayer'), item('titan_plate')]);
    assert.equal(mult.hp, 1.03);
    assert.equal(mult.def, 1.03);
    assert.equal(mult.atk, undefined, 'атака золотому комплекту не бустится');
  });
});

describe('комплект в боевом бонусе', () => {
  const item = (id) => ({ ...enrichRecipe(RECIPE_BY_ID[id]), bonus: { atk: 100, hp: 100, def: 100, spd: 100, int: 100 } });

  it('две золотые на одном герое поднимают HP/DEF, остальное — нет', () => {
    const bonus = calcEquipStatBonus({ weapon: item('godslayer'), armor: item('titan_plate') });
    assert.equal(bonus.hp, 206);
    assert.equal(bonus.def, 206);
    assert.equal(bonus.atk, 200, 'атака без бонуса цвета');
  });

  it('те же две вещи на РАЗНЫХ героях комплекта не дают', () => {
    const bonus = calcEquipStatBonus({ 'h1:weapon': item('godslayer'), 'h2:armor': item('titan_plate') });
    assert.equal(bonus.hp, 200);
    assert.equal(bonus.def, 200);
  });
});

describe('качество ролла', () => {
  it('нижняя треть — low, середина — mid, верх — high', () => {
    assert.equal(rollQuality(100, 100, 150), 'low');
    assert.equal(rollQuality(110, 100, 150), 'low');
    assert.equal(rollQuality(125, 100, 150), 'mid');
    assert.equal(rollQuality(140, 100, 150), 'high');
    assert.equal(rollQuality(150, 100, 150), 'high');
  });

  it('вырожденный диапазон не ломает расчёт', () => {
    assert.equal(rollQuality(10, 10, 10), 'high');
    assert.equal(rollQuality(undefined, 1, 5), null);
  });

  it('ролл несёт границы и качество — игроку есть что показать', () => {
    const roll = rollEquipmentItem(enrichRecipe(RECIPE_BY_ID.doom_blade));
    assert.ok(roll.props.length >= 2);
    for (const p of roll.props) {
      assert.ok(Number.isFinite(p.min) && Number.isFinite(p.max), 'границы диапазона');
      assert.ok(p.value >= p.min && p.value <= p.max, 'значение внутри диапазона');
      assert.equal(p.quality, rollQuality(p.value, p.min, p.max));
    }
  });

  it('главный стат задаёт цвет: красный — атака, золотой — защита, фиолетовый — интеллект', () => {
    const primary = (id) => rollEquipmentItem(enrichRecipe(RECIPE_BY_ID[id])).props[0].key;
    assert.equal(primary('blood_reaver'), 'atk', 'красная легендарка');
    assert.equal(primary('titan_plate'), 'def', 'золотая легендарка');
    assert.equal(primary('doom_blade'), 'int', 'фиолетовая легендарка');
  });
});
