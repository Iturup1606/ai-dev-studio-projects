/**
 * Прокачка навыков: ступени урона, перки уровней, «мёртвые» перки, шкала
 * уровня и рост длительности контроля. Вынесено из combat-engine.js (аудит
 * боя, разбиение монолита) без изменения поведения — сторожит эталон
 * tests/combat-golden.test.js. Зеркало на клиенте: frontend/src/utils/skillStats.js.
 */
const { isAoeSkill, resolveSkillBehavior } = require('../skill-behavior');

const MIN_SKILL_COOLDOWN = 2;

// 1.9.13 (жалоба владельца: «улучшаются за алмазы, а процентов добавляется мало»).
// Навык игрока качается до 5 уровня, и при шаге 2–3.5% максимум давал +10–17% —
// апгрейд за алмазы не ощущался вообще, а у навыков без урона (замедление,
// молчание) не менялось ни одно видимое число.
//
// Шаг игрока поднят до +8% за уровень (уровень 5 = +40%), но у МОНСТРОВ «уровень
// навыка» производный от этажа (до 40, см. pve-monsters), и тот же шаг раздул бы
// им силу статусов в разы. Поэтому берём МАКСИМУМ из двух дорожек: крупный шаг
// работает на первых пяти уровнях (потолок игрока), а дальше действует прежняя
// линейная кривая монстров — их баланс не двигается.
const SKILL_MAX_LEVEL = 10;
/**
 * 2.0.19. Уровни навыка перестали быть одинаковыми ступеньками «+процент».
 *
 * Замер показал структурную проблему: урон навыка считается от статов, поэтому
 * прибавка к статам усиливает ВСЕ навыки сразу, а прокачка — только один. Пока
 * снаряжение даёт кратный прирост статов, никакой множитель навыка его не
 * догонит (навыки 5 уровня против статов +50% — 15% побед).
 *
 * Так это решают игры жанра: Epic Seven и Summoners War дают на средних узлах
 * «−1 ход перезарядки», Watcher of Realms на последних — «+1 цель». Это то,
 * что снаряжение не покупает ни за какие деньги, потому что оно не про числа.
 *
 * Раскладка уровней:
 *   1, 2, 4 — сила навыка (+40% каждый, итого +120% против прежних +125%);
 *   3       — перезарядка короче на ход;
 *   5       — одиночный удар задевает вторую цель, а эффекты навыка
 *             срабатывают гарантированно.
 */
// 2.1.x (решение владельца): урон растёт и ЗА пятым уровнем. Раньше силовых
// ступеней было три — с 4-го процент замирал, и уровни 6–10 покупались впустую.
// Зеркало frontend/src/utils/skillStats.js.
const SKILL_DAMAGE_LEVELS = [1, 2, 4, 6, 8, 10];
/** Потолок силовой шкалы. Поднят с 2.5 — иначе он съедал новые ступени. */
const SKILL_DAMAGE_CAP_MULT = 3.4;
/**
 * Потолок ГЛУБОКОЙ кривой (монстры: level = floor/2 до 40) остался прежним.
 * Он не должен ехать за геройским: подъём 2.5 → 3.4 задумывался для прокачки
 * игрока, а не для сложности PvE. Сегодня разницы не видно (на 40 уровне выходит
 * 2.2, ниже обоих потолков), но потолок — про то, что будет при следующем
 * расширении этажей, а не про то, что упирается сейчас.
 */
const SKILL_DEEP_CAP_MULT = 2.5;
/** Сколько «силовых» ступеней пройдено к этому уровню навыка. */
// Нечётные уровни 3/5/7/9 — ПОЛ-ступени урона (решение владельца 2026-09-12:
// «навыки каждый уровень должен повышаться»). Раньше они платили только
// перком, и «прокачал — бьёт как раньше» было правдой. Теперь 3-й уровень —
// середина между 2-м и 4-м и т.д.: ни один уровень не слабее прежнего, потолок
// ×3.4 на 10-м тот же, перки (перезарядка, рикошет) остаются.
const SKILL_HALF_STEP_LEVELS = [3, 5, 7, 9];
function skillDamageSteps(level) {
  const full = SKILL_DAMAGE_LEVELS.filter((l) => l <= level).length;
  return full + (SKILL_HALF_STEP_LEVELS.includes(Math.round(level)) ? 0.5 : 0);
}
/**
 * Ступени 3 и 5 — привилегия ПРОКАЧКИ, а не всякого, у кого высокий «уровень
 * навыка». У монстров он производный от этажа и на F10 равен как раз пяти:
 * без этой проверки враги получали и вторую цель, и пробитие сопротивления —
 * замер показал F10 53% побед вместо коридора 75–90%.
 */
