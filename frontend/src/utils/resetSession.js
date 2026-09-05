import { api } from './api';

/**
 * Local-only "reset session + wallet" for THIS device. Removes the auth/identity
 * and account-scoped keys that keep re-opening a stale (possibly deleted) game
 * profile, drops the wallet connection, and clears the PWA code cache. It never
 * touches production data, other players, purchases or transactions.
 */

// Auth / identity — clearing these forgets the old playerId and session.
const AUTH_KEYS = [
  'aob_session',
  'aob_guest_secret',
  'aob_guest_device',
  'eradon_guest_id',
  'eradon_tg_user_id',
  'eradon_canonical_user_id',
  'age_of_blood_user_id',
];
// Profile / UI state that belonged to the old account.
const ACCOUNT_KEYS = [
  'eradon_nick',
  'eradon_nick_uid',
  'eradon_gender',
  'eradon_squad',
  'eradon_local_bonus',
  'eradon_onboarding_v1',
  'hub_progress_collapsed',
];

export const RESET_KEYS = [...AUTH_KEYS, ...ACCOUNT_KEYS];
export { ACCOUNT_KEYS };

/**
 * Забыть состояние ПРЕДЫДУЩЕГО аккаунта на этом устройстве (1.9.39).
 *
 * Жалоба владельца: «в браузере нормальное имя, а на телефоне выдаёт имя
 * старого аккаунта, хотя я ввёл другой логин и пароль». Вход подменял сессию и
 * id, но локальные ключи аккаунта не трогал — а useGameLoader, увидев у нового
 * профиля автогенерат «Лорд AB12», подставлял ник из localStorage И ЗАПИСЫВАЛ
 * его на сервер. То есть чужое имя не просто показывалось, а прилипало к
 * новому аккаунту.
 *
 * Здесь снимаем только состояние профиля. Авторизацию не трогаем: её только
 * что выдал сервер, и вычищать её на входе нельзя.
 */
export function forgetPreviousAccountState() {
  try { for (const k of ACCOUNT_KEYS) localStorage.removeItem(k); } catch { /* ignore */ }
}
// Device preferences that are intentionally KEPT (not account-specific).
export const KEPT_KEYS = ['eradon_locale', 'aob_fx_quality', 'aob_fx_quality_v2', 'aob_fx_quality_v3', 'aob_sound', 'aob_config_version', 'aob_craft_config'];

export async function resetLocalSession({ userId } = {}) {
  // 1. Best-effort: clear the server-side wallet binding for THIS account only.
  //    If the account was already deleted this fails silently. Never touches
  //    purchases, transactions or any other player.
  if (userId) {
    try { await api('/api/wallet/unbind', { userId }); } catch { /* account may be gone — fine */ }
  }

  // 2. Remove ONLY the auth/identity + account-scoped keys. Device prefs kept.
  try { for (const k of RESET_KEYS) localStorage.removeItem(k); } catch { /* ignore */ }
  try { sessionStorage.clear(); } catch { /* ignore */ }

  // 3. Drop the service worker + cached app shell so no stale code reopens the
  //    old session on reload. This deletes NO data (session lives in storage).
  try {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    if (typeof caches !== 'undefined') {
      const names = await caches.keys();
      await Promise.all(names.map((n) => caches.delete(n)));
    }
  } catch { /* ignore */ }
}
