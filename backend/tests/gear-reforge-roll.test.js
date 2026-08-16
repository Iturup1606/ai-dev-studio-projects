// Движок перековки (1.9.71): что перекатывается, что закрепляется и как часто
// выпадает дополнительный слот.
//
// Главное правило постановки: ПЕРВАЯ характеристика предмета не меняется
// никогда. Всё остальное — цена вопроса: 20 рун без замков, 50 с одним, 100 с
// двумя. Тесты держат именно эти инварианты.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const r = require('../gear-reforge');
const { rollEquipmentItem, enrichRecipeCombat } = require('../equipment-roll');

/** Детерминированный ГПСЧ: последовательность бросков задаётся тестом. */
function seq(values) {
  let i = 0;
  return () => values[i++ % values.length];
}

const EPIC_RECIPE = enrichRecipeCombat({
  id: 'test_blade', slot: 'weapon', rarity: 'epic', color: 'red', reqLevel: 20, bonus: {},
});
const LEGENDARY_RECIPE = enrichRecipeCombat({
  id: 'test_crown', slot: 'helm', rarity: 'legendary', color: 'gold', reqLevel: 30, bonus: {},
});

function freshRoll(recipe) {
  return rollEquipmentItem(recipe, seq([0.5, 0.3, 0.7, 0.2, 0.9, 0.4]));
}

describe('проверка запроса на перековку', () => {
  it('обычные и редкие предметы не перековываются', () => {
    const common = enrichRecipeCombat({ id: 'x', slot: 'ring', rarity: 'common', color: 'red', bonus: {} });
    const roll = freshRoll(common);
    const res = r.validateReforgeRequest(roll, common, []);
    assert.equal(res.ok, false);
    assert.equal(res.code, 'REFORGE_RARITY_LOCKED');
  });

  it('первую характеристику закрепить нельзя — она и так несменяемая', () => {
    const roll = freshRoll(EPIC_RECIPE);
    const res = r.validateReforgeRequest(roll, EPIC_RECIPE, [0]);
    assert.equal(res.ok, false);
    assert.equal(res.code, 'REFORGE_LOCK_INVALID');
  });

  it('замок за пределами предмета отклоняется', () => {
    const roll = freshRoll(EPIC_RECIPE);
    const res = r.validateReforgeRequest(roll, EPIC_RECIPE, [99]);
    assert.equal(res.ok, false);
    assert.equal(res.code, 'REFORGE_LOCK_INVALID');
  });

  it('один и тот же замок дважды — не способ удешевить перековку', () => {
    const roll = freshRoll(LEGENDARY_RECIPE);
    const res = r.validateReforgeRequest(roll, LEGENDARY_RECIPE, [1, 1]);
    assert.equal(res.ok, false);
    assert.equal(res.code, 'REFORGE_LOCKS_DUPLICATE');
  });

  it('больше двух замков не бывает', () => {
    const roll = freshRoll(LEGENDARY_RECIPE);
    const res = r.validateReforgeRequest(roll, LEGENDARY_RECIPE, [1, 2, 3]);
    assert.equal(res.ok, false);
    assert.equal(res.code, 'REFORGE_LOCKS_LIMIT');
  });

  it('у эпика три характеристики — второй замок отклоняется до списаний', () => {
    // Откат 1.9.71 (решение владельца): у эпика снова ТРИ свойства — четыре
    // были экономической дырой. На 3-свойственном предмете второй замок
    // закреплял бы всё перековываемое, поэтому запрос отклоняется. Уже
    // выкованные 4-свойственные эпики этим не тронуты: у них total = 4,
    // оба замка остаются доступны.
    const roll = freshRoll(EPIC_RECIPE);
    assert.equal(roll.props.length, 3);
    const one = r.validateReforgeRequest(roll, EPIC_RECIPE, [1]);
    assert.equal(one.ok, true);
    assert.equal(one.cost, 50);
    const two = r.validateReforgeRequest(roll, EPIC_RECIPE, [1, 2]);
    assert.equal(two.ok, false);
    assert.equal(two.code, 'REFORGE_NOTHING_TO_ROLL');
    // На легендарке (4 свойства) оба замка по-прежнему доступны.
    const leg = r.validateReforgeRequest(freshRoll(LEGENDARY_RECIPE), LEGENDARY_RECIPE, [1, 2]);
    assert.equal(leg.ok, true);
    assert.equal(leg.cost, 100);
  });

  it('нельзя платить за перековку, которой не будет', () => {
    // Предмет со старым набором из трёх свойств (профиль ещё не прошёл
    // нормализацию): первая несменяемая + два замка не оставляют ничего для
    // переката — игрок сжёг бы 100 рун впустую.
    const roll = freshRoll(EPIC_RECIPE);
    const legacy = { ...roll, props: roll.props.slice(0, 3) };
    const res = r.validateReforgeRequest(legacy, EPIC_RECIPE, [1, 2]);
    assert.equal(res.ok, false);
    assert.equal(res.code, 'REFORGE_NOTHING_TO_ROLL');
  });

  it('цена растёт с числом замков', () => {
    const roll = freshRoll(LEGENDARY_RECIPE);
    assert.equal(r.validateReforgeRequest(roll, LEGENDARY_RECIPE, []).cost, 20);
    assert.equal(r.validateReforgeRequest(roll, LEGENDARY_RECIPE, [1]).cost, 50);
    assert.equal(r.validateReforgeRequest(roll, LEGENDARY_RECIPE, [1, 2]).cost, 100);
  });
});

