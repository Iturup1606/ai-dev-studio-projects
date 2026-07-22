/** Превью конфига талантов — зеркало backend/account-talents.js */

export const TALENT_MAX_LEVEL = 50;
export const COST_BASE = 100;
export const COST_GROWTH_BETA = 1.12;

export const TALENT_ORDER = [
  'power',
  'vitality',
  'defense',
  'resourceGain',
  'critDamage',
  'agility',
  'critChance',
  'luck',
];

export const TALENT_DEFS = {
  power: { name: 'Кровавая сила', icon: '⚔️', description: 'Усиливает атаку всех героев.', bonusLabel: 'к атаке', bonusType: 'percent', bonusPerLevel: 1 },
  vitality: { name: 'Живучесть', icon: '❤️', description: 'Увеличивает запас здоровья отряда.', bonusLabel: 'к HP', bonusType: 'percent', bonusPerLevel: 1 },
  defense: { name: 'Стойкость', icon: '🛡️', description: 'Снижает получаемый урон.', bonusLabel: 'к защите', bonusType: 'percent', bonusPerLevel: 1 },
  resourceGain: { name: 'Добыча', icon: '⛏️', description: 'Больше ресурсов с наград и дохода.', bonusLabel: 'к ресурсам', bonusType: 'percent', bonusPerLevel: 1 },
  critDamage: { name: 'Кровавый удар', icon: '💥', description: 'Усиливает критические удары.', bonusLabel: 'к крит-урону', bonusType: 'percent', bonusPerLevel: 1 },
  agility: { name: 'Скорость', icon: '⚡', description: 'Ускоряет атаки героев.', bonusLabel: 'к скорости атаки', bonusType: 'flat_pct', bonusPerLevel: 0.3 },
  critChance: { name: 'Точность', icon: '🎯', description: 'Повышает шанс критического удара.', bonusLabel: 'к шансу крита', bonusType: 'flat_pct', bonusPerLevel: 0.2 },
  luck: { name: 'Удача', icon: '🍀', description: 'Чаще редкие награды и рубины.', bonusLabel: 'к редким наградам', bonusType: 'flat_pct', bonusPerLevel: 0.2 },
};

export function talentUpgradeCost(currentLevel) {
  const lv = Math.max(0, Math.floor(currentLevel || 0));
  return Math.floor(COST_BASE * Math.pow(COST_GROWTH_BETA, lv));
}

export function talentBonusValue(talentId, level) {
  const def = TALENT_DEFS[talentId];
  if (!def) return 0;
  return Math.max(0, Math.floor(level || 0)) * def.bonusPerLevel;
}

export function formatTalentBonus(talentId, level) {
  const def = TALENT_DEFS[talentId];
  if (!def) return '—';
  const v = talentBonusValue(talentId, level);
  if (def.bonusType === 'flat_pct') return `+${v.toFixed(1)}%`;
  return `+${v}%`;
}
