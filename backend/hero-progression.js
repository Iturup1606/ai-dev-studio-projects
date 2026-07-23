/**
 * Hero progression costs — level up, skill upgrades, star-up (dust).
 * Extracted from server.js so tests can import without booting the server.
 */
const {
  heroLevelUpCost,
  skillUpgradeCostOptions,
  starUpCost,
  fusionDustCost,
  fusionDustTopUpCrystals,
} = require('./economy');
const { getResearchEffect } = require('./research');

// Прокачка героя теперь стоит золото + дерево (задействуем дерево, которое иначе копится).
const HERO_LEVELUP_WOOD_SHARE = 0.5;
function heroLevelUpWood(goldCost) {
  return goldCost ? Math.round(goldCost * HERO_LEVELUP_WOOD_SHARE) : 0;
}

function heroProgressionCosts(h, user) {
  const trainingDiscount = getResearchEffect(user, 'training');
  const levelUpCost = h.level >= 50
    ? null
    : Math.round(heroLevelUpCost(h.level) * (1 - trainingDiscount));
  const levelUpWoodCost = levelUpCost != null ? heroLevelUpWood(levelUpCost) : null;

  const labLevel = user.buildings?.laboratoriya?.level || 1;
  const labDiscount = Math.min(0.6, labLevel * 0.04);
  const skillCosts = {};
  (h.skills || []).forEach((s) => {
    const opts = skillUpgradeCostOptions(s.level || 0);
    skillCosts[s.slot] = {
      crystals: opts.maxed ? null : Math.round(opts.crystals * (1 - labDiscount)),
      gold: opts.gold != null ? Math.round(opts.gold * (1 - labDiscount)) : null,
      maxed: opts.maxed === true,
      unlockLevel: s.unlockLevel,
      locked: h.level < s.unlockLevel,
    };
  });
  // Пыль за слияние эпик+ (карты + пыль) и сколько 💎 нужно докупить при нехватке.
  const fuseDust = fusionDustCost(h);
  const ownedDust = Number(user.heroDust || 0);
  const fuseDustShort = Math.max(0, fuseDust - ownedDust);
  return {
    levelUpCost,
    levelUpWoodCost,
    skillCosts,
    starUpCost: starUpCost(h),
    fusionDustCost: fuseDust,
    fusionDustTopUpCrystals: fusionDustTopUpCrystals(fuseDustShort),
    labDiscountPct: Math.round(labDiscount * 100),
  };
}

module.exports = { heroProgressionCosts, heroLevelUpWood };
