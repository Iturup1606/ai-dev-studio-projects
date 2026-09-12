/**
 * Роли и состав отряда: вывод роли по статам, вес угрозы, семейства ролей,
 * треугольник контр и слабость монстра, бонус одностихийного отряда,
 * соперничество мификов (no-op). Вынесено из combat-engine.js (аудит боя,
 * разбиение монолита) без изменения поведения — сторожит tests/combat-golden.test.js.
 */

function inferRole(base) {
  const { str, int, sta, agi, acc } = base;
  const max = Math.max(str, int, sta, agi, acc);
  if (sta === max) return 'tank';
  if (int === max) return 'mage';
  if (agi === max || acc === max) return 'archer';
  if (str === max && agi >= int) return 'cavalry';
  return 'assassin';
}

const THREAT_WEIGHT = { tank: 4, cavalry: 1.4, support: 1, mage: 0.8, archer: 0.8, assassin: 0.8, boss: 1, dummy: 1, melee: 1 };
// Ручка строя (одна, чтобы балансовые тесты и симуляторы её крутили):
//  rangedCoverPenalty — сколько урона теряет стрелок, бьющий МИМО живого танка.
//    С 1.9.21 обычная атака мимо центра не проходит вовсе, так что штраф ловит
//    оставшиеся обходы: провокацию (taunt) и ручной фокус игрока.
// Веса агро (tankFocus) больше нет: цель определяется строем, а не рулеткой.
const COMBAT_TARGETING = { rangedCoverPenalty: 0.12 };
/**
 * Семейство роли — то, что ВИДИТ игрок (2.1.x, решение владельца: «у нас нет
 * лучников и конницы»). Классов в игре четыре: танк, атакер, маг, поддержка.
 * Внутренние стили атакеров (cavalry/assassin/archer из combatRole) остаются
 * чертами набора — прорыв ассасина, аура командира, эффекты, — но всё, что
 * игроку показывается как роль (кольцо контр, слабость врага, синергия пар),
 * сравнивается по семейству. Иначе «уязвим к лучникам» срабатывало от одного
 * героя из 54, а «кавалерия» стояла в подписях без единого такого класса.
 */
const ROLE_FAMILY = { cavalry: 'attacker', assassin: 'attacker', archer: 'attacker', melee: 'attacker', attacker: 'attacker' };
function roleFamily(role) {
  const r = String(role || '').toLowerCase();
  return ROLE_FAMILY[r] || r || null;
}
// Треугольник контр по семействам: танк держит атакеров, атакер добирается до
// мага, магия пробивает танка. Это прежнее кольцо (танк→конница, ассасин→маг,
// маг→танк) без внутренних звеньев, которых игрок не видит. Поддержка вне его.
const ROLE_COUNTER = { tank: 'attacker', attacker: 'mage', mage: 'tank' };
const ROLE_COUNTER_BONUS = 1.18;
// 1.9.1 (решение владельца): «у монстров должны быть разные слабости, чтобы игрок
// менял составы». Кольцо контр в игре было и раньше, но давало всего +18% и
// нигде не показывалось — менять отряд ради него смысла не было. Теперь у каждого
// монстра есть ЯВНАЯ слабость (weakTo), она видна игроку до боя и бьёт заметно.
const MONSTER_WEAKNESS_BONUS = 1.35;

/** Роль, которая контрит цель по кольцу контр (кто «бьёт» эту роль). */
function counterRoleFor(role) {
  const fam = roleFamily(role);
  return Object.keys(ROLE_COUNTER).find((attacker) => ROLE_COUNTER[attacker] === fam) || null;
}
/**
 * Стихии и бой (1.9.44, решение владельца).
 *
 * Кольца камень-ножницы-бумага НЕТ: стихия не даёт прибавки к урону по чужой
 * стихии. Единственное, на что она влияет, — СИНЕРГИЯ ОТРЯДА: три героя одной
 * стихии бьются заметно лучше. Так выбор остаётся один и понятный — собрать
 * одностихийный отряд или взять сильнейших вразнобой, — вместо скрытого
 * налога на «неудачный» состав против конкретного соперника.
 *
 * Нейтральная стихия из каталога убрана: она была не стихией, а штрафом.
 */

/**
 * Отряд из трёх героев ОДНОЙ стихии получает прибавку к урону и здоровью.
 *
 * Держим на 12%: этого хватает, чтобы одностихийный состав был осмысленным
 * выбором, но меньше, чем разрыв между эпиком и легендаркой — иначе игрок с
 * мификом и двумя легендарками разных стихий оказался бы наказан за удачу.
 */
