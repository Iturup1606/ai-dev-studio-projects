const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  dailyQuestCrystalTotal,
  f2pDailyCrystalBudget,
  f2pSummonAffordability,
  earlySkillUpgradeAffordability,
} = require('../economy-balance');
const { skillUpgradeCost, skillUpgradeCostOptions } = require('../economy');

describe('economy balance', () => {
  it('daily quests grant 85 crystals total', () => {
    assert.equal(dailyQuestCrystalTotal(), 85);
  });

  it('F2P daily budget supports ~1 summon per day', () => {
    const budget = f2pDailyCrystalBudget();
    assert.ok(budget.total >= 100, `expected >=100, got ${budget.total}`);
    assert.equal(budget.quests, 85);
    const summon = f2pSummonAffordability();
    assert.equal(summon.affordable, true);
    assert.ok(summon.summonsPerDay >= 0.75);
  });

  it('first skill upgrade has gold alternative for early levels', () => {
    const early = earlySkillUpgradeAffordability();
    assert.equal(early.firstUpgradeAffordable, true);
    assert.ok(early.firstCrystalUpgradeDays <= 6);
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
});
