/** Mobile / touch device — used for poll interval and deferred loads. */
export function isMobileClient() {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches;
  const narrow = window.matchMedia?.('(max-width: 768px)')?.matches;
  const ua = /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent || '');
  return !!(coarse || narrow || ua);
}

/** Poll interval for /api/user. 1.5.8: сильно увеличен для экономии KV-запросов
 * (Upstash-лимит) — действия обновляют состояние сразу из своего ответа, фоновый
 * опрос нужен лишь для чужих изменений/пассивки, которые медленные. */
export function userPollIntervalMs() {
  return isMobileClient() ? 60_000 : 30_000;
}
