const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  ROLL_VERSION,
  rollEquipmentItem,
  normalizeRoll,
  migrateLegacyRoll,
} = require('../equipment-roll');
const { RECIPE_BY_ID, enrichRecipe } = require('../equipment-data');
const { dustPerCard, duplicateOverflowDust } = require('../economy-features');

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

  // 1.9.1: любой ролл старше v3 переезжает на проценты. Пересчитать старые
  // плоские значения «как есть» нельзя — они роллились от reqLevel предмета и
  // процентного смысла не имеют, поэтому предмет перекатывается заново, но
  // ДЕТЕРМИНИРОВАННО (сид — itemUid): один и тот же предмет всегда даёт один и
  // тот же результат, повторная загрузка профиля его не меняет.
  it('legacy-ролл без версии переезжает на актуальный формат', () => {
    const legacy = { itemUid: 'eq_legacy_1', bonus: { str: 30, acc: 10 } };
    const migrated = normalizeRoll(legacy, recipe);
    assert.equal(migrated.v, ROLL_VERSION);
    assert.ok(Array.isArray(migrated.props) && migrated.props.length > 0);
    // 2.0.18: ВСЕ свойства — значения, процентов не осталось совсем.
    assert.ok(migrated.props.every((p) => p.isPercent === false),
      'после миграции свойства должны быть в значениях');
    assert.equal(migrated.sharpen, null);
    // Повторная нормализация уже мигрированного ролла — no-op.
    assert.deepEqual(normalizeRoll(migrated, recipe), migrated);
  });

  it('миграция детерминирована: тот же предмет — тот же результат', () => {
    const legacy = () => ({ itemUid: 'eq_legacy_same', bonus: { str: 30 } });
    assert.deepEqual(
      normalizeRoll(legacy(), recipe).props,
      normalizeRoll(legacy(), recipe).props,
    );
  });

  it('migrateLegacyRoll помечает результат актуальной версией', () => {
    const migrated = migrateLegacyRoll({ bonus: { str: 12 } }, recipe);
    assert.equal(migrated.v, ROLL_VERSION);
  });

  it('ролл без версии переезжает на проценты и получает актуальную версию', () => {
    // Так выглядел крафт между 1.4.2 и 1.4.9: версия ещё не проставлялась.
    const roll = rollEquipmentItem(recipe);
    delete roll.v;
    const normalized = normalizeRoll(roll, recipe);
    assert.equal(normalized.v, ROLL_VERSION);
    // 2.0.18: процентов не осталось совсем — свойства только в значениях.
    // Прежний ассерт («крит — исключение») падал через раз: он срабатывал лишь
    // когда крит не выпадал в ролле.
    assert.ok(normalized.props.every((p) => p.isPercent === false));
    assert.equal(normalized.migratedFrom, 1, 'помечаем, откуда переехали');
    // Второй прогон уже ничего не меняет.
    assert.deepEqual(normalizeRoll(normalized, recipe), normalized);
  });

  it('окно 1.4.2–1.4.9: нет фантомной Защиты и дублей def ({int:58,def:36} не превращается в {int:58,def:54})', () => {
    const windowRoll = {
      itemUid: 'eq_1_4_9_window',
      sharpen: null,
      props: [
        { key: 'int', label: 'Интеллект', value: 58, isPercent: false, tier: 'normal', display: '+58' },
        { key: 'def', label: 'Защита', value: 36, isPercent: false, tier: 'normal', display: '+36' },
      ],
      specialProp: null,
      bonus: { int: 58, def: 36 },
      meta: { critDamage: 0, attackSpeed: 0, finalDamage: 0, damageAbsorb: 0, goldFind: 0, xpBoost: 0, lifesteal: 0 },
      power: 460,
    };
    const normalized = normalizeRoll(windowRoll, recipe);
    assert.equal(normalized.v, ROLL_VERSION);
    // 1.9.1: плоские значения окна 1.4.x тоже переезжают на проценты — иначе
    // старые вещи остались бы кратно сильнее новых.
    assert.ok(normalized.props.every((p) => p.isPercent === (p.key === 'crit')));
    assert.equal(normalized.props.filter((p) => p.key === 'def').length <= 1, true, 'дублей def быть не должно');
    assert.deepEqual(normalized.bonus, {}, 'плоский бонус больше не хранится — считается от носителя');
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

describe('duplicateOverflowDust — пыль за дубликат при полном рюкзаке', () => {
  it('обычные герои — как dustPerCard', () => {
    assert.equal(duplicateOverflowDust({ tier: 3, maxStars: 5 }), 20);
    assert.equal(duplicateOverflowDust({ tier: 6, maxStars: 5 }), 40);
  });

  it('эпик+/легендарный дубликат (maxStars>5) не пропадает бесплатно — 25/30/40 по tier', () => {
    assert.equal(duplicateOverflowDust({ tier: 4, maxStars: 6 }), 25);
    assert.equal(duplicateOverflowDust({ tier: 5, maxStars: 6 }), 30);
    assert.equal(duplicateOverflowDust({ tier: 6, maxStars: 6 }), 40);
    assert.ok(duplicateOverflowDust({ tier: 6, maxStars: 6 }) > 0, 'нулевая компенсация недопустима');
  });
});