describe('перекат характеристик', () => {
  it('первая характеристика не меняется ни значением, ни статом', () => {
    const roll = freshRoll(LEGENDARY_RECIPE);
    const before = { ...roll.props[0] };
    for (let i = 0; i < 50; i += 1) {
      const out = r.reforgeItemRoll(roll, LEGENDARY_RECIPE, { locks: [] });
      assert.equal(out.roll.props[0].key, before.key);
      assert.equal(out.roll.props[0].value, before.value);
    }
  });

  it('закреплённая характеристика переживает перекат без изменений', () => {
    const roll = freshRoll(LEGENDARY_RECIPE);
    const locked = { ...roll.props[1] };
    for (let i = 0; i < 50; i += 1) {
      const out = r.reforgeItemRoll(roll, LEGENDARY_RECIPE, { locks: [1] });
      assert.deepEqual(
        { key: out.roll.props[1].key, value: out.roll.props[1].value },
        { key: locked.key, value: locked.value },
      );
    }
  });

  it('незакреплённые слоты действительно перекатываются', () => {
    const roll = freshRoll(LEGENDARY_RECIPE);
    let changed = 0;
    for (let i = 0; i < 30; i += 1) {
      const out = r.reforgeItemRoll(roll, LEGENDARY_RECIPE, { locks: [] });
      if (out.roll.props.slice(1).some((p, idx) => p.value !== roll.props[idx + 1].value
        || p.key !== roll.props[idx + 1].key)) changed += 1;
    }
    assert.ok(changed > 25, `перекат почти всегда что-то меняет, было ${changed}/30`);
  });

  it('характеристики не дублируются внутри предмета', () => {
    const roll = freshRoll(LEGENDARY_RECIPE);
    for (let i = 0; i < 200; i += 1) {
      const out = r.reforgeItemRoll(roll, LEGENDARY_RECIPE, { locks: [] });
      const keys = out.roll.props.map((p) => p.key);
      assert.equal(new Set(keys).size, keys.length, `дубль характеристики: ${keys.join(',')}`);
    }
  });

  it('значения остаются внутри своих диапазонов', () => {
    const roll = freshRoll(LEGENDARY_RECIPE);
    for (let i = 0; i < 200; i += 1) {
      const out = r.reforgeItemRoll(roll, LEGENDARY_RECIPE, { locks: [] });
      for (const p of out.roll.props) {
        assert.ok(p.value >= p.min && p.value <= p.max, `${p.key}: ${p.value} вне [${p.min}, ${p.max}]`);
      }
    }
  });

  it('мощь предмета пересчитывается после переката', () => {
    const roll = freshRoll(LEGENDARY_RECIPE);
    const out = r.reforgeItemRoll(roll, LEGENDARY_RECIPE, { locks: [], rng: seq([0.99]) });
    const expected = out.roll.props.reduce((s, p) => s + p.value * (p.primary ? 12 : 8), 0);
    assert.equal(out.roll.power, Math.round(expected));
  });

  it('перековка не трогает уровень ковки и идентификатор предмета', () => {
    const roll = freshRoll(LEGENDARY_RECIPE);
    const out = r.reforgeItemRoll(roll, LEGENDARY_RECIPE, { locks: [] });
    assert.equal(out.roll.itemUid, roll.itemUid);
    assert.equal(out.roll.v, roll.v);
    assert.equal(out.roll.craftedAt, roll.craftedAt);
  });
});

