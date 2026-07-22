/**
 * Solana wallet connect — Phantom, Backpack, Solflare (browser extensions).
 * Private keys never touch the frontend.
 */
import bs58 from 'bs58';
import { WebApp } from '../platform';

export const WALLET_PROVIDERS = [
  { id: 'phantom', label: 'Phantom', icon: '👻' },
  { id: 'backpack', label: 'Backpack', icon: '🎒' },
  { id: 'solflare', label: 'Solflare', icon: '🔥' },
];

function getProviderWindow(providerId) {
  if (typeof window === 'undefined') return null;
  if (providerId === 'phantom') {
    if (window.phantom?.solana?.isPhantom) return window.phantom.solana;
    if (window.solana?.isPhantom) return window.solana;
    return null;
  }
  if (providerId === 'backpack') return window.backpack || null;
  if (providerId === 'solflare') return window.solflare?.isSolflare ? window.solflare : null;
  return null;
}

export function detectWalletProviders() {
  return WALLET_PROVIDERS.filter((p) => !!getProviderWindow(p.id));
}

/**
 * Connect wallet extension and return base58 public key.
 */
export async function connectWallet(providerId = 'phantom') {
  const provider = getProviderWindow(providerId);
  if (!provider) {
    throw new Error(`Кошелёк ${providerId} не найден — установите расширение в браузере`);
  }
  const resp = await provider.connect();
  const pubkey = resp?.publicKey?.toString?.() || provider.publicKey?.toString?.();
  if (!pubkey) throw new Error('Не удалось получить адрес кошелька');
  return { provider, providerId, publicKey: pubkey };
}

/**
 * Sign UTF-8 message; returns base58 signature for backend verification.
 */
export async function signWalletMessage(provider, message) {
  if (!provider?.signMessage) {
    throw new Error('Кошелёк не поддерживает signMessage');
  }
  const encoded = new TextEncoder().encode(message);
  const signed = await provider.signMessage(encoded, 'utf8');
  const sigBytes = signed.signature || signed;
  return bs58.encode(sigBytes);
}

export function buildWalletLinkMessage(userId, timestamp) {
  return [
    'Age of Blood wallet link',
    `userId: ${userId}`,
    `timestamp: ${timestamp}`,
  ].join('\n');
}

export function isTelegramWebView() {
  try {
    return !!WebApp?.initData;
  } catch {
    return false;
  }
}

export function openInExternalBrowser(url) {
  try {
    if (WebApp?.openLink) {
      WebApp.openLink(url, { try_instant_view: false, try_browser: true });
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    if (win) return true;
  } catch {
    // fallback below
  }
  try {
    window.location.assign(url);
    return true;
  } catch {
    return false;
  }
}

export function shortenAddress(addr, chars = 4) {
  if (!addr || addr.length < chars * 2 + 3) return addr || '';
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`;
}

/** True when an injected Solana wallet provider is available in this context. */
export function hasInjectedWallet() {
  return detectWalletProviders().length > 0;
}

/** Rough mobile-device detection (phones / tablets). */
export function isMobileDevice() {
  if (typeof navigator === 'undefined') return false;
  return /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || '');
}

/**
 * True when the page is already running inside Phantom's in-app browser.
 * There the Solana provider is injected and the normal payment path works — we
 * must NEVER deep-link out again (that is what bounced installed users to the
 * phantom.app download page).
 */
export function isInPhantomBrowser() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Phantom/i.test(ua)) return true;
  // Phantom's mobile in-app browser injects the provider even before the UA hint.
  return isMobileDevice() && !!(typeof window !== 'undefined' && window.phantom?.solana?.isPhantom);
}

/** Where the game was launched from — used to pick the right open method. */
export function getWalletLaunchContext() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const ios = /iphone|ipad|ipod/i.test(ua);
  const android = /android/i.test(ua);
  return {
    inPhantom: isInPhantomBrowser(),
    telegram: isTelegramWebView(),
    ios,
    android,
    mobile: isMobileDevice(),
    chrome: /crios|chrome/i.test(ua) && !/edg|edgios/i.test(ua),
    safari: ios && /safari/i.test(ua) && !/crios|fxios/i.test(ua),
    hasProvider: hasInjectedWallet(),
  };
}

/**
 * Official Phantom universal link that opens a dApp inside Phantom's in-app
 * browser AT THE SAME ROUTE the user is on. Installed → opens the app; not
 * installed → Phantom's own page (install) as the built-in fallback. We never
 * hand-build a bare website URL as the primary target.
 * Docs: https://docs.phantom.app/phantom-deeplinks/other-methods/browse
 * @param {string} url  the game URL to open (defaults to current location)
 */
export function phantomBrowseDeeplink(url) {
  const target = url || (typeof window !== 'undefined' ? window.location.href : 'https://ageofblood.net');
  const ref = typeof window !== 'undefined' ? window.location.origin : 'https://ageofblood.net';
  return `https://phantom.app/ul/browse/${encodeURIComponent(target)}?ref=${encodeURIComponent(ref)}`;
}

/**
 * Hand a universal link to the OS from inside a user gesture. A synchronous
 * anchor click is far more reliable on iOS than location.assign(): a bare JS
 * navigation to a universal link often falls through to the web page (the
 * download screen) instead of launching the installed app.
 */
function navigateViaAnchor(url) {
  try {
    if (typeof document === 'undefined') throw new Error('no document');
    const a = document.createElement('a');
    a.href = url;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return true;
  } catch {
    try { window.location.assign(url); return true; } catch { return false; }
  }
}

/**
 * Open the game inside Phantom's in-app browser (mobile).
 * @returns {'already_in_phantom'|'opened'|'blocked'}
 */
export function openInPhantom(url) {
  // Already inside Phantom — the injected provider works here; do NOT redirect
  // again and never surface the phantom.app site to an installed user.
  if (isInPhantomBrowser()) return 'already_in_phantom';
  const deeplink = phantomBrowseDeeplink(url);
  // Telegram WebView blocks universal links — break out to the system browser,
  // which then hands the universal link to the installed Phantom app.
  if (isTelegramWebView()) return openInExternalBrowser(deeplink) ? 'opened' : 'blocked';
  return navigateViaAnchor(deeplink) ? 'opened' : 'blocked';
}

/**
 * Decide how mobile purchase should proceed:
 *  - 'injected'         wallet already available (Phantom in-app / extension) — pay directly
 *  - 'open_in_phantom'  mobile browser without provider → open the Phantom app
 *  - 'open_in_browser'  Telegram WebView blocking wallets → break out to the system browser
 */
export function mobilePaymentStrategy() {
  // In-Phantom OR any injected provider → pay in place, never deep-link out.
  if (isInPhantomBrowser() || hasInjectedWallet()) return 'injected';
  if (isTelegramWebView()) return 'open_in_browser';
  if (isMobileDevice()) return 'open_in_phantom';
  return 'injected';
}

// Mainnet Explorer links. Mainnet-beta is the Explorer default (no cluster param);
// any other network is passed through as ?cluster=<network>.
function explorerCluster(network) {
  return network && network !== 'mainnet-beta' ? `?cluster=${network}` : '';
}

export function explorerTxUrl(signature, network = 'mainnet-beta') {
  return `https://explorer.solana.com/tx/${signature}${explorerCluster(network)}`;
}

export function explorerAddressUrl(address, network = 'mainnet-beta') {
  return `https://explorer.solana.com/address/${address}${explorerCluster(network)}`;
}
