import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../utils/api';
import { shortenAddress, explorerTxUrl, explorerAddressUrl, isTelegramWebView, openInExternalBrowser } from '../utils/solanaWallet';
import { useSolanaWallet } from '../hooks/useSolanaWallet';
import { HelpButton, InfoTip } from './InfoTooltip';
import { useI18n } from '../i18n';
import './Web3TokenPanel.css';

/**
 * Web3 / SPL-token block in player profile.
 */
export default function Web3TokenPanel({ userId, solana, onUserUpdate, embedded = false }) {
  const { t } = useI18n();
  const {
    config,
    health,
    loading,
    busy,
    error,
    claimStatus,
    wallet,
    connected,
    symbol,
    providers,
    walletProviders,
    handleConnect,
    handleDisconnect,
    handleClaim,
    handleDailyClaim,
    refreshBalance,
  } = useSolanaWallet(userId, solana, onUserUpdate);

  const [history, setHistory] = useState(null);
  const [showHistory, setShowHistory] = useState(false);

  const loadHistory = useCallback(async () => {
    try {
      const data = await api(`/api/token/history?userId=${encodeURIComponent(userId)}`);
      setHistory(data);
    } catch (e) {
      /* ignore */
    }
  }, [userId]);

  useEffect(() => {
    if (showHistory && !history) loadHistory();
  }, [showHistory, history, loadHistory]);

  if (loading) {
    return (
      <section className="web3-panel web3-panel--loading">
        <p className="web3-panel__hint">{t('web3.loading')}</p>
      </section>
    );
  }

  if (!config?.enabled) {
    const reason = config?.unavailableReason || config?.availability?.reason || health?.reason;
    const hint = config?.availability?.hint || health?.hint;
    return (
      <section className="web3-panel">
        <h3 className="web3-panel__title">⛓️ Web3 / Token</h3>
        <p className="web3-panel__hint">
          {t('web3.unavailable')}
        </p>
        {reason && (
          <p className="web3-panel__warn">
            {t('web3.reasonLabel')} <code>{reason}</code>
          </p>
        )}
        {hint && <p className="web3-panel__hint">{hint}</p>}
        <p className="web3-panel__hint web3-panel__hint--setup">
          {t('web3.setupHintA')} <code>.env.example</code> {t('web3.setupHintB')} <code>backend/.env</code>{t('web3.setupHintC')} <code>SOLANA_TOKEN_MINT</code> {t('web3.setupHintD')}
        </p>
      </section>
    );
  }

  const availability = health || config?.availability || null;
  const runtimeUnavailable = config?.runtimeLoaded === false || availability?.runtimeLoaded === false;

  if (runtimeUnavailable) {
    return (
      <section className="web3-panel">
        <h3 className="web3-panel__title">⛓️ Web3 / Token</h3>
        <p className="web3-panel__hint">
          {t('web3.mintNoRuntime')}
        </p>
        <p className="web3-panel__warn">
          {t('web3.reasonLabel')} <code>{availability?.reason || 'solana_runtime_unavailable'}</code>
        </p>
        {availability?.hint && <p className="web3-panel__hint">{availability.hint}</p>}
        <p className="web3-panel__hint web3-panel__hint--setup">
          {t('web3.checkDepsA')}<code>@solana/web3.js</code>, <code>@solana/spl-token</code>{t('web3.checkDepsB')}
        </p>
      </section>
    );
  }

  const network = config.network || 'mainnet-beta';
  const isMainnet = config.isMainnet ?? (network === 'mainnet-beta');
  const mintFull = config.tokenMint || '—';
  const mintDisplay = config.tokenMint ? shortenAddress(config.tokenMint, 6) : '—';

  const rewardsByCategory = (wallet.rewards || []).reduce((acc, r) => {
    const cat = r.category || 'other';
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(r);
    return acc;
  }, {});

  const categoryLabels = {
    season: t('web3.cat.season'),
    pvp: t('web3.cat.pvp'),
    daily: t('web3.cat.daily'),
    pve: t('web3.cat.pve'),
    guild: t('web3.cat.guild'),
    achievement: t('web3.cat.achievement'),
    leaderboard: t('web3.cat.leaderboard'),
    other: t('web3.cat.other'),
  };

  return (
    <section className={`web3-panel${embedded ? ' web3-panel--embedded' : ''}`} id="profile-web3">
      {!embedded && (
        <div className="web3-panel__title-row">
          <h3 className="web3-panel__title">⛓️ Web3 / Token</h3>
          <HelpButton helpId="web3.token" title={t('web3.tokenTitle')} />
        </div>
      )}
      <p className="web3-panel__sub">
        {config.tokenName || 'Age of Blood'} ·{' '}
        <span className={`web3-panel__network${isMainnet ? ' web3-panel__network--mainnet' : ''}`}>
          {network}
        </span>
      </p>

      <dl className="web3-panel__token-meta">
        <div className="web3-panel__token-row">
          <dt>Network</dt>
          <dd>{network}</dd>
        </div>
        <div className="web3-panel__token-row">
          <dt>Token</dt>
          <dd>{symbol}</dd>
        </div>
        <div className="web3-panel__token-row">
          <dt>Mint</dt>
          <dd className="web3-panel__mint" title={mintFull}>{mintDisplay}</dd>
        </div>
      </dl>

      {isMainnet && (
        <p className="web3-panel__mainnet-banner">
          {t('web3.mainnetBanner')}
        </p>
      )}

      {config.productionReady === false && config.enabled && (
        <p className="web3-panel__warn">
          {t('web3.notProdReady')}
        </p>
      )}

      {!connected ? (
        <div className="web3-panel__wallet-btns">
          {providers.length === 0 ? (
            <>
              <p className="web3-panel__hint">
                {isTelegramWebView()
                  ? t('web3.telegramWebView')
                  : t('web3.installWallet')}
              </p>
              {isTelegramWebView() && (
                <button
                  type="button"
                  className="web3-panel__btn web3-panel__btn--primary"
                  onClick={() => openInExternalBrowser(window.location.href)}
                >
                  {t('web3.openExternal')}
                </button>
              )}
            </>
          ) : (
            walletProviders
              .filter((p) => providers.some((x) => x.id === p.id))
              .map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="web3-panel__btn web3-panel__btn--primary"
                  disabled={busy}
                  onClick={() => handleConnect(p.id)}
                >
                  {t('web3.connect', { label: p.label })}
                </button>
              ))
          )}
        </div>
      ) : (
        <div className="web3-panel__connected">
          <div className="web3-panel__balance-card">
            <span className="web3-panel__balance-label">{t('web3.balance', { symbol })}</span>
            <span className="web3-panel__balance-val">{wallet.tokenBalanceCached ?? '0'}</span>
            <button type="button" className="web3-panel__btn web3-panel__btn--ghost" disabled={busy} onClick={refreshBalance}>
              {t('web3.refresh')}
            </button>
          </div>
          <div className="web3-panel__wallet-row">
            <span className="web3-panel__wallet-label">
              {t('web3.walletLabel')}
              <InfoTip helpId="web3.wallet" title={t('web3.walletTitle')} />
            </span>
            <a
              className="web3-panel__wallet-addr"
              href={explorerAddressUrl(wallet.walletAddress, network)}
              target="_blank"
              rel="noreferrer"
            >
              {shortenAddress(wallet.walletAddress, 6)}
            </a>
          </div>
          <p className="web3-panel__cap">
            {t('web3.dailyCap', { used: wallet.dailyClaimedTotal ?? 0, cap: wallet.dailyClaimCap ?? 200, symbol })}
            <InfoTip helpId="web3.claim_cap" title={t('web3.capTitle')} />
          </p>
          <div className="web3-panel__wallet-btns">
            <button
              type="button"
              className="web3-panel__btn web3-panel__btn--claim"
              disabled={busy}
              onClick={handleDailyClaim}
            >
              {t('web3.claim', { symbol })}
            </button>
            <button type="button" className="web3-panel__btn web3-panel__btn--ghost" disabled={busy} onClick={handleDisconnect}>
              {t('web3.disconnect')}
            </button>
          </div>
        </div>
      )}

      {claimStatus?.message && (
        <p className={claimStatus.ok ? 'web3-panel__hint' : 'web3-panel__warn'}>
          {claimStatus.message}
        </p>
      )}

      {connected && (wallet.rewards || []).length > 0 && (
        <div className="web3-panel__rewards">
          <h4 className="web3-panel__rewards-title">
            {t('web3.rewardsTitle')}
            <InfoTip helpId="web3.rewards" title={t('web3.rewardsTitle')} />
          </h4>
          {Object.entries(rewardsByCategory).map(([cat, items]) => (
            <div key={cat} className="web3-panel__reward-group">
              <p className="web3-panel__reward-group-title">{categoryLabels[cat] || cat}</p>
              <ul className="web3-panel__reward-list">
                {items.map((r) => (
                  <li key={r.id} className={`web3-panel__reward${r.claimable ? ' web3-panel__reward--ready' : ''}`}>
                    <div className="web3-panel__reward-info">
                      <strong>{r.title}</strong>
                      <span className="web3-panel__reward-desc">{r.description}</span>
                      {!r.claimable && r.reason && (
                        <span className="web3-panel__reward-reason">{r.reason}</span>
                      )}
                    </div>
                    <div className="web3-panel__reward-action">
                      <span className="web3-panel__reward-amount">+{r.amount} {symbol}</span>
                      <button
                        type="button"
                        className="web3-panel__btn web3-panel__btn--claim"
                        disabled={busy || !r.claimable}
                        onClick={() => handleClaim(r.id, r.claimContext || {})}
                      >
                        {(r.once || r.perSeason) && r.claimedCount > 0 ? t('common.claimed') : t('web3.claimShort')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        className="web3-panel__btn web3-panel__btn--ghost web3-panel__history-toggle"
        onClick={() => setShowHistory((v) => !v)}
      >
        {showHistory ? t('web3.hideHistory') : t('web3.history')}
      </button>

      {showHistory && history && (
        <div className="web3-panel__history">
          {(history.rewardHistory || []).length === 0 ? (
            <p className="web3-panel__hint">{t('web3.noHistory')}</p>
          ) : (
            <ul>
              {history.rewardHistory.map((h) => (
                <li key={h.id}>
                  +{h.amount} {symbol} · {new Date(h.at).toLocaleString()}
                  {h.txSignature && (
                    <a href={explorerTxUrl(h.txSignature, network)} target="_blank" rel="noreferrer"> tx</a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!config.payoutsEnabled && connected && (
        <p className="web3-panel__warn">
          {t('web3.payoutsOff')}
        </p>
      )}

      {error && <p className="web3-panel__error" role="alert">{error}</p>}
    </section>
  );
}
