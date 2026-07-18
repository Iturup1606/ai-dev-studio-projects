const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { starUpCost } = require('../economy');
const { heroProgressionCosts } = require('../hero-progression');

describe('hero star-up cost consistency', () => {
  const commonHero = { rarity: 'common', stars: 1, maxStars: 5, tier: 2 };
  const uncommonHero = { rarity: 'uncommon', stars: 2, maxStars: 5, tier: 3 };
  const rareHero = { rarity: 'rare', stars: 3, maxStars: 5, tier: 4 };

  it('backend starUpCost is the single source of truth', () => {
    assert.equal(starUpCost(commonHero), 500);
    assert.equal(starUpCost(uncommonHero), 1000);
    assert.equal(starUpCost(rareHero), 2025);
  });

  it('heroProgressionCosts exposes starUpCost to the client', () => {
    const costs = heroProgressionCosts(commonHero, { buildings: {} });
    assert.equal(costs.starUpCost, 500);
  });

  it('heroProgressionCosts returns null crystals for maxed skills', () => {
    const hero = {
      ...commonHero,
      skills: [{ slot: 1, level: 5, unlockLevel: 1 }],
    };
    const costs = heroProgressionCosts(hero, { buildings: {} });
    assert.equal(costs.skillCosts[1].crystals, null);
    assert.equal(costs.skillCosts[1].maxed, true);
  });
});
