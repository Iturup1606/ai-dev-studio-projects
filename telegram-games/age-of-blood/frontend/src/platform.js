/**
 * Telegram Mini App platform helpers + @twa-dev/sdk integration.
 */
import WebApp from '@twa-dev/sdk';

const GUEST_ID_KEY = 'eradon_guest_id';
let webAppReady = false;

function getOrCreateGuestId() {
  try {
    const saved = localStorage.getItem(GUEST_ID_KEY);
    if (saved) return saved;
    const id = `guest_${Math.random().toString(36).slice(2, 11)}`;
    localStorage.setItem(GUEST_ID_KEY, id);
    return id;
  } catch {
    return `guest_${Math.random().toString(36).slice(2, 11)}`;
  }
}

function initWebApp() {
  if (webAppReady) return;
  try {
    WebApp.ready();
    WebApp.expand();
    if (WebApp.setHeaderColor) WebApp.setHeaderColor('#060a14');
    if (WebApp.setBackgroundColor) WebApp.setBackgroundColor('#060a14');
    webAppReady = true;
  } catch {
    /* outside Telegram — ignore */
  }
}

/** Синхронизация --app-vh для мобильных (адресная строка, Telegram WebView). */
export function syncViewportHeight() {
  const h = window.visualViewport?.height ?? window.innerHeight;
  document.documentElement.style.setProperty('--app-vh', `${h * 0.01}px`);
}

export function initViewportHeight() {
  syncViewportHeight();
  window.addEventListener('resize', syncViewportHeight);
  window.visualViewport?.addEventListener('resize', syncViewportHeight);
  window.visualViewport?.addEventListener('scroll', syncViewportHeight);
  window.addEventListener('orientationchange', () => {
    setTimeout(syncViewportHeight, 120);
  });
}

initWebApp();
initViewportHeight();

/** Stable player id: Telegram user id in Mini App, guest id in browser dev. */
export function getUserId() {
  try {
    const tgId = WebApp.initDataUnsafe?.user?.id;
    if (tgId) return String(tgId);
  } catch { /* ignore */ }
  return getOrCreateGuestId();
}

/** Raw initData for server HMAC validation (empty outside Telegram). */
export function getTelegramInitData() {
  try {
    return WebApp.initData || '';
  } catch {
    return '';
  }
}

/** Profile from Telegram WebApp or empty in guest mode. */
export function getTelegramProfile() {
  try {
    const u = WebApp.initDataUnsafe?.user;
    if (!u) return {};
    return {
      id: u.id,
      first_name: u.first_name,
      last_name: u.last_name,
      username: u.username,
      language_code: u.language_code,
      photo_url: u.photo_url,
    };
  } catch {
    return {};
  }
}

/** Referral from Telegram start_param (ref_XXXX). */
export function getReferralFromStartParam() {
  try {
    const param = WebApp.initDataUnsafe?.start_param;
    if (param?.startsWith('ref_')) return param.slice(4);
  } catch { /* ignore */ }
  return null;
}

/** Share invite link via Telegram or clipboard fallback. */
export function shareInviteLink(link) {
  try {
    if (WebApp.openTelegramLink && link.includes('t.me')) {
      WebApp.openTelegramLink(link);
      return;
    }
  } catch { /* fall through */ }

  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(link).then(() => {
      window.alert('Ссылка скопирована:\n' + link);
    }).catch(() => {
      window.prompt('Скопируйте ссылку:', link);
    });
    return;
  }
  window.prompt('Скопируйте ссылку:', link);
}

export { WebApp };
