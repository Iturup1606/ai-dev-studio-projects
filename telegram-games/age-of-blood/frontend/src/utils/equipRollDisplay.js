import { fmt } from '../app/gameUiShared';

export function formatEquipPower(power, suffix = 'Мощь') {
  const n = Math.round(Number(power) || 0);
  if (n >= 1_000_000) return `+${(n / 1_000_000).toFixed(2)}M ${suffix}`;
  if (n >= 10_000) return `+${Math.round(n / 1000)}K ${suffix}`;
  if (n >= 1000) return `+${(n / 1000).toFixed(1)}K ${suffix}`;
  return `+${fmt(n)} ${suffix}`;
}

export function resolveEquipRoll(roll, recipe) {
  if (!roll) return null;
  // Заточку и проценты убрали. Свойства — только фиксированные числа.
  let props = (roll.props || []).filter((p) => !p.isPercent).map((p) => ({
    ...p, isPercent: false, display: `+${Math.round(p.value)}`,
  }));
  // Старые предметы с заточкой: складываем её значение в обычное свойство.
  if (roll.sharpen && roll.sharpen.value) {
    props = [{
      key: roll.sharpen.statKey,
      label: roll.sharpen.label,
      value: roll.sharpen.value,
      isPercent: false,
      display: `+${Math.round(roll.sharpen.value)}`,
    }, ...props];
  }
  return {
    sharpen: null,
    props,
    specialProp: null,
    power: roll.power || 0,
    grade: roll.grade || recipe?.grade || '',
    affinityLabel: roll.affinityLabel || recipe?.affinityLabel || '',
  };
}

export function itemTitleWithGrade(name, roll, recipe) {
  const grade = roll?.grade || recipe?.grade;
  return grade ? `${name} [${grade}]` : name;
}
