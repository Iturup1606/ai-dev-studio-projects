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

/** @deprecated Use ResourceRewardLine component in UI instead of emoji strings. */
export function formatDailyQuestReward(reward) {
  if (!reward) return '';
  return Object.entries(reward)
    .filter(([, v]) => v)
    .map(([k, v]) => `${v} ${k}`)
    .join(' + ') || '—';
}
