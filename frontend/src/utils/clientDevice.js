/** Mobile / touch device — used for poll interval and deferred loads. */
export function isMobileClient() {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches;
  const narrow = window.matchMedia?.('(max-width: 768px)')?.matches;
  const ua = /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent || '');
  return !!(coarse || narrow || ua);
}

/** Poll interval for /api/user — slower on mobile to save bandwidth & cold starts. */
export function userPollIntervalMs() {
  return isMobileClient() ? 30_000 : 5_000;
}
