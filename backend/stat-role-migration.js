// Перераспределение базовых статов по роли (2.1.x, решение владельца:
// «у танков должно быть больше HP, у магов инт, у атакеров атк, а у нас у всех
// плюс-минус одинаково»).
//
// Диагноз: у всех 54 героев самый большой стат — выносливость, поэтому в бою
// роли различались лишь на ±20% по HP/атаке. База героя заморожена в сейве при
// призыве (см. server.js baseStatsAtLevel), поэтому смена heroes-config.json
// сама по себе чинит только НОВЫХ героев — уже полученным нужна эта миграция.
//
// Что делает: раскладывает base каждого героя по ролевому шаблону (танк — упор
// в sta, маг — в int, атакер/ассасин — в str), СОХРАНЯЯ мощь героя (та же метрика
// weightedStatsPower из hero-power.js), чтобы матчмейкинг и лидерборды не поехали.
// Уровень, звёзды, экспертиза и прокачка характеристик не трогаются — они
// применяются поверх base в baseStatsAtLevel. Одноразово на игрока (флаг
// statRoleVersion). Идемпотентно: повторный проход по уже разложенной базе
// даёт ту же базу (та же мощь, те же пропорции).
const STAT_ROLE_VERSION = 1;

const K = ['str', 'int', 'sta', 'agi', 'acc'];

// Веса мощи — ровно как в hero-power.js (weightedStatsPower).
const PRIMARY_WEIGHT = 2.2;
const BASE_WEIGHTS = { str: 1.4, int: 1.4, sta: 1.4, agi: 0.9, acc: 1.0 };
const PRIMARY_BY_ROLE = { tank: 'sta', mage: 'int', support: 'int', archer: 'str', assassin: 'str', cavalry: 'str' };
const RARITY_BOOST = { legendary: 1.95, mythic: 2.26 };

// Множитель редкости на str/int/agi/acc, но НЕ на sta (baseStatsAtLevel: sta уходит
// в HP без буста). В мощи очко sta и очко силы весят по-разному — учитываем.
const boostOf = (rarity) => RARITY_BOOST[String(rarity || '').toLowerCase()] || 1.5;
const boostFactor = (k, boost) => (k === 'sta' ? 1 : boost);
const weightOf = (k, role) => (k === PRIMARY_BY_ROLE[role] ? PRIMARY_WEIGHT : BASE_WEIGHTS[k]);
const basePower = (base, role, boost) =>
  K.reduce((s, k) => s + (Number(base[k]) || 0) * boostFactor(k, boost) * weightOf(k, role), 0);

// Целевые доли base по ролям (жанровый стандарт). Сумма долей = 1.
const TARGET = {
  tank:     { str: 0.15, int: 0.07, sta: 0.50, agi: 0.11, acc: 0.17 },
  cavalry:  { str: 0.40, int: 0.06, sta: 0.24, agi: 0.14, acc: 0.16 },
  assassin: { str: 0.36, int: 0.06, sta: 0.16, agi: 0.22, acc: 0.20 },
  mage:     { str: 0.06, int: 0.42, sta: 0.22, agi: 0.14, acc: 0.16 },
  support:  { str: 0.10, int: 0.30, sta: 0.28, agi: 0.14, acc: 0.18 },
  archer:   { str: 0.34, int: 0.06, sta: 0.20, agi: 0.22, acc: 0.18 },
};

/**
 * Новая база героя по роли, с сохранением его мощи.
 * @returns {object|null} новый base, либо null если роль/база неизвестны.
 */
function redistributeBase(oldBase, role) {
  const v = TARGET[role];
  if (!v || !oldBase) return null;
  const boost = boostOf(oldBase._rarity);
  const P0 = basePower(oldBase, role, boost);
  const pv = basePower(v, role, boost);
  if (!(P0 > 0) || !(pv > 0)) return null;
  const c = P0 / pv;
  const nb = {};
  for (const k of K) nb[k] = Math.max(1, Math.round(c * v[k]));
  return nb;
}

/**
 * Прогоняет миграцию по всем героям игрока один раз (флаг statRoleVersion).
 * @returns {{heroes:number, applied:boolean}}
 */
function applyStatRoleMigration(user, roleByTemplate = {}, rarityByTemplate = {}) {
  if ((user.statRoleVersion || 0) >= STAT_ROLE_VERSION) return { heroes: 0, applied: false };
  let heroes = 0;
  for (const h of (user.heroes || [])) {
    if (!h || !h.base) continue;
    const role = h.combatRole || h.role || roleByTemplate[h.templateId];
    if (!TARGET[role]) continue;
    const rarity = h.rarity || rarityByTemplate[h.templateId];
    const nb = redistributeBase({ ...h.base, _rarity: rarity }, role);
    if (!nb) continue;
    // меняем только если реально отличается (идемпотентность)
    if (K.some((k) => (Number(h.base[k]) || 0) !== nb[k])) {
      h.base = nb;
      heroes += 1;
    }
  }
  user.statRoleVersion = STAT_ROLE_VERSION;
  return { heroes, applied: true };
}

module.exports = { STAT_ROLE_VERSION, TARGET, redistributeBase, applyStatRoleMigration };
