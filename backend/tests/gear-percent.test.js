// Снаряжение в процентах от статов носителя (1.9.1).
//
// Было: ролл давал плоские числа от reqLevel предмета. Полный легендарный
// комплект приносил ~22 500 мощи против ~700 у самого героя 30 уровня — вклад
// героя 3%, уровень/звёзды/экспертиза не решали ничего, а таблицы монстров
// (они писались под «чистого» героя) превращались в мишени.
//
// Стало: свойство = процент от собственного стата носителя. Доля шмота
// одинакова на любом уровне, поэтому перекос не может вернуться.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  rollEquipmentItem, gearBonusForWearer, normalizeRoll, rollQuality,
  RARITY_PCT_RANGE, RARITY_PROP_COUNT, ROLL_VERSION,
} = require('../equipment-roll');
const { CRAFT_RECIPES, RECIPE_BY_ID, enrichRecipe } = require('../equipment-data');

const recipe = (id) => enrichRecipe(RECIPE_BY_ID[id]);

describe('ролл снаряжения — проценты', () => {
  it('свойства процентные, внутри диапазона своей редкости', () => {
    for (const r of CRAFT_RECIPES) {
      const roll = rollEquipmentItem(enrichRecipe(r));
      assert.equal(roll.props.length, RARITY_PROP_COUNT[r.rarity] || 2, `${r.id}: число свойств`);
      for (const p of roll.props) {
        assert.ok(p.isPercent, `${r.id}: свойство ${p.key} должно быть процентным`);
        const band = RARITY_PCT_RANGE[r.rarity][p.primary ? 'primary' : 'secondary'];
        assert.deepEqual([p.min, p.max], band, `${r.id}: диапазон ${p.key}`);
        assert.ok(p.value >= p.min && p.value <= p.max, `${r.id}: значение вне диапазона`);
        assert.equal(p.quality, rollQuality(p.value, p.min, p.max));
      }
    }
  });

  it('главный стат всегда один и он от цвета предмета', () => {
    const primaryOf = (id) => rollEquipmentItem(recipe(id)).props.filter((p) => p.primary);
    for (const [id, key] of [['blood_reaver', 'atk'], ['titan_plate', 'def'], ['doom_blade', 'int']]) {
      const primary = primaryOf(id);
      assert.equal(primary.length, 1, `${id}: главный стат ровно один`);
      assert.equal(primary[0].key, key, `${id}: главный стат по цвету`);
    }
  });

  // Соседние редкости чуть перекрываются намеренно: удачный ролл редкого предмета
  // может слегка обойти неудачный эпик — иначе качество ролла ничего не значит.
  // А вот ЧЕРЕЗ ступень пересечений быть не должно.
  it('редкость выше — проценты больше; через ступень пересечений нет', () => {
    const ladder = ['common', 'rare', 'epic', 'legendary'];
    const mid = (r) => (RARITY_PCT_RANGE[r].primary[0] + RARITY_PCT_RANGE[r].primary[1]) / 2;
    for (let i = 1; i < ladder.length; i += 1) {
      assert.ok(mid(ladder[i]) > mid(ladder[i - 1]), `${ladder[i]} должен быть сильнее ${ladder[i - 1]}`);
      assert.ok(
        RARITY_PCT_RANGE[ladder[i]].primary[0] > RARITY_PCT_RANGE[ladder[i - 1]].primary[0],
        `${ladder[i]}: нижняя граница должна расти`,
      );
    }
    for (let i = 2; i < ladder.length; i += 1) {
      assert.ok(
        RARITY_PCT_RANGE[ladder[i]].primary[0] > RARITY_PCT_RANGE[ladder[i - 2]].primary[1],
        `${ladder[i]} не должен пересекаться с ${ladder[i - 2]}`,
      );
    }
  });
});