function hasSkillPerk(fighter, skill, level) {
  if (String(fighter?.unitType || '') === 'monster' || fighter?.isBoss) return false;
  const lv = Number(skill?.level) || 0;
  return lv >= level && lv <= SKILL_MAX_LEVEL;
}
const SKILL_COOLDOWN_LEVEL = 3;  // с этого уровня перезарядка короче на ход
const SKILL_SPLASH_LEVEL = 5;    // с этого — одиночный удар бьёт вторую цель
// 2.1.x (жалоба «уровни 7 и 9 берут кристаллы и ничего не дают»): верхние
// нечётные уровни повторяют перки нижних — процентом их не платим (урон растёт
// на 6/8/10), а поведением навыка, которое снаряжение не покупает.
const SKILL_COOLDOWN2_LEVEL = 7; // перезарядка короче ещё на ход (всего −2, не ниже 2)
const SKILL_SPLASH2_LEVEL = 9;   // рикошет задевает и третью цель
// Перк, которому некуда сработать (2.1.x, аудит боя). У навыка с перезарядкой 2
// «−1 ход» упирается в пол MIN_SKILL_COOLDOWN, у площадного «+цель» целей не
// добавляет — на главных навыках 4 уровня из 10 брали кристаллы впустую. Такой
// уровень платит +10% к ПРЯМОМУ урону навыка. Только героям (как и сами перки).
const DEAD_PERK_DAMAGE_BONUS = 0.10;
/** Сколько перков навыка на его уровне не могут сработать (0–4). */
function deadPerkCount(skill) {
  const lv = Number(skill?.level) || 0;
  if (lv < SKILL_COOLDOWN_LEVEL || lv > SKILL_MAX_LEVEL) return 0;
  if (!(Number(skill?.damagePct) > 0)) return 0;
  const area = isAoeSkill(skill);
  let n = 0;
  if (Number(skill?.slot) === 3) {
    // Ульта героя (аудит 13.09): перки 3/7 снимают ЯРОСТЬ, а не ход
    // перезарядки. Ульта за 60 упирается в пол ULT_RAGE_MIN сразу, за 70 — на
    // 7-м уровне: такой перк мёртв и платит +10% урона, как «−1 ход» у навыка
    // с перезарядкой 2. Раньше мёртвость смотрела на cooldown ульты — мимо.
    const base = Math.max(ULT_RAGE_MIN, Math.round(Number(skill?.rageCost) || ULT_RAGE_BASE));
    if (lv >= SKILL_COOLDOWN_LEVEL && base - ULT_RAGE_PERK_STEP < ULT_RAGE_MIN) n += 1;
    if (lv >= SKILL_COOLDOWN2_LEVEL && base - 2 * ULT_RAGE_PERK_STEP < ULT_RAGE_MIN) n += 1;
  } else {
    const cd = Math.round(Number(skill?.cooldown) || 0);
    if (lv >= SKILL_COOLDOWN_LEVEL && cd - 1 < MIN_SKILL_COOLDOWN) n += 1;
    if (lv >= SKILL_COOLDOWN2_LEVEL && cd - 2 < MIN_SKILL_COOLDOWN) n += 1;
  }
  // «Вторая цель» 5-го уровня пуста и у навыка, который и так бьёт двоих
  // (behavior.splash, 13 навыков): applyCleaveSplash даёт ту же вторую цель.
  // Третья цель 9-го уровня у такого навыка живая.
  if (lv >= SKILL_SPLASH_LEVEL && (area || resolveSkillBehavior(skill).splash)) n += 1;
  if (lv >= SKILL_SPLASH2_LEVEL && area) n += 1;
  return n;
}
/**
 * УЛЬТА ОТ ЯРОСТИ (2026-09-13, структура «Атака / Навык / Ульта / Талант» по
 * заказу владельца, как в Honkai: Star Rail, AFK и Hero Wars). Ульта героя
 * (слот 3) больше не ждёт перезарядку — она срабатывает, когда ярость дошла до
 * её цены. Цена — поле rageCost каталога (по умолчанию 100; сильнейшие массовые
 * ульты дороже); перки 3 и 7 уровня вместо «КД −1» снимают по 10 ярости.
 * Зеркало на клиенте: frontend/src/utils/skillStats.js ultRageCost.
 */
