import { describe, it, expect } from 'vitest';
import {
  expertiseCostFor,
  scaleExpertiseCost,
  expertiseTrainingDiscount,
  EXPERTISE_TRAINING_DISCOUNT_PER_TIER,
} from './expertiseConfig';

describe('expertiseConfig — research-скидка training в превью цены', () => {
  it('без скидки цена как раньше', () => {
    const base = expertiseCostFor('str', 0);
    const explicit = expertiseCostFor('str', 0, 0);
    expect(explicit).toEqual(base);
    expect(base.gold).toBeGreaterThan(0);
    expect(base.iron).toBeGreaterThan(0);
  });

  it('expertiseTrainingDiscount считает tier × 0.05 из user.research', () => {
    expect(expertiseTrainingDiscount(null)).toBe(0);
    expect(expertiseTrainingDiscount({})).toBe(0);
    expect(expertiseTrainingDiscount({ training: 3 })).toBeCloseTo(3 * EXPERTISE_TRAINING_DISCOUNT_PER_TIER);
  });

  it('scaleExpertiseCost зеркалит backend: −15% при tier 3, кап −50%', () => {
    const cost = { gold: 1000, iron: 200 };
    expect(scaleExpertiseCost(cost, 0.15)).toEqual({ gold: 850, iron: 170 });
    // Кап 0.5 как на сервере
    expect(scaleExpertiseCost(cost, 0.9)).toEqual({ gold: 500, iron: 100 });
    // Минимум 1 — цена не обнуляется
    expect(scaleExpertiseCost({ gold: 1 }, 0.5)).toEqual({ gold: 1 });
  });

  it('expertiseCostFor со скидкой дешевле и совпадает с ручным расчётом', () => {
    const base = expertiseCostFor('sta', 4);
    const discounted = expertiseCostFor('sta', 4, 0.3);
    expect(discounted.gold).toBe(Math.max(1, Math.round(base.gold * 0.7)));
    expect(discounted.wood).toBe(Math.max(1, Math.round(base.wood * 0.7)));
    expect(discounted.gold).toBeLessThan(base.gold);
  });
});