describe('вес ролла смещён к нижней границе', () => {
  it('максимумы выпадают редко, минимумы часто', () => {
    const rng = (() => { let s = 12345; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; })();
    let top = 0;
    const N = 20000;
    for (let i = 0; i < N; i += 1) {
      const v = r.rollWeightedValue(0, 100, rng);
      if (v >= 90) top += 1;
    }
    const share = top / N;
    assert.ok(share < 0.08, `верхняя десятая должна быть редкой, вышло ${(share * 100).toFixed(1)}%`);
    assert.ok(share > 0.01, `но не невозможной, вышло ${(share * 100).toFixed(1)}%`);
  });

  it('границы диапазона соблюдаются на краях бросков', () => {
    assert.equal(r.rollWeightedValue(10, 20, () => 0), 10);
    assert.equal(r.rollWeightedValue(10, 20, () => 1), 20);
  });
});

describe('дополнительный слот', () => {
  it('появляется примерно в 5% перековок', () => {
    const rng = (() => { let s = 777; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; })();
    const roll = freshRoll(LEGENDARY_RECIPE);
    let added = 0;
    const N = 4000;
    for (let i = 0; i < N; i += 1) {
      if (r.reforgeItemRoll(roll, LEGENDARY_RECIPE, { locks: [], rng }).bonusSlotAdded) added += 1;
    }
    const share = added / N;
    assert.ok(share > 0.03 && share < 0.08, `шанс должен быть около 5%, вышло ${(share * 100).toFixed(1)}%`);
  });

  it('слот даёт обычную характеристику или урон по боссу', () => {
    const roll = freshRoll(LEGENDARY_RECIPE);
    for (let i = 0; i < 500; i += 1) {
      const out = r.reforgeItemRoll(roll, LEGENDARY_RECIPE, { locks: [], rng: Math.random });
      if (out.bonusSlotAdded) {
        assert.ok(r.BONUS_SLOT_KEYS.includes(out.bonusSlotAdded.key), out.bonusSlotAdded.key);
      }
    }
  });

  it('второй раз не выпадает — слот один', () => {
    const roll = freshRoll(LEGENDARY_RECIPE);
    // rng, который всегда пробивает 5%: первый перекат слот добавит.
    const withSlot = r.reforgeItemRoll(roll, LEGENDARY_RECIPE, { locks: [], rng: () => 0.01 });
    assert.ok(withSlot.bonusSlotAdded, 'слот должен был появиться');
    const again = r.reforgeItemRoll(withSlot.roll, LEGENDARY_RECIPE, { locks: [], rng: () => 0.01 });
    assert.equal(again.bonusSlotAdded, null);
    assert.equal(again.roll.props.filter((p) => p.bonusSlot).length, 1);
  });

  it('появившись, слот дальше перекатывается вместе с остальными', () => {
    const roll = freshRoll(LEGENDARY_RECIPE);
    const withSlot = r.reforgeItemRoll(roll, LEGENDARY_RECIPE, { locks: [], rng: () => 0.01 });
    const idx = withSlot.roll.props.findIndex((p) => p.bonusSlot);
    const again = r.reforgeItemRoll(withSlot.roll, LEGENDARY_RECIPE, { locks: [], rng: () => 0.99 });
    assert.ok(again.rerolled.some((x) => x.index === idx), 'слот должен участвовать в перекате');
    assert.equal(again.roll.props[idx].bonusSlot, true, 'и оставаться дополнительным');
  });

  it('перекованные свойства — ЗНАЧЕНИЯ, а не проценты', () => {
    // Баг игрока (2.0.20): «после изменения параметров показывает их как
    // процент» — на карточке стояло «+508%» вместо «+508». Снаряжение перевели
    // в значения ещё в 2.0.18, но перековка осталась с жёстким isPercent: true,
    // и предмет после неё врал про самого себя.
    const roll = freshRoll(LEGENDARY_RECIPE);
    const out = r.reforgeItemRoll(roll, LEGENDARY_RECIPE, { locks: [] });
    for (const p of out.roll.props) {
      if (p.key === 'bossDamage') {
        assert.equal(p.isPercent, true, 'урон по боссу и правда считается в процентах');
        continue;
      }
      assert.equal(p.isPercent, false, `${p.key}: свойство снова стало процентным`);
      assert.ok(!/%/.test(String(p.display)), `${p.key}: в подписи остался процент — ${p.display}`);
    }
  });

  it('урон по боссу катается по своему диапазону, а не по диапазону статов', () => {
    const epic = r.slotRange('epic', 'bossDamage', false);
    const legendary = r.slotRange('legendary', 'bossDamage', false);
    assert.deepEqual(epic, { min: 6, max: 12 });
    assert.ok(legendary.max > epic.max, 'легендарка бьёт боссов сильнее');
  });
});
