import { api } from './api';

/**
 * Отчёт о крахе вкладки.
 *
 * Зачем именно эти поля: у нас был краш Alliance на телефоне, который на
 * десктопе не воспроизводился, а в коде альянса 15 версий не было ни строчки
 * правок. Две правдоподобные причины дают ОДИН И ТОТ ЖЕ экран «Раздел временно
 * недоступен»:
 *   1. сломанный код вкладки — тогда важны сообщение и стек компонентов;
 *   2. старый чанк в кэше PWA после деплоя (вкладки грузятся лениво, и
 *      устаревший service worker идёт за файлом, которого больше нет) — тогда
 *      важны версия сборки и состояние SW.
 * Различить их постфактум можно только по этим полям вместе.
 */

/** Состояние service worker словами, а не объектом. */
async function swState() {
  try {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker) return 'unsupported';
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return 'none';
    if (reg.waiting) return 'waiting';       // приехала новая сборка, старая ещё рулит
    if (reg.installing) return 'installing';
    if (reg.active) return navigator.serviceWorker.controller ? 'active-controlled' : 'active-uncontrolled';
    return 'registered';
  } catch {
    return 'unknown';
  }
}

export async function reportTabCrash({ tab, error, info } = {}) {
  const payload = {
    tab: tab || 'unknown',
    message: String(error?.message || error || 'unknown error'),
    componentStack: info?.componentStack || null,
    appVersion: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : null,
    swState: await swState(),
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
    url: typeof window !== 'undefined' ? window.location?.href : null,
  };
  return api('/api/client-error', payload);
}

export default reportTabCrash;
