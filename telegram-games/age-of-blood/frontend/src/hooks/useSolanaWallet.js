import { useCallback, useEffect, useState } from 'react';
import { api } from '../utils/api';
import {
  connectWallet,
  detectWalletProviders,
  signWalletMessage,
  WALLET_PROVIDERS,
} from '../utils/solanaWallet';

/**
 * Shared Solana wallet connect / balance state for hub chip and profile panel.
 */
export function useSolanaWallet(userId, solana, onUserUpdate) {
  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [providers, setProviders] = useState([]);

  const wallet = solana || {};
  const connected = !!(wallet.walletAddress && wallet.walletVerified);
  const symbol = config?.tokenSymbol || wallet.tokenSymbol || 'BLOOD';

  const loadConfig = useCallback(async () => {
    try {
      const data = await api('/api/solana/config');
      setConfig(data.config);
    } catch {
      setConfig({ enabled: false });
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshBalance = useCallback(async () => {
    if (!userId) return;
    try {
      const data = await api(`/api/wallet/balance?userId=${encodeURIComponent(userId)}`);
      if (data.solana && onUserUpdate) {
        onUserUpdate((prev) => (prev ? { ...prev, solana: data.solana } : prev));
      }
    } catch (e) {
      setError(e.message);
    }
  }, [userId, onUserUpdate]);

  useEffect(() => {
    loadConfig();
    setProviders(detectWalletProviders());
  }, [loadConfig]);

  useEffect(() => {
    if (connected) refreshBalance();
  }, [connected, refreshBalance]);

  const handleConnect = useCallback(async (providerId) => {
    if (!config?.enabled) return;
    setBusy(true);
    setError('');
    try {
      const { provider, publicKey } = await connectWallet(providerId);
      const connectData = await api('/api/wallet/connect', { userId });
      const signature = await signWalletMessage(provider, connectData.message);
      const verified = await api('/api/wallet/verify-signature', {
        userId,
        walletAddress: publicKey,
        signature,
        message: connectData.message,
      });
      if (verified.user && onUserUpdate) onUserUpdate(verified.user);
    } catch (e) {
      setError(e.message || 'Ошибка подключения кошелька');
    } finally {
      setBusy(false);
    }
  }, [config?.enabled, userId, onUserUpdate]);

  const handleDisconnect = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/wallet/disconnect', { userId });
      if (data.user && onUserUpdate) onUserUpdate(data.user);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, [userId, onUserUpdate]);

  const handleClaim = useCallback(async (rewardId) => {
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/token/claim', { userId, rewardId });
      if (data.user && onUserUpdate) onUserUpdate(data.user);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, [userId, onUserUpdate]);

  return {
    config,
    loading,
    busy,
    error,
    setError,
    providers,
    wallet,
    connected,
    symbol,
    walletProviders: WALLET_PROVIDERS,
    handleConnect,
    handleDisconnect,
    handleClaim,
    refreshBalance,
  };
}
