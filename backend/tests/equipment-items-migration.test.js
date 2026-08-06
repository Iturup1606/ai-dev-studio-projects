// Переезд снаряжения на экземпляры (1.9.71).
//
// Раньше ключом был recipeId: предмет физически один на рецепт, и крафт отвечал
// «Такой предмет уже создан». Теперь ключ — itemUid, а рецепт живёт в ролле.
//
// Миграция трогает ЖИВЫЕ профили, поэтому тесты держат главное: ничего не
// теряется (инвентарь, роллы, уровни ковки, надетое, рюкзак), повторный прогон
// ничего не портит, и два одинаковых меча спокойно лежат рядом.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  migrateEquipmentToUids, recipeIdOf, recipeOf, ownedItems, newItemUid,
} = require('../equipment-items');
const { CRAFT_RECIPES } = require('../equipment-data');

const SWORD = CRAFT_RECIPES.find((r) => r.slot === 'weapon');
const RING = CRAFT_RECIPES.find((r) => r.slot === 'ring');

function legacyUser() {
  return {
    equipmentInventory: [SWORD.id, RING.id],
    equipmentRolls: {
      [SWORD.id]: { itemUid: 'eq_old_sword', v: 3, props: [{ key: 'atk', value: 40 }] },
      [RING.id]: { v: 3, props: [{ key: 'hp', value: 20 }] }, // ролл без uid
    },
    forgeLevels: { [SWORD.id]: 4 },
    backpackItems: { [`equip:${SWORD.id}`]: 1, [`equip:${RING.id}`]: 1, 'card:h1': 2 },
    heroes: [{ uid: 'h1', gear: { weapon: SWORD.id, ring: RING.id, helm: null } }],
  };
}

describe('миграция профиля на экземпляры', () => {
  it('инвентарь переезжает на uid, ни один предмет не теряется', () => {
    const user = legacyUser();
    assert.equal(migrateEquipmentToUids(user), true);
    assert.equal(user.equipmentInventory.length, 2);
    assert.equal(user.equipmentInventory.includes(SWORD.id), false, 'ключ-рецепт остаться не должен');
    const recipes = ownedItems(user).map((i) => i.recipeId).sort();
    assert.deepEqual(recipes, [SWORD.id, RING.id].sort());
  });

  it('uid берётся из самого ролла, если он там был', () => {
    const user = legacyUser();
    migrateEquipmentToUids(user);
    assert.ok(user.equipmentInventory.includes('eq_old_sword'), 'старый uid должен сохраниться');
  });

  it('ролл без uid получает новый, а не теряется', () => {
    const user = legacyUser();
    migrateEquipmentToUids(user);
    const ring = ownedItems(user).find((i) => i.recipeId === RING.id);
    assert.ok(ring, 'кольцо должно остаться');
    assert.ok(ring.itemUid.startsWith('eq_'));
    assert.deepEqual(ring.roll.props, [{ key: 'hp', value: 20 }]);
  });

  it('уровень ковки переезжает вместе с предметом', () => {
    const user = legacyUser();
    migrateEquipmentToUids(user);
    assert.equal(user.forgeLevels.eq_old_sword, 4);
    assert.equal(user.forgeLevels[SWORD.id], undefined, 'ключ-рецепт не должен остаться');
  });

  it('надетые предметы остаются надетыми', () => {
    const user = legacyUser();
    migrateEquipmentToUids(user);
    const hero = user.heroes[0];
    assert.equal(hero.gear.weapon, 'eq_old_sword');
    assert.ok(user.equipmentInventory.includes(hero.gear.ring), 'ссылка кольца должна вести в инвентарь');
    assert.equal(recipeOf(user, hero.gear.ring).id, RING.id);
  });

  it('рюкзак переключается на те же ключи', () => {
    const user = legacyUser();
    migrateEquipmentToUids(user);
    for (const itemUid of user.equipmentInventory) {
      assert.equal(user.backpackItems[`equip:${itemUid}`], 1, `в рюкзаке нет ${itemUid}`);
    }
    assert.equal(user.backpackItems[`equip:${SWORD.id}`], undefined, 'старый ключ должен уйти');
    assert.equal(user.backpackItems['card:h1'], 2, 'карты героев миграция не трогает');
  });

  it('повторный прогон ничего не меняет', () => {
    const user = legacyUser();
    migrateEquipmentToUids(user);
    const snapshot = JSON.stringify(user);
    assert.equal(migrateEquipmentToUids(user), false, 'второй раз мигрировать нечего');
    assert.equal(JSON.stringify(user), snapshot);
  });

  it('пустой профиль переживает миграцию', () => {
    const user = { heroes: [] };
    migrateEquipmentToUids(user);
    assert.deepEqual(user.equipmentInventory, []);
    assert.deepEqual(user.equipmentRolls, {});
  });

  it('мусор в инвентаре отбрасывается, остальное сохраняется', () => {
    const user = legacyUser();
    user.equipmentInventory.push('нет_такого_рецепта');
    migrateEquipmentToUids(user);
    assert.equal(user.equipmentInventory.length, 2);
  });
});

describe('два одинаковых предмета', () => {
  it('лежат рядом и различаются роллами', () => {
    const a = newItemUid();
    const b = `${a}_second`;
    const user = {
      equipmentInventory: [a, b],
      equipmentRolls: {
        [a]: { itemUid: a, recipeId: SWORD.id, props: [{ key: 'atk', value: 30 }] },
        [b]: { itemUid: b, recipeId: SWORD.id, props: [{ key: 'atk', value: 55 }] },
      },
      equipUidMigrated: true,
      heroes: [],
    };
    const items = ownedItems(user);
    assert.equal(items.length, 2);
    assert.deepEqual(items.map((i) => i.recipeId), [SWORD.id, SWORD.id]);
    assert.notEqual(items[0].roll.props[0].value, items[1].roll.props[0].value);
  });

  it('рецепт опознаётся и по uid, и по старому ключу', () => {
    const user = {
      equipmentRolls: { eq_1: { recipeId: SWORD.id } },
    };
    assert.equal(recipeIdOf(user, 'eq_1'), SWORD.id);
    assert.equal(recipeIdOf(user, SWORD.id), SWORD.id, 'старый ключ ещё должен пониматься');
    assert.equal(recipeIdOf(user, 'мусор'), null);
  });
});
