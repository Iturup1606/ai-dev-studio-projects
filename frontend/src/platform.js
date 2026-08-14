/**
 * Browser game platform helpers (desktop + mobile web).
 * Telegram WebApp SDK is optional — outside Telegram runs as guest in localStorage.
 */
import WebApp from '@twa-dev/sdk';

const GUEST_ID_KEY = 'eradon_guest_id';
const GUEST_SECRET_KEY = 'aob_guest_secret';
const GUEST_DEVICE_KEY = 'aob_guest_device';
const TG_USER_KEY = 'eradon_tg_user_id';
const CANONICAL_USER_KEY = 'eradon_canonical_user_id';
const CANONICAL_USER_KEY_V2 = 'age_of_blood_user_id';
let webAppReady = false;

function getOrCreateGuestId() {
  try {
    const saved = localStorage.getItem(GUEST_ID_KEY);
    if (saved) return saved;
    const rand = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 11) + Math.random().toString(36).slice(2, 7);
    const id = `guest_${rand}`;
    localStorage.setItem(GUEST_ID_KEY, id);
    return id;
  } catch {
    return `guest_${Date.now().toString(36)}`;
  }
}

function initWebApp() {
  if (webAppReady) return;
  try {
    WebApp.ready();
    WebApp.expand();
    if (WebApp.setHeaderColor) WebApp.setHeaderColor('#060a14');
    if (WebApp.setBackgroundColor) WebApp.setBackgroundColor('#060a14');
    // Bot API 7.7+: без этого свайп вниз на скроллящихся экранах (карта мира
    // и т.п.) перехватывается самим WebView как жест сворачивания — глобально,
    // точечного per-screen переключения в коде нет и заводить его ради этого
    // не стали.
    if (WebApp.disableVerticalSwipes) WebApp.disableVerticalSwipes();
    webAppReady = true;
  } catch {
    /* outside Telegram — ignore */
  }
}

initWebApp();

/** После /api/init — единый id для всех запросов (перекрывает временный guest). */
export function setCanonicalUserId(id) {
  if (!id) return;
  const sid = String(id);
  try {
    localStorage.setItem(CANONICAL_USER_KEY_V2, sid);
    localStorage.setItem(CANONICAL_USER_KEY, sid);
    if (sid.startsWith('guest_')) {
      localStorage.setItem(GUEST_ID_KEY, sid);
    } else {
      localStorage.setItem(TG_USER_KEY, sid);
    }
  } catch { /* ignore */ }
}

/** Stable player id: canonical (post-init) → Telegram → cached guest. */
export function getUserId() {
  try {
    const canonicalV2 = localStorage.getItem(CANONICAL_USER_KEY_V2);
    if (canonicalV2) return canonicalV2;
    const canonical = localStorage.getItem(CANONICAL_USER_KEY);
    if (canonical) {
      // One-time migration to unified key requested by backend audit.
      localStorage.setItem(CANONICAL_USER_KEY_V2, canonical);
      return canonical;
    }
  } catch { /* ignore */ }
  try {
    const tgId = WebApp.initDataUnsafe?.user?.id;
    if (tgId) {
      const id = String(tgId);
      try { localStorage.setItem(TG_USER_KEY, id); } catch { /* ignore */ }
      return id;
    }
  } catch { /* ignore */ }
  try {
    const cachedTg = localStorage.getItem(TG_USER_KEY);
    if (cachedTg) return cachedTg;
  } catch { /* ignore */ }
  return getOrCreateGuestId();
}

export function getGuestSecret() {
  try { return localStorage.getItem(GUEST_SECRET_KEY); } catch { return null; }
}

/**
 * Explicit "Play as guest": mint a BRAND-NEW guest id and make it canonical, dropping
 * any prior guest secret so the server treats it as a fresh account (never resurrects
 * or loads a different stored account). Returns the new id.
 */
export function startFreshGuest() {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    : Math.random().toString(36).slice(2, 11) + Math.random().toString(36).slice(2, 7);
  const id = `guest_${rand}`;
  try {
    localStorage.setItem(GUEST_ID_KEY, id);
    localStorage.setItem(CANONICAL_USER_KEY_V2, id);
    localStorage.setItem(CANONICAL_USER_KEY, id);
    localStorage.removeItem(GUEST_SECRET_KEY); // server mints a fresh one on create
  } catch { /* ignore */ }
  return id;
}

function getOrCreateGuestDeviceId() {
  try {
    const saved = localStorage.getItem(GUEST_DEVICE_KEY);
    if (saved) return saved;
    const id = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(GUEST_DEVICE_KEY, id);
    return id;
  } catch {
    return `dev_${Date.now().toString(36)}`;
  }
}

export function getGuestDeviceId() {
  return getOrCreateGuestDeviceId();
}

export function setGuestSecret(secret) {
  try {
    if (secret) localStorage.setItem(GUEST_SECRET_KEY, secret);
    else localStorage.removeItem(GUEST_SECRET_KEY);
  } catch { /* ignore */ }
}

/** Raw initData for server HMAC validation (empty outside Telegram). */
export function getTelegramInitData() {
  try {
    return WebApp.initData || '';
  } catch {
    return '';
  }
}

/** True when running inside Telegram WebApp (initData present). */
export const isTG = () => Boolean(WebApp.initData);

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
  // 1) Telegram start_param (ref_XXXX)
  try {
    const param = WebApp.initDataUnsafe?.start_param;
    if (param?.startsWith('ref_')) return param.slice(4);
  } catch { /* ignore */ }
  // 2) Браузерный URL: ?ref=XXXX или ?start=ref_XXXX (игра работает в браузере)
  try {
    const q = new URLSearchParams(window.location.search || '');
    const direct = q.get('ref');
    if (direct) return String(direct).trim().slice(0, 80);
    const start = q.get('start');
    if (start?.startsWith('ref_')) return start.slice(4).trim().slice(0, 80);
  } catch { /* ignore */ }
  return null;
}

/** Fixed Telegram group invite for Friends block. */
export const TELEGRAM_FRIENDS_INVITE_LINK = 'https://t.me/+lVYdGwsccNdkOWNi';

/** Open Telegram invite — WebView, mobile, or desktop new tab. Returns false if fallback needed. */
export function openTelegramGroupInviteLink(link = TELEGRAM_FRIENDS_INVITE_LINK) {
  try {
    if (WebApp.openTelegramLink && link.includes('t.me')) {
      WebApp.openTelegramLink(link);
      return true;
    }
  } catch { /* fall through */ }

  try {
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');
    if (isMobile) {
      window.location.assign(link);
      return true;
    }
    const win = window.open(link, '_blank', 'noopener,noreferrer');
    if (win) return true;
  } catch { /* fall through */ }

  try {
    window.location.assign(link);
    return true;
  } catch {
    return false;
  }
}

/**
 * Open a Telegram Stars invoice and resolve with its final status.
 * Status is one of 'paid' | 'cancelled' | 'failed' | 'pending' (per Bot API openInvoice).
 * Rejects if openInvoice isn't available (outside Telegram / old client).
 */
export function openStarsInvoice(link) {
  return new Promise((resolve, reject) => {
    try {
      if (!WebApp.openInvoice) {
        reject(new Error('openInvoice unavailable'));
        return;
      }
      WebApp.openInvoice(link, (status) => resolve(status));
    } catch (err) {
      reject(err);
    }
  });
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
