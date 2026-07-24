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
} = require('../economy');
const { simulateSeasonEconomy } = require('../season-economy-simulator');

describe('economy balance', () => {
  it('opens two hero skills immediately and the ultimate by level 10', () => {
    const heroes = require('../../shared/heroes-config.json').heroes;
    for (const hero of heroes) {
      assert.deepEqual(hero.skills.map((skill) => skill.unlockLevel), [1, 1, 5, 10], hero.heroId);
    }
  });

  it('starter production buildings yield 12,000 resources per hour total', () => {
    const buildings = {
      gold_mine: { level: 1 },
      sawmill: { level: 1 },
      quarry: { level: 1 },
      iron_mine: { level: 1 },
    };
    const perSec = resourceProductionIncome(buildings);
    const totalPerHour = Object.values(perSec).reduce((sum, value) => sum + value * 3600, 0);
    assert.equal(Math.round(totalPerHour), 12000);
    assert.equal(resourceProductionPerHour(buildings, 'gold'), 3000);
  });

  it('production grows with its building and has an affordable first upgrade', () => {
    const level1 = { gold_mine: { level: 1 } };
    const level2 = { gold_mine: { level: 2 } };
    assert.ok(resourceProductionPerHour(level2, 'gold') > resourceProductionPerHour(level1, 'gold'));
    // 1.4.2: цена апгрейда добывающих зданий считается в buildings-progression
    // (карта города); старая кривая в economy.js удалена как мёртвая.
    const BP = require('../buildings-progression');
    const first = BP.upgradeCostFor('gold_mine', 2);
    const total = Object.values(first || {}).reduce((a, b) => a + b, 0);
    // 1.5.8: цены зданий ×7 (COST_SCALE) под доход 3000/ч. Первый апгрейд ~40k
    // при доходе стройресурсов 6000/ч — по-прежнему берётся за считанные часы.
    assert.ok(total > 0 && total < 60000, `first upgrade total ${total} should stay affordable`);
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
    // 1.4.2: золотая альтернатива подорожала ×12 → ×120 (ур.0 = 60 000🪙),
    // но НЕ удалена — ранние уровни навыков доступны за мягкую валюту.
    assert.equal(opts.gold, 60000);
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
      // Гейт застройки 1.4.2: 100% улучшений недостижимо, коридор по когортам.
      for (const cohort of Object.values(report.cohorts)) {
        assert.ok(cohort.medianBuildingUpgradesPct < 100, `seed ${seed}: ${cohort.label} достиг 100% улучшений зданий`);
      }
      assert.ok(report.cohorts.newcomer.medianBuildingUpgradesPct >= 10, `seed ${seed}: новичок <10% улучшений`);
      assert.ok(report.cohorts.regular.medianBuildingUpgradesPct <= 85, `seed ${seed}: обычный F2P >85% улучшений`);
    }
  });
});

// The crystal share of gear crafting is a deliberate compromise: ×2 below the
// original .004/.008/.012 (epic/legendary were a paywall at the 200💎/day cap),
// but NOT the ×5 cut proposed in 1.1.9 — at ×5 crystals stop being a barrier and
// devalue the shop's diamond packs. Server is the only source of truth: the client
// never computes craft cost.
describe('gear crafting — crystal share (economy compromise)', () => {
  const { gearCraftCost } = require('../economy');
  const { CRAFT_RECIPES } = require('../equipment-data');

  const firstOf = (rarity) => CRAFT_RECIPES.find((r) => r.rarity === rarity);

  it('crystal cost per rarity is the agreed compromise (2× cheaper, not 5×)', () => {
    assert.equal(gearCraftCost(firstOf('common'), 0).crystals, undefined, 'common costs no crystals');
    assert.equal(gearCraftCost(firstOf('rare'), 0).crystals, 130);
    assert.equal(gearCraftCost(firstOf('epic'), 0).crystals, 500);
    assert.equal(gearCraftCost(firstOf('legendary'), 0).crystals, 1500);
  });

  it('costs stay roughly half of the pre-1.1.9 values (not a fifth)', () => {
    // Old: rare ~260, epic ~1000, legendary ~3000.
    const legendary = gearCraftCost(firstOf('legendary'), 0).crystals;
    assert.ok(legendary > 3000 / 5 * 1.5, `legendary ${legendary} must not collapse to the ×5 cut (~600)`);
    assert.ok(legendary <= 3000 / 2, `legendary ${legendary} must be at most half of the old 3000`);
  });

  it('crystal cost rises with rarity', () => {
    const rare = gearCraftCost(firstOf('rare'), 0).crystals;
    const epic = gearCraftCost(firstOf('epic'), 0).crystals;
    const leg = gearCraftCost(firstOf('legendary'), 0).crystals;
    assert.ok(rare < epic && epic < leg, 'rarity ladder must stay monotonic');
  });
});
