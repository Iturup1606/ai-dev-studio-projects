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

/**
 * Каноничная нормализация ошибок API (2.x, дедуп WAVE 4).
 *
 * Объединяет две прежние копии: строковую locale-версию отсюда и i18n-версию
 * из app/gameUiShared (она же возвращала объект для castle_upgrade). Сигнатура
 * (e, t): t опционален — без него работает как прежняя строковая версия.
 * app/gameUiShared реэкспортирует эту функцию для обратной совместимости.
 */
export function normalizeAppError(e, t) {
  const meta = e?.meta;
  // Объектная форма (экран предлагает апгрейд замка) — только для вызывающих
  // с t: без t действует прежний строковый контракт gameFormat, объект в JSX
  // у таких потребителей уронил бы рендер.
  if (t && (meta?.action === 'castle_upgrade' || meta?.needCastleLevel)) {
    return { message: e.message, action: 'castle_upgrade', needCastleLevel: meta.needCastleLevel };
  }
  // Локализация по коду ошибки: если есть ключ errors.<code> — берём его (параметры
  // из meta, напр. needForgeLevel/waitSec). Иначе — исходное сообщение с сервера.
  const code = e?.code || meta?.code;
  if (code && t) {
    const key = `errors.${code}`;
    const localized = t(key, meta || {});
    if (localized !== key) return localized;
  }
  if (!e) return UNKNOWN_ERROR[currentLocale()] || UNKNOWN_ERROR.en;
  if (typeof e === 'string') return e;
  return e.message || e.error || (t ? t('common.error') : (UNKNOWN_ERROR[currentLocale()] || UNKNOWN_ERROR.en));
}
