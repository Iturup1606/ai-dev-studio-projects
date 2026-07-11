import { fmt } from '../app/gameUiShared';

export function formatEquipPower(power) {
  const n = Math.round(Number(power) || 0);
  if (n >= 1_000_000) return `+${(n / 1_000_000).toFixed(2)}M БМ`;
  if (n >= 10_000) return `+${Math.round(n / 1000)}K БМ`;
  if (n >= 1000) return `+${(n / 1000).toFixed(1)}K БМ`;
  return `+${fmt(n)} БМ`;
}

export function resolveEquipRoll(roll, recipe) {
  if (!roll) return null;
  return {
    sharpen: roll.sharpen || null,
    props: roll.props || [],
    specialProp: roll.specialProp || null,
    power: roll.power || 0,
    grade: roll.grade || recipe?.grade || '',
    affinityLabel: roll.affinityLabel || recipe?.affinityLabel || '',
  };
}

export function itemTitleWithGrade(name, roll, recipe) {
  const grade = roll?.grade || recipe?.grade;
  return grade ? `${name} [${grade}]` : name;
}
