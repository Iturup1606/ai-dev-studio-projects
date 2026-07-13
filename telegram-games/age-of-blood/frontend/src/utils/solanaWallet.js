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
 * On a mobile browser Phantom is not injected. The reliable flow is to open the
 * game inside Phantom's in-app browser via a universal link — there the injected
 * provider works and the normal SOL/USDC payment path runs unchanged.
 * @param {string} url  the game URL to open (defaults to current location)
 */
export function phantomBrowseDeeplink(url) {
  const target = url || (typeof window !== 'undefined' ? window.location.href : 'https://ageofblood.net');
  const ref = typeof window !== 'undefined' ? window.location.origin : 'https://ageofblood.net';
  return `https://phantom.app/ul/browse/${encodeURIComponent(target)}?ref=${encodeURIComponent(ref)}`;
}

/** Open the game inside Phantom's in-app browser (mobile). Returns false if blocked. */
export function openInPhantom(url) {
  const deeplink = phantomBrowseDeeplink(url);
  // Prefer breaking out of a Telegram WebView first if present.
  if (isTelegramWebView()) return openInExternalBrowser(deeplink);
  try {
    window.location.assign(deeplink);
    return true;
  } catch {
    return false;
  }
}

/**
 * Decide how mobile purchase should proceed:
 *  - 'injected'         a wallet is already available (Phantom in-app / extension)
 *  - 'open_in_phantom'  mobile browser without provider → offer Phantom deeplink
 *  - 'open_in_browser'  Telegram WebView blocking wallets → offer external browser
 */
export function mobilePaymentStrategy() {
  if (hasInjectedWallet()) return 'injected';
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
