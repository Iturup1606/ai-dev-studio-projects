/**
 * Unified hero / account power — used for leaderboards, rank chests, and UI.
 * Includes combat stats, stat-level upgrades, and lord equipment.
 */
const { ensureHeroStatLevels } = require('./hero-stats');
const { calcEquipStatBonus, aggregateEquipSpecials } = require('./equipment-data');

/** Power from statLevels not fully reflected in str/int/sta/agi/acc. */
const STAT_LEVEL_POWER = {
  defense: 8,
  critChance: 12,
  critDamage: 6,
  attackSpeed: 10,
  health: 4,
};

// TODO(мертвый код): спец-свойства экипировки отключены (specialProp: null у всех
// роллов, special вырезан из рецептов) — множители ниже не используются по сути.
// См. TODO у SPECIAL_PROPS в equipment-roll.js.
/** Equipment special effects → power points (values are 0–1 fractions). */
const SPECIAL_POWER_MULT = {
  critDamage: 50,
  attackSpeed: 40,
  finalDamage: 60,
  damageAbsorb: 45,
};

function sumStats(stats) {
  if (!stats) return 0;
  return (stats.str || 0) + (stats.int || 0) + (stats.sta || 0) + (stats.agi || 0) + (stats.acc || 0);
}

/** Weighted combat stats — STA and STR matter more for rating display. */
function weightedStatsPower(stats) {
  if (!stats) return 0;
  return (stats.str || 0) * 2.2
    + (stats.int || 0) * 1.4
    + (stats.sta || 0) * 1.0
    + (stats.agi || 0) * 0.9
    + (stats.acc || 0) * 1.0;
}

function statLevelsPower(statLevels) {
  const lv = statLevels || {};
  let total = 0;
  for (const [key, mult] of Object.entries(STAT_LEVEL_POWER)) {
    const level = Math.max(1, lv[key] || 1);
    total += (level - 1) * mult;
  }
  return total;
}

function equipmentStatPower(equipBonus) {
  const b = equipBonus || {};
  // Combat gear: HP is large flat — scale like former STA.
  if (b.hp != null || b.atk != null || b.def != null) {
    return Math.round(
      (b.atk || 0) * 3
      + (b.int || 0) * 3
      + (b.def || 0) * 2.5
      + (b.spd || 0) * 2.5
      + (b.crit || 0) * 4
      + ((b.hp || 0) / 35) * 3
    );
  }
  return Object.values(b).reduce((s, v) => s + (v || 0), 0) * 3;
}

function equipmentSpecialPower(equipSpecials) {
  let total = 0;
  for (const [key, mult] of Object.entries(SPECIAL_POWER_MULT)) {
    total += (equipSpecials?.[key] || 0) * mult;
  }
  return Math.round(total);
}

function heroCombatPower(hero, stats) {
  ensureHeroStatLevels(hero);
  return Math.round(weightedStatsPower(stats) + statLevelsPower(hero.statLevels));
}

function heroCombatRating(hero, stats) {
  ensureHeroStatLevels(hero);
  return weightedStatsPower(stats) + statLevelsPower(hero.statLevels);
}

/**
 * Размер боевого отряда для рейтинга экипировки Лорда.
 * Экипировка Лорда по дизайну усиливает ВЕСЬ отряд: в бою полный бонус
 * получает каждый боец (applyEquipmentToTeam, server.js). Рейтинг обязан
 * отражать ту же боевую силу — поэтому масштабируем по числу бойцов (1..3).
 */
const BATTLE_TEAM_MAX = 3;
function battleTeamSize(user) {
  const bt = Array.isArray(user?.battleTeam) ? user.battleTeam.filter(Boolean).length : 0;
  if (bt) return Math.min(BATTLE_TEAM_MAX, bt);
  const squad = Array.isArray(user?.activeSquad) ? user.activeSquad.filter(Boolean).length : 0;
  if (squad) return Math.min(BATTLE_TEAM_MAX, squad);
  return BATTLE_TEAM_MAX;
}

/**
 * @param {object} user
 * @param {(hero: object) => object} statsAtLevelFn — server statsAtLevel
 * @param {(user: object) => object} getEquippedItemsFn
 */
function computeUserPower(user, statsAtLevelFn, getEquippedItemsFn) {
  const allHeroes = user?.heroes || [];
  // 1.5.8: «Разбивка мощи» — детализация БОЕВОГО ОТРЯДА (3 героя), а не всей
  // коллекции. Раньше суммировались ВСЕ герои (резерв), из-за чего разбивка
  // показывала завышенное число (напр. 3.1K), не совпадающее с силой отряда/боя.
  const teamUidList = (Array.isArray(user?.battleTeam) && user.battleTeam.filter(Boolean).length)
    ? user.battleTeam.filter(Boolean)
    : (Array.isArray(user?.activeSquad) ? user.activeSquad.filter(Boolean) : []);
  const teamUids = teamUidList.length ? new Set(teamUidList) : null;
  const heroes = teamUids ? allHeroes.filter((h) => teamUids.has(h.uid)) : allHeroes;
  const heroesPower = heroes.reduce((sum, h) => {
    const stats = statsAtLevelFn(h);
    return sum + heroCombatPower(h, stats);
  }, 0);
  const heroesCombatRating = heroes.reduce((sum, h) => {
    const stats = statsAtLevelFn(h);
    return sum + heroCombatRating(h, stats);
  }, 0);

  const equipped = getEquippedItemsFn ? getEquippedItemsFn(user) : {};
  const equipBonus = calcEquipStatBonus(equipped);
  const equipSpecials = aggregateEquipSpecials(equipped);
  const equipStatPow = equipmentStatPower(equipBonus);
  const equipSpecPow = equipmentSpecialPower(equipSpecials);
  // Экипировка Лорда работает на каждого бойца отряда — рейтинг ×размер отряда,
  // чтобы совпадать с боевым снапшотом (buildBattleTeamSnapshot, server.js).
  const teamSize = battleTeamSize(user);
  const equipmentPower = (equipStatPow + equipSpecPow) * teamSize;

  return {
    total: heroesPower + equipmentPower,
    combatRating: heroesCombatRating + equipmentPower,
    heroes: heroesPower,
    heroesCombatRating,
    equipment: equipmentPower,
    equipmentStats: equipStatPow * teamSize,
    equipmentSpecials: equipSpecPow * teamSize,
    equipmentPerHero: equipStatPow + equipSpecPow,
    equipmentTeamSize: teamSize,
  };
}

/** Backward-compatible total power number. */
function heroPower(user, statsAtLevelFn, getEquippedItemsFn) {
  return computeUserPower(user, statsAtLevelFn, getEquippedItemsFn).total;
}

module.exports = {
  STAT_LEVEL_POWER,
  sumStats,
  weightedStatsPower,
  statLevelsPower,
  equipmentStatPower,
  equipmentSpecialPower,
  heroCombatPower,
  heroCombatRating,
  computeUserPower,
  heroPower,
};
