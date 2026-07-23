import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import ru from './locales/ru';
import en from './locales/en';
import zh from './locales/zh';
import { LOCALE_OPTIONS } from './localeOptions';

export const LANG_STORAGE_KEY = 'eradon_locale';

export const LOCALES = {
  ru: { id: 'ru', label: 'Русский', flag: '🇷🇺', messages: ru },
  en: { id: 'en', label: 'English', flag: '🇬🇧', messages: en },
  zh: { id: 'zh', label: '中文', flag: '🇨🇳', messages: zh },
};

export const SUPPORTED_LOCALE_IDS = Object.keys(LOCALES);

const I18nContext = createContext({
  locale: 'en',
  setLocale: () => {},
  t: (key) => key,
  locales: LOCALE_OPTIONS,
});

function getNested(obj, path) {
  return path.split('.').reduce((acc, part) => (acc && acc[part] != null ? acc[part] : undefined), obj);
}

function interpolate(str, params) {
  if (!params || typeof str !== 'string') return str;
  return str.replace(/\{(\w+)\}/g, (_, key) => (params[key] != null ? String(params[key]) : `{${key}}`));
}

function readStoredLocale() {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved && LOCALES[saved]) return saved;
  } catch { /* ignore */ }
  return null;
}

/**
 * Перевод строго на английском, независимо от выбранной локали.
 * Используется на вступительном (лендинг) экране — единый язык для новых
 * игроков, дальше в игре работает выбранная локаль.
 */
export function translateEn(key, params) {
  const raw = getNested(en, key) ?? key;
  return interpolate(raw, params);
}

export function detectDefaultLocale(telegramLanguageCode) {
  const stored = readStoredLocale();
  if (stored) return stored;
  const code = (telegramLanguageCode || '').toLowerCase();
  if (code.startsWith('zh')) return 'zh';
  if (code === 'en' || code.startsWith('en-')) return 'en';
  return 'en';
}

export function I18nProvider({ children, initialLocale }) {
  const [locale, setLocaleState] = useState(() => {
    if (initialLocale && LOCALES[initialLocale]) return initialLocale;
    return readStoredLocale() || 'en';
  });

  const setLocale = useCallback((next) => {
    if (LOCALES[next]) setLocaleState(next);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    try {
      localStorage.setItem(LANG_STORAGE_KEY, locale);
    } catch { /* ignore */ }
  }, [locale]);

  const t = useCallback((key, params) => {
    const raw = getNested(LOCALES[locale]?.messages, key)
      ?? getNested(en, key)
      ?? key;
    return interpolate(raw, params);
  }, [locale]);

  const value = useMemo(() => ({
    locale,
    setLocale,
    t,
    locales: LOCALE_OPTIONS,
  }), [locale, setLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
