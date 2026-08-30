import { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { connectWallet, detectWalletProviders, WALLET_PROVIDERS, shortenAddress, signWalletMessage } from '../utils/solanaWallet';
import { useI18n } from '../i18n';

/**
 * ONE shared Mainnet wallet connection for the whole app — shop, the Solana
 * Wallet page, and the profile all read this. Previously each component called
 * useMainnetWallet() and got its own local useState, so a wallet connected in
 * the shop was invisible on the wallet page (and vice versa).
 *
 * Security posture:
 *  - we store ONLY the public address + provider id (never a secret/seed/key);
 *  - the active account is NEVER auto-switched: if the wallet reports a different
 *    publicKey (accountChanged), we surface it and require explicit confirmation;
 *  - the confirmed address is the one the user sees before paying.
 */
const WalletContext = createContext(null);

const PROVIDER_WINDOW = {
  phantom: () => (typeof window !== 'undefined' ? (window.phantom?.solana || (window.solana?.isPhantom ? window.solana : null)) : null),
  backpack: () => (typeof window !== 'undefined' ? (window.backpack || null) : null),
  solflare: () => (typeof window !== 'undefined' ? (window.solflare?.isSolflare ? window.solflare : null) : null),
};

function providerObj(providerId) {
  return PROVIDER_WINDOW[providerId]?.() || null;
}

/** Live read of the wallet's CURRENT active public key (not the confirmed one). */
function readActivePublicKey(providerId) {
  const prov = providerObj(providerId);
  const pk = prov?.publicKey;
  return pk ? (pk.toString?.() || String(pk)) : null;
}

export function WalletProvider({ children }) {
  const { t } = useI18n();
  const [walletAddress, setWalletAddress] = useState(null); // the CONFIRMED address
  const [providerId, setProviderId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [providers, setProviders] = useState([]);
  const [accountChanged, setAccountChanged] = useState(null); // { oldAddress, newAddress|null }

  useEffect(() => { setProviders(detectWalletProviders()); }, []);

  // Pick up an already-connected injected wallet on load (desktop / in-app browser).
  const refreshConnected = useCallback(() => {
    for (const p of detectWalletProviders()) {
      const pk = readActivePublicKey(p.id);
      if (pk) { setWalletAddress((cur) => cur || pk); setProviderId((cur) => cur || p.id); return pk; }
    }
    return null;
  }, []);
  useEffect(() => { refreshConnected(); }, [refreshConnected]);

  // Re-read the active key when the page regains focus — e.g. returning from the
  // Phantom app on mobile after a deep link. Keeps shop + wallet page in sync.
  useEffect(() => {
    const onVisible = () => { if (typeof document === 'undefined' || document.visibilityState === 'visible') refreshConnected(); };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    if (typeof window !== 'undefined') window.addEventListener('focus', onVisible);
    return () => {
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
      if (typeof window !== 'undefined') window.removeEventListener('focus', onVisible);
    };
  }, [refreshConnected]);

  // Watch the active provider for account switches. We do NOT change the confirmed
  // address — we only record old→new so the UI can ask the user what to do.
  useEffect(() => {
    if (!providerId) return undefined;
    const prov = providerObj(providerId);
    if (!prov || typeof prov.on !== 'function') return undefined;
    const handler = (newKey) => {
      const newAddr = newKey?.toString?.() || readActivePublicKey(providerId);
      setWalletAddress((cur) => {
        if (cur && newAddr && newAddr !== cur) setAccountChanged({ oldAddress: cur, newAddress: newAddr });
        else if (cur && !newAddr) setAccountChanged({ oldAddress: cur, newAddress: null }); // disconnected in the wallet
        return cur; // keep the confirmed address until the user confirms
      });
    };
    prov.on('accountChanged', handler);
    return () => { try { prov.removeListener?.('accountChanged', handler); } catch { /* ignore */ } };
  }, [providerId]);

  const connect = useCallback(async (id = 'phantom') => {
    setBusy(true); setError('');
    try {
      const { providerId: pid, publicKey } = await connectWallet(id);
      setWalletAddress(publicKey);
      setProviderId(pid);
      setAccountChanged(null);
      return { providerId: pid, publicKey };
    } catch (e) {
      setError(e.message || t('wallet.connectError'));
      throw e;
    } finally {
      setBusy(false);
    }
  }, [t]);

  const disconnect = useCallback(async () => {
    const prov = providerObj(providerId);
    try { await prov?.disconnect?.(); } catch { /* ignore */ }
    setWalletAddress(null);
    setProviderId(null);
    setAccountChanged(null);
    setError('');
  }, [providerId]);

  /** Explicit user consent to bind the newly-active account. */
  const acceptAccountChange = useCallback(() => {
    setAccountChanged((ac) => {
      if (ac?.newAddress) setWalletAddress(ac.newAddress);
      return null;
    });
  }, []);
  const dismissAccountChange = useCallback(() => setAccountChanged(null), []);

  /** Current active key straight from the provider — for pre-pay verification. */
  const getActivePublicKey = useCallback(() => readActivePublicKey(providerId), [providerId]);

  /** Ask the connected wallet to sign a message (ownership proof for binding). */
  const signMessage = useCallback(async (message) => {
    const prov = providerObj(providerId);
    if (!prov) throw new Error(t('wallet.notConnected'));
    return signWalletMessage(prov, message);
  }, [providerId, t]);

  const shorten = useCallback((addr) => shortenAddress(addr, 6), []);

  // value мемоизируем: без useMemo каждый рендер провайдера (а он подвешен
  // над всем приложением) давал новый объект и ререндерил ВСЕХ потребителей
  // контекста, даже когда кошелёк не менялся.
  const value = useMemo(() => ({
    walletAddress,
    providerId,
    connected: !!walletAddress,
    busy,
    error,
    setError,
    providers,
    walletProviders: WALLET_PROVIDERS,
    accountChanged,
    connect,
    disconnect,
    refreshConnected,
    acceptAccountChange,
    dismissAccountChange,
    getActivePublicKey,
    signMessage,
    shorten,
  }), [
    walletAddress,
    providerId,
    busy,
    error,
    providers,
    accountChanged,
    connect,
    disconnect,
    refreshConnected,
    acceptAccountChange,
    dismissAccountChange,
    getActivePublicKey,
    signMessage,
    shorten,
  ]);
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used within WalletProvider');
  return ctx;
}
