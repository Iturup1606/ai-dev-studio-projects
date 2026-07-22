const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../buildings-progression');
const { rolloverUserSeason } = require('../game-season');

test('сумма очков по всем зданиям ровно 184 000', () => {
  const total = B.BUILDING_IDS.reduce((s, id) => s + B.prosperityOfBuilding(id, B.MAX_BUILDING_LEVEL), 0);
  assert.equal(total, B.PROSPERITY_TOTAL);
  assert.equal(total, 184000);
});

test('очки распределены НЕравномерно: замок даёт больше всех', () => {
  const byId = B.BUILDING_IDS
    .map((id) => ({ id, p: B.prosperityOfBuilding(id, 20) }))
    .sort((a, b) => b.p - a.p);
  assert.equal(byId[0].id, 'castle');
  // разброс между самым щедрым и самым скромным зданием ощутимый
  assert.ok(byId[0].p > byId[byId.length - 1].p * 3);
});

test('внутри здания поздние уровни дороже и ценнее ранних', () => {
  for (const id of B.BUILDING_IDS) {
    assert.ok(B.prosperityForLevel(id, 20) > B.prosperityForLevel(id, 2), `${id}: очки`);
    const c2 = Object.values(B.upgradeCostFor(id, 2)).reduce((a, b) => a + b, 0);
    const c20 = Object.values(B.upgradeCostFor(id, 20)).reduce((a, b) => a + b, 0);
    assert.ok(c20 > c2 * 100, `${id}: цена растёт круто`);
  }
});

test('цена всегда в двух ресурсах и никогда в золоте', () => {
  for (const id of B.BUILDING_IDS) {
    for (let lv = 2; lv <= 20; lv += 1) {
      const cost = B.upgradeCostFor(id, lv);
      const keys = Object.keys(cost);
      assert.equal(keys.length, 2, `${id} ур.${lv}`);
      assert.ok(!keys.includes('gold'), `${id}: золото не участвует`);
      assert.ok(keys.every((k) => ['wood', 'stone', 'iron'].includes(k)), `${id}: только дерево/камень/железо`);
    }
  }
});

test('алтаря нет в прогрессии — он не улучшается', () => {
  assert.ok(!B.BUILDING_IDS.includes('altar'));
  assert.equal(B.upgradeCostFor('altar', 2), null);
});

test('выше 20 уровня улучшений нет', () => {
  assert.equal(B.upgradeCostFor('castle', 21), null);
  assert.equal(B.prosperityForLevel('castle', 21), 0);
  assert.equal(B.prosperityOfBuilding('castle', 99), B.prosperityOfBuilding('castle', 20));
});

test('очки считаются из уровней зданий', () => {
  const u = { castleLevel: 5, buildings: { akademiya: { level: 3 }, sawmill: { level: 7 } } };
  const expected = B.prosperityOfBuilding('castle', 5)
    + B.prosperityOfBuilding('institute', 3)
    + B.prosperityOfBuilding('sawmill', 7);
  assert.equal(B.calcProsperity(u), expected);
});

test('смена сезона обнуляет здания, ресурсы и очки', () => {
  const u = {
    gameSeasonId: 'gs0',
    castleLevel: 12,
    buildings: { akademiya: { level: 9 }, sawmill: { level: 14 } },
    resources: { gold: 900000, wood: 800000, stone: 700000, iron: 600000, crystals: 500 },
    purchasedCrystalsBalance: 200,
    heroes: [{ uid: 'h', level: 44, skills: [] }],
    materials: { iron_ore: 300 },
  };
  const before = B.calcProsperity(u);
  assert.ok(before > 0);
  rolloverUserSeason(u, Date.now());

  assert.equal(u.castleLevel, 1);
  assert.equal(u.buildings.sawmill.level, 1);
  assert.equal(B.calcProsperity(u), 0, 'очки обнулились вместе с уровнями');
  assert.equal(u.resources.wood, 6000);
  assert.equal(u.resources.stone, 4500);
  assert.equal(u.resources.iron, 0);
  assert.equal(u.resources.gold, 12000);
  // Алмазы больше не сгорают: сохраняется весь баланс (заработанные + купленные).
  assert.equal(u.resources.crystals, 500, 'алмазы не сгорают при ролловере');
  assert.equal(u.heroes[0].level, 44, 'герои не сбрасываются');
  assert.equal(u.materials.iron_ore, 300, 'материалы остаются');
});
