/**
 * Solana wallet connect — Phantom, Backpack, Solflare (browser extensions).
 * Private keys never touch the frontend.
 */
import bs58 from 'bs58';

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

export function shortenAddress(addr, chars = 4) {
  if (!addr || addr.length < chars * 2 + 3) return addr || '';
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`;
}

export function explorerTxUrl(signature, network = 'devnet') {
  const cluster = network === 'mainnet-beta' ? '' : `?cluster=${network}`;
  return `https://explorer.solana.com/tx/${signature}${cluster}`;
}

export function explorerAddressUrl(address, network = 'devnet') {
  const cluster = network === 'mainnet-beta' ? '' : `?cluster=${network}`;
  return `https://explorer.solana.com/address/${address}${cluster}`;
}
