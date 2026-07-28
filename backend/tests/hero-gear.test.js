// 1.7.0: персональная экипировка героев (hero.gear). Юнит-тесты чистой логики
// backend/hero-gear.js: форма слотов, валидация владения, «один предмет —
// один герой», замена в занятом слоте, миграция комплекта лорда.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  GEAR_SLOTS,
  ensureHeroGear,
  migrateLordGearV1,
  equipHeroGear,
  unequipHeroGear,
  equippedGearItemIds,
} = require('../hero-gear');
const { CRAFT_RECIPES } = require('../equipment-data');

// Реальные рецепты каталога: iron_sword (weapon), rusty_axe (weapon),
// leather_armor (armor), iron_helm (helm), leather_boots (boots), copper_ring (ring).
function mkUser() {
  return {
    id: 'u1',
    heroes: [{ uid: 'h1' }, { uid: 'h2' }],
    equipmentInventory: ['iron_sword', 'rusty_axe', 'leather_armor'],
    equipmentRolls: {
      iron_sword: { itemUid: 'eq_1', bonus: { atk: 10 } },
      rusty_axe: { itemUid: 'eq_2', bonus: { atk: 12 } },
      leather_armor: { itemUid: 'eq_3', bonus: { hp: 100 } },
    },
  };
}

describe('hero-gear: модель слотов', () => {
  it('слоты — все типы slot каталога кузницы', () => {
    const catalogSlots = [...new Set(CRAFT_RECIPES.map((r) => r.slot))];
    assert.deepEqual([...GEAR_SLOTS].sort(), catalogSlots.sort());
    for (const slot of ['weapon', 'armor', 'helm', 'boots']) {
      assert.ok(GEAR_SLOTS.includes(slot), `нет обязательного слота ${slot}`);
    }
  });

  it('ensureHeroGear разворачивает полную форму с null', () => {
    const user = mkUser();
    ensureHeroGear(user);
    for (const hero of user.heroes) {
      for (const slot of GEAR_SLOTS) {
        assert.equal(hero.gear[slot], null);
      }
    }
  });
});

describe('hero-gear: equip', () => {
  it('надевает предмет на слот по типу рецепта', () => {
    const user = mkUser();
    const r = equipHeroGear(user, 'h1', 'iron_sword');
    assert.equal(r.ok, true);
    assert.equal(r.slot, 'weapon');
    assert.equal(r.replaced, null);
    assert.equal(user.heroes[0].gear.weapon, 'iron_sword');
    assert.deepEqual(equippedGearItemIds(user), ['iron_sword']);
  });

  it('занятый слот → замена, старый предмет возвращается (replaced)', () => {
    const user = mkUser();
    equipHeroGear(user, 'h1', 'iron_sword');
    const r = equipHeroGear(user, 'h1', 'rusty_axe');
    assert.equal(r.ok, true);
    assert.equal(r.replaced, 'iron_sword');
    assert.equal(user.heroes[0].gear.weapon, 'rusty_axe');
    assert.deepEqual(equippedGearItemIds(user), ['rusty_axe'], 'старый меч снова свободен');
  });

  it('предмет на другом герое → 400 GEAR_ITEM_ON_OTHER_HERO', () => {
    const user = mkUser();
    equipHeroGear(user, 'h1', 'iron_sword');
    const r = equipHeroGear(user, 'h2', 'iron_sword');
    assert.equal(r.ok, false);
    assert.equal(r.status, 400);
    assert.equal(r.code, 'GEAR_ITEM_ON_OTHER_HERO');
    assert.equal(r.holderUid, 'h1');
    assert.equal(user.heroes[1].gear.weapon, null, 'второй герой предмет не получил');
  });

  it('тот же предмет тому же герою — идемпотентно (replaced = сам предмет)', () => {
    const user = mkUser();
    equipHeroGear(user, 'h1', 'iron_sword');
    const r = equipHeroGear(user, 'h1', 'iron_sword');
    assert.equal(r.ok, true);
    assert.equal(user.heroes[0].gear.weapon, 'iron_sword');
  });

  it('чужой heroUid → 400 GEAR_HERO_NOT_FOUND', () => {
    const user = mkUser();
    const r = equipHeroGear(user, 'zzz', 'iron_sword');
    assert.equal(r.ok, false);
    assert.equal(r.status, 400);
    assert.equal(r.code, 'GEAR_HERO_NOT_FOUND');
  });

  it('предмет не из рюкзака → 400 GEAR_ITEM_NOT_OWNED', () => {
    const user = mkUser();
    const r = equipHeroGear(user, 'h1', 'iron_helm');
    assert.equal(r.ok, false);
    assert.equal(r.status, 400);
    assert.equal(r.code, 'GEAR_ITEM_NOT_OWNED');
  });

  it('неизвестный предмет → 400 GEAR_UNKNOWN_ITEM, пустой → GEAR_BAD_ITEM', () => {
    const user = mkUser();
    assert.equal(equipHeroGear(user, 'h1', 'no_such_item').code, 'GEAR_UNKNOWN_ITEM');
    assert.equal(equipHeroGear(user, 'h1', null).code, 'GEAR_BAD_ITEM');
  });
});

