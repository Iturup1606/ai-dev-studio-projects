const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { starUpCost, starUpCards, starUpOtherCards } = require('../economy');
const { checkStarUpOtherCards } = require('../hero-fusion');
const { heroProgressionCosts } = require('../hero-progression');

describe('hero star-up cost consistency', () => {
  const commonHero = { rarity: 'common', stars: 1, maxStars: 5, tier: 2 };
  const uncommonHero = { rarity: 'uncommon', stars: 2, maxStars: 5, tier: 3 };
  const rareHero = { rarity: 'rare', stars: 3, maxStars: 5, tier: 4 };

  it('backend starUpCost is the single source of truth', () => {
    // 2026-09-13: звезда любой редкости — за пыль, ставка редкости × звёзды.
    assert.equal(starUpCost(commonHero), 30);
    assert.equal(starUpCost(uncommonHero), 90);
    assert.equal(starUpCost(rareHero), 180);
  });

  it('звезда эпика, легенды и мифика тоже стоит пыль и дорожает со звёздами', () => {
    assert.equal(starUpCost({ rarity: 'epic', stars: 1, maxStars: 10 }), 150);
    assert.equal(starUpCost({ rarity: 'legendary', stars: 2, maxStars: 10 }), 600);
    assert.equal(starUpCost({ rarity: 'mythic', stars: 9, maxStars: 10 }), 5400);
    // без редкости — по тиру (старые сейвы)
    assert.equal(starUpCost({ tier: 5, stars: 1 }), 300);
    const track = (rarity) => Array.from({ length: 9 }, (_, i) => starUpCost({ rarity, stars: i + 1 })).reduce((a, b) => a + b, 0);
    assert.equal(track('legendary'), 13500);
    assert.ok(track('mythic') > track('legendary') && track('legendary') > track('epic'));
  });

  it('звезда берёт и карты героя: столько, сколько звёзд сейчас', () => {
    assert.equal(starUpCards(commonHero), 1);
    assert.equal(starUpCards(rareHero), 3);
    assert.equal(starUpCards({ rarity: 'legendary', stars: 9, maxStars: 10 }), 9);
    assert.equal(starUpCards({}), 1);
  });

  it('heroProgressionCosts exposes starUpCost and starUpCards to the client', () => {
    const costs = heroProgressionCosts(commonHero, { buildings: {} });
    assert.equal(costs.starUpCost, 30);
    assert.equal(costs.starUpCards, 1);
    assert.equal(costs.starUpOtherCards, 1);
    assert.equal(costs.starUpOtherRarity, 'common');
  });

  describe('карты других героев той же редкости', () => {
    const rarities = { me: 'legendary', l1: 'legendary', l2: 'legendary', e1: 'epic' };
    const opts = (need) => ({ need, rarity: 'legendary', rarityOf: (tpl) => rarities[tpl] });
    const hero = { templateId: 'me', rarity: 'legendary', stars: 2 };
    const u = () => ({ backpackItems: { 'card:me': 5, 'card:l1': 1, 'card:l2': 3, 'card:e1': 4 } });

    it('на звезду их столько же, сколько звёзд', () => {
      assert.equal(starUpOtherCards({ stars: 1 }), 1);
      assert.equal(starUpOtherCards({ stars: 4 }), 4);
    });

    it('верный выбор проходит', () => {
      const r = checkStarUpOtherCards(u(), hero, { l1: 1, l2: 1 }, opts(2));
      assert.deepEqual(r, { ok: true, cards: { l1: 1, l2: 1 } });
    });

    it('мало, чужая редкость, карта самого героя, больше, чем есть — отказ', () => {
      assert.equal(checkStarUpOtherCards(u(), hero, { l2: 1 }, opts(2)).code, 'NEED_OTHER_CARDS');
      assert.equal(checkStarUpOtherCards(u(), hero, undefined, opts(1)).code, 'NEED_OTHER_CARDS');
      assert.equal(checkStarUpOtherCards(u(), hero, { e1: 2 }, opts(2)).code, 'OTHER_CARD_RARITY');
      assert.equal(checkStarUpOtherCards(u(), hero, { me: 2 }, opts(2)).code, 'SAME_HERO_CARD');
      assert.equal(checkStarUpOtherCards(u(), hero, { l1: 2 }, opts(2)).code, 'OTHER_CARD_COUNT');
    });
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
