/**
 * Unified hero / account power — used for leaderboards, rank chests, and UI.
 * Includes combat stats, stat-level upgrades, and hero gear (1.7.0).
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

/**
 * Основной боевой стат героя — ТОТ ЖЕ, по которому движок считает урон
 * (combat-engine baseDamage): интеллект у магов и лекарей, сила у остальных.
 * Роль может не прийти (старые записи героев) — тогда решаем по статам, тем же
 * правилом, что и combatProfile.atk на сервере.
 */
function powerUsesInt(stats, role) {
  const r = String(role || '').toLowerCase();
  if (r === 'mage' || r === 'support') return true;
  if (r) return false;
  return (stats?.int || 0) > (stats?.str || 0) * 1.05;
}

/**
 * Взвешенные боевые статы.
 *
 * 1.9.66 (жалоба владельца «игрок с 13К мощи выше игрока с 50К» в рейтинге
 * мирового босса). Веса силы и интеллекта были ОДИНАКОВЫ для всех ролей:
 * сила ×2.2, интеллект ×1.4. А урон в бою считается от основного стата РОЛИ.
 * У мага выходило вдвойне обидно: его сила весила в мощи больше всего (×2.2),
 * давая в бою меньше всего (×1.1), а интеллект, которым он на самом деле бьёт,
 * был недооценён. Замер: урон на единицу мощи гулял в 1.7 раза по ролям —
 * маги 0.73, танки 0.43. Мощь просто не предсказывала урон.
 *
 * Теперь основной стат роли весит ×2.2, второй ×1.4 — то есть тот же порядок,
 * что в бою. Веса и их величины НЕ менялись, поменялось только то, какой стат
 * считается основным: у не-магов число мощи остаётся ровно прежним.
 */
function weightedStatsPower(stats, role) {
  if (!stats) return 0;
  const usesInt = powerUsesInt(stats, role);
  const primary = usesInt ? (stats.int || 0) : (stats.str || 0);
  const secondary = usesInt ? (stats.str || 0) : (stats.int || 0);
  return primary * 2.2
    + secondary * 1.4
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

/** Роль героя для весов мощи — как в бою: combatRole, иначе role. */
function heroRoleForPower(hero) {
  return hero?.combatRole || hero?.role || null;
}

function heroCombatPower(hero, stats) {
  ensureHeroStatLevels(hero);
  return Math.round(weightedStatsPower(stats, heroRoleForPower(hero)) + statLevelsPower(hero.statLevels));
}

function heroCombatRating(hero, stats) {
  ensureHeroStatLevels(hero);
  return weightedStatsPower(stats, heroRoleForPower(hero)) + statLevelsPower(hero.statLevels);
}

/**
 * @param {object} user
 * @param {(hero: object) => object} statsAtLevelFn — server statsAtLevel
 * @param {(user: object) => object} getEquippedItemsFn — агрегат надетых
 *   предметов (1.7.0: персональная экипировка героев, ключи «heroUid:slot»)
 */
function computeUserPower(user, statsAtLevelFn, getEquippedItemsFn) {
  const allHeroes = user?.heroes || [];
  // «Разбивка мощи» — детализация ПЕРВОГО (боевого) отряда из 3 героев, а не всей
  // коллекции. Резерв не воюет и в мощь не входит (одно число везде).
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
  // 1.7.0: экипировка персональная — equipped уже содержит предметы КАЖДОГО
  // носителя по одному разу, умножения на размер отряда больше нет (раньше
  // комплект лорда действовал на всех бойцов — был ×teamSize).
  const equipmentPower = equipStatPow + equipSpecPow;

  return {
    total: heroesPower + equipmentPower,
    combatRating: heroesCombatRating + equipmentPower,
    heroes: heroesPower,
    heroesCombatRating,
    equipment: equipmentPower,
    equipmentStats: equipStatPow,
    equipmentSpecials: equipSpecPow,
    equipmentPerHero: equipStatPow + equipSpecPow,
    // legacy-поле для фронта (ProfileTab «×N»): множитель отряда упразднён.
    equipmentTeamSize: 1,
  };
}

/** Backward-compatible total power number. */
function heroPower(user, statsAtLevelFn, getEquippedItemsFn) {
  return computeUserPower(user, statsAtLevelFn, getEquippedItemsFn).total;
}

module.exports = {
  STAT_LEVEL_POWER,
  sumStats,
  powerUsesInt,
  weightedStatsPower,
  heroRoleForPower,
  statLevelsPower,
  equipmentStatPower,
  equipmentSpecialPower,
  heroCombatPower,
  heroCombatRating,
  computeUserPower,
  heroPower,
};
