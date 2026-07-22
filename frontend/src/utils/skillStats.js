/** Форматирование числовых параметров навыков для UI. */

const TEAM_HEAL_RE = /аур|команд|всех|союзник|team|party|отряд/i;
const MARK_RE = /метк|печат|mark|охот|слабост/i;
const LIFESTEAL_RE = /вампир|похищ|lifesteal|кровопий|высасыв/i;
const TAUNT_RE = /провок|taunt|агро|защит.*команд|прикрыт/i;
const ANTI_HEAL_RE = /anti.?heal|запрет.*леч|проклят.*исцел/i;

export function inferSkillBehavior(skill) {
  if (!skill) return {};
  const explicit = skill.behavior || skill.skillBehavior;
  if (typeof explicit === 'string') return { actionType: explicit };
  if (explicit && typeof explicit === 'object') return { ...explicit };

  const text = `${skill.name || ''} ${skill.desc || ''}`;
  return {
    teamHeal: TEAM_HEAL_RE.test(text),
    mark: MARK_RE.test(text),
    lifesteal: LIFESTEAL_RE.test(text),
    taunt: TAUNT_RE.test(text),
    antiHeal: ANTI_HEAL_RE.test(text),
  };
}

// Каждый уровень навыка усиливает эффект (в бою — skillLevelScale: 1 + lvl×perLevel,
// потолок ×2.5). Показываем этот же прирост в UI, чтобы после апгрейда процент рос.
export function skillLevelScale(skill, perLevel = 0.03, cap = 2.5) {
  const lv = Math.max(0, Number(skill?.level) || 0);
  return Math.min(cap, 1 + lv * perLevel);
}

export function skillCombatStats(skill) {
  if (!skill) {
    return { damagePct: 0, healPct: 0, durationTurns: 0, cooldown: 0 };
  }
  const dmgScale = skillLevelScale(skill, 0.03);
  const healScale = skillLevelScale(skill, 0.02);
  return {
    damagePct: Math.max(0, Math.round((Number(skill.damagePct) || 0) * dmgScale)),
    healPct: Math.max(0, Math.round((Number(skill.healPct) || 0) * healScale)),
    durationTurns: Math.max(0, Math.round(Number(skill.durationTurns) || 0)),
    cooldown: Math.max(0, Math.round(Number(skill.cooldown) || 0)),
  };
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
 * Клэмп 0.1..4.5 повторяет backend skillDamageMultiplier.
 */
export function effectiveSkillDamage(skill, context) {
  const pct = Math.max(0, (Number(skill?.damagePct) || 0) * skillLevelScale(skill, 0.03));
  const atk = resolveAtk(context);
  if (pct <= 0 || atk <= 0) return 0;
  const mult = Math.min(4.5, Math.max(0.1, pct / 100));
  return Math.round(atk * mult);
}

/**
 * Чипы для карточки навыка: урон / хил / поведение / ходы / КД.
 * Если передан контекст с атакой героя (герой/combatProfile/число), урон
 * показывается как эффективное значение (атк-масштабированное), иначе — как %.
 */
export function skillStatChips(skill, context) {
  const s = skillCombatStats(skill);
  const chips = [];
  if (s.damagePct > 0) {
    const eff = effectiveSkillDamage(skill, context);
    if (eff > 0) {
      chips.push({ key: 'dmg', icon: '⚔️', label: `Урон ${eff}`, labelKey: 'skillChip.dmgAbs', labelParams: { n: eff }, value: eff, pct: s.damagePct });
    } else {
      chips.push({ key: 'dmg', icon: '⚔️', label: `Урон ${s.damagePct}%`, labelKey: 'skillChip.dmgPct', labelParams: { n: s.damagePct }, value: s.damagePct });
    }
  }
  if (s.healPct > 0) {
    chips.push({ key: 'heal', icon: '💚', label: `Исцел. ${s.healPct}%`, labelKey: 'skillChip.healPct', labelParams: { n: s.healPct }, value: s.healPct });
  }
  skillBehaviorChips(skill).forEach((chip) => chips.push(chip));
  if (s.durationTurns > 0) {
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