describe('hero-gear: unequip', () => {
  it('снимает предмет обратно в рюкзак', () => {
    const user = mkUser();
    equipHeroGear(user, 'h1', 'iron_sword');
    const r = unequipHeroGear(user, 'h1', 'weapon');
    assert.equal(r.ok, true);
    assert.equal(r.removed, 'iron_sword');
    assert.equal(user.heroes[0].gear.weapon, null);
    assert.deepEqual(equippedGearItemIds(user), []);
  });

  it('пустой слот → 400 GEAR_SLOT_EMPTY, плохой слот → GEAR_BAD_SLOT', () => {
    const user = mkUser();
    ensureHeroGear(user);
    assert.equal(unequipHeroGear(user, 'h1', 'weapon').code, 'GEAR_SLOT_EMPTY');
    assert.equal(unequipHeroGear(user, 'h1', 'finger').code, 'GEAR_BAD_SLOT');
    assert.equal(unequipHeroGear(user, 'zzz', 'weapon').code, 'GEAR_HERO_NOT_FOUND');
  });
});

describe('hero-gear: ensure вычищает битые ссылки и дубли', () => {
  it('снимает предмет, которого нет в рюкзаке/роллах', () => {
    const user = mkUser();
    user.heroes[0].gear = { weapon: 'iron_sword', armor: 'leather_armor' };
    user.equipmentInventory = ['iron_sword']; // броня «утеряна»
    ensureHeroGear(user);
    assert.equal(user.heroes[0].gear.weapon, 'iron_sword');
    assert.equal(user.heroes[0].gear.armor, null, 'битая ссылка вычищена');
  });

  it('снимает ссылку неизвестного рецепта и чужого слота', () => {
    const user = mkUser();
    user.heroes[0].gear = { weapon: 'no_such', armor: 'iron_sword' };
    ensureHeroGear(user);
    assert.equal(user.heroes[0].gear.weapon, null);
    assert.equal(user.heroes[0].gear.armor, null, 'меч не встаёт в слот брони');
  });

  it('один предмет не живёт на двух героях — дубль вычищается', () => {
    const user = mkUser();
    user.heroes[0].gear = { weapon: 'iron_sword' };
    user.heroes[1].gear = { weapon: 'iron_sword' };
    ensureHeroGear(user);
    assert.equal(user.heroes[0].gear.weapon, 'iron_sword', 'первый носитель сохраняет');
    assert.equal(user.heroes[1].gear.weapon, null, 'дубль снят');
  });
});

describe('hero-gear: миграция комплекта лорда (gearMigratedV1)', () => {
  it('обнуляет user.equipped, предметы остаются в рюкзаке, флаг одноразовый', () => {
    const user = mkUser();
    user.equipped = { weapon: 'iron_sword', armor: 'leather_armor' };
    const done = migrateLordGearV1(user);
    assert.equal(done, true);
    assert.deepEqual(user.equipped, {});
    assert.equal(user.gearMigratedV1, true);
    assert.deepEqual(
      user.equipmentInventory.sort(),
      ['iron_sword', 'leather_armor', 'rusty_axe'].sort(),
      'предметы не потеряны — они и так в рюкзаке',
    );
    assert.equal(migrateLordGearV1(user), false, 'повторный вызов — no-op');
  });
});
