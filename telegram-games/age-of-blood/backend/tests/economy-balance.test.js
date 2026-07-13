const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  dailyQuestCrystalTotal,
  f2pDailyCrystalBudget,
  f2pSummonAffordability,
  earlySkillUpgradeAffordability,
} = require('../economy-balance');
const {
  skillUpgradeCost,
  skillUpgradeCostOptions,
  resourceProductionPerHour,
  resourceProductionIncome,
  upgradeCost,
} = require('../economy');
const { simulateSeasonEconomy } = require('../season-economy-simulator');

describe('economy balance', () => {
  it('opens two hero skills immediately and the ultimate by level 10', () => {
    const heroes = require('../../shared/heroes-config.json').heroes;
    for (const hero of heroes) {
      assert.deepEqual(hero.skills.map((skill) => skill.unlockLevel), [1, 1, 5, 10], hero.heroId);
    }
  });

  it('starter production buildings yield 1,000 resources per hour total', () => {
    const buildings = {
      gold_mine: { level: 1 },
      sawmill: { level: 1 },
      quarry: { level: 1 },
      iron_mine: { level: 1 },
    };
    const perSec = resourceProductionIncome(buildings);
    const totalPerHour = Object.values(perSec).reduce((sum, value) => sum + value * 3600, 0);
    assert.equal(Math.round(totalPerHour), 1000);
    assert.equal(resourceProductionPerHour(buildings, 'gold'), 400);
  });

  it('production grows with its building and has an affordable first upgrade', () => {
    const level1 = { gold_mine: { level: 1 } };
    const level2 = { gold_mine: { level: 2 } };
    assert.ok(resourceProductionPerHour(level2, 'gold') > resourceProductionPerHour(level1, 'gold'));
    assert.equal(upgradeCost('gold_mine', 1), 9000);
    assert.ok(upgradeCost('gold_mine', 1) < upgradeCost('kazarma', 1));
  });

  it('daily quests grant 50 crystals total', () => {
    assert.equal(dailyQuestCrystalTotal(), 50);
  });

  it('F2P daily budget supports about 0.8 summons per day', () => {
    const budget = f2pDailyCrystalBudget();
    assert.ok(budget.total >= 75, `expected >=75, got ${budget.total}`);
    assert.equal(budget.quests, 50);
    const summon = f2pSummonAffordability();
    assert.equal(summon.affordable, true);
    assert.ok(summon.summonsPerDay >= 0.75);
  });

  it('first skill upgrade has gold alternative for early levels', () => {
    const early = earlySkillUpgradeAffordability();
    assert.equal(early.firstUpgradeAffordable, true);
    assert.ok(early.firstCrystalUpgradeDays <= 10);
    assert.equal(early.costs[0].crystals, skillUpgradeCost(0));
  });

  it('early skill levels have gold alternative', () => {
    const opts = skillUpgradeCostOptions(0);
    assert.ok(opts.crystals >= 500);
    assert.ok(opts.gold >= 5000);
    assert.equal(skillUpgradeCostOptions(3).gold, undefined);
  });

  it('skill growth is softer than 1.7 curve at level 3', () => {
    assert.ok(skillUpgradeCost(3) < 500 * Math.pow(1.7, 3));
  });

  it('passes all 30-day balance gates across 100 synthetic seasons', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const report = simulateSeasonEconomy({ seed });
      assert.equal(report.population, 50);
      assert.equal(report.passed, true, `seed ${seed}: ${report.gates.filter((gate) => !gate.pass).map((gate) => gate.label).join(', ')}`);
      assert.equal(report.legendSharePct, 4);
      assert.ok(report.cohorts.active.medianLegendaryCraftDay >= 13);
      assert.ok(report.cohorts.active.medianLegendaryCraftDay <= 14);
    }
  });
});
