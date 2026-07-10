/**
 * Skill combat behavior — explicit config or inference from name/stats.
 */

const SUPPORT_SKILL_RE = /heal|bless|ward|shield|regen|restore|cure|purify|aegis|support|исцел|леч|благослов|щит|реген|восстанов|очищ|бафф|клич|аура|покров/i;
const TEAM_HEAL_RE = /аур|команд|всех|союзник|team|party|отряд/i;
const MARK_RE = /метк|печат|mark|охот|слабост/i;
const LIFESTEAL_RE = /вампир|похищ|lifesteal|кровопий|высасыв/i;
const TAUNT_RE = /провок|taunt|агро|защит.*команд|прикрыт/i;
const ANTI_HEAL_RE = /anti.?heal|запрет.*леч|проклят.*исцел/i;

function resolveSkillBehavior(skill) {
  if (!skill) return {};
  const explicit = skill.behavior || skill.skillBehavior;
  if (typeof explicit === 'string') return { actionType: explicit };
  if (explicit && typeof explicit === 'object') return { ...explicit };

  const text = `${skill.name || ''} ${skill.desc || ''}`;
  const hasHeal = Number(skill.healPct || 0) > 0;
  const hasDamage = Number(skill.damagePct || 0) > 0;

  return {
    teamHeal: TEAM_HEAL_RE.test(text),
    mark: MARK_RE.test(text),
    lifesteal: LIFESTEAL_RE.test(text),
    taunt: TAUNT_RE.test(text),
    antiHeal: ANTI_HEAL_RE.test(text),
    hasHeal,
    hasDamage,
  };
}

function classifySkillAction(skill, fallbackType) {
  if (!skill) return fallbackType;
  const behavior = resolveSkillBehavior(skill);
  if (behavior.actionType) return behavior.actionType;

  const text = `${skill.name || ''} ${skill.desc || ''}`;
  if (behavior.hasHeal && behavior.hasDamage) return 'hybrid';
  if (behavior.hasHeal || SUPPORT_SKILL_RE.test(text)) return 'support';
  if (fallbackType === 'support') return behavior.hasDamage ? 'power' : 'support';
  if (behavior.mark && behavior.hasDamage) return 'power';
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
  return tags;
}

module.exports = {
  SUPPORT_SKILL_RE,
  resolveSkillBehavior,
  classifySkillAction,
  behaviorTagsForUi,
};
