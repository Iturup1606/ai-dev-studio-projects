/**
 * Оценка мощи бойца (показанная мощь, подбор соперников, нормализация PvE):
 * вклад статов и набора навыков. Вынесено из combat-engine.js (аудит боя,
 * разбиение монолита) без изменения поведения. Файл входит в хэш версии
 * баланса (balance-version.js): правка формулы пересчитывает рейтинг всем.
 */
const { skillRarityMult } = require('./skill-levels');
// Правило выбора основного стата — общее с hero-power (витрина мощи героя).
const { powerUsesInt } = require('../hero-power');

/**
 * Вклад НАБОРА НАВЫКОВ в мощь (1.9.61).
 *
 * До этого мощь считалась только по характеристикам и снаряжению — а исход боя
 * решают навыки. Замер по легендаркам и мификам: связь показанной мощи с долей
 * побед была −0.24, то есть ОТРИЦАТЕЛЬНОЙ — герой с бо́льшим числом в витрине
 * чаще проигрывал. Живые примеры: Crimson Throne Queen 14-я по мощи и 1-я по
 * бою, Dragonblood Warden последний по мощи и четвёртый по бою.
 *
 * Прибавка ДОЛЕВАЯ, а не постоянная. Постоянная ломала кривую башни: на слабых
 * монстрах низких этажей она весила больше самих характеристик и давала скачки
 * сложности в полтора раза между соседними этажами.
 *
 * Веса подобраны по той же связи: с ними она поднимается с 0.11 до 0.51.
 * Поведения весят много осознанно — замер показал, что щит, провокация и
 * оглушение решают бой сильнее процентов урона: четыре легендарных танка с
 * почти равными характеристиками давали от 5% до 51% побед именно из-за набора.
 *
 * Побочный и желанный итог: мощь у всех вырастает примерно на 83%, потому что
 * раньше половина силы героя в витрине просто не считалась.
 */
const SKILL_POWER_DAMAGE = 0.02;    // доля за каждые 100% урона навыков
const SKILL_POWER_HEAL = 0.20;      // доля за каждые 100% лечения
const SKILL_POWER_BEHAVIOR = 0.10;  // доля за каждое поведение (щит, провокация, оглушение…)
const SKILL_POWER_HIT_CAP = Infinity; // 2.0.19: потолка урона навыка больше нет — в мощь идёт всё
const SKILL_POWER_HEAL_CAP = 70;    // тот же потолок, что у лечения в бою

/** Во сколько раз набор навыков увеличивает мощь героя (0 — навыков нет). */
function skillsPowerFactor(f) {
  const list = f.skills || [];
  if (!list.length) return 0;
  let dmg = 0;
  let heal = 0;
  let behaviors = 0;
  for (const sk of list) {
    // 1.9.73 (решение владельца): уровень навыка в мощь НЕ входит намеренно —
    // это скрытая сила. Прокачавший навыки бьёт на четверть больнее (замер:
    // 105 224 → 131 210 урона за десять раундов), а число мощи остаётся
    // прежним, и соперник по арене подбирается по старому. Взамен окно
    // прокачки показывает конкретные проценты навыка (effDamagePct), чтобы
    // игрок видел, за что платит.
    dmg += Math.min(SKILL_POWER_HIT_CAP, Number(sk.damagePct) || 0);
    heal += Math.min(SKILL_POWER_HEAL_CAP, Number(sk.healPct) || 0);
    for (const v of Object.values(sk.behavior || {})) {
      // Поведение считается, только если оно включено: в каталоге есть
      // намеренно выключенные (false) — они силы не дают.
      if (v === true || (v && typeof v === 'object')) behaviors += 1;
    }
  }
  // Урон навыка усилен редкостью в бою (RARITY_SKILL_MULT) — тем же множителем
  // усиливаем его вклад в мощь, иначе оценка недосчитывает высокоредких бойцов,
  // и нормализация PvE (towerTargetPower) не масштабирует их к цели → стена на
  // босс-этажах. Как rarityStatBoost для статов: мощь = реальная сила.
  const rm = skillRarityMult(f.rarity);
  return (dmg / 100) * SKILL_POWER_DAMAGE * rm
    + (heal / 100) * SKILL_POWER_HEAL
    + behaviors * SKILL_POWER_BEHAVIOR;
}

function estimateBattlerPower(f) {
  const s = f.stats || {};
  // 1.9.67 (находка аудита BALANCE_AUDIT §5.1): ролевые веса 1.9.66 применили
  // только в hero-power.js, а ЭТОТ путь остался на str×2.2 для всех. У мага и
  // лекаря получалось два разных числа мощи: разбивка в профиле по новой шкале,
  // а паспорт, лидерборды, подбор соперников и норма мирового босса — по старой.
  // Правило выбора основного стата берём из hero-power, чтобы копии не разошлись
  // снова: у мага и лекаря он int, у остальных str — ровно как в baseDamage.
  const usesInt = powerUsesInt(s, f.role);
  const primary = usesInt ? (s.int || 0) : (s.str || 0);
  const secondary = usesInt ? (s.str || 0) : (s.int || 0);
  // Живучесть сверх эталона (2.1.x): казармы, замок, строка «Здоровье», стихия,
  // строй, черты мификов. Раньше мощь читала только sta, а maxHp не видела
  // вовсе — прибавки HP бой выигрывали, а в числе мощи не появлялись. Лишнее HP
  // переводится в «эквивалент sta» (powerHpPerSta — боевое HP за единицу sta).
  // Эталон ставит heroToBattler; у врагов PvE его нет — их мощь не меняется.
  const hpExtraSta = (f.powerRefHp > 0 && f.powerHpPerSta > 0 && f.maxHp > 0)
    ? Math.max(-0.5 * (s.sta || 0), (f.maxHp - f.powerRefHp) / f.powerHpPerSta)
    : 0;
  const statCore = primary * 2.2
    + secondary * 1.4
    + ((s.sta || 0) + hpExtraSta) * 1.0
    + (s.agi || 0) * 0.9
    + (s.acc || 0) * 1.0;
  const core = statCore * (1 + skillsPowerFactor(f));
  const bonus = (f.statBonuses?.defensePct || 0) * 400
    + (f.critChanceBonus || 0) * 200
    + (f.equipSpecials?.attackSpeed || 0) * 150
    + (f.equipSpecials?.critDamage || 0) * 120
    + (f.equipSpecials?.finalDamage || 0) * 180
    + (f.equipSpecials?.damageAbsorb || 0) * 150
    + ((f.synergyBonus || 0) / 100) * 300;
  return Math.round(core + bonus);
}

module.exports = {
  SKILL_POWER_DAMAGE,
  SKILL_POWER_HEAL,
  SKILL_POWER_BEHAVIOR,
  SKILL_POWER_HIT_CAP,
  SKILL_POWER_HEAL_CAP,
  skillsPowerFactor,
  estimateBattlerPower,
};
