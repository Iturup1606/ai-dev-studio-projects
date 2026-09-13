/**
 * Hero progression costs — level up, skill upgrades, star-up (dust).
 * Extracted from server.js so tests can import without booting the server.
 */
const {
  heroLevelUpCost,
  skillUpgradeCostOptions,
  starUpCost,
  starUpCards,
  starUpOtherCards,
  fusionDustCost,
  fusionDustTopUpCrystals,
} = require('./economy');
const { getResearchEffect } = require('./research');
const { buildingDiscount } = require('./building-bonuses');

/**
 * Потолок уровня героя.
 *
 * 1.9.38 потолок приравняли к уровню ЛОРДА (как в Hero Wars): герой не мог
 * подняться выше игрока. 1.9.66 (решение владельца) привязку сняли — качать
 * героя мешал не кошелёк, а уровень аккаунта, и игрок упирался в стену там,
 * где ресурсы у него ещё оставались.
 *
 * Остаётся один абсолютный предел — 50. Полностью без потолка нельзя:
 * множитель уровня в статах линейный (+6% за уровень), поэтому неограниченный
 * уровень разнёс бы и бой, и мощь, и подбор соперников.
 *
 * 2.0.22: предел опущен с 75 до 50 — теперь он СОВПАДАЕТ с потолком
 * характеристик (MAX_STAT_LEVEL, hero-stats.js). Два разных числа под общим
 * словом «максимум» путали: в интерфейсе видно «50», а уровень продолжал расти
 * до 75, и мощь у верхушки выглядела аномальной. Правка приходится на смену
 * сезона, когда уровни героев и так обнуляются, — миграция никому не режет
 * прогресс задним числом.
 */
const HERO_LEVEL_HARD_CAP = 50;

function heroLevelCap() {
  return HERO_LEVEL_HARD_CAP;
}

// Прокачка героя теперь стоит золото + дерево (задействуем дерево, которое иначе копится).
const HERO_LEVELUP_WOOD_SHARE = 0.5;
function heroLevelUpWood(goldCost) {
  return goldCost ? Math.round(goldCost * HERO_LEVELUP_WOOD_SHARE) : 0;
}

function heroProgressionCosts(h, user) {
  const trainingDiscount = getResearchEffect(user, 'training');
  const cap = heroLevelCap();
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
    starUpCards: starUpCards(h),
    // Сколько карт других героев и какой редкости — клиент только показывает
    // и даёт выбрать, проверяет сервер (checkStarUpOtherCards).
    starUpOtherCards: starUpOtherCards(h),
    starUpOtherRarity: String(h.rarity || '').toLowerCase() || null,
    fusionDustCost: fuseDust,
    fusionDustTopUpCrystals: fusionDustTopUpCrystals(fuseDustShort),
    labDiscountPct: Math.round(labDiscount * 100),
  };
}

module.exports = {
  heroLevelCap,
  HERO_LEVEL_HARD_CAP,
  heroProgressionCosts,
  heroLevelUpWood,
};
