/** Форматирование числовых параметров навыков для UI. */

import passivesTable from '../../../shared/passives.json';

const PASSIVE_DEFS = passivesTable.passives;

const TEAM_HEAL_RE = /аур|команд|всех|союзник|team|party|отряд/i;
const MARK_RE = /метк|печат|mark|охот|слабост/i;
const LIFESTEAL_RE = /вампир|похищ|lifesteal|кровопий|высасыв/i;
const TAUNT_RE = /провок|taunt|агро|защит.*команд|прикрыт/i;
const ANTI_HEAL_RE = /anti.?heal|запрет.*леч|проклят.*исцел|reduces?\s+(?:their\s+)?healing|reduce(?:s)?\s+.*\bhealing\b/i;
// CC-регулярки — зеркало backend/skill-behavior.js. Правки — в оба файла.
const SLOW_RE = /slow|chill|freeze|snare|web|glacial|winter|\bbinds?\b|bloodbind|замедл|(?<![а-яёa-z])путы|сковыв/i;
const FREEZE_RE = /freeze|freezes|мерзлот|ледян.*пут|action\s+gauge/i;
const SILENCE_RE = /silence|lull|mute|молчан|немот/i;
const BLIND_RE = /blind|lower(?:s)?\s+enemy\s+acc|reduces?\s+(?:enemy\s+)?acc|ослеп|метк.*точн/i;
const CURSE_RE = /curse|hex|lower(?:s)?\s+enemy\s+def|reduces?\s+(?:enemy\s+)?def|проклят/i;
const STUN_RE = /stun|оглуш|обездвиж|delays?\s+(?:one\s+)?enem(?:y|ies)?(?:'s)?\s+(?:next\s+)?action|delays?\s+all\s+enem|time\s+collapse|time\s+fracture/i;
// Баффы — зеркало backend/skill-behavior.js. Правки — в оба файла: карточка
// обязана показывать то, что вешает бой, а не то, что написано в описании.
const BUFF_ATK_RE = /\batk\b|attack|empower|ярост|\+\s*%?\s*(atk|attack|урон)|повыш\w*\s+(атак|урон)|increases?\s+(?:ally'?s?\s+)?(?:atk|attack)/i;
const BUFF_DEF_RE = /def|defense|armor|brace|guard|hold the line|защит|брон|стойк|щит|wall|bastion|barrier/i;
const BUFF_CRIT_RE = /crit|foresight|aim|метк.*крит|крит/i;
const BUFF_EVASION_RE = /evas|dodge|camouflage|veil|mirage|уклон|скрыт|камуфл|мираж/i;
const SHIELD_RE = /shield|ward|aegis|wall|barrier|bastion|bulwark|(?<![а-яёa-z])щит|покров|барьер|оплот/i;
const REGEN_RE = /regen|restore|renew|mend|реген|восстанов|исцеляет.*кажд/i;
// Скорость — зеркало backend/skill-behavior.js (2.0.5). Порядок хода считается
// от agi: slow его понижает, haste повышает. Отдельные регулярки, а не общее
// слово «speed»: в описаниях билдов оно означает темп героя, а не эффект.
const SPD_DOWN_RE = /(?:reduces?|lowers?|drops?|drains?)\s+(?:the\s+)?(?:enemy\s+|their\s+|its\s+)?spd|spd\s+down|снижа\w*\s+скорост/i;
const SPD_UP_RE = /(?:raises?|grants?|gains?|boosts?)\s+(?:own\s+|all\s+)?(?:allies?\s+|ally\s+)?spd|spd\s+spike|повыша\w*\s+скорост/i;

// Зеркало LEGACY_BEHAVIOR из backend/skill-behavior.js — CC и баффы каталожных
// навыков без явного behavior: для них текстовый вывод ненадёжен.
const LEGACY_CC = {
  'Hunter Focus': { buffAtk: true },
  'Heavy Swing': { curse: true, buffDef: true }, 'Bone Crush': { buffDef: true },
  'Blood Frenzy': { buffAtk: true }, 'Graveyard Smash': { buffEvasion: true },
  'Rusty Counter': { buffAtk: true }, 'Piercing Bolt': { buffDef: true },
  'Piercing Pin': { curse: true, buffDef: true }, 'Blackwood Barrage': { buffCrit: true },
  'Deep Cut': { buffAtk: true },
  'Hammer Break': { curse: true, buffDef: true }, 'Blood Rune': { buffAtk: true },
  'Moonlit Volley': { buffCrit: true }, 'Veil Riposte': { buffEvasion: true },
  'Dusk Charge': { buffAtk: true },
  'Raid Fury': { buffAtk: true }, 'Iron Vein': { buffDef: true },
  'Veil Execution': { buffAtk: true, buffEvasion: true },
  'Veil Strike': { buffCrit: true, buffEvasion: true },
  'Totem of Hunger': { buffAtk: true },
  'Chain Cleaver': { buffDef: true }, 'Ash Brand': { buffCrit: true },
  'Molten Awakening': { buffAtk: true },
  'Cataclysm Roar': { buffAtk: true, buffDef: true },
  'Lunar Judgment': { buffAtk: true }, 'Moonblade Arc': { buffAtk: true },
  'Legion of the Crypt': { slow: true }, 'Crypt Aura': { buffAtk: true },
  'Infernal Kiss': { buffAtk: true }, 'Seduction Feint': { buffDef: true },
  'Titan Rupture': { slow: true, curse: true, buffDef: true }, 'Titan Blood': { buffAtk: true },
  'Throne of Ice': { freeze: true }, 'Seeking Bolt': { buffDef: true },
  "Hunter's Breath": { buffCrit: true },
  'War Banner of Blood': { buffAtk: true, buffDef: true },
  'Lockstep March': { buffDef: true }, "Beast King's Fury": { buffAtk: true },
  'Blade Orbit': { buffAtk: true },
};

export function inferSkillBehavior(skill) {
  if (!skill) return {};
  const legacy = LEGACY_CC[skill.name] || {};
  const text = `${skill.name || ''} ${skill.desc || ''}`;
  const inferred = {
    teamHeal: TEAM_HEAL_RE.test(text),
    mark: MARK_RE.test(text),
    lifesteal: LIFESTEAL_RE.test(text),
    taunt: TAUNT_RE.test(text),
    antiHeal: ANTI_HEAL_RE.test(text),
    slow: legacy.slow || ((SLOW_RE.test(text) || SPD_DOWN_RE.test(text)) && !FREEZE_RE.test(text)),
    haste: SPD_UP_RE.test(text),
    freeze: legacy.freeze || FREEZE_RE.test(text),
    silence: SILENCE_RE.test(text),
    blind: BLIND_RE.test(text),
    stun: STUN_RE.test(text),
    curse: legacy.curse || (CURSE_RE.test(text) && !MARK_RE.test(text)),
    buffAtk: legacy.buffAtk || BUFF_ATK_RE.test(text),
    buffDef: legacy.buffDef || BUFF_DEF_RE.test(text) || SHIELD_RE.test(text),
    buffCrit: legacy.buffCrit || BUFF_CRIT_RE.test(text),
    buffEvasion: legacy.buffEvasion || BUFF_EVASION_RE.test(text),
    shield: SHIELD_RE.test(text),
    regen: REGEN_RE.test(text),
  };
  const explicit = skill.behavior || skill.skillBehavior;
  if (typeof explicit === 'string') return { ...inferred, actionType: explicit };
  // Явный behavior каталога — единственный источник механики, текст описания
  // её не дополняет. Зеркало backend/skill-behavior.js: иначе карточка снова
  // покажет эффекты, которых в бою нет.
  if (explicit && typeof explicit === 'object') return { ...explicit };
  return inferred;
}

// Зеркало backend/combat-engine.js (skillLevelScale + шаги). Правки — в оба файла:
// расхождение означало бы, что на карточке одно число, а в бою другое.
export const SKILL_MAX_LEVEL = 10;
export const SKILL_STEP_HERO = 0.40; // сила эффекта и урон, за СИЛОВУЮ ступень
export const SKILL_STEP_SOFT = 0.05; // хил и длительность
export const SKILL_STEP_DEEP = 0.03; // «уровни» монстров выше пятого
// Шаг ПАССИВНОГО навыка за уровень — зеркало combat-engine.js. Больше, чем у
// активных: проценты пассивки невелики, и при шаге 8% прокачка была незаметна.
export const PASSIVE_LEVEL_STEP = 0.15;

// Уровни, на которых растёт СИЛА навыка. Остальные платят иным: 3 — короче
// перезарядка, 5 — удар задевает вторую цель и эффекты пробивают сопротивление.
// Зеркало backend/combat-engine.js.
// 2.1.x (решение владельца): урон растёт и ЗА пятым уровнем. Раньше силовых
// ступеней было три ([1,2,4]) — с 4-го уровня процент замирал, и уровни 6–10
// покупались за алмазы впустую. Добавлены ступени 6/8/10, потолок поднят с ×2.5
// до ×3.4, иначе он съедал новые ступени (при базе 120%: 264% → 312/360/408%).
export const SKILL_DAMAGE_LEVELS = [1, 2, 4, 6, 8, 10];
export const SKILL_DAMAGE_CAP_MULT = 3.4;
// Потолок глубокой кривой (монстры) за геройским не поехал — см. combat-engine.js.
export const SKILL_DEEP_CAP_MULT = 2.5;
export const SKILL_COOLDOWN_LEVEL = 3;
export const SKILL_SPLASH_LEVEL = 5;
// 2.1.x: 7 — перезарядка короче ещё на ход, 9 — рикошет в третью цель.
export const SKILL_COOLDOWN2_LEVEL = 7;
export const SKILL_SPLASH2_LEVEL = 9;
// Перк, которому некуда сработать (2.1.x) — зеркало combat-engine deadPerkCount:
// «−1 ход» у навыка с перезарядкой 2 упирается в пол, «+цель» у площадного не
// добавляет целей. Такой уровень платит +10% прямого урона навыка. Паритет
// с сервером держит skillDeadPerk.test.js.
export const MIN_SKILL_COOLDOWN = 2;
export const DEAD_PERK_DAMAGE_BONUS = 0.10;
export function skillDeadPerkCount(skill) {
  const lv = Number(skill?.level) || 0;
  if (lv < SKILL_COOLDOWN_LEVEL || lv > SKILL_MAX_LEVEL) return 0;
  if (!(Number(skill?.damagePct) > 0)) return 0;
  const b = inferSkillBehavior(skill);
  const area = b.aoe !== false && !(b.splash === true && b.aoe !== true) && (b.aoe === true || b.actionType === 'aoe');
  let n = 0;
  if (Number(skill?.slot) === 3) {
    // Ульта: перки 3/7 снимают ярость, мёртвы у упёршейся в пол цены (13.09).
    const base = Math.max(ULT_RAGE_MIN, Math.round(Number(skill?.rageCost) || ULT_RAGE_BASE));
    if (lv >= SKILL_COOLDOWN_LEVEL && base - ULT_RAGE_PERK_STEP < ULT_RAGE_MIN) n += 1;
    if (lv >= SKILL_COOLDOWN2_LEVEL && base - 2 * ULT_RAGE_PERK_STEP < ULT_RAGE_MIN) n += 1;
  } else {
    const cd = Math.round(Number(skill?.cooldown) || 0);
    if (lv >= SKILL_COOLDOWN_LEVEL && cd - 1 < MIN_SKILL_COOLDOWN) n += 1;
    if (lv >= SKILL_COOLDOWN2_LEVEL && cd - 2 < MIN_SKILL_COOLDOWN) n += 1;
  }
  // «Вторая цель» 5-го уровня пуста и у навыка, который и так бьёт двоих.
  if (lv >= SKILL_SPLASH_LEVEL && (area || b.splash === true)) n += 1;
  if (lv >= SKILL_SPLASH2_LEVEL && area) n += 1;
  return n;
}
// Зеркало backend deadPerkEffectCount (13.09): у навыка БЕЗ урона пустые перки
// («−1 ход» в полу перезарядки, «+цель» у навыка без удара) платят +10% силы
// эффекта — щита, баффа, контроля, лечения. 5-й уровень у контроля живой
// (пробитие сопротивления). В бою множитель только у героя игрока — карточка
// и есть карточка героя игрока.
export function skillDeadPerkEffectCount(skill) {
  const lv = Number(skill?.level) || 0;
  if (lv < SKILL_COOLDOWN_LEVEL || lv > SKILL_MAX_LEVEL) return 0;
  if (Number(skill?.damagePct) > 0) return 0;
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
  const b = inferSkillBehavior(skill);
  const cc = !!(b.stun || b.freeze || b.sleep || b.silence);
  if (lv >= SKILL_SPLASH_LEVEL && !cc) n += 1;
  if (lv >= SKILL_SPLASH2_LEVEL) n += 1;
  return n;
}
/** Сила эффекта навыка на уровне level — шкала уровня × надбавка за пустые перки. */
function effectPow(skill, level) {
  return skillLevelScale({ level }, SKILL_STEP_HERO)
    * (1 + DEAD_PERK_DAMAGE_BONUS * skillDeadPerkEffectCount({ ...skill, level }));
}
// Зеркало backend/combat/skill-levels.js: нечётные уровни 3/5/7/9 — пол-ступени
// урона (решение владельца 2026-09-12: «каждый уровень должен повышаться»).
export const SKILL_HALF_STEP_LEVELS = [3, 5, 7, 9];
function skillDamageSteps(level) {
  const full = SKILL_DAMAGE_LEVELS.filter((l) => l <= level).length;
  return full + (SKILL_HALF_STEP_LEVELS.includes(Math.round(level)) ? 0.5 : 0);
}

export function skillLevelScale(skill, perLevel = SKILL_STEP_HERO, cap = SKILL_DAMAGE_CAP_MULT) {
  const lv = Math.max(0, Number(skill?.level) || 0);
  // Две раздельные дорожки (2.0.19): уровни игрока идут крупным шагом, «уровни»
  // монстров выше пятого — прежней пологой кривой. Прежний максимум из двух
  // после подъёма шага начал усиливать и монстров глубоких этажей.
  const steps = perLevel === SKILL_STEP_HERO ? skillDamageSteps(lv) : Math.min(lv, SKILL_MAX_LEVEL);
  if (lv <= SKILL_MAX_LEVEL) return Math.min(cap, 1 + perLevel * steps);
  return Math.min(Math.min(cap, SKILL_DEEP_CAP_MULT), 1 + SKILL_STEP_DEEP * lv);
}

// Зеркало backend/combat-engine.js (1.9.60): рост контроля по уровню навыка.
// Длительность-CC (stun/freeze/silence): round(base × шкала), шаг 10%/ур,
// потолок ×1.5. Сила-CC (slow/blind/mark/curse/antiHeal) растёт через power
// по кривой SKILL_STEP_HERO — проценты ниже повторяют боевые формулы.
// Зеркало CC_SKIP_MAX_TURNS (backend/combat/statuses.js): потолок пропуска ходов.
export const CC_SKIP_MAX_TURNS = 2;
export const CC_STEP_DURATION = 0.10;
export const CC_DURATION_CAP = 1.5;

export function ccDurationTurns(baseTurns, skill) {
  const base = Math.max(1, Math.round(Number(baseTurns) || 1));
  return Math.max(1, Math.round(base * skillLevelScale(skill, CC_STEP_DURATION, CC_DURATION_CAP)));
}

// 2.0.19 (решение владельца: «потолка быть не должно»). Раньше урон навыка
// зажимался на ×4.5, и четыре навыка каталога (Brood Bite 1030%, Beast King's
// Fury 614%, Noble Drain 495%, Martyr's Blade 456%) били слабее, чем обещали.
// Значение оставлено ради обратной совместимости импортов, но больше не режет —
// зеркало backend skillDamageMultiplier.
export const SKILL_DAMAGE_CAP_PCT = Infinity;

/** Прирост силы навыка от уровня, % — то, что реально даёт апгрейд. */
export function skillEffectBonusPct(skill) {
  return Math.round((skillLevelScale(skill) - 1) * 100);
}

/** Сколько добавит СЛЕДУЮЩИЙ уровень, % — подпись на кнопке улучшения. */
export function skillNextLevelGainPct(skill) {
  const lv = Math.max(0, Number(skill?.level) || 0);
  if (lv >= SKILL_MAX_LEVEL) return 0;
  const next = skillLevelScale({ level: lv + 1 });
  return Math.max(0, Math.round((next - skillLevelScale(skill)) * 100));
}

/**
 * Перезарядка, которую навык реально имеет в бою на своём уровне — зеркало
 * skillCooldownRounds (backend/combat/actions.js): −1 ход с 3 уровня, ещё −1
 * с 7-го, не меньше двух. Раньше чип всегда показывал базу из каталога, и
 * «КД 5» на 7 уровне было враньём — в бою 3.
 */
export function skillCooldownAtLevel(skill) {
  if (!skill || skill.passive) return 0;
  const base = Math.max(0, Math.round(Number(skill.cooldown) || 0));
  const lv = Math.max(0, Number(skill.level) || 0);
  const cut = (lv >= SKILL_COOLDOWN_LEVEL ? 1 : 0) + (lv >= SKILL_COOLDOWN2_LEVEL ? 1 : 0);
  return Math.max(MIN_SKILL_COOLDOWN, base - cut);
}

// Зеркало backend/combat/skill-levels.js ultRageCost (2026-09-13): ульта героя
// (слот 3) заряжается яростью, а не перезарядкой; перки 3 и 7 уровня снимают
// по 10 ярости с её цены.
// Вампиризм навыка — зеркало SKILL_LIFESTEAL_PCT в backend/combat-engine.js (в %).
export const SKILL_LIFESTEAL_PCT = 25;
export const ULT_RAGE_BASE = 100;
export const ULT_RAGE_PERK_STEP = 10;
export const ULT_RAGE_MIN = 60;
export function ultRageCost(skill) {
  const base = Math.max(ULT_RAGE_MIN, Math.round(Number(skill?.rageCost) || ULT_RAGE_BASE));
  const lv = Math.max(0, Number(skill?.level) || 0);
  const cut = (lv >= SKILL_COOLDOWN_LEVEL ? 1 : 0) + (lv >= SKILL_COOLDOWN2_LEVEL ? 1 : 0);
  return Math.max(ULT_RAGE_MIN, base - ULT_RAGE_PERK_STEP * cut);
}

export function skillCombatStats(skill) {
  if (!skill) {
    return { damagePct: 0, healPct: 0, durationTurns: 0, cooldown: 0, damageCapped: false };
  }
  // Редкость героя усиливает урон навыка в бою (RARITY_SKILL_MULT, до ×1.4 у
  // мифика). Множитель присылает сервер вместе с навыком — своей копии таблицы
  // у клиента нет, иначе карточка и бой разошлись бы снова.
  const rarityMult = Number(skill.rarityMult) > 0 ? Number(skill.rarityMult) : 1;
  // Надбавка за «мёртвые» перки — как в бою (deadPerkDamageMult).
  const dmgScale = skillLevelScale(skill, SKILL_STEP_HERO) * (1 + DEAD_PERK_DAMAGE_BONUS * skillDeadPerkCount(skill)) * rarityMult;
  // 2026-09-13: лечение героя растёт тем же шагом, что урон (бой —
  // combat-engine applySupportHeal, «навык защищает по полной»).
  // Лечение — как в бою: шкала уровня × надбавка за пустые перки (deadPerkEffectMult).
  const healScale = skillLevelScale(skill, SKILL_STEP_HERO) * (1 + DEAD_PERK_DAMAGE_BONUS * skillDeadPerkEffectCount(skill));
  const rawDamage = Math.max(0, Number(skill.damagePct) || 0);
  return {
    // Потолка нет (2.0.19): 1030% на 5 уровне — это 2318%, ровно как в бою.
    damagePct: Math.max(0, Math.round(Math.min(SKILL_DAMAGE_CAP_PCT, rawDamage) * dmgScale)),
    damageCapped: rawDamage > SKILL_DAMAGE_CAP_PCT,
    // Лечение за каст — не больше 55% HP лекаря, выше «колено» 35% (бой:
    // combat-engine applySupportHeal, 13.09). Раньше чип обещал 48–75%, а бой
    // упирался в 55% жёстко.
    healPct: (() => {
      const v = (Number(skill.healPct) || 0) * healScale;
      return Math.max(0, Math.round(v <= 55 ? v : 55 + (v - 55) * 0.35));
    })(),
    durationTurns: Math.max(0, Math.round(Number(skill.durationTurns) || 0)),
    cooldown: skill.passive ? 0 : skillCooldownAtLevel(skill),
  };
}

// Эффекты, которые живут ходами. У навыка без них (мгновенное очищение, чистый
// удар) поле durationTurns в каталоге ничего не значит, и чип «⏱ 2 хода» на
// карточке обещал несуществующую длительность.
const TIMED_EFFECT_FLAGS = [
  'stun', 'freeze', 'slow', 'silence', 'blind', 'mark', 'curse', 'curseOnHit', 'antiHeal',
  'bleed', 'burn', 'wither', 'expose', 'poison', 'dot', 'taunt', 'shield', 'buffDef',
  'buffAtk', 'buffCrit', 'buffEvasion', 'regen', 'haste', 'fortify', 'immune', 'vamp', 'reflect',
];
export function skillHasTimedEffect(skill) {
  const b = inferSkillBehavior(skill);
  return TIMED_EFFECT_FLAGS.some((k) => b[k]);
}

export function skillBehaviorChips(skill) {
  const b = inferSkillBehavior(skill);
  const chips = [];
  if (b.teamHeal) chips.push({ key: 'teamHeal', icon: '👥', label: 'Командный хил', labelKey: 'skillChip.teamHeal' });
  if (b.mark) chips.push({ key: 'mark', icon: '🎯', label: 'Метка', labelKey: 'skillChip.mark' });
  if (b.lifesteal) chips.push({ key: 'lifesteal', icon: '🩸', label: 'Вампиризм', labelKey: 'skillChip.lifesteal' });
  if (b.taunt) chips.push({ key: 'taunt', icon: '🛡️', label: 'Провокация', labelKey: 'skillChip.taunt' });
  if (b.antiHeal) chips.push({ key: 'antiHeal', icon: '🚫', label: 'Анти-хил', labelKey: 'skillChip.antiHeal' });
  if (b.actionType === 'aoe') chips.push({ key: 'aoe', icon: '🌀', label: 'По площади', labelKey: 'skillChip.aoe' });
  if (b.cleanse) chips.push({ key: 'cleanse', icon: '✨', label: 'Снимает дебаффы', labelKey: 'skillChip.cleanse' });
  if (b.dispel) chips.push({ key: 'dispel', icon: '💨', label: 'Снимает баффы врага', labelKey: 'skillChip.dispel' });
  return chips;
}

/** Базовая атака героя из переданного контекста (число, герой или combatProfile). */
function resolveAtk(context) {
  if (context == null) return 0;
  if (typeof context === 'number') return Number.isFinite(context) ? context : 0;
  const atk = context.atk
    ?? context.combatProfile?.atk
    ?? context.combat?.atk
    ?? context.hero?.combatProfile?.atk;
  return Number(atk) || 0;
}

/**
 * Эффективный урон навыка = базовая атака × урон%.
 * damagePct масштабируется ролью, а не редкостью, поэтому сырой процент вводит в
 * заблуждение (у мифического героя он может быть ниже, чем у эпического). Здесь мы
 * приводим его к абсолютному значению урона, где более редкие герои читаются сильнее.
 * Нижняя граница 0.1 повторяет backend skillDamageMultiplier; верхнего потолка
 * с 2.0.19 нет — множитель навыка идёт как есть, а шкала уровня умножается
 * поверх, ровно в том порядке, в каком их перемножает бой.
 */
export function effectiveSkillDamage(skill, context) {
  const raw = Math.max(0, Number(skill?.damagePct) || 0);
  const atk = resolveAtk(context);
  if (raw <= 0 || atk <= 0) return 0;
  // Те же множители, что в skillCombatStats и в бою: надбавка за «мёртвые»
  // перки и редкость героя (её присылает сервер вместе с навыком).
  const rarityMult = Number(skill?.rarityMult) > 0 ? Number(skill.rarityMult) : 1;
  const mult = Math.min(SKILL_DAMAGE_CAP_PCT / 100, Math.max(0.1, raw / 100))
    * skillLevelScale(skill, SKILL_STEP_HERO)
    * (1 + DEAD_PERK_DAMAGE_BONUS * skillDeadPerkCount(skill))
    * rarityMult;
  return Math.round(atk * mult);
}

/**
 * Числовые чипы контроля (1.9.60): значение на текущем уровне → на 5-м.
 * Проценты/ходы повторяют боевые формулы combat-engine.js:
 *  slow −18%×pow к скорости, blind +14%×pow к промаху, mark +12%×pow к урону
 *  по цели (кап 35%), curse +10%×pow (кап 25%), antiHeal −55%×pow к лечению
 *  (кап 85%), stun/freeze/silence — длительность через ccDurationTurns.
 */
export function skillCcChips(skill) {
  const b = inferSkillBehavior(skill);
  const lv = Math.max(0, Number(skill?.level) || 0);
  const powCur = effectPow(skill, lv);
  const powMax = effectPow(skill, SKILL_MAX_LEVEL);
  // Потолок статуса — и на текущем уровне тоже: бой не даёт больше (иссушение
  // обрезано на 90%), а карточка писала «−84% → 108%».
  const pct = (base, cap) => {
    const cur = Math.min(cap, Math.round(base * powCur));
    const max = Math.min(cap, Math.round(base * powMax));
    return [cur, Math.max(cur, max)];
  };
  // Кривые боя героя игрока (combat-engine, 2026-09-13 «вложения без стен»):
  // метка — «колено» на пороге (сверх него рост на 35%, а не ноль), проклятие —
  // плавный пол множителя урона 0.65, уязвимость — без потолка. Карточка
  // показывает то же, что даст бой на уровнях 6–10.
  const knee = (v, t) => (v <= t ? v : t + (v - t) * 0.35);
  const kneePct = (base, t) => {
    const cur = Math.round(knee(base * powCur, t));
    return [cur, Math.max(cur, Math.round(knee(base * powMax, t)))];
  };
  const softFloorMult = (v, f) => (v >= f ? v : (f * f) / (2 * f - v));
  const cursePct = () => {
    const at = (pow) => Math.round((1 - softFloorMult(1 - 0.14 * pow, 0.65)) * 100);
    const cur = at(powCur);
    return [cur, Math.max(cur, at(powMax))];
  };
  // Длительность: текущий уровень → 5-й. База повторяет боевые пути:
  // стан — durationTurns||1; молчание — durationTurns||2; заморозка — 1 ход,
  // если навык с уроном или со slow (боевой freeze краткий), иначе min(2, dur).
  const dur = (base) => [
    ccDurationTurns(base, { level: lv }),
    ccDurationTurns(base, { level: SKILL_MAX_LEVEL }),
  ];
  const hasDamage = Number(skill?.damagePct || 0) > 0;
  const freezeBase = (b.slow || hasDamage)
    ? 1
    : Math.min(2, Math.max(1, Number(skill?.durationTurns) || 2));

  const chips = [];
  // label — русский фолбэк для formatSkillStatsLine (BattleTab/CastleTab
  // склеивают чипы без t()); карточки рендерят labelKey через i18n.
  const push = (key, icon, labelKey, labelKeyMax, [cur, max], ru) => {
    const grown = max > cur;
    chips.push({
      key, icon,
      label: ru(cur, max),
      labelKey: grown ? labelKey : labelKeyMax,
      labelParams: { a: cur, b: max },
      value: cur,
      valueMax: max,
    });
  };
  const ruTurns = (name) => (a, b) => (b > a ? `${name} ${a} → ${b} х.` : `${name} ${a} х.`);
  const ruPct = (name, sign = '') => (a, b) => (b > a ? `${name} ${sign}${a}% → ${sign}${b}%` : `${name} ${sign}${a}%`);
  // Оглушение и заморозка в бою не длиннее CC_SKIP_MAX_TURNS = 2 хода
  // (backend/combat/statuses.js): формула уровня просит больше, но статус
  // обрезается. Карточка показывала «3 → 5 х.», бой давал 2 (аудит 2026-09-12).
  const skipCap = ([cur, max]) => [Math.min(CC_SKIP_MAX_TURNS, cur), Math.min(CC_SKIP_MAX_TURNS, max)];
  // Массовый стан/заморозка — ровно 1 ход (бой, 2026-09-13: «всех на 1 ход,
  // двоих на 2»); одиночный и по двоим растут с уровнем до 2.
  const aoeCc = !!b.aoe;
  if (b.stun) push('stun', '💫', 'skillChip.stunTurns', 'skillChip.stunTurnsMax', aoeCc ? [1, 1] : skipCap(dur(Number(skill?.durationTurns) || 1)), ruTurns('Стан'));
  if (b.freeze) push('freeze', '🧊', 'skillChip.freezeTurns', 'skillChip.freezeTurnsMax', aoeCc ? [1, 1] : skipCap(dur(freezeBase)), ruTurns('Заморозка'));
  // Сон (2026-09-13): пропуск хода до первого удара; массовый — 1 ход.
  if (b.sleep) push('sleep', '💤', 'skillChip.sleepTurns', 'skillChip.sleepTurnsMax', aoeCc ? [1, 1] : skipCap(dur(Number(skill?.durationTurns) || 2)), ruTurns('Сон'));
  if (b.silence) push('silence', '🚫', 'skillChip.silenceTurns', 'skillChip.silenceTurnsMax', dur(Number(skill?.durationTurns) || 2), ruTurns('Молчание'));
  if (b.slow) push('slow', '❄️', 'skillChip.slowPct', 'skillChip.slowPctMax', pct(18, 99), ruPct('Замедление'));
  if (b.blind) push('blind', '🌑', 'skillChip.blindPct', 'skillChip.blindPctMax', pct(14, 99), ruPct('Ослепление'));
  if (b.mark) push('mark', '🎯', 'skillChip.markPct', 'skillChip.markPctMax', kneePct(12, 35), ruPct('Метка', '+'));
  // Проклятие (2026-09-13): проклятый наносит меньше урона — −14%×сила; после
  // −35% рост плавно замедляется, но не упирается.
  if (b.curse) push('curse', '💀', 'skillChip.cursePct', 'skillChip.cursePctMax', cursePct(), ruPct('Проклятие', '−'));
  // Анти-хил и иссушение героя игрока — плавный пол (бой: combat/statuses.js
  // healCutOf, 13.09): ниже прежних 15% / 10% лечение стремится к нулю, но не
  // упирается. Прежний чип держал жёсткие −85% / −90%.
  const cutPct = (per, floor) => {
    const at = (pow) => Math.round((1 - softFloorMult(1 - per * pow, floor)) * 100);
    const cur = at(powCur);
    return [cur, Math.max(cur, at(powMax))];
  };
  if (b.antiHeal) push('antiHeal', '🚫', 'skillChip.antiHealPct', 'skillChip.antiHealPctMax', cutPct(0.55, 0.15), ruPct('Анти-хил', '−'));
  // Проклятие с удара (curseOnHit) — тот же статус «цель получает больше урона».
  if (b.curseOnHit && !b.curse) push('curse', '💀', 'skillChip.cursePct', 'skillChip.cursePctMax', cursePct(), ruPct('Проклятие', '−'));
  // Урон по времени (2.1.x, просьба игроков). Тик — процент от МАКСИМУМА HP цели
  // за ход × сила статуса (combat-engine, applyRoundStatusEffects): горение 1.2%,
  // кровотечение 1.4%, яд 1.5%. Стаки складываются, общий тик ограничен потолком.
  const pct1 = (base) => {
    const r = (v) => Math.round(v * 10) / 10;
    const cur = r(base * powCur);
    return [cur, Math.max(cur, r(base * powMax))];
  };
  const ruDot = (name) => (a, b2) => (b2 > a ? `${name} ${a}% HP/ход → ${b2}%` : `${name} ${a}% HP/ход`);
  // 2026-09-13: урон по времени поднят до жанра — горение 3%, кровотечение 2.5%, яд 3%.
  if (b.burn) push('burn', '🔥', 'skillChip.burnPct', 'skillChip.burnPctMax', pct1(3), ruDot('Горение'));
  if (b.bleed) push('bleed', '🩸', 'skillChip.bleedPct', 'skillChip.bleedPctMax', pct1(2.5), ruDot('Кровотечение'));
  if (b.poison) push('poison', '☠️', 'skillChip.poisonPct', 'skillChip.poisonPctMax', pct1(3), ruDot('Яд'));
  // Иссушение: цель получает меньше лечения (−60%×сила, лечение не ниже 10%).
  if (b.wither) push('wither', '🥀', 'skillChip.witherPct', 'skillChip.witherPctMax', cutPct(0.6, 0.1), ruPct('Иссушение: лечение', '−'));
  // Уязвимость: у цели срезается защита — −10 п.п.×сила (до 30), удар проходит сильнее.
  if (b.expose) push('expose', '💢', 'skillChip.exposePct', 'skillChip.exposePctMax', pct(14, 999), ruPct('Уязвимость: урон', '+'));
  return chips;
}

/**
 * Числовые чипы БАФФОВ. Зеркало боевых формул combat-engine.js:
 *   buff (атака)   урон ×(1 + pow×0.08)          → «Атака +8%»
 *   buff_crit      крит +pow×0.10                → «Крит +10%»
 *   evasion        уклонение +pow×0.08           → «Уклонение +8%»
 *   shield         поглощение min(0.35, 0.15×pow) → «Щит −15% урона»
 *   regen          2% макс. HP за ход × pow      → «Реген 2%/ход»
 * pow = skillLevelScale(skill, SKILL_STEP_HERO) — та же шкала, что и у контроля.
 *
 * Зачем. На карточке навыка вида «Huge SPD spike for 1 turn» не было НИ ОДНОГО
 * числа, кроме урона и КД: игрок не мог понять, что даёт бафф и стоит ли его
 * качать. Проценты берём из боя, а не из описания, — описание врёт (у части
 * навыков в тексте «SPD», а движок вешает уклонение).
 */
export function skillBuffChips(skill) {
  const b = inferSkillBehavior(skill);
  const lv = Math.max(0, Number(skill?.level) || 0);
  const powCur = effectPow(skill, lv);
  const powMax = effectPow(skill, SKILL_MAX_LEVEL);
  const pct = (base, cap = 999) => {
    const cur = Math.min(cap, Math.round(base * powCur));
    const max = Math.min(cap, Math.round(base * powMax));
    return [cur, Math.max(cur, max)];
  };

  const chips = [];
  const push = (key, icon, labelKey, labelKeyMax, [cur, max], ru) => {
    chips.push({
      key, icon,
      label: ru(cur, max),
      labelKey: max > cur ? labelKey : labelKeyMax,
      labelParams: { a: cur, b: max },
      value: cur,
      valueMax: max,
    });
  };
  const ruPct = (name, sign = '+') => (a, c) => (c > a ? `${name} ${sign}${a}% → ${sign}${c}%` : `${name} ${sign}${a}%`);

  if (b.buffAtk) push('buffAtk', '⚡', 'skillChip.buffAtkPct', 'skillChip.buffAtkPctMax', pct(18), ruPct('Атака'));
  if (b.buffCrit) push('buffCrit', '💥', 'skillChip.buffCritPct', 'skillChip.buffCritPctMax', pct(10), ruPct('Крит'));
  if (b.buffEvasion) push('buffEvasion', '💨', 'skillChip.buffEvaPct', 'skillChip.buffEvaPctMax', pct(8), ruPct('Уклонение'));
  // Щит и «защита» вешают один и тот же статус shield — показываем один чип.
  // Щит героя игрока — ЗАПАС HP (2026-09-13, backend/combat/statuses.js
  // SHIELD_POOL_PER_POWER): 10% HP носителя за единицу силы, поглощает урон
  // целиком, пока не кончится. 1-й уровень ≈ 14% HP, 10-й ≈ 34%.
  const shieldAt = (pow) => Math.round(10 * pow);
  const shieldPct = [shieldAt(powCur), Math.max(shieldAt(powCur), shieldAt(powMax))];
  const ruShield = (a, c) => (c > a ? `Щит ${a}% HP → ${c}%` : `Щит ${a}% HP`);
  if (b.shield || b.buffDef) push('shield', '🛡️', 'skillChip.shieldPct', 'skillChip.shieldPctMax', shieldPct, ruShield);
  if (b.regen) push('regen', '💚', 'skillChip.regenPct', 'skillChip.regenPctMax', pct(5.5), ruPct('Реген'));
  // Ускорение: +18% к скорости за единицу силы статуса — столько же, сколько
  // отнимает замедление. Порядок хода в бою считается от неё. После +80% рост
  // идёт на 35% (как в бою), а не упирается.
  const hasteAt = (pow) => { const v = 18 * pow; return Math.round(v <= 80 ? v : 80 + (v - 80) * 0.35); };
  const hastePct = [hasteAt(powCur), Math.max(hasteAt(powCur), hasteAt(powMax))];
  if (b.haste) push('haste', '💨', 'skillChip.hastePct', 'skillChip.hastePctMax', hastePct, ruPct('Скорость'));
  return chips;
}

/**
 * Что даст следующий уровень — подпись на кнопке улучшения. Для навыков,
 * где растёт только длительность контроля (нет ни урона/хила, ни силового
 * CC), процент силы был бы враньём: показываем прирост в ходах, а если на
 * этом уровне ход не добавляется — ничего (честно, чем «+8%» в никуда).
 */
export function skillNextLevelHint(skill) {
  const lv = Math.max(0, Number(skill?.level) || 0);
  if (lv >= SKILL_MAX_LEVEL) return null;
  const b = inferSkillBehavior(skill);
  const hasScaledNumber = Number(skill?.damagePct || 0) > 0 || Number(skill?.healPct || 0) > 0
    || b.slow || b.blind || b.mark || b.curse || b.antiHeal;
  if (hasScaledNumber) {
    const pctGain = skillNextLevelGainPct(skill);
    return pctGain > 0 ? { kind: 'pct', n: pctGain } : null;
  }
  if (!(b.stun || b.freeze || b.silence)) return null;
  const curChips = skillCcChips({ ...skill, level: lv });
  const nextChips = skillCcChips({ ...skill, level: lv + 1 });
  let gain = 0;
  curChips.forEach((c) => {
    const next = nextChips.find((n) => n.key === c.key);
    if (next) gain = Math.max(gain, next.value - c.value);
  });
  return gain > 0 ? { kind: 'turns', n: gain } : null;
}

/**
 * Чипы для карточки навыка: урон / хил / поведение / ходы / КД.
 * Если передан контекст с атакой героя (герой/combatProfile/число), урон
 * показывается как эффективное значение (атк-масштабированное), иначе — как %.
 */
/**
 * Чипы ПАССИВНОГО навыка (2.0.10). Пассивка не тратит ход и не имеет КД: бой
 * применяет её множители к статам один раз, на старте (combat-engine applyPassives).
 *
 * Свой путь нужен потому, что общий разбор ориентируется на текст: «Widow's Vigil»
 * с описанием про защиту получил бы чип «Щит −15% урона», хотя никакого щита нет —
 * есть +10% к защите навсегда. Проценты берём прямо из behavior, а не из описания.
 */
/**
 * ПАСПОРТ НАВЫКА: тип · школа · цель (2.1.x).
 *
 * В карточке не было главного — что это за навык и по кому он бьёт. Из-за
 * этого умения читались одинаково: «Наносит N% урона», и только число разное.
 * Три бейджа отвечают на вопросы «активный или пассивный», «чем действует» и
 * «на кого» — как в референсе владельца.
 *
 * Всё выводится из УЖЕ существующей механики навыка (behavior, урон, лечение),
 * а не из отдельного поля в конфиге: разъехаться подписи и бою негде.
 */
export function skillTaxonomy(skill, { role } = {}) {
  const b = inferSkillBehavior(skill);
  const st = skillCombatStats(skill);
  const dmg = st.damagePct > 0;
  // teamHeal в каталоге — флаг ОХВАТА «на весь отряд», а не лечения: Battle Cry,
  // Grave Ward и ещё три баффа без лечения получали бирку «Исцеление» (аудит).
  const heal = st.healPct > 0 || b.regen;
  const control = !!(b.stun || b.freeze || b.silence || b.slow || b.blind || b.taunt);
  const support = !!(b.buffAtk || b.buffDef || b.buffCrit || b.buffEvasion || b.shield || b.cleanse || b.fortify);
  const magicRole = role === 'mage' || role === 'support';

  // У пассивки школа и цель читаются из её МЕХАНИКИ, а не из типа: иначе на
  // карточке выходило «Пассивный · Пассивный · Сам герой» — бейджи повторяли
  // друг друга и не говорили ничего (референс владельца показывает там
  // «Пассивный · Поддержка · Группа Союзников»).
  const pdef = b.passive && b.passiveId ? PASSIVE_DEFS[b.passiveId] : null;
  if (pdef) {
    const byKind = {
      damage: { school: magicRole ? 'magic' : 'attack', target: 'enemyOne' },
      crit: { school: magicRole ? 'magic' : 'attack', target: 'enemyOne' },
      onHitStatus: { school: 'control', target: 'enemyOne' },
      thorns: { school: 'control', target: 'self' },
      auraAtk: { school: 'support', target: 'allyGroup' },
      auraDef: { school: 'support', target: 'allyGroup' },
      selfDef: { school: 'support', target: 'self' },
      shieldOnHit: { school: 'support', target: 'self' },
      lifesteal: { school: 'heal', target: 'self' },
      teamLifesteal: { school: 'heal', target: 'allyGroup' },
      onAllyDeath: { school: 'heal', target: 'allyGroup' },
      tickHeal: {
        school: 'heal',
        target: pdef.scope === 'self' ? 'self' : 'allyGroup',
      },
    }[pdef.kind];
    if (byKind) return { type: 'passive', school: byKind.school, target: byKind.target };
  }

  // Пассивка 2026-09-12: своя прибавка + бонус через командира. Школа — по
  // характеристике (атака/крит — урон, защита/здоровье — поддержка), цель —
  // отряд у танка и саппорта (их прибавка идёт всем), иначе сам герой.
  if (b.passive) {
    const offensive = Number(b.passiveAtk) > 0 || Number(b.passiveCrit) > 0;
    return {
      type: 'passive',
      school: offensive ? (magicRole ? 'magic' : 'attack') : 'support',
      target: role === 'tank' || role === 'support' ? 'allyGroup' : 'self',
    };
  }
  let school;
  if (b.passive) school = 'passive';
  else if (heal && !dmg) school = 'heal';
  else if (dmg) school = magicRole ? 'magic' : 'attack';
  else if (support) school = 'support';
  else if (control) school = 'control';
  else school = 'support';

  // Бирка цели (2026-09-13, аудит: «бирки целей на карточке, как в Honkai:
  // Star Rail»): охват читается без текста — один, двое, все, самый слабый,
  // самый опасный; у поддержки — весь отряд, себе и командиру, двое союзников.
  // Охват баффов — из поля scope, которое присылает сервер (utilityTargetScope).
  const enemyTarget = () => (b.aoe ? 'enemyGroup'
    : b.splash ? 'enemyTwo'
      : b.preferLowHp ? 'enemyWeakest'
        : b.preferHighAtk ? 'enemyStrongest' : 'enemyOne');
  const allyTarget = () => {
    if (b.teamHeal || b.teamBuff || b.aoe || skill?.scope === 'team') return 'allyGroup';
    if (b.allyTwo || skill?.scope === 'allyTwo') return 'allyTwo';
    if (skill?.scope === 'selfCommander') return 'selfCommander';
    if (skill?.scope === 'selfOrTeam') return 'selfOrTeam';
    return 'allySquad';
  };
  let target;
  if (b.passive) target = 'self';
  else if (dmg) target = enemyTarget();
  else if (heal || support) target = allyTarget();
  else target = enemyTarget();

  return { type: b.passive ? 'passive' : 'active', school, target };
}

/**
 * Механика пассивки — из общей таблицы shared/passives.json (её же читает бой).
 *
 * Жалоба владельца: «пассивки должны быть у каждого героя свои, а игроки
 * говорят, что все навыки одинаковые». Механики и были разными — 37 штук на 54
 * героя, — но на карточку попадали только общие прибавки к статам («Атака
 * +10%, Здоровье +5%»), почти одинаковые у всех. Сама способность — вампиризм,
 * добивание, шипы, аура отряда — не показывалась вовсе.
 *
 * Числа берём из таблицы, а не переписываем сюда: копия формулы на клиенте —
 * известная причина багов «интерфейс врёт».
 */
export function passiveMechanicChip(skill) {
  const b = inferSkillBehavior(skill);
  const def = b.passiveId ? PASSIVE_DEFS[b.passiveId] : null;
  if (!def) return null;
  const pct = (v) => Math.round((Number(v) || 0) * 100);
  const up = (mult) => Math.round(((Number(mult) || 1) - 1) * 100);
  const key = (k, params) => ({ key: 'passiveMech', icon: '★', labelKey: `passiveMech.${k}`, labelParams: params });
  switch (def.kind) {
    case 'damage':
      return key(def.trigger, { n: up(def.mult), t: pct(def.arg) });
    case 'auraAtk': return key('auraAtk', { n: up(def.mult) });
    case 'auraDef': return key('auraDef', { n: pct(1 - def.taken) });
    case 'selfDef': return key('selfDef', { n: pct(1 - def.taken) });
    case 'lifesteal': return key('lifesteal', { n: pct(def.pct) });
    case 'teamLifesteal': return key('teamLifesteal', { n: pct(def.pct) });
    case 'thorns': return key('thorns', { n: pct(def.pct) });
    case 'onHitStatus': return key('onHitStatus', { n: pct(def.chance), turns: def.turns });
    case 'shieldOnHit': return key('shieldOnHit', { turns: def.turns });
    case 'tickHeal': return key(`tickHeal_${def.scope}`, { n: pct(def.pct) });
    case 'onAllyDeath': return key('onAllyDeath', { n: pct(def.pct) });
    case 'crit': return key('crit', { n: pct(def.pct) });
    default: return null;
  }
}


/**
 * @param {object} opts
 * @param {boolean} [opts.perLevel] — режим списка «рост по уровням». Там каждая
 *   строка уже подписана своим уровнем, поэтому стрелка «сейчас → на максимуме»
 *   не нужна: одинаковое «→ +25%» на всех строках читалось как «этот уровень
 *   даёт от 12 до 25» (жалоба владельца «ничего понять не могу»). Заодно не
 *   повторяем строку механики — она от уровня не зависит и висит в шапке.
 */
export function skillPassiveChips(skill, { role, perLevel = false } = {}) {
  const b = inferSkillBehavior(skill);
  if (!b.passive) return [];
  // Уровень навыка усиливает пассивку той же шкалой, что и активные умения
  // (зеркало combat-engine applyPassives). Показываем «сейчас → на 5 уровне»,
  // иначе улучшение за алмазы выглядит так, будто ничего не меняет.
  const lv = Math.max(0, Number(skill?.level) || 0);
  const powCur = skillLevelScale({ level: lv }, PASSIVE_LEVEL_STEP);
  const powMax = skillLevelScale({ level: SKILL_MAX_LEVEL }, PASSIVE_LEVEL_STEP);
  const chips = [];
  const push = (key, icon, labelKey, ru, value) => {
    const base = Number(value) || 0;
    const cur = Math.round(base * powCur * 100);
    const max = Math.round(base * powMax * 100);
    if (cur <= 0) return;
    const showGrow = !perLevel && max > cur;
    chips.push({
      key,
      icon,
      label: showGrow ? `${ru(cur)} → +${max}%` : ru(cur),
      labelKey: showGrow ? `${labelKey}Grow` : labelKey,
      labelParams: { n: cur, b: max },
      value: cur,
      valueMax: max,
    });
  };
  const mech = perLevel ? null : passiveMechanicChip(skill);
  if (mech) chips.push(mech);
  push('passiveAtk', '⚔️', 'skillChip.passiveAtk', (n) => `Атака +${n}%`, Number(b.passiveAtk) || 0);
  push('passiveDef', '🛡️', 'skillChip.passiveDef', (n) => `Защита +${n}%`, Number(b.passiveDef) || 0);
  push('passiveHp', '❤️', 'skillChip.passiveHp', (n) => `Здоровье +${n}%`, Number(b.passiveHp) || 0);
  push('passiveSpd', '💨', 'skillChip.passiveSpd', (n) => `Скорость +${n}%`, Number(b.passiveSpd) || 0);
  push('passiveCrit', '💥', 'skillChip.passiveCrit', (n) => `Крит +${n}%`, Number(b.passiveCrit) || 0);
  chips.push({ key: 'passive', icon: '♾️', label: 'Пассивно', labelKey: 'skillChip.passive', dim: true });
  return chips;
}

export function skillStatChips(skill, context) {
  const passive = skillPassiveChips(skill, { role: context?.role, perLevel: context?.perLevel });
  if (passive.length) return passive;
  const s = skillCombatStats(skill);
  const chips = [];
  if (s.damagePct > 0) {
    const eff = effectiveSkillDamage(skill, context);
    if (eff > 0) {
      chips.push({
        key: 'dmg', icon: '⚔️',
        label: `Урон ${eff}${s.damageCapped ? ' (макс)' : ''}`,
        labelKey: s.damageCapped ? 'skillChip.dmgAbsCapped' : 'skillChip.dmgAbs',
        labelParams: { n: eff }, value: eff, pct: s.damagePct,
      });
    } else {
      chips.push({
        key: 'dmg', icon: '⚔️',
        label: `Урон ${s.damagePct}%${s.damageCapped ? ' (макс)' : ''}`,
        labelKey: s.damageCapped ? 'skillChip.dmgPctCapped' : 'skillChip.dmgPct',
        labelParams: { n: s.damagePct }, value: s.damagePct,
      });
    }
  }
  if (s.healPct > 0) {
    chips.push({ key: 'heal', icon: '💚', label: `Исцел. ${s.healPct}%`, labelKey: 'skillChip.healPct', labelParams: { n: s.healPct }, value: s.healPct });
  }
  // Контроль с числами (1.9.60): у замедляющих/глушащих навыков теперь видно,
  // что именно растёт с уровнем — сила эффекта или длительность в ходах.
  const ccChips = skillCcChips(skill);
  const buffChips = skillBuffChips(skill);
  const ccKeys = new Set([...ccChips, ...buffChips].map((c) => c.key));
  chips.push(...ccChips, ...buffChips);
  // У навыков контроля (замедление, молчание, метка) нет ни урона, ни хила —
  // до 1.9.11 на карточке вообще не было числа, которое меняется от уровня, и
  // прокачка выглядела бесполезной. Показываем прирост силы эффекта: он растёт
  // ровно на столько, на сколько усиливается статус в бою. С 1.9.60 — только
  // если нет конкретных CC-чипов: они честнее общего процента.
  // Очищение и снятие баффов не растут от уровня (combat-engine снимает статусы
  // целиком) — «Эффект +%» у них обещал несуществующую силу (Heaven's Canopy).
  const noScale = inferSkillBehavior(skill);
  if (s.damagePct <= 0 && s.healPct <= 0 && ccChips.length === 0 && buffChips.length === 0
    && !noScale.cleanse && !noScale.dispel) {
    const bonus = skillEffectBonusPct(skill);
    chips.push({
      key: 'effect',
      icon: '✨',
      label: bonus > 0 ? `Эффект +${bonus}%` : 'Базовая сила',
      labelKey: bonus > 0 ? 'skillChip.effectPct' : 'skillChip.effectBase',
      labelParams: { n: bonus },
      value: bonus,
      dim: bonus <= 0,
    });
  }
  // mark/antiHeal уже показаны числовыми CC-чипами — не дублируем их плашками.
  skillBehaviorChips(skill).filter((chip) => !ccKeys.has(chip.key)).forEach((chip) => chips.push(chip));
  if (s.durationTurns > 0 && skillHasTimedEffect(skill)) {
    chips.push({
      key: 'dur',
      icon: '⏱️',
      label: s.durationTurns === 1 ? '1 ход' : `${s.durationTurns} хода`,
      labelKey: s.durationTurns === 1 ? 'skillChip.dur1' : 'skillChip.durN',
      labelParams: { n: s.durationTurns },
      value: s.durationTurns,
    });
  }
  chips.push({
    key: 'cd',
    icon: '🔄',
    label: s.cooldown <= 0 ? 'Без КД' : `КД ${s.cooldown}`,
    labelKey: s.cooldown <= 0 ? 'skillChip.noCd' : 'skillChip.cd',
    labelParams: { n: s.cooldown },
    value: s.cooldown,
    dim: s.cooldown <= 0,
  });
  return chips;
}

export function formatSkillStatsLine(skill, context) {
  return skillStatChips(skill, context).map((c) => c.label).join(' · ');
}
