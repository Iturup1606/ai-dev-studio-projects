const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { starUpCost } = require('../economy');
const { heroProgressionCosts } = require('../hero-progression');

describe('hero star-up cost consistency', () => {
  const commonHero = { rarity: 'common', stars: 1, maxStars: 5, tier: 2 };
  const uncommonHero = { rarity: 'uncommon', stars: 2, maxStars: 5, tier: 3 };
  const rareHero = { rarity: 'rare', stars: 3, maxStars: 5, tier: 4 };

  it('backend starUpCost is the single source of truth', () => {
    // 1.4.2: STAR_UP_BASE 500 → 200 (трек звёзд был недостижим: 11–22 сезона).
    assert.equal(starUpCost(commonHero), 200);
    assert.equal(starUpCost(uncommonHero), 400);
    assert.equal(starUpCost(rareHero), 810);
  });

  it('heroProgressionCosts exposes starUpCost to the client', () => {
    const costs = heroProgressionCosts(commonHero, { buildings: {} });
    assert.equal(costs.starUpCost, 200);
  });

  it('heroProgressionCosts returns null crystals for maxed skills', () => {
    // Потолок навыков поднят 5 → 10 (WIP 04.09): maxed наступает на
    // MAX_SKILL_LEVEL из economy, а не на 5.
    const { MAX_SKILL_LEVEL } = require('../economy');
    const hero = {
      ...commonHero,
      skills: [{ slot: 1, level: MAX_SKILL_LEVEL, unlockLevel: 1 }],
    };
    const costs = heroProgressionCosts(hero, { buildings: {} });
    assert.equal(costs.skillCosts[1].crystals, null);
    assert.equal(costs.skillCosts[1].maxed, true);
  });

  it('уровень 5 больше не потолок: цена есть, maxed нет', () => {
    // Ребейз под WIP 04.09: раньше этот случай считался maxed.
    const hero = {
      ...commonHero,
      skills: [{ slot: 1, level: 5, unlockLevel: 1 }],
    };
    const costs = heroProgressionCosts(hero, { buildings: {} });
    assert.equal(costs.skillCosts[1].maxed, false);
    assert.ok(costs.skillCosts[1].crystals > 0);
  });
});
