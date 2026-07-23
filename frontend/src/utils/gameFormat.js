import { LANG_STORAGE_KEY } from '../i18n';

function currentLocale() {
  try {
    const l = localStorage.getItem(LANG_STORAGE_KEY);
    if (l === 'ru' || l === 'en' || l === 'zh') return l;
  } catch { /* ignore */ }
  return 'en';
}

const COMPACT_SUFFIX = {
  ru: { k: 'К', m: 'М' },
  en: { k: 'K', m: 'M' },
  zh: { k: 'K', m: 'M' },
};

const UNKNOWN_ERROR = {
  ru: 'Неизвестная ошибка',
  en: 'Unknown error',
  zh: '未知错误',
};

export function fmt(n) {
  const suffix = COMPACT_SUFFIX[currentLocale()] || COMPACT_SUFFIX.en;
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + suffix.m;
  if (n >= 1_000) return (n / 1_000).toFixed(1) + suffix.k;
  return Math.floor(n).toString();
}

export function normalizeAppError(e) {
  if (!e) return UNKNOWN_ERROR[currentLocale()] || UNKNOWN_ERROR.en;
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
