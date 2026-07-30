import { fmt } from '../app/gameUiShared';

export function formatEquipPower(power, suffix = 'Мощь') {
  const n = Math.round(Number(power) || 0);
  if (n >= 1_000_000) return `+${(n / 1_000_000).toFixed(2)}M ${suffix}`;
  if (n >= 10_000) return `+${Math.round(n / 1000)}K ${suffix}`;
  if (n >= 1000) return `+${(n / 1000).toFixed(1)}K ${suffix}`;
  return `+${fmt(n)} ${suffix}`;
}

/**
 * Качество ролла внутри его диапазона — зеркало backend rollQuality.
 * Нижняя треть — low (жёлтый), середина — mid (зелёный), верх — high (красный):
 * игрок сразу видит, максимальные ли характеристики выпали.
 */
export function rollQuality(value, min, max) {
  const lo = Number(min);
  const hi = Number(max);
  const v = Number(value);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || !Number.isFinite(v)) return null;
  if (hi <= lo) return 'high';
  const pos = (v - lo) / (hi - lo);
  if (pos < 1 / 3) return 'low';
  if (pos < 2 / 3) return 'mid';
  return 'high';
}

export function resolveEquipRoll(roll, recipe) {
  if (!roll) return null;
  // 1.9.1: свойства — проценты от статов носителя. Старые плоские роллы (до
  // миграции на сервере) показываем как есть, числом.
  let props = (roll.props || []).map((p) => ({
    ...p,
    display: p.isPercent ? `+${p.value}%` : `+${Math.round(p.value)}`,
    // Старые роллы без границ показываем нейтрально (quality: null).
    quality: p.quality || rollQuality(p.value, p.min, p.max),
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
