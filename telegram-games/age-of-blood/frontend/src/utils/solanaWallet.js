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

export function isMobileBrowser() {
  if (typeof window === 'undefined') return false;
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(window.navigator?.userAgent || '');
  const coarsePointer = window.matchMedia?.('(pointer: coarse)')?.matches;
  return mobileUa || !!coarsePointer;
}

export function phantomBrowseUrl(url) {
  if (typeof window === 'undefined') return '';
  const target = String(url || window.location.href).split('#')[0];
  const ref = window.location.origin;
  return `https://phantom.app/ul/browse/${encodeURIComponent(target)}?ref=${encodeURIComponent(ref)}`;
}

export function openInPhantom(url) {
  const deeplink = phantomBrowseUrl(url);
  if (!deeplink) return false;
  try {
    window.location.assign(deeplink);
    return true;
  } catch {
    return openInExternalBrowser(deeplink);
  }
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

/** Disconnect browser wallet sessions so another account can be selected. */
export async function disconnectWalletProviders() {
  const activeProviders = WALLET_PROVIDERS
    .map((walletProvider) => getProviderWindow(walletProvider.id))
    .filter(Boolean);

  await Promise.allSettled(
    activeProviders.map((provider) => (
      typeof provider.disconnect === 'function' ? provider.disconnect() : Promise.resolve()
    )),
  );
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

export function explorerTxUrl(signature, network = 'devnet') {
  const safeNetwork = network === 'devnet' ? 'devnet' : 'devnet';
  return `https://explorer.solana.com/tx/${signature}?cluster=${safeNetwork}`;
}

export function explorerAddressUrl(address, network = 'devnet') {
  const safeNetwork = network === 'devnet' ? 'devnet' : 'devnet';
  return `https://explorer.solana.com/address/${address}?cluster=${safeNetwork}`;
}
