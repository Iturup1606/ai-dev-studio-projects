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
const { buildingDiscount } = require('./building-bonuses');

/**
 * Потолок уровня героя (1.9.38, аудит прокачки).
 *
 * Было: жёсткие 50 — и они никогда никем не брались. Отряд до 50 стоил 2.73
 * млрд золота, то есть почти три года игры, поэтому потолок был декорацией.
 *
 * Стало: потолок равен уровню ЛОРДА, как в Hero Wars (с 28-го уровня команды
 * герой не может подняться выше игрока). Уровень лорда живёт вечно и растёт от
 * боёв, значит потолок сам едет из сезона в сезон, а разгон ограничивает не
 * кошелёк, а прогресс аккаунта. Это и позволило снизить цену уровня.
 *
 * Нижняя граница — 20: на старте игрок не должен упираться в потолок.
 */
const HERO_LEVEL_FLOOR = 20;
const HERO_LEVEL_HARD_CAP = 200;

function heroLevelCap(user) {
  const lord = Number(user?.lord?.level || user?.lordLevel || 1) || 1;
  return Math.min(HERO_LEVEL_HARD_CAP, Math.max(HERO_LEVEL_FLOOR, lord));
}

// Прокачка героя теперь стоит золото + дерево (задействуем дерево, которое иначе копится).
const HERO_LEVELUP_WOOD_SHARE = 0.5;
function heroLevelUpWood(goldCost) {
  return goldCost ? Math.round(goldCost * HERO_LEVELUP_WOOD_SHARE) : 0;
}

function heroProgressionCosts(h, user) {
  const trainingDiscount = getResearchEffect(user, 'training');
  const cap = heroLevelCap(user);
  const levelUpCost = h.level >= cap
    ? null
    : Math.round(heroLevelUpCost(h.level) * (1 - trainingDiscount));
  const levelUpWoodCost = levelUpCost != null ? heroLevelUpWood(levelUpCost) : null;

  const labLevel = user.buildings?.laboratoriya?.level || 1;
  // 1.9.43: здесь жила СВОЯ формула скидки (4% за уровень, потолок 60%), а
  // списывал сервер по buildingDiscount (потолок 25%). Экран героя показывал
  // цену навыка заметно дешевле, чем снимали на деле: на 10-м уровне
  // лаборатории обещали −40%, а брали −11,8%. Считаем тем же, чем платим.
  const labDiscount = buildingDiscount(labLevel);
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

module.exports = {
  heroLevelCap,
  HERO_LEVEL_FLOOR,
  HERO_LEVEL_HARD_CAP, heroProgressionCosts, heroLevelUpWood };
