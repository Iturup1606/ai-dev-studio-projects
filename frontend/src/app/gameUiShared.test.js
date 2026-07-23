// Релиз 1.5.2: награда за удар по гильд-боссу ({ treasuryGold, glory, toAlliance })
// не проходила через RES_META — ResourceRewardLine молча рендерил пустую строку
// (регрессия 1.5.0). allianceHitReward выделяет части «+X в казну · +Y славы».
import { describe, it, expect } from 'vitest';
import { allianceHitReward, sortedResourceEntries } from './gameUiShared';

describe('allianceHitReward (1.5.2)', () => {
  it('разбирает награду за удар: золото в казну + слава', () => {
    expect(allianceHitReward({ treasuryGold: 120, glory: 3, toAlliance: true }))
      .toEqual({ gold: 120, glory: 3 });
  });

  it('личная награда (без toAlliance) → null', () => {
    expect(allianceHitReward({ gold: 100 })).toBeNull();
    expect(allianceHitReward(null)).toBeNull();
    expect(allianceHitReward(undefined)).toBeNull();
  });

  it('нулевые суммы → null (нечего показывать)', () => {
    expect(allianceHitReward({ treasuryGold: 0, glory: 0, toAlliance: true })).toBeNull();
  });

  it('регрессия 1.5.0: RES_META не знает ключей boss-hit — ResourceRewardLine был пуст', () => {
    expect(sortedResourceEntries({ treasuryGold: 120, glory: 3, toAlliance: true })).toEqual([]);
  });
});