describe('процент считается от носителя', () => {
  const wearer = { hp: 12000, atk: 300, def: 200, spd: 100, int: 90, crit: 0 };

  it('одна и та же вещь даёт разным героям разную прибавку', () => {
    const roll = rollEquipmentItem(recipe('godslayer'));
    const strong = gearBonusForWearer(roll, wearer);
    const weak = gearBonusForWearer(roll, { hp: 1200, atk: 30, def: 20, spd: 10, int: 9, crit: 0 });
    const sum = (b) => Object.values(b).reduce((s, v) => s + v, 0);
    assert.ok(sum(strong) > sum(weak) * 5, 'сильному герою предмет даёт кратно больше');
  });

  it('прибавка совпадает с процентом свойства', () => {
    const roll = rollEquipmentItem(recipe('godslayer'));
    const bonus = gearBonusForWearer(roll, wearer);
    for (const p of roll.props) {
      const expected = Math.max(1, Math.round(wearer[p.key] * p.value / 100));
      assert.equal(bonus[p.key], expected, `${p.key}: ${p.value}% от ${wearer[p.key]}`);
    }
  });

  it('на слабом герое процент не округляется в ноль — минимум +1', () => {
    const roll = rollEquipmentItem(recipe('iron_helm'));
    const bonus = gearBonusForWearer(roll, { hp: 900, atk: 20, def: 8, spd: 6, int: 5, crit: 0 });
    assert.ok(Object.keys(bonus).length > 0, 'предмет обязан давать хоть что-то');
  });

  it('доля шмота одинакова на любом уровне героя', () => {
    const rolls = ['doom_blade', 'void_armor', 'crown_eternity', 'void_treads', 'ring_infinity']
      .map((id) => rollEquipmentItem(recipe(id)));
    const share = (mult) => {
      const w = { hp: 12000 * mult, atk: 300 * mult, def: 200 * mult, spd: 100 * mult, int: 90 * mult, crit: 0 };
      const own = w.atk * 2.2 + w.int * 1.4 + w.hp / 35 + w.def + w.spd;
      const gear = rolls.reduce((total, roll) => {
        const b = gearBonusForWearer(roll, w);
        return total + (b.atk || 0) * 2.2 + (b.int || 0) * 1.4 + (b.hp || 0) / 35 + (b.def || 0) + (b.spd || 0);
      }, 0);
      return gear / (own + gear);
    };
    const low = share(1);
    const high = share(8);
    assert.ok(Math.abs(low - high) < 0.02, `доля шмота должна быть стабильной: ${low.toFixed(3)} против ${high.toFixed(3)}`);
    assert.ok(low > 0.2 && low < 0.6, `доля шмота вне разумного коридора: ${low.toFixed(3)}`);
  });
});

describe('миграция старых плоских роллов', () => {
  it('переезжает на проценты, детерминированно и один раз', () => {
    const legacy = () => ({
      itemUid: 'eq_old_1', v: 2, sharpen: null, specialProp: null,
      props: [{ key: 'atk', label: 'Атака', value: 640, isPercent: false, display: '+640' }],
      bonus: { atk: 640 }, power: 2560,
    });
    const first = normalizeRoll(legacy(), recipe('godslayer'));
    const second = normalizeRoll(legacy(), recipe('godslayer'));
    assert.equal(first.v, ROLL_VERSION);
    assert.ok(first.props.every((p) => p.isPercent));
    assert.deepEqual(first.props, second.props, 'миграция должна быть детерминированной');
    assert.deepEqual(normalizeRoll(first, recipe('godslayer')), first, 'повторная нормализация — no-op');
    assert.deepEqual(first.bonus, {}, 'плоский бонус не хранится');
  });
});

describe('каталог отдаёт процентные диапазоны', () => {
  it('rollRanges помечены percent и совпадают с таблицей редкости', () => {
    for (const r of CRAFT_RECIPES) {
      const e = enrichRecipe(r);
      assert.equal(e.rollRanges.percent, true, `${r.id}: диапазоны должны быть процентными`);
      const primary = e.rollRanges.list.find((p) => p.primary);
      assert.deepEqual([primary.min, primary.max], RARITY_PCT_RANGE[r.rarity].primary);
    }
  });
});