const ULT_RAGE_BASE = 100;
const ULT_RAGE_PERK_STEP = 10;
const ULT_RAGE_MIN = 60;
function ultRageCost(skill) {
  const base = Math.max(ULT_RAGE_MIN, Math.round(Number(skill?.rageCost) || ULT_RAGE_BASE));
  const lv = Number(skill?.level) || 0;
  const cut = (lv >= SKILL_COOLDOWN_LEVEL ? 1 : 0) + (lv >= SKILL_COOLDOWN2_LEVEL ? 1 : 0);
  return Math.max(ULT_RAGE_MIN, base - ULT_RAGE_PERK_STEP * cut);
}
function deadPerkDamageMult(fighter, skill) {
  if (String(fighter?.unitType || '') === 'monster' || fighter?.isBoss) return 1;
  return 1 + DEAD_PERK_DAMAGE_BONUS * deadPerkCount(skill);
}

/**
 * Пустые перки навыка БЕЗ урона (2026-09-13, аудит навыков). «Вторая и третья
 * цель» 5/9 у лечения, щита или баффа не значат ничего, «−1 ход» у навыка с
 * перезарядкой 2–3 упирается в пол MIN_SKILL_COOLDOWN, у ульты за 60–70 — в
 * пол ярости. Замер: у 68 навыков без урона уровни 5 и 9 были пустыми, у 21 —
 * ещё 3 и 7. Такой перк платит +10% СИЛЫ эффекта (лечение, щит, бафф) — как
 * навыки с уроном получают +10% урона (deadPerkCount). У навыка контроля 5-й
 * уровень живой — пробитие сопротивления (statuses.js), его не считаем.
 */
function deadPerkEffectCount(skill) {
  const lv = Number(skill?.level) || 0;
  if (lv < SKILL_COOLDOWN_LEVEL || lv > SKILL_MAX_LEVEL) return 0;
  if (Number(skill?.damagePct) > 0) return 0;   // навыки с уроном — deadPerkCount
  let n = 0;
  if (Number(skill?.slot) === 3) {
    const base = Math.max(ULT_RAGE_MIN, Math.round(Number(skill?.rageCost) || ULT_RAGE_BASE));
    if (base - ULT_RAGE_PERK_STEP < ULT_RAGE_MIN) n += 1;
    if (lv >= SKILL_COOLDOWN2_LEVEL && base - 2 * ULT_RAGE_PERK_STEP < ULT_RAGE_MIN) n += 1;
  } else {
    const cd = Math.round(Number(skill?.cooldown) || 0);
    if (cd - 1 < MIN_SKILL_COOLDOWN) n += 1;
    if (lv >= SKILL_COOLDOWN2_LEVEL && cd - 2 < MIN_SKILL_COOLDOWN) n += 1;
  }
  const b = resolveSkillBehavior(skill);
  const cc = !!(b.stun || b.freeze || b.sleep || b.silence);
  if (lv >= SKILL_SPLASH_LEVEL && !cc) n += 1;
  if (lv >= SKILL_SPLASH2_LEVEL) n += 1;
  return n;
}
/** Множитель силы эффекта навыка без урона за пустые перки — только герою игрока. */
function deadPerkEffectMult(fighter, skill) {
  if (!fighter?.playerHero) return 1;
  return 1 + DEAD_PERK_DAMAGE_BONUS * deadPerkEffectCount(skill);
}
// 2.0.19 (ТЗ владельца: «навыки должны быть на первом месте»). Замер до правки:
// полная прокачка навыков (1→5) проигрывала простому +20% к статам — 38.7%
// побед. Причина в том, что урон навыка и так считается от статов, поэтому
// прибавка к статам усиливает ВСЕ навыки сразу, а прокачка — только один.
// Шаг поднят с 0.08 до 0.25: навык 5 уровня даёт +125% силы вместо +40%.
const SKILL_STEP_HERO = 0.40;  // сила эффекта и урон, за СИЛОВУЮ ступень
const SKILL_STEP_SOFT = 0.05;  // хил и длительность — растут мягче
const SKILL_STEP_DEEP = 0.03;  // прежний шаг: «уровни» монстров выше пятого

function skillLevelScale(skill, perLevel = SKILL_STEP_HERO, cap = SKILL_DAMAGE_CAP_MULT) {
  const lv = Math.max(0, skill?.level || 0);
  // Две РАЗДЕЛЬНЫЕ дорожки, а не максимум из двух. Пока шаг игрока был мелким
  // (0.08), максимум работал правильно: на уровнях выше пятого перевешивала
  // кривая монстров. С шагом 0.25 геройская часть стала перебивать её и на
  // глубоких этажах — враг с «уровнем навыка 14» получал ×2.25 вместо ×1.42,
  // то есть сложность PvE уезжала там, где её никто не трогал.
  // Ступени (1/2/4) — только у СИЛОВОЙ ветки: там уровни 3 и 5 платят не
  // процентом, а перезарядкой и второй целью. Длительность контроля и лечение
  // растут по-прежнему ровно, иначе «стан на 5 уровне» перестал бы удлиняться
  // и прокачка контролёров молча обесценилась бы.
  const steps = perLevel === SKILL_STEP_HERO ? skillDamageSteps(lv) : Math.min(lv, SKILL_MAX_LEVEL);
  if (lv <= SKILL_MAX_LEVEL) return Math.min(cap, 1 + perLevel * steps);
  return Math.min(Math.min(cap, SKILL_DEEP_CAP_MULT), 1 + SKILL_STEP_DEEP * lv);
}

