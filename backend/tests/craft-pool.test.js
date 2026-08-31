// Кузница «случайный предмет 1 из 3» (1.9.0).
//
// Экран крафта переехал на концепт-макет: слот снизу, редкость слева, три
// кандидата вокруг руны, кнопка кует СЛУЧАЙНОГО из них. Здесь проверяется то,
// на чём такая механика ломается: цена пула, исключение уже скованных вещей и
// то, что роут действительно закрыт уровнем кузницы и берёт цену пула, а не
// цену конкретного предмета.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  RANDOM_CRAFT_SLOTS, RANDOM_CRAFT_RARITIES, craftGroup, craftPool, poolCost, poolMaterials,
} = require('../craft-pool');
const { CRAFT_RECIPES } = require('../equipment-data');

describe('пул случайного крафта', () => {
  it('каталог даёт ровно 3 кандидата на каждую пару слот+редкость', () => {
    for (const slot of RANDOM_CRAFT_SLOTS) {
      for (const rarity of RANDOM_CRAFT_RARITIES) {
        const group = craftGroup(CRAFT_RECIPES, slot, rarity);
        assert.equal(group.length, 3, `${slot}/${rarity}: макет рассчитан на 3 предмета`);
      }
    }
  });

  // 1.9.71 (решение владельца): ограничение «предмет уже есть» снято — мечей
  // можно ковать сколько угодно, поэтому пул больше не режется по инвентарю.
  it('уже скованный предмет остаётся в пуле — дубли разрешены', () => {
    const group = craftGroup(CRAFT_RECIPES, 'weapon', 'common');
    const pool = craftPool(CRAFT_RECIPES, 'weapon', 'common', [group[0].id]);
    assert.equal(pool.length, group.length);
    assert.ok(pool.some((r) => r.id === group[0].id), 'повторная ковка должна быть доступна');
  });

  it('пул не пустеет, даже когда скованы все три', () => {
    const group = craftGroup(CRAFT_RECIPES, 'ring', 'rare');
    const owned = group.map((r) => r.id);
    assert.equal(craftPool(CRAFT_RECIPES, 'ring', 'rare', owned).length, group.length);
  });

  it('цена пула — среднее по кандидатам вверх, а не минимум и не максимум', () => {
    const pool = [
      { cost: { gold: 100, stone: 10 } },
      { cost: { gold: 200, stone: 20 } },
      { cost: { gold: 301, stone: 30 } },
    ];
    assert.deepEqual(poolCost(pool), { gold: 201, stone: 20 });
  });

  // 1.9.0: цена внутри редкости плоская, поэтому ковка второй и третьей
  // легендарки стоит ровно столько же — на это и жаловались игроки.
  it('цена не растёт после того, как один предмет уже скован', () => {
    const group = craftGroup(CRAFT_RECIPES, 'weapon', 'legendary');
    const full = poolCost(craftPool(CRAFT_RECIPES, 'weapon', 'legendary', []));
    const afterOne = poolCost(craftPool(CRAFT_RECIPES, 'weapon', 'legendary', [group[0].id]));
    const afterTwo = poolCost(craftPool(CRAFT_RECIPES, 'weapon', 'legendary', [group[0].id, group[1].id]));
    assert.deepEqual(afterOne, full, 'вторая легендарка стоит столько же');
    assert.deepEqual(afterTwo, full, 'третья — тоже');
    // 2.0.23: ресурсов в ковке нет совсем — плата это рубины и материалы.
    assert.deepEqual(full, {}, 'мягких ресурсов и алмазов в цене нет');
    const { poolRubies, poolMaterials } = require('../craft-pool');
    assert.equal(poolRubies(craftPool(CRAFT_RECIPES, 'weapon', 'legendary', [group[0].id])), 2000);
    assert.equal(poolMaterials(group).boss_heart, 8);
  });

  it('цена пула = цене предмета, когда все предметы редкости стоят одинаково', () => {
    const group = craftGroup(CRAFT_RECIPES, 'ring', 'epic');
    assert.deepEqual(poolCost(group), group[0].cost);
  });

  it('пустой пул стоит пусто (нет деления на ноль)', () => {
    assert.deepEqual(poolCost([]), {});
  });

  it('материалы берём максимумом по пулу — недоплатить нельзя', () => {
    const pool = [
      { materials: { boss_heart: 2 } },
      { materials: { boss_heart: 5, dragon_shard: 1 } },
      {},
    ];
    assert.deepEqual(poolMaterials(pool), { boss_heart: 5, dragon_shard: 1 });
  });
});

