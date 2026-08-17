// Старые вещи подтягиваются к актуальным диапазонам (2.0.21).
//
// Жалоба владельца: «в старых шмотках значение защиты не изменилось». Сетку
// роллов поднимали дважды — сначала общие значения, потом отдельно защиту
// (множитель 1.9) — а нормализация трогала ролл только при смене версии
// формата. Версия не менялась, поэтому вещь, скованная до правок, навсегда
// оставалась по старым числам: тот же предмет у двух игроков давал разное.
//
// Три вещи, которые здесь важно удержать: пересчёт происходит, он сохраняет
// удачу ролла и он не повторяется при каждой загрузке профиля.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  ROLL_VERSION, normalizeRoll, rollEquipmentItem, RARITY_FLAT_RANGE, DEF_VALUE_BONUS,
} = require('../equipment-roll');

const RECIPE = { rarity: 'legendary', color: 'red', id: 'test_legendary' };

/** Легендарка старого образца: формат уже v4, значения — по прежней сетке. */
function oldItem(props) {
  return {
    itemUid: 'eq_old_test',
    v: 4,
    sharpen: null,
    specialProp: null,
    bonus: {},
    meta: {},
    power: 0,
    props,
  };
}

const clone = (v) => JSON.parse(JSON.stringify(v));

describe('старые роллы v4 подтягиваются к текущим диапазонам', () => {
  it('защита старой легендарки доходит до нынешней сетки', () => {
    const item = oldItem([
      { key: 'def', label: 'Защита', value: 420, min: 300, max: 420, primary: true, quality: 'high', display: '+420' },
    ]);
    const out = normalizeRoll(clone(item), RECIPE);
    const def = out.props.find((p) => p.key === 'def');
    const [min, max] = RARITY_FLAT_RANGE.legendary.primary;
    assert.equal(def.min, Math.round(min * DEF_VALUE_BONUS), 'нижняя граница защиты устарела');
    assert.equal(def.max, Math.round(max * DEF_VALUE_BONUS), 'верхняя граница защиты устарела');
    assert.ok(def.value > 420, `защита осталась на старом значении (${def.value})`);
    assert.equal(out.v, ROLL_VERSION, 'версия ролла не обновилась — пересчёт пойдёт по кругу');
  });

  it('удача ролла сохраняется: максимум остаётся максимумом, минимум — минимумом', () => {
    const item = oldItem([
      { key: 'atk', label: 'Атака', value: 330, min: 230, max: 330, primary: true, quality: 'high', display: '+330' },
      { key: 'hp', label: 'Здоровье', value: 200, min: 200, max: 300, primary: false, quality: 'low', display: '+200' },
    ]);
    const out = normalizeRoll(clone(item), RECIPE);
    const atk = out.props.find((p) => p.key === 'atk');
    const hp = out.props.find((p) => p.key === 'hp');
    assert.equal(atk.value, atk.max, 'идеальный ролл обязан остаться идеальным');
    assert.equal(hp.value, hp.min, 'неудачный ролл не должен превратиться в удачный');
    assert.equal(atk.quality, 'high');
    assert.equal(hp.quality, 'low');
  });

  it('пересчёт не повторяется при каждой загрузке профиля', () => {
    // Нормализация идёт на каждом чтении профиля. Если пересчёт не одноразовый,
    // значения растут сами по себе — это уже не починка, а бесконечный буст.
    const item = oldItem([
      { key: 'def', label: 'Защита', value: 380, min: 300, max: 420, primary: true, quality: 'mid', display: '+380' },
    ]);
    const first = normalizeRoll(clone(item), RECIPE);
    const second = normalizeRoll(clone(first), RECIPE);
    assert.deepEqual(second.props, first.props, 'второй проход изменил значения');
    assert.equal(second.power, first.power);
  });

  it('свежий крафт пересчёт не задевает', () => {
    const fresh = rollEquipmentItem(RECIPE);
    const out = normalizeRoll(clone(fresh), RECIPE);
    assert.equal(fresh.v, ROLL_VERSION);
    assert.deepEqual(out.props, fresh.props, 'только что скованная вещь не должна меняться');
  });

  it('подпись значения совпадает с самим значением', () => {
    // Расхождение подписи и числа — та же природа, что и жалоба про защиту:
    // игрок читает одно, получает другое.
    const item = oldItem([
      { key: 'def', label: 'Защита', value: 380, min: 300, max: 420, primary: true, quality: 'mid', display: '+380' },
    ]);
    const out = normalizeRoll(clone(item), RECIPE);
    for (const p of out.props) {
      if (p.isPercent) continue;
      assert.equal(p.display, `+${p.value}`, `${p.key}: подпись «${p.display}» против значения ${p.value}`);
    }
  });
});
