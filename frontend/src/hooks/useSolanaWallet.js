import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../utils/api';
import { useI18n } from '../i18n';
import {
  buildWalletLinkMessage,
  connectWallet,
  detectWalletProviders,
  signWalletMessage,
  WALLET_PROVIDERS,
} from '../utils/solanaWallet';

/**
 * Solana config+health are the same for every component. Dedupe the fetch at
 * module scope so N hook mounts (hub chip + profile panel + …) share ONE pair of
 * requests instead of firing four identical ones per load.
 */
let solanaStateCache = null; // { at, promise }
const SOLANA_STATE_TTL_MS = 30000;
function fetchSolanaState() {
  const now = (typeof performance !== 'undefined' ? performance.timeOrigin + performance.now() : 0) || Date.now();
  if (solanaStateCache && now - solanaStateCache.at < SOLANA_STATE_TTL_MS) return solanaStateCache.promise;
  const promise = Promise.all([
    api('/api/solana/config'),
    api('/api/solana/health').catch(() => null),
  ]).then(([configData, healthData]) => ({ configData, healthData }))
    .catch((e) => { solanaStateCache = null; throw e; });
  solanaStateCache = { at: now, promise };
  return promise;
}

/**
 * Shared Solana wallet connect / balance state for hub chip and profile panel.
 */
export function useSolanaWallet(userId, solana, onUserUpdate) {
  const { t } = useI18n();
  const [config, setConfig] = useState(null);
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [claimStatus, setClaimStatus] = useState(null);
  const [providers, setProviders] = useState([]);
  const providerRef = useRef(null);
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

  const wallet = solana || {};
  const connected = !!(wallet.walletAddress && wallet.walletVerified);
  const symbol = config?.tokenSymbol || wallet.tokenSymbol || 'BLOOD';

  const loadConfig = useCallback(async () => {
    try {
      const { configData, healthData } = await fetchSolanaState();
      if (!mountedRef.current) return;
      const cfg = configData?.config || { enabled: false };
      setConfig({
        ...cfg,
        availability: configData?.availability || null,
      });
      setHealth(healthData);
    } catch {
      if (!mountedRef.current) return;
      setConfig({ enabled: false });
      setHealth(null);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  const refreshBalance = useCallback(async () => {
    if (!userId) return;
    try {
      if (!wallet.walletAddress) return;
      const data = await api(`/api/solana/balance/${encodeURIComponent(wallet.walletAddress)}?userId=${encodeURIComponent(userId)}`);
      if (!mountedRef.current) return;
      if (data.solana && onUserUpdate) {
        onUserUpdate((prev) => (prev ? { ...prev, solana: data.solana } : prev));
      } else if (onUserUpdate && data.balance != null) {
        onUserUpdate((prev) => (
          prev
            ? { ...prev, solana: { ...(prev.solana || {}), tokenBalanceCached: data.balance, lastTokenSyncAt: Date.now() } }
            : prev
        ));
      }
    } catch (e) {
      if (mountedRef.current) setError(e.message);
    }
  }, [userId, onUserUpdate, wallet.walletAddress]);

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
      providerRef.current = provider;
      const timestamp = Date.now();
      const message = buildWalletLinkMessage(userId, timestamp);
      const signature = await signWalletMessage(provider, message);
      const verified = await api('/api/solana/wallet/link', {
        userId,
        walletAddress: publicKey,
        signature,
        timestamp,
      });
      if (verified.user && onUserUpdate) onUserUpdate(verified.user);
    } catch (e) {
      setError(e.message || t('wallet.connectError'));
    } finally {
      setBusy(false);
    }
  }, [config?.enabled, userId, onUserUpdate, t]);

  const handleDisconnect = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      if (providerRef.current?.disconnect) {
        await providerRef.current.disconnect();
      }
      const data = await api('/api/wallet/disconnect', { userId });
      if (data.user && onUserUpdate) onUserUpdate(data.user);
    } catch (e) {
      setError(e.message);
    } finally {
      providerRef.current = null;
      setBusy(false);
    }
  }, [userId, onUserUpdate]);

  const handleClaim = useCallback(async (rewardId, claimContext = {}) => {
    setBusy(true);
    setError('');
    setClaimStatus(null);
    try {
      const data = await api('/api/token/claim', { userId, rewardId, ...claimContext });
      setClaimStatus({ ok: true, message: t('web3.claimReceived', { title: data.title || t('web3.claimShort'), amount: data.amount, symbol }), signature: data.signature });
      if (data.user && onUserUpdate) onUserUpdate(data.user);
    } catch (e) {
      if (e?.meta) setClaimStatus({ ...e.meta, ok: false, message: e.meta.error || e.message });
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, [userId, onUserUpdate, symbol, t]);

  const handleDailyClaim = useCallback(async () => {
    setBusy(true);
    setError('');
    setClaimStatus(null);
    try {
      const data = await api('/api/solana/claim', { userId });
      setClaimStatus(data);
      if (data.user && onUserUpdate) onUserUpdate(data.user);
    } catch (e) {
      if (e?.meta) setClaimStatus(e.meta);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, [userId, onUserUpdate]);

  return {
    config,
    health,
    loading,
    busy,
    error,
    setError,
    providers,
    claimStatus,
    wallet,
    connected,
    symbol,
    walletProviders: WALLET_PROVIDERS,
    handleConnect,
    handleDisconnect,
    handleClaim,
    handleDailyClaim,
    refreshBalance,
  };
}
