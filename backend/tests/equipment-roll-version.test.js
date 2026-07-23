const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  ROLL_VERSION,
  rollEquipmentItem,
  normalizeRoll,
  migrateLegacyRoll,
} = require('../equipment-roll');
const { RECIPE_BY_ID, enrichRecipe } = require('../equipment-data');
const { dustPerCard } = require('../economy-features');

const recipe = enrichRecipe(RECIPE_BY_ID.iron_sword);

describe('equipment roll versioning — свежий крафт не мигрируется', () => {
  it('rollEquipmentItem помечает ролл актуальной версией', () => {
    const roll = rollEquipmentItem(recipe);
    assert.equal(roll.v, ROLL_VERSION);
    assert.equal(roll.sharpen, null);
    assert.ok(Array.isArray(roll.props) && roll.props.length > 0);
  });

  it('normalizeRoll возвращает свежий ролл без изменений (статы и power не меняются)', () => {
    const roll = rollEquipmentItem(recipe);
    const before = JSON.parse(JSON.stringify(roll));
    const normalized = normalizeRoll(roll, recipe);
    assert.deepEqual(normalized, before);
    assert.equal(normalized.power, roll.power);
    assert.equal(normalized.migrated, undefined);
  });

  it('normalizeRoll не добавляет фантомную Защиту свежему роллу', () => {
    const roll = rollEquipmentItem(recipe);
    const normalized = normalizeRoll(roll, recipe);
    const defProps = normalized.props.filter((p) => p.key === 'def');
    const beforeDefProps = roll.props.filter((p) => p.key === 'def');
    assert.equal(defProps.length, beforeDefProps.length, 'дублей def после normalize быть не должно');
    assert.equal(normalized.bonus.def || 0, roll.bonus.def || 0);
  });

  it('legacy-ролл без версии мигрируется как раньше', () => {
    // Старый формат: фиксированный bonus без v/sharpen/props.
    const legacy = { bonus: { str: 30, acc: 10 } };
    const migrated = normalizeRoll(legacy, recipe);
    assert.equal(migrated.migrated, true);
    assert.equal(migrated.v, ROLL_VERSION);
    assert.ok(migrated.sharpen && migrated.sharpen.value > 0);
    assert.ok(Array.isArray(migrated.props) && migrated.props.length > 0);
    // Повторная нормализация уже мигрированного ролла — no-op.
    const again = normalizeRoll(migrated, recipe);
    assert.deepEqual(again, migrated);
  });

  it('migrateLegacyRoll помечает результат актуальной версией', () => {
    const migrated = migrateLegacyRoll({ bonus: { str: 12 } }, recipe);
    assert.equal(migrated.v, ROLL_VERSION);
  });
});

describe('dustPerCard — пыль за дубликат героя по tier', () => {
  it('tier 3/4/5/6 даёт 20/25/30/40 пыли, не плоские 15', () => {
    assert.equal(dustPerCard({ tier: 3, maxStars: 5 }), 20);
    assert.equal(dustPerCard({ tier: 4, maxStars: 5 }), 25);
    assert.equal(dustPerCard({ tier: 5, maxStars: 5 }), 30);
    assert.equal(dustPerCard({ tier: 6, maxStars: 5 }), 40);
  });

  it('низкий tier и эпик+ (maxStars>5) — крайние случаи', () => {
    assert.equal(dustPerCard({ tier: 1, maxStars: 5 }), 15);
    assert.equal(dustPerCard({ tier: 2, maxStars: 5 }), 15);
    assert.equal(dustPerCard({ tier: 6, maxStars: 6 }), 0, 'эпики/леги в пыль не конвертируются');
    assert.equal(dustPerCard(null), 15);
  });
});