describe('роут /api/equipment/craft-random', () => {
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const idx = SRC.indexOf("app.post('/api/equipment/craft-random'");
  const route = SRC.slice(idx, idx + 5400);

  it('роут зарегистрирован', () => {
    assert.ok(idx > 0, 'роут должен существовать');
  });

  it('закрыт уровнем кузницы по редкости', () => {
    assert.match(route, /CRAFT_RARITY_FORGE_LVL\[rarity\]/);
    assert.match(route, /FORGE_RARITY_LOCKED/);
  });

  it('берёт цену пула со скидкой кузницы, а не цену предмета', () => {
    assert.match(route, /applyCraftCost\(poolCost\(pool\), discount\)/);
  });

  it('пул строится с учётом инвентаря игрока', () => {
    assert.match(route, /craftPool\(CRAFT_RECIPES, slot, rarity, user\.equipmentInventory\)/);
  });

  it('пустой пул отдаёт понятный код, а не 500', () => {
    assert.match(route, /CRAFT_POOL_EMPTY/);
  });

  it('списание идёт через chargeResources (дедуп + аудит)', () => {
    assert.match(route, /ac\.chargeResources\(user, cost/);
  });

  it('камень верной руки проверяется ДО любых списаний', () => {
    // Раньше 400 LUCK_STONE_MISSING приходил ПОСЛЕ charge/материалов/рубинов —
    // игрок без камня платил за крафт, который даже не начался.
    const checkIdx = route.indexOf('LUCK_STONE_MISSING');
    const chargeIdx = route.indexOf('ac.chargeResources');
    assert.ok(checkIdx > 0 && chargeIdx > 0, 'обе метки должны быть в роуте');
    assert.ok(checkIdx < chargeIdx, 'проверка камня обязана стоять раньше chargeResources');
  });

  it('ответ провала ковки несёт, ЧТО сгорело (карточка неудачи на фронте)', () => {
    // Игрок видел пустой экран и не понимал, куда делись рубины (аудит 31.08).
    assert.match(route, /failed: true/);
    assert.match(route, /rubiesPaid: rubyCost/);
    assert.match(route, /materialsPaid: craftMaterials/);
  });

  it('кровавые рубины проверяются ДО списаний и потом снимаются', () => {
    // 2.0.23: рубины нужны каждой ковке. Проверка обязана стоять раньше
    // chargeResources и payMaterials — иначе при нехватке рубинов ресурсы и
    // материалы уже сгорели бы, а предмета игрок не получил.
    // Цена — со скидкой кузницы (BUG-5): раньше скидка применялась только к
    // пустому GEAR_FLAT_COST, и рубины списывались полностью.
    assert.match(route, /const rubyCost = Math\.max\(0, Math\.round\(poolRubies\(pool\) \* \(1 - discount\)\)\)/);
    assert.match(route, /CRAFT_NEED_RUBIES/);
    assert.match(route, /payRubies\(user, rubyCost\)/);
    assert.ok(
      route.indexOf('canPayRubies') < route.indexOf('ac.chargeResources'),
      'проверка рубинов должна идти до списания ресурсов',
    );
  });

  it('слот и редкость валидируются по белому списку', () => {
    assert.match(route, /RANDOM_CRAFT_SLOTS\.includes\(slot\)/);
    assert.match(route, /RANDOM_CRAFT_RARITIES\.includes\(rarity\)/);
  });
});
