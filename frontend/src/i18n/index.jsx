import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import en from './locales/en';
import { LOCALE_OPTIONS } from './localeOptions';

export const LANG_STORAGE_KEY = 'eradon_locale';

// Кэш уже загруженных словарей. en — дефолтная локаль, фолбэк в t() и источник
// translateEn (лендинг), поэтому остаётся в основном чанке. ru/zh (~340 КБ)
// догружаются динамическим import при выборе локали, чтобы не раздувать main.
const loadedMessages = { en };

const LOCALE_LOADERS = {
  en: () => Promise.resolve(en),
  ru: () => import('./locales/ru').then((m) => m.default || m),
  zh: () => import('./locales/zh').then((m) => m.default || m),
};

export const LOCALES = {
  ru: { id: 'ru', label: 'Русский', flag: '🇷🇺' },
  en: { id: 'en', label: 'English', flag: '🇬🇧' },
  zh: { id: 'zh', label: '中文', flag: '🇨🇳' },
};

export const SUPPORTED_LOCALE_IDS = Object.keys(LOCALES);

/**
 * Загрузка словаря локали с кэшем: повторный вызов не дёргает сеть.
 * Ошибка сети НЕ кэшируется — следующий вызов честно попробует ещё раз.
 */
export function loadLocaleMessages(id) {
  if (loadedMessages[id]) return Promise.resolve(loadedMessages[id]);
  const loader = LOCALE_LOADERS[id];
  if (!loader) return Promise.resolve(en);
  return loader().then((dict) => {
    loadedMessages[id] = dict;
    return dict;
  });
}

/**
 * Синхронный доступ к УЖЕ загруженному словарю (null, если локаль ещё не
 * грузилась). Нужен тем, кто рендерится выше I18nProvider (ErrorBoundary).
 */
export function getLoadedMessages(id) {
  return loadedMessages[id] || null;
}

const I18nContext = createContext({
  locale: 'en',
  setLocale: () => {},
  t: (key) => key,
  locales: LOCALE_OPTIONS,
  loading: false,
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
  if (code.startsWith('ru')) return 'ru';
  if (code === 'en' || code.startsWith('en-')) return 'en';
  return 'en';
}

export function I18nProvider({ children, initialLocale }) {
  const [locale, setLocaleState] = useState(() => {
    if (initialLocale && LOCALES[initialLocale]) return initialLocale;
    return readStoredLocale() || 'en';
  });
  // Словарь активной локали. Пока ru/zh летит по сети, t() отдаёт en-фолбэк.
  const [messages, setMessages] = useState(() => loadedMessages[locale] || null);
  const [loading, setLoading] = useState(() => !loadedMessages[locale]);

  const setLocale = useCallback((next) => {
    if (LOCALES[next]) setLocaleState(next);
  }, []);

  useEffect(() => {
    if (loadedMessages[locale]) {
      setMessages(loadedMessages[locale]);
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    loadLocaleMessages(locale)
      .then((dict) => {
        if (cancelled) return;
        setMessages(dict);
        setLoading(false);
      })
      .catch(() => {
        // Сеть упала — остаёмся на en-фолбэке, локаль в UI всё равно переключится
        // при следующей попытке (loadLocaleMessages ошибку не кэширует).
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [locale]);

  useEffect(() => {
    document.documentElement.lang = locale;
    try {
      localStorage.setItem(LANG_STORAGE_KEY, locale);
    } catch { /* ignore */ }
  }, [locale]);

  const t = useCallback((key, params) => {
    const raw = getNested(messages, key)
      ?? getNested(en, key)
      ?? key;
    return interpolate(raw, params);
  }, [messages]);

  const value = useMemo(() => ({
    locale,
    setLocale,
    t,
    locales: LOCALE_OPTIONS,
    loading,
  }), [locale, setLocale, t, loading]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
