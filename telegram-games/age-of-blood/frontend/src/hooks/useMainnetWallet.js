import { useCallback, useEffect, useRef, useState } from 'react';
import { connectWallet, detectWalletProviders, WALLET_PROVIDERS, shortenAddress } from '../utils/solanaWallet';

/**
 * Mainnet wallet for real shop payments only.
 * Not linked to BLOOD devnet — separate from useSolanaWallet.
 */
export function useMainnetWallet() {
  const [providers, setProviders] = useState([]);
  const [walletAddress, setWalletAddress] = useState(null);
  const [providerId, setProviderId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

  useEffect(() => {
    setProviders(detectWalletProviders());
  }, []);

  const refreshConnected = useCallback(() => {
    if (typeof window === 'undefined') return;
    for (const p of detectWalletProviders()) {
      let pk = null;
      if (p.id === 'phantom') {
        pk = window.phantom?.solana?.publicKey?.toString?.()
          || window.solana?.publicKey?.toString?.();
      } else if (p.id === 'backpack') {
        pk = window.backpack?.publicKey?.toString?.();
      } else if (p.id === 'solflare') {
        pk = window.solflare?.publicKey?.toString?.();
      }
      if (pk) {
        setWalletAddress(pk);
        setProviderId(p.id);
        return;
      }
    }
  }, []);

  useEffect(() => { refreshConnected(); }, [refreshConnected]);

  const handleConnect = useCallback(async (id) => {
    setBusy(true);
    setError('');
    try {
      const { providerId: pid, publicKey } = await connectWallet(id);
      if (!mountedRef.current) return;
      setWalletAddress(publicKey);
      setProviderId(pid);
    } catch (e) {
      if (mountedRef.current) setError(e.message || 'Не удалось подключить кошелёк');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, []);

  const handleDisconnect = useCallback(async () => {
    setWalletAddress(null);
    setProviderId(null);
  }, []);

  return {
    providers,
    walletProviders: WALLET_PROVIDERS,
    walletAddress,
    providerId,
    connected: !!walletAddress,
    busy,
    error,
    setError,
    handleConnect,
    handleDisconnect,
    refreshConnected,
    shorten: (addr) => shortenAddress(addr, 6),
  };
}