const SAME_ELEMENT_BONUS = 0.12;

/** Общая для всех троих стихия, либо null. */
function squadElement(team) {
  const els = (team || []).map((h) => h && h.element).filter(Boolean);
  if (els.length < 3 || els.length !== (team || []).length) return null;
  return els.every((e) => e === els[0]) ? els[0] : null;
}

/** Применить бонус одностихийного отряда. Вызывается при сборке команды. */
function applySquadElementBonus(team) {
  if (!squadElement(team)) return team || [];
  return team.map((h) => {
    const out = {
      ...h,
      sameElementSquad: true,
      squadElementDamageMult: (Number(h.squadElementDamageMult) || 1) * (1 + SAME_ELEMENT_BONUS),
    };
    if (out.maxHp) {
      out.maxHp = Math.round(out.maxHp * (1 + SAME_ELEMENT_BONUS));
      if (out.curHp != null) out.curHp = Math.min(out.curHp === h.maxHp ? out.maxHp : out.curHp, out.maxHp);
      if (out.hp != null) out.hp = out.maxHp;
    }
    return out;
  });
}

/**
 * Соперничество корон (1.9.56): два и больше мифика в одном отряде мешают друг
 * другу — каждый теряет свою уникальную черту и часть запаса прочности.
 *
 * Зачем правило вместо подгонки чисел. Мификов ровно трое, и собранные вместе
 * они выигрывали арену почти всегда. Срез урона это не лечил вовсе: при
 * истечении раундов побеждает тот, у кого выше процент здоровья, поэтому отряд
 * из трёх мификов держал 100% побед даже при уроне ×0.60 — он выигрывал не
 * уроном, а живучестью. Значит и штраф должен быть по живучести.
 *
 * Замер: при отключённых чертах и здоровье ×0.40 (это и есть трое) доля побед
 * падает со 100% до примерно 79% — мифики остаются сильными, но перестают быть
 * безальтернативными. Два мифика получают половину штрафа.
 */
const MYTHIC_RIVALRY_HP_PENALTY = 0.26;

const isMythic = (h) => String(h && h.rarity).toLowerCase() === 'mythic';

/** Сколько мификов в отряде. */
function mythicCount(team) {
  return (team || []).filter(isMythic).length;
}

/**
 * Соперничество корон ОТМЕНЕНО (1.9.70, решение владельца: «убери правило, что
 * мифики не подходят друг другу»).
 *
 * Раньше два мифика в отряде резали друг другу здоровье на 26% за каждого сверх
 * первого и полностью гасили уникальные черты. Игрок, собравший двух мификов,
 * получал отряд слабее, чем с одним, — и не понимал почему.
 *
 * Функция оставлена как no-op: её зовут из сборки команды в нескольких режимах,
 * и выкорчёвывать вызовы значит трогать боевые пути ради нуля пользы.
 */
function applyMythicRivalry(team) {
  return team || [];
}

function roleCounterMultiplier(attackerRole, defenderRole, defender = null) {
  // Явная слабость монстра сильнее общего кольца контр — ради неё и стоит
  // перекраивать отряд. У героев (PvP/арена) кольцо остаётся прежним.
  // Сравнение — по семейству: слабость «атакеры» бьют все атакеры, а не один
  // внутренний стиль (раньше «лучники» — ровно один герой из 54).
  const atk = roleFamily(attackerRole);
  if (defender?.weakTo && atk && roleFamily(defender.weakTo) === atk) {
    return MONSTER_WEAKNESS_BONUS;
  }
  return ROLE_COUNTER[atk] === roleFamily(defenderRole) ? ROLE_COUNTER_BONUS : 1;
}

module.exports = {
  inferRole,
  THREAT_WEIGHT,
  COMBAT_TARGETING,
  ROLE_FAMILY,
  roleFamily,
  ROLE_COUNTER,
  ROLE_COUNTER_BONUS,
  MONSTER_WEAKNESS_BONUS,
  counterRoleFor,
  SAME_ELEMENT_BONUS,
  squadElement,
  applySquadElementBonus,
  MYTHIC_RIVALRY_HP_PENALTY,
  isMythic,
  mythicCount,
  applyMythicRivalry,
  roleCounterMultiplier,
};
