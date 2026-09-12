/**
 * Skill combat behavior — explicit config or inference from name/stats.
 */

const SUPPORT_SKILL_RE = /heal|bless|ward|shield|regen|restore|cure|purify|aegis|support|исцел|леч|благослов|(?<![а-яёa-z])щит|реген|восстанов|очищ|бафф|клич|аура|покров/i;
const TEAM_HEAL_RE = /аур|команд|всех|союзник|ally|allies|team|party|отряд/i;
const MARK_RE = /метк|печат|mark|охот|слабост/i;
const LIFESTEAL_RE = /вампир|похищ|lifesteal|кровопий|высасыв/i;
const TAUNT_RE = /провок|taunt|агро|threat|agro|draw.*aggro|защит.*команд|прикрыт|draws?\s+(slight\s+)?threat/i;
const ANTI_HEAL_RE = /anti.?heal|запрет.*леч|проклят.*исцел|reduces?\s+(?:their\s+)?healing|reduce(?:s)?\s+.*\bhealing\b/i;
const BUFF_ATK_RE = /\batk\b|attack|empower|ярост|\+\s*%?\s*(atk|attack|урон)|повыш\w*\s+(атак|урон)|increases?\s+(?:ally'?s?\s+)?(?:atk|attack)/i;
const BUFF_DEF_RE = /def|defense|armor|brace|guard|hold the line|защит|брон|стойк|(?<![а-яёa-z])щит|wall|bastion|barrier/i;
const BUFF_CRIT_RE = /crit|foresight|aim|метк.*крит|крит/i;
const BUFF_EVASION_RE = /evas|dodge|camouflage|veil|mirage|уклон|скрыт|камуфл|мираж/i;
const CLEANSE_RE = /clear|cleanse|purif|dispell|очищ|снят.*дебафф|снимает/i;
const SHIELD_RE = /shield|ward|aegis|wall|barrier|bastion|bulwark|(?<![а-яёa-z])щит|покров|барьер|оплот/i;
// Avoid bare "bind" (matches Binding Rune); keep Glacial Bind via \bbinds?\b
const SLOW_RE = /slow|chill|freeze|snare|web|glacial|winter|\bbinds?\b|bloodbind|замедл|(?<![а-яёa-z])путы|сковыв/i;
/**
 * Скорость (2.0.5). Порядок хода в бою считается от stats.agi, и статус slow
 * его уже понижает — а вот описания «reduces SPD» / «SPD down» под SLOW_RE не
 * подходили: навык обещал замедление и не делал ничего. Зеркальный ему haste
 * (ускорение) в движке появился этой же правкой.
 *
 * Отдельные регулярки, а не расширение SLOW_RE: «SPD» встречается и в описании
 * билда («average speed» у Hellsplitter), где это характеристика героя, а не
 * эффект навыка. Здесь ловим только глагольные обороты.
 */
const SPD_DOWN_RE = /(?:reduces?|lowers?|drops?|drains?)\s+(?:the\s+)?(?:enemy\s+|their\s+|its\s+)?spd|spd\s+down|снижа\w*\s+скорост/i;
const SPD_UP_RE = /(?:raises?|grants?|gains?|boosts?)\s+(?:own\s+|all\s+)?(?:allies?\s+|ally\s+)?spd|spd\s+spike|повыша\w*\s+скорост/i;
const FREEZE_RE = /freeze|freezes|мерзлот|ледян.*пут|action\s+gauge/i;
const SILENCE_RE = /silence|lull|mute|молчан|немот/i;
const BLIND_RE = /blind|lower(?:s)?\s+enemy\s+acc|reduces?\s+(?:enemy\s+)?acc|ослеп|метк.*точн/i;
const CURSE_RE = /curse|hex|lower(?:s)?\s+enemy\s+def|reduces?\s+(?:enemy\s+)?def|проклят/i;
/** Skip-turn CC: explicit stun or “delay next/all enemy action(s)”. */
const STUN_RE = /stun|оглуш|обездвиж|delays?\s+(?:one\s+)?enem(?:y|ies)?(?:'s)?\s+(?:next\s+)?action|delays?\s+all\s+enem|time\s+collapse|time\s+fracture/i;
/** Real multi-target damage — avoid bare "all" (matches "small") and "limited AoE". */
const AOE_RE = /(?<!limited\s)\baoe\b|all\s+enem(?:y|ies)|hits?\s+all|every\s+(?:enemy|foe)|enemies\s+(?:slightly|lightly)\b|rain\s+of|volley|nova|\bsweep\b|quake|hail|miasma|bloodstorm|apocalypse|area\s+damage|frost\s+damage|fire\s+burst|void\s+damage|abyssal\s+damage|row\s+of\s+enem|binds?\s+enem(?:y|ies)(?!\s*,)|poisons?\s+all|damages?\s+all|around\s+the\s+target|по\s+площади|всех\s+враг/i;
/** Cleaves a second foe / hits exactly two — not full-team AoE. */
const SPLASH_RE = /cleaves?\s+a\s+second|second\s+foe|nearby\s+foes|spreads?\s+\w+\s+to\s+nearby|cleave\s+splash|hits?\s+two\s+enem|binds?\s+two\s+enem|two\s+enem(?:y|ies)/i;

// Stable compatibility flags for catalog skills that predate explicit behavior.
// Descriptions may now be edited/localized without changing combat mechanics.
const LEGACY_BEHAVIOR = {
  'Hunter Focus': { buffAtk: true }, 'Warm Light': { teamHeal: true },
  'Heavy Swing': { buffDef: true, curse: true }, 'Bone Crush': { buffDef: true },
  'Blood Frenzy': { buffAtk: true }, 'Graveyard Smash': { buffEvasion: true },
  'Rusty Counter': { buffAtk: true }, 'Piercing Bolt': { buffDef: true },
  'Piercing Pin': { buffDef: true, curse: true }, 'Blackwood Barrage': { buffCrit: true },
  'Blood Prayer': { teamHeal: true }, 'Deep Cut': { buffAtk: true },
  'Hammer Break': { buffDef: true, curse: true }, 'Blood Rune': { buffAtk: true },
  'Moonlit Volley': { buffCrit: true, aoe: true }, 'Veil Riposte': { buffEvasion: true },
  'Dusk Charge': { buffAtk: true }, 'Bone Servant': { teamHeal: true },
  'Raid Fury': { buffAtk: true }, 'Iron Vein': { buffDef: true },
  'Veil Execution': { buffAtk: true, buffEvasion: true },
  'Veil Strike': { buffCrit: true, buffEvasion: true },
  'Totem of Hunger': { teamHeal: true, buffAtk: true }, 'Blood Totem': { teamHeal: true },
  'Chain Cleaver': { buffDef: true }, 'Ash Brand': { buffCrit: true },
  'Molten Awakening': { buffAtk: true },
  'Cataclysm Roar': { teamHeal: true, buffAtk: true, buffDef: true },
  'Lunar Judgment': { teamHeal: true, buffAtk: true }, 'Moonblade Arc': { buffAtk: true },
  'Legion of the Crypt': { slow: true }, 'Crypt Aura': { buffAtk: true },
  'Infernal Kiss': { buffAtk: true }, 'Seduction Feint': { buffDef: true },
  'Titan Rupture': { buffDef: true, slow: true, curse: true }, 'Titan Blood': { buffAtk: true },
  'Throne of Ice': { freeze: true }, 'Glass Mirror': { teamHeal: true },
  'Chrono Gift': { teamHeal: true }, 'Seeking Bolt': { buffDef: true },
  "Hunter's Breath": { buffCrit: true },
  'War Banner of Blood': { teamHeal: true, buffAtk: true, buffDef: true },
  'Lockstep March': { teamHeal: true, buffDef: true }, "Beast King's Fury": { buffAtk: true },
  'Blade Orbit': { buffAtk: true },
};

function skillHasExplicitCombatFields(skill) {
  if (!skill || typeof skill !== 'object') return false;
  return Object.prototype.hasOwnProperty.call(skill, 'damagePct')
    || Object.prototype.hasOwnProperty.call(skill, 'healPct');
}

/** Catalog skills with damagePct=0 and healPct=0 are utility/buffs, not fallback damage. */
function isPureUtilitySkill(skill) {
  if (!skillHasExplicitCombatFields(skill)) return false;
  return Number(skill.damagePct || 0) <= 0 && Number(skill.healPct || 0) <= 0;
}

/**
 * У навыка есть собственный behavior-объект (каталог героев). Тогда механику
 * задаёт только он: ни текст описания, ни fx-маппинг по имени навыка статусов
 * не добавляют (fx остаётся визуалом — см. combat-engine catalogFx).
 */
function hasCatalogBehavior(skill) {
  const b = skill && (skill.behavior || skill.skillBehavior);
  return !!b && typeof b === 'object';
}

function resolveSkillBehavior(skill) {
  if (!skill) return {};
  const text = `${skill.name || ''} ${skill.desc || ''}`;
  const hasHeal = Number(skill.healPct || 0) > 0;
  const hasDamage = Number(skill.damagePct || 0) > 0;
  const utilityOnly = isPureUtilitySkill(skill);
  const splashHit = SPLASH_RE.test(text);
  const inferred = {
    teamHeal: TEAM_HEAL_RE.test(text),
    mark: MARK_RE.test(text),
    lifesteal: LIFESTEAL_RE.test(text),
    taunt: TAUNT_RE.test(text),
    antiHeal: ANTI_HEAL_RE.test(text),
    buffAtk: BUFF_ATK_RE.test(text),
    buffDef: BUFF_DEF_RE.test(text) || SHIELD_RE.test(text),
    buffCrit: BUFF_CRIT_RE.test(text),
    buffEvasion: BUFF_EVASION_RE.test(text),
    shield: SHIELD_RE.test(text),
    cleanse: CLEANSE_RE.test(text),
    slow: (SLOW_RE.test(text) || SPD_DOWN_RE.test(text)) && !FREEZE_RE.test(text),
    // Ускорение — только себе/союзникам: применяется в applyUtilityBuffEffects
    // по тем же целям, что и остальные баффы.
    haste: SPD_UP_RE.test(text),
    freeze: FREEZE_RE.test(text),
    silence: SILENCE_RE.test(text),
    blind: BLIND_RE.test(text),
    stun: STUN_RE.test(text),
    curse: CURSE_RE.test(text) && !MARK_RE.test(text),
    splash: splashHit,
    // "hits two" is splash; utility buffs mentioning "enemies" are not AoE
    aoe: !splashHit && hasDamage && AOE_RE.test(text),
    utilityOnly,
    hasHeal,
    hasDamage,
  };

  // Явный behavior каталога — ЕДИНСТВЕННЫЙ источник механики навыка. Раньше
  // текстовый вывод подмешивался под него, и описание дописывало навыку то, чего
  // в каталоге нет: «cracks their armor» давало щит отряду (Thunderlance),
  // «lifts curses» проклинало врага (Blessing of Light) — 61 навык героев
  // получал скрытые флаги, и правка описания или перевода меняла баланс.
  // Текст остаётся источником только для навыков без behavior (монстры, старые
  // записи) и для LEGACY_BEHAVIOR, который изначально задуман как добавка к нему.
  if (hasCatalogBehavior(skill)) {
    // Те же ключи, что у текстового вывода, но все выключены: читатели флагов
    // различают «нет эффекта» (false) и «не размечено» — оставляем false.
    const off = Object.fromEntries(Object.keys(inferred).map((k) => [k, false]));
    return { ...off, ...(skill.behavior || skill.skillBehavior), utilityOnly, hasHeal, hasDamage };
  }
  const explicit = skill.behavior || skill.skillBehavior || LEGACY_BEHAVIOR[skill.name];
  if (typeof explicit === 'string') {
    return { ...inferred, actionType: explicit };
  }
  // Legacy flags win; always keep combat field mirrors.
  // Splash text overrides mistaken aoe:true on "hits two" skills.
  if (explicit && typeof explicit === 'object') {
    const merged = { ...inferred, ...explicit, utilityOnly, hasHeal, hasDamage };
    if (splashHit) {
      merged.splash = true;
      merged.aoe = false;
    }
    return merged;
  }
  return inferred;
}

function isAoeSkill(skill, behavior = null) {
  const b = behavior || resolveSkillBehavior(skill);
  if (b.aoe === false) return false;
  if (b.splash === true && b.aoe !== true) return false;
  if (b.aoe === true || b.actionType === 'aoe') return true;
  // Навык каталога — массовость только по флагу aoe (пункт 5 плана после
  // аудита навыков): текст описания механику больше не решает. Регулярки
  // остаются для навыков без каталожного behavior (монстры, старые шаблоны).
  if (hasCatalogBehavior(skill)) return false;
  const text = `${skill?.name || ''} ${skill?.desc || ''}`;
  if (SPLASH_RE.test(text)) return false;
  return AOE_RE.test(text);
}

function classifySkillAction(skill, fallbackType) {
  if (!skill) return fallbackType;
  const behavior = resolveSkillBehavior(skill);
  if (behavior.actionType) return behavior.actionType;

  if (isPureUtilitySkill(skill)) return 'buff';

  const text = `${skill.name || ''} ${skill.desc || ''}`;
  if (behavior.hasHeal && behavior.hasDamage) {
    // Heal+damage that hits a group still uses aoe path for the strike
    if (isAoeSkill(skill, behavior)) return 'aoe';
    return 'hybrid';
  }
  // Explicit heal only — do not treat damage skills as support just because desc says "shield"
  if (behavior.hasHeal) return 'support';
  if (behavior.hasDamage) {
    // Damage + guard keywords: hybrid so we can buff allies and still hit
    if (behavior.shield || behavior.buffDef || behavior.taunt) {
      return isAoeSkill(skill, behavior) ? 'aoe' : 'hybrid';
    }
    const catalog = hasCatalogBehavior(skill);
    const teamByText = !catalog && (TEAM_HEAL_RE.test(text) || /\bsquad\b|allies|отряд/i.test(text));
    if (behavior.buffAtk && (behavior.teamHeal || behavior.teamBuff || teamByText)) {
      return 'hybrid';
    }
    if (isAoeSkill(skill, behavior)) return 'aoe';
    if (behavior.mark) return 'power';
    // Never promote to aoe just because slot-2 preferred fallback is aoe
    return fallbackType === 'ultimate' ? 'ultimate' : 'power';
  }
  if (!hasCatalogBehavior(skill) && SUPPORT_SKILL_RE.test(text)) return 'support';
  if (fallbackType === 'support') return 'support';
  return fallbackType;
}

function behaviorTagsForUi(skill) {
  const b = resolveSkillBehavior(skill);
  const tags = [];
  if (b.teamHeal) tags.push({ key: 'teamHeal', icon: '👥', label: 'Командный хил' });
  if (b.mark) tags.push({ key: 'mark', icon: '🎯', label: 'Метка' });
  if (b.lifesteal) tags.push({ key: 'lifesteal', icon: '🩸', label: 'Вампиризм' });
  if (b.taunt) tags.push({ key: 'taunt', icon: '🛡️', label: 'Провокация' });
  if (b.antiHeal) tags.push({ key: 'antiHeal', icon: '🚫', label: 'Анти-хил' });
  if (b.buffDef || b.shield) tags.push({ key: 'shield', icon: '🛡️', label: 'Защита' });
  if (b.buffCrit) tags.push({ key: 'buffCrit', icon: '💥', label: 'Крит' });
  if (b.buffEvasion) tags.push({ key: 'evasion', icon: '💨', label: 'Уклонение' });
  if (b.slow) tags.push({ key: 'slow', icon: '❄️', label: 'Замедление' });
  if (b.silence) tags.push({ key: 'silence', icon: '🚫', label: 'Молчание' });
  if (b.blind) tags.push({ key: 'blind', icon: '🌑', label: 'Ослепление' });
  if (b.stun) tags.push({ key: 'stun', icon: '💫', label: 'Оглушение' });
  if (b.splash) tags.push({ key: 'splash', icon: '⚔️', label: 'Рассечение' });
  if (b.utilityOnly && tags.length === 0) tags.push({ key: 'buff', icon: '✨', label: 'Бафф' });
  return tags;
}

module.exports = {
  SUPPORT_SKILL_RE,
  AOE_RE,
  resolveSkillBehavior,
  hasCatalogBehavior,
  classifySkillAction,
  isAoeSkill,
  behaviorTagsForUi,
  isPureUtilitySkill,
  skillHasExplicitCombatFields,
};