// 1.9.60 (заказ владельца: «все навыки должны иметь числовые значения для
// прокачки, а тем, кто замедляет/глушит, — придумать, что меняется при
// улучшении»). До этого у контроля росла только сила slow/mark/curse, а стан,
// молчание и анти-хил за 5 уровней не меняли ни одного числа.
//
// Рост CC по уровню навыка — две дорожки:
//  1) СИЛА эффекта (slow, blind, mark, curse, anti_heal): power ×=
//     skillLevelScale(skill, SKILL_STEP_HERO) — кривая урона (+8%/ур, ×1.4 на
//     5 ур). Сила читается в бою: slow −18%×pow к скорости и −10%×pow к урону,
//     blind +14%×pow к промаху, mark +12%×pow к урону по цели (кап 35%), curse
//     +10%×pow (кап 25%), anti_heal режет лечение на 55%×pow (пол 15%).
//  2) ДЛИТЕЛЬНОСТЬ (stun, freeze, silence): round(base × шкала), шкала =
//     skillLevelScale(skill, CC_STEP_DURATION, CC_DURATION_CAP). Шаг 10%, а не
//     мягкие 5%: раунды целые, и при +5% одноходовый стан (round(1×1.25)=1)
//     не вырос бы никогда — а рост «глушащих» навыков и был заказан. Итог:
//     база 1 → 2 хода на 5 ур, база 2 → 3 хода с 3 ур, база 3 → 4 хода со
//     2 ур. Потолок ×1.5 держит глубокие «уровни» монстров (skillLevelScale
//     берёт их прежнюю кривую, геройская часть обрезана пятым уровнем).
const CC_STEP_DURATION = 0.10; // длительность контроля, за уровень игрока
const CC_DURATION_CAP = 1.5;   // потолок роста длительности контроля

/** Длительность duration-CC с учётом уровня навыка (в ходах, минимум 1). */
function ccDurationTurns(baseTurns, skill) {
  const base = Math.max(1, Math.round(Number(baseTurns) || 1));
  return Math.max(1, Math.round(base * skillLevelScale(skill, CC_STEP_DURATION, CC_DURATION_CAP)));
}

// Урон НАВЫКОВ по редкости (решение владельца: «навыки по редкости тоже должны
// быть увеличены»). damagePct в каталоге НЕ монотонен по редкости (коммон 140%
// перебивал редких/эпиков, легендарные нюки — мификов), а редакция 216 описаний
// в трёх локалях рассинхронила бы карточки. Поэтому редкость усиливает урон
// навыка в РАНТАЙМЕ — тем же приёмом, что rarityStatBoost для статов. Кривая
// монотонна и умеренна: сила высокой редкости — сумма (статы × навыки), а не
// один рывок, чтобы не сжать длину боя.
const RARITY_SKILL_MULT = {
  common: 1.0,
  uncommon: 1.05,
  rare: 1.10,
  epic: 1.18,
  legendary: 1.28,
  mythic: 1.40,
};
function skillRarityMult(rarity) {
  return RARITY_SKILL_MULT[String(rarity || '').toLowerCase()] ?? 1;
}

module.exports = {
  RARITY_SKILL_MULT,
  skillRarityMult,
  SKILL_MAX_LEVEL,
  SKILL_DAMAGE_LEVELS,
  SKILL_DAMAGE_CAP_MULT,
  SKILL_DEEP_CAP_MULT,
  skillDamageSteps,
  hasSkillPerk,
  SKILL_COOLDOWN_LEVEL,
  SKILL_SPLASH_LEVEL,
  SKILL_COOLDOWN2_LEVEL,
  SKILL_SPLASH2_LEVEL,
  DEAD_PERK_DAMAGE_BONUS,
  deadPerkCount,
  deadPerkDamageMult,
  deadPerkEffectMult,
  deadPerkEffectCount,
  SKILL_STEP_HERO,
  SKILL_STEP_SOFT,
  SKILL_STEP_DEEP,
  skillLevelScale,
  CC_STEP_DURATION,
  CC_DURATION_CAP,
  ccDurationTurns,
  MIN_SKILL_COOLDOWN,
  ULT_RAGE_BASE,
  ULT_RAGE_PERK_STEP,
  ULT_RAGE_MIN,
  ultRageCost,
};
