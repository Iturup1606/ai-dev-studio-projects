/** Форматирование числовых параметров навыков для UI. */

export function skillCombatStats(skill) {
  if (!skill) {
    return { damagePct: 0, healPct: 0, durationTurns: 0, cooldown: 0 };
  }
  return {
    damagePct: Math.max(0, Math.round(Number(skill.damagePct) || 0)),
    healPct: Math.max(0, Math.round(Number(skill.healPct) || 0)),
    durationTurns: Math.max(0, Math.round(Number(skill.durationTurns) || 0)),
    cooldown: Math.max(0, Math.round(Number(skill.cooldown) || 0)),
  };
}

/** Чипы для карточки навыка: урон / хил / ходы / КД */
export function skillStatChips(skill) {
  const s = skillCombatStats(skill);
  const chips = [];
  if (s.damagePct > 0) {
    chips.push({ key: 'dmg', icon: '⚔️', label: `Урон ${s.damagePct}%`, value: s.damagePct });
  }
  if (s.healPct > 0) {
    chips.push({ key: 'heal', icon: '💚', label: `Исцел. ${s.healPct}%`, value: s.healPct });
  }
  if (s.durationTurns > 0) {
    chips.push({
      key: 'dur',
      icon: '⏱️',
      label: s.durationTurns === 1 ? '1 ход' : `${s.durationTurns} хода`,
      value: s.durationTurns,
    });
  }
  chips.push({
    key: 'cd',
    icon: '🔄',
    label: s.cooldown <= 0 ? 'Без КД' : `КД ${s.cooldown}`,
    value: s.cooldown,
    dim: s.cooldown <= 0,
  });
  return chips;
}

export function formatSkillStatsLine(skill) {
  return skillStatChips(skill).map((c) => c.label).join(' · ');
}
