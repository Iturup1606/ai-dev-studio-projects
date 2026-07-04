#!/usr/bin/env node
/** Smoke tests for resource validation helpers and upgrade cost keys. */
const assert = require('assert');
const {
  normalizeResourceKey,
  normalizeUserResources,
  findMissingResource,
  insufficientCostError,
  unknownResourceTypeError,
  canPayCost,
} = require('../backend/resources');
const { CRAFT_RECIPES } = require('../backend/equipment-data');
const { BUILDINGS_META } = require('../backend/economy');

let passed = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  passed += 1;
}

ok(normalizeResourceKey('crystal') === 'crystals', 'crystal → crystals');
ok(normalizeResourceKey('ore') === 'iron', 'ore → iron');
ok(normalizeResourceKey('food') === null, 'food is not spendable');
ok(normalizeResourceKey('bogus') === null, 'unknown key rejected');

const user = { resources: { gold: 5000, wood: 5000, stone: 5000 } };
normalizeUserResources(user);
ok(user.resources.crystals === 0, 'crystals initialized to 0');
ok(!canPayCost(user, { crystals: 100 }), 'cannot pay crystals when 0');
ok(findMissingResource(user, { crystals: 100 })?.key === 'crystals', 'missing crystals detected');

const err = insufficientCostError(user, { gold: 100, wood: 50, crystals: 200 });
ok(err.includes('алмазов') && err.includes('200'), 'detailed craft error mentions crystals');

ok(unknownResourceTypeError('food').includes('Неизвестный'), 'territory unknown in Russian');

const valid = new Set(['gold', 'wood', 'stone', 'crystals']);
for (const r of CRAFT_RECIPES) {
  for (const k of Object.keys(r.cost)) {
    ok(valid.has(k), `recipe ${r.id} cost key ${k} is valid`);
  }
}

for (const [id, meta] of Object.entries(BUILDINGS_META)) {
  ok(normalizeResourceKey(meta.resource), `building ${id} resource ${meta.resource} valid`);
}

const {
  researchCost,
  upgradeCost,
  castleUpgradeCost,
  heroLevelUpCost,
  skillUpgradeCost,
  amuletUpgradeCost,
  territoryExpandCost,
  backpackExpandCost,
} = require('../backend/economy');

ok(researchCost({}, 0) === 5000, 'institute tier 1 = 5k');
ok(researchCost({}, 1) === 15000, 'institute tier 2 = 15k');
ok(researchCost({}, 4) === 405000, 'institute tier 5 = 405k');
ok(upgradeCost('kazarma', 1) === 5000, 'building L1 upgrade = 5k');
ok(castleUpgradeCost(1) === 10000, 'castle L1→2 = 10k');
ok(heroLevelUpCost(1) === 4000, 'hero level 1→2 ≈ 4k gold');
ok(skillUpgradeCost(0) === 500, 'skill L0→1 = 500 crystals');
ok(amuletUpgradeCost({}, 0) === 5000, 'amulet L0→1 = 5k gold');
ok(territoryExpandCost(2) === 10000, 'territory slot 3 = 10k');
ok(backpackExpandCost(40) === 500, 'backpack first expand = 500 crystals');

const ironSword = CRAFT_RECIPES.find(r => r.id === 'iron_sword');
const gearTotal = Object.values(ironSword.cost).reduce((a, b) => a + b, 0);
ok(gearTotal === 25000, 'common gear base total = 25k');

console.log(`✅ ${passed} resource validation checks passed`);
