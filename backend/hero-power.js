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

// 2.0.20: спец-свойства РОЛЛОВ удалены (specialProp: null, special вырезан из
// рецептов). Множители ниже остаются рабочими: те же ключи приходят от прокачки
// характеристик, талантов аккаунта и амулетов (equipSpecials), а не только от
// вещей, — обнулить их значило бы отнять мощь за уже купленное.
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
/**
 * Основной стат РОЛИ — тот, ради которого героя и берут.
 *
 * 2.0.15 (замечание владельца: «почему атака даёт больше мощи, чем интеллект и
 * защита — у них должен быть одинаковый коэффициент, магам нужен интеллект,
 * танкам защита»). Ролевым был только выбор между силой и интеллектом, а
 * стойкость весила 1.0 у всех: танк вкладывался в свой профильный стат и
 * получал за это вдвое меньше мощи, чем дамагер за атаку.
 */
const PRIMARY_STAT_BY_ROLE = {
  tank: 'sta',
  mage: 'int',
  support: 'int',
  attacker: 'str',
  archer: 'str',
  assassin: 'str',
  cavalry: 'str',
};

function primaryStatKey(stats, role) {
  const r = String(role || '').toLowerCase();
  if (PRIMARY_STAT_BY_ROLE[r]) return PRIMARY_STAT_BY_ROLE[r];
  // Роль не задана (гибкие универсалы) — смотрим на сами статы.
  return (stats?.int || 0) > (stats?.str || 0) * 1.05 ? 'int' : 'str';
}

/** Вес основного стата роли; остальные — по общей шкале. */
const PRIMARY_WEIGHT = 2.2;
/**
 * 2.0.19 (решение владельца: «атака, интеллект и защита должны давать
 * одинаково»). Раньше стойкость весила 1.0 против 1.4 у силы и интеллекта: два
 * героя с равными вложениями показывали разную мощь только потому, что один
 * вкладывался в живучесть. Танку это било дважды — его собственный стат ценился
 * дешевле чужого. Скорость и точность остаются ниже: они не переводятся ни в
 * урон, ни в живучесть напрямую.
 */
const BASE_WEIGHTS = { str: 1.4, int: 1.4, sta: 1.4, agi: 0.9, acc: 1.0 };

function weightedStatsPower(stats, role) {
  if (!stats) return 0;
  const primary = primaryStatKey(stats, role);
  let total = 0;
  for (const [key, w] of Object.entries(BASE_WEIGHTS)) {
    total += (stats[key] || 0) * (key === primary ? PRIMARY_WEIGHT : w);
  }
  return total;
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

/**
 * Вклад ПРОКАЧАННЫХ НАВЫКОВ в мощь (2.0.15).
 *
 * Жалоба владельца: игрок вкачал навыки в максимум, потратив много алмазов, а
 * мощь не выросла и он остался ниже в рейтинге. Так и было — формула считала
 * статы, снаряжение и прокачку характеристик, но уровни навыков не входили в
 * неё вообще, хотя в бою каждый уровень добавляет 8% к силе умения.
 *
 * Считаем от силы самого навыка: уровень дорогого умения весит больше, чем
 * уровень слабого. Пассивки идут наравне — они работают весь бой.
 */
const SKILL_LEVEL_POWER = 1.6;

function skillLevelsPower(hero) {
  const skills = hero?.skills || [];
  let total = 0;
  for (const s of skills) {
    const lv = Math.max(0, Number(s?.level) || 0);
    if (!lv) continue;
    const strength = Math.max(60, Math.min(450, Number(s?.damagePct) || 0)
      + (Number(s?.healPct) || 0) * 3);
    total += lv * (strength / 100) * SKILL_LEVEL_POWER * 10;
  }
  return Math.round(total);
}

function heroCombatPower(hero, stats) {
  ensureHeroStatLevels(hero);
  return Math.round(weightedStatsPower(stats, heroRoleForPower(hero))
    + statLevelsPower(hero.statLevels)
    + skillLevelsPower(hero));
}

function heroCombatRating(hero, stats) {
  ensureHeroStatLevels(hero);
  return weightedStatsPower(stats, heroRoleForPower(hero))
    + statLevelsPower(hero.statLevels)
    + skillLevelsPower(hero);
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
  skillLevelsPower,
  primaryStatKey,
  equipmentStatPower,
  equipmentSpecialPower,
  heroCombatPower,
  heroCombatRating,
  computeUserPower,
  heroPower,
};
