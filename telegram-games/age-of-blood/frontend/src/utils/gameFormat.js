export function fmt(n) {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'М';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'К';
  return Math.floor(n).toString();
}

export function normalizeAppError(e) {
  if (!e) return 'Неизвестная ошибка';
  if (typeof e === 'string') return e;
  return e.message || e.error || JSON.stringify(e);
}

export function formatDailyQuestReward(reward) {
  if (!reward) return '';
  const parts = [];
  if (reward.gold) parts.push(`${reward.gold}🪙`);
  if (reward.crystals) parts.push(`${reward.crystals}💎`);
  if (reward.wood) parts.push(`${reward.wood}🪵`);
  if (reward.stone) parts.push(`${reward.stone}🪨`);
  if (reward.heroDust) parts.push(`${reward.heroDust} пыли`);
  return parts.join(' + ') || '—';
}
