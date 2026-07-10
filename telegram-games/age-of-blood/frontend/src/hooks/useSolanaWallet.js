import { useCallback, useEffect, useState } from 'react';
import { api } from '../utils/api';
import { audioManager } from '../audio/AudioManager';
import {
  buildWalletLinkMessage,
  connectWallet,
  detectWalletProviders,
  disconnectWalletProviders,
  signWalletMessage,
  WALLET_PROVIDERS,
} from '../utils/solanaWallet';

/**
 * Shared Solana wallet connect / balance state for hub chip and profile panel.
 */
export function useSolanaWallet(userId, solana, onUserUpdate) {
  const [config, setConfig] = useState(null);
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [claimStatus, setClaimStatus] = useState(null);
  const [walletStatus, setWalletStatus] = useState(null);
  const [rewardClaimStates, setRewardClaimStates] = useState({});
  const [claimingRewardId, setClaimingRewardId] = useState(null);
  const [connectingProviderId, setConnectingProviderId] = useState(null);
  const [refreshingBalance, setRefreshingBalance] = useState(false);
  const [providers, setProviders] = useState([]);
  const [betaStatus, setBetaStatus] = useState(null);
  const [inviteCode, setInviteCode] = useState(() => {
    try { return new URLSearchParams(window.location.search).get('invite') || ''; } catch { return ''; }
  });
  const [verifyingInvite, setVerifyingInvite] = useState(false);

  const wallet = solana || {};
  const betaRequired = !!config?.closedBetaEnabled;
  const betaAccess = !!(wallet.betaAccess || betaStatus?.betaAccess);
  const inviteVerified = !!(wallet.inviteCodeId || betaStatus?.inviteVerified);
  const connected = !!(wallet.walletAddress && wallet.walletVerified && (!betaRequired || betaAccess));
  const symbol = config?.tokenSymbol || wallet.tokenSymbol || 'BLOOD';

  const loadConfig = useCallback(async () => {
    try {
      const [configData, healthData] = await Promise.all([
        api('/api/solana/config'),
        api('/api/solana/health').catch((e) => e?.meta || null),
      ]);
      const cfg = configData?.config || { enabled: false };
      setConfig({
        ...cfg,
        availability: configData?.availability || null,
      });
      setHealth(healthData);
    } catch {
      setConfig({ enabled: false });
      setHealth(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshBalance = useCallback(async () => {
    if (!userId) return;
    setRefreshingBalance(true);
    try {
      if (!wallet.walletAddress) return;
      const data = await api(`/api/solana/balance/${encodeURIComponent(wallet.walletAddress)}?userId=${encodeURIComponent(userId)}`);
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
      setError(e.message);
    } finally {
      setRefreshingBalance(false);
    }
  }, [userId, onUserUpdate, wallet.walletAddress]);

  const refreshProviders = useCallback(() => {
    setProviders(detectWalletProviders());
  }, []);

  const loadBetaStatus = useCallback(async () => {
    if (!userId) return;
    try {
      const status = await api('/api/beta/status');
      setBetaStatus(status);
    } catch { /* profile state remains the fallback */ }
  }, [userId]);

  useEffect(() => {
    loadConfig();
    loadBetaStatus();
    refreshProviders();
    const delayedCheck = window.setTimeout(refreshProviders, 900);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') refreshProviders();
    };
    window.addEventListener('focus', refreshProviders);
    window.addEventListener('pageshow', refreshProviders);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearTimeout(delayedCheck);
      window.removeEventListener('focus', refreshProviders);
      window.removeEventListener('pageshow', refreshProviders);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [loadBetaStatus, loadConfig, refreshProviders]);

  const handleVerifyInvite = useCallback(async () => {
    const code = inviteCode.trim();
    if (!code) {
      setError('Введите одноразовый invite code');
      return null;
    }
    setVerifyingInvite(true);
    setError('');
    try {
      const data = await api('/api/beta/verify-invite', { inviteCode: code });
      setBetaStatus(data);
      if (data.user && onUserUpdate) onUserUpdate(data.user);
      setWalletStatus({ ok: true, message: data.message || 'Код подтверждён.' });
      return data;
    } catch (e) {
      setError(e.message || 'Код доступа недействителен или уже использован');
      return null;
    } finally {
      setVerifyingInvite(false);
    }
  }, [inviteCode, onUserUpdate]);

  useEffect(() => {
    if (connected) refreshBalance();
  }, [connected, refreshBalance]);

  const handleConnect = useCallback(async (providerId) => {
    if (!config?.enabled) return;
    setBusy(true);
    setConnectingProviderId(providerId);
    setError('');
    setWalletStatus({ ok: true, pending: true, message: 'Подключение...' });
    try {
      const { provider, publicKey } = await connectWallet(providerId);
      let verified;
      if (betaRequired) {
        const challenge = await api('/api/solana/wallet/challenge', { userId, walletAddress: publicKey });
        if (challenge.network !== 'devnet') {
          throw new Error('Переключите Phantom на Solana Devnet');
        }
        const message = challenge.message;
        const signature = await signWalletMessage(provider, message);
        verified = await api('/api/solana/wallet/verify', {
          userId,
          walletAddress: publicKey,
          signature,
          message,
        });
      } else {
        const timestamp = Date.now();
        const message = buildWalletLinkMessage(userId, timestamp);
        const signature = await signWalletMessage(provider, message);
        verified = await api('/api/solana/wallet/link', {
          userId,
          walletAddress: publicKey,
          signature,
          timestamp,
        });
      }
      if (verified.user && onUserUpdate) onUserUpdate(verified.user);
      setBetaStatus(verified);
      setWalletStatus({ ok: true, message: 'Кошелёк подключён.' });
    } catch (e) {
      const message = e.message || 'Ошибка подключения кошелька';
      setError(message);
      setWalletStatus({ ok: false, message: 'Ошибка подключения, повторите.' });
    } finally {
      setConnectingProviderId(null);
      setBusy(false);
    }
  }, [betaRequired, config?.enabled, userId, onUserUpdate]);

  const handleDisconnect = useCallback(async () => {
    setBusy(true);
    setError('');
    setWalletStatus(null);
    try {
      const data = await api('/api/wallet/disconnect', { userId });
      await disconnectWalletProviders();
      if (data.user && onUserUpdate) onUserUpdate(data.user);
      setWalletStatus({
        ok: true,
        message: data.message || 'Сессия кошелька отключена.',
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, [userId, onUserUpdate]);

  const handleClaim = useCallback(async (rewardId) => {
    setBusy(true);
    setError('');
    setClaimingRewardId(rewardId);
    setRewardClaimStates((prev) => ({
      ...prev,
      [rewardId]: { status: 'loading', message: 'Отправляем...' },
    }));
    try {
      const data = await api('/api/solana/rewards/claim', { userId, rewardId });
      if (data.user && onUserUpdate) onUserUpdate(data.user);
      await refreshBalance();
      setRewardClaimStates((prev) => ({
        ...prev,
        [rewardId]: {
          status: 'success',
          message: `Получено +${data.amount} ${data.solana?.tokenSymbol || symbol}`,
          signature: data.signature || null,
        },
      }));
      audioManager.playSfx('claim');
      return data;
    } catch (e) {
      if (e?.meta?.solana && onUserUpdate) {
        onUserUpdate((prev) => (prev ? { ...prev, solana: e.meta.solana } : prev));
      }
      setRewardClaimStates((prev) => ({
        ...prev,
        [rewardId]: {
          status: 'error',
          message: e.message || 'Не удалось получить награду',
          code: e.code || e?.meta?.code || null,
        },
      }));
      return null;
    } finally {
      setClaimingRewardId(null);
      setBusy(false);
    }
  }, [userId, onUserUpdate, refreshBalance, symbol]);

  const handleDailyClaim = useCallback(async () => {
    setBusy(true);
    setError('');
    setClaimStatus(null);
    try {
      const data = await api('/api/solana/claim', { userId });
      setClaimStatus(data);
      if (data.user && onUserUpdate) onUserUpdate(data.user);
      await refreshBalance();
      audioManager.playSfx('claim');
    } catch (e) {
      if (e?.meta) setClaimStatus(e.meta);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, [userId, onUserUpdate, refreshBalance]);

  return {
    config,
    health,
    loading,
    busy,
    error,
    setError,
    providers,
    claimStatus,
    walletStatus,
    rewardClaimStates,
    claimingRewardId,
    connectingProviderId,
    refreshingBalance,
    betaStatus,
    betaRequired,
    betaAccess,
    inviteVerified,
    inviteCode,
    setInviteCode,
    verifyingInvite,
    wallet,
    connected,
    symbol,
    walletProviders: WALLET_PROVIDERS,
    handleConnect,
    handleVerifyInvite,
    handleDisconnect,
    handleClaim,
    handleDailyClaim,
    refreshBalance,
  };
}
