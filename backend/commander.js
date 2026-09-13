/**
 * Командир отряда (2.1.x, заказ владельца).
 *
 * Референс-механика (как «Ведущий Пехотинец/Маг» в игре-образце): один герой в
 * отряде — КОМАНДИР. Его умения-баффы усиливают ВЕСЬ отряд (атака/защита), а
 * герои поддержки и танки вместо этого баффают себя и командира — «кормят»
 * лидера.
 *
 * Кто может быть командиром: только атакующие роли (маг, кавалерия, ассасин,
 * лучник). Танки и саппорты — нет: они играют роль опоры и питают командира.
 * Роль-нейтрального «aoe» в ростере нет — AoE это свойство навыка, поэтому
 * гейт идёт по combatRole, как в образце (пехота/маг).
 *
 * Командир — ОТДЕЛЬНАЯ метка, а не позиция в строю: формация перед/тыл
 * (formation.js) остаётся как есть (танк держит перёд), а командиром становится
 * ближайший к первому слоту атакующий герой. Так две системы не конфликтуют.
 */

/** Атакующие роли — только они могут вести отряд. */
const COMMANDER_ROLES = Object.freeze(['mage', 'cavalry', 'assassin', 'archer']);
const COMMANDER_ROLE_SET = new Set(COMMANDER_ROLES);

/** Роли опоры — командиром быть не могут, баффают себя и командира. */
const SUPPORT_ROLES = Object.freeze(['tank', 'support']);
const SUPPORT_ROLE_SET = new Set(SUPPORT_ROLES);

function isCommanderRole(role) {
  return COMMANDER_ROLE_SET.has(String(role || '').toLowerCase());
}

function isSupportRole(role) {
  return SUPPORT_ROLE_SET.has(String(role || '').toLowerCase());
}

/**
 * Назначить командира отряда: ближайший к первому слоту атакующий герой.
 *
 * team — бойцы В ПОРЯДКЕ СЛОТОВ (как их отдаёт orderByFormation/prep). Ставит
 * fighter.isCommander на ровно одного бойца (или ни на кого, если атакующих
 * нет). Возвращает командира или null.
 */
/**
 * Место «КОМАНДИР» в строю (2026-09-12, решение владельца): вместо второго
 * «ТЫЛ» — [ПЕРЕДНИЙ] [КОМАНДИР] [ТЫЛ]. Командирская часть пассивки работает
 * только у героя на этом месте, даже если в отряде три героя со значком
 * командира. На месте может стоять кто угодно, но командиром он станет, только
 * если его роль может вести отряд; танк или саппорт там — командира нет.
 * Механически место остаётся тыловым (formation.js: +15% урона, достают ассасины).
 */
const COMMANDER_SLOT = 1;
/**
 * Место «ОПОРА» (2026-09-13, решение владельца: «одно место — фиксированный
 * командир, другое — саппорт; если командир встаёт в клетку саппорта, его
 * усиление командиру не работает»). Строй: [ПЕРЕДНИЙ] [КОМАНДИР] [ОПОРА].
 * Вторую характеристику пассивки «себе и командиру» танк или саппорт даёт
 * только отсюда; атакер на этом месте её не даёт (у него командирская часть,
 * а она работает лишь на месте командира). Механически место тыловое.
 */
const SUPPORT_SLOT = 2;

const hasFormationSlot = (f) => f && f.formationSlot != null && Number.isFinite(Number(f.formationSlot));

/**
 * Стоит ли боец на месте опоры. Отряд без расстановки (враги PvE, башня) —
 * прежнее правило: бонус «себе и командиру» даёт любой не командир.
 */
function onSupportSlot(team, f) {
  const list = Array.isArray(team) ? team : [];
  if (!list.some(hasFormationSlot)) return true;
  return hasFormationSlot(f) && Number(f.formationSlot) === SUPPORT_SLOT;
}

function designateCommander(team) {
  const list = Array.isArray(team) ? team : [];
  for (const f of list) if (f) f.isCommander = false;
  let commander = null;
  if (list.some(hasFormationSlot)) {
    // Отряд игрока: командир — тот, кто стоит на месте «КОМАНДИР».
    const onSlot = list.find((f) => hasFormationSlot(f) && Number(f.formationSlot) === COMMANDER_SLOT);
    if (onSlot && isCommanderRole(onSlot.role)) commander = onSlot;
  } else {
    // Отряд без расстановки (враги PvE, башня): прежнее правило — ближайший к
    // первому слоту атакующий, иначе их сложность съехала бы.
    for (const f of list) {
      if (f && isCommanderRole(f.role)) { commander = f; break; }
    }
  }
  if (commander) commander.isCommander = true;
  return commander;
}

/**
 * Может ли герой быть командиром по его роли (для UI: значок и подсказка).
 * Принимает объект героя (combatRole/role) либо строку роли.
 */
function heroCanCommand(hero) {
  if (!hero) return false;
  if (typeof hero === 'string') return isCommanderRole(hero);
  return isCommanderRole(hero.combatRole || hero.role);
}

module.exports = {
  COMMANDER_SLOT,
  SUPPORT_SLOT,
  onSupportSlot,
  COMMANDER_ROLES,
  SUPPORT_ROLES,
  isCommanderRole,
  isSupportRole,
  designateCommander,
  heroCanCommand,
};
