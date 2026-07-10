import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../utils/api';
import {
  shortenAddress,
  explorerTxUrl,
  explorerAddressUrl,
  isMobileBrowser,
  isTelegramWebView,
  openInExternalBrowser,
  openInPhantom,
} from '../utils/solanaWallet';
import { useSolanaWallet } from '../hooks/useSolanaWallet';
import { HelpButton, InfoTip } from './InfoTooltip';
import './Web3TokenPanel.css';

function formatRewardWait(nextClaimAt, now) {
  const remaining = Math.max(0, Number(nextClaimAt || 0) - now);
  if (!remaining) return null;
  const totalMinutes = Math.ceil(remaining / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours} ч ${minutes} мин` : `${minutes} мин`;
}

/**
 * Web3 / SPL-token block in player profile.
 */
export default function Web3TokenPanel({ userId, solana, onUserUpdate, embedded = false }) {
  const {
    config,
    health,
    loading,
    busy,
    error,
    claimStatus,
    walletStatus,
    rewardClaimStates,
    claimingRewardId,
    connectingProviderId,
    refreshingBalance,
    betaAccess,
    betaRequired,
    inviteVerified,
    inviteCode,
    setInviteCode,
    verifyingInvite,
    wallet,
    connected,
    symbol,
    providers,
    walletProviders,
    handleConnect,
    handleVerifyInvite,
    handleDisconnect,
    handleClaim,
    handleDailyClaim,
    refreshBalance,
  } = useSolanaWallet(userId, solana, onUserUpdate);

  const [history, setHistory] = useState(null);
  const [showHistory, setShowHistory] = useState(false);
  const [clockNow, setClockNow] = useState(Date.now());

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

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  if (loading) {
    return (
      <section className="web3-panel web3-panel--loading">
        <p className="web3-panel__hint">Загрузка Web3…</p>
      </section>
    );
  }

  if (!config?.enabled) {
    const reason = config?.availability?.reason || health?.reason;
    const hint = config?.availability?.hint || health?.hint;
    return (
      <section className="web3-panel">
        <h3 className="web3-panel__title">⛓️ Web3 / Token</h3>
        <p className="web3-panel__hint">
          Solana-токен ещё не настроен на сервере.
        </p>
        {reason && (
          <p className="web3-panel__warn">
            Причина: <code>{reason}</code>
          </p>
        )}
        {hint && <p className="web3-panel__hint">{hint}</p>}
        <p className="web3-panel__hint web3-panel__hint--setup">
          Локально: скопируйте <code>.env.example</code> в <code>backend/.env</code>,
          задайте <code>SOLANA_TOKEN_MINT</code> и перезапустите backend.
        </p>
      </section>
    );
  }

  const network = config.network || 'devnet';
  const isMainnet = false;
  const mintDisplay = config.tokenMint || '—';
  const availability = health || config?.availability || null;
  const runtimeUnavailable = config?.runtimeLoaded === false || availability?.runtimeLoaded === false;
  const mobileBrowser = isMobileBrowser();
  const telegramWebView = isTelegramWebView();

  const rewardsByCategory = (wallet.rewards || []).reduce((acc, r) => {
    const cat = r.category || 'other';
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(r);
    return acc;
  }, {});

  const categoryLabels = {
    season: '🏆 Сезон арены',
    pvp: '⚔️ PvP',
    daily: '📅 Ежедневно',
    pve: '👹 PvE',
    guild: '🛡️ Гильдия',
    achievement: '✨ Достижения',
    leaderboard: '🥇 Рейтинг',
    other: '🎁 Прочее',
  };

  return (
    <section className={`web3-panel${embedded ? ' web3-panel--embedded' : ''}`} id="profile-web3">
      {!embedded && (
        <div className="web3-panel__title-row">
          <h3 className="web3-panel__title">⛓️ Web3 / Token</h3>
          <HelpButton helpId="web3.token" title="Токен BLOOD" />
        </div>
      )}
      <p className="web3-panel__sub">
        {config.tokenName || 'Age of Blood'} ·{' '}
        <span className={`web3-panel__network${isMainnet ? ' web3-panel__network--mainnet' : ''}`}>
          {network}
        </span>
      </p>

      {betaRequired && (
        <p className={`web3-panel__beta-state${betaAccess ? ' web3-panel__beta-state--active' : ''}`}>
          {betaAccess ? 'Закрытая пред-бета активна' : inviteVerified ? 'Код принят: подтвердите Phantom Devnet' : 'Требуется одноразовый invite code'}
        </p>
      )}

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
          <dd className="web3-panel__mint" title={mintDisplay}>{mintDisplay}</dd>
        </div>
      </dl>

      {isMainnet && (
        <p className="web3-panel__mainnet-banner">
          Mainnet — реальные токены. Проверяйте адрес кошелька перед claim.
        </p>
      )}

      {config.productionReady === false && config.enabled && (
        <p className="web3-panel__warn">
          Production не готов: проверьте treasury и env на сервере.
        </p>
      )}

      {runtimeUnavailable && (
        <p className="web3-panel__warn">
          Solana runtime недоступен: <code>{availability?.reason || 'solana_runtime_unavailable'}</code>
          {availability?.hint ? ` — ${availability.hint}` : ''}
        </p>
      )}

      {betaRequired && !inviteVerified ? (
        <div className="web3-panel__invite-gate">
          <label className="web3-panel__invite-label" htmlFor="beta-invite-code">Код закрытой пред-беты</label>
          <input
            id="beta-invite-code"
            className="web3-panel__invite-input"
            type="text"
            value={inviteCode}
            onChange={(event) => setInviteCode(event.target.value.toUpperCase())}
            placeholder="AOB-XXXX-XXXX-XXXX"
            autoComplete="one-time-code"
            maxLength={21}
            disabled={verifyingInvite}
          />
          <button
            type="button"
            className="web3-panel__btn web3-panel__btn--primary"
            onClick={handleVerifyInvite}
            disabled={verifyingInvite}
          >
            {verifyingInvite ? 'Проверяем код...' : 'Подтвердить код'}
          </button>
          <p className="web3-panel__hint">Доступ выдаётся только после ручного одобрения заявки.</p>
        </div>
      ) : !connected ? (
        <div className="web3-panel__wallet-btns">
          {providers.length === 0 ? (
            <>
              <p className="web3-panel__hint">
                {mobileBrowser
                  ? 'Phantom не найден в этом браузере. Откройте игру внутри Phantom, чтобы подключить кошелёк.'
                  : 'Установите Phantom/Backpack/Solflare и подключите кошелёк.'}
              </p>
              {mobileBrowser && (
                <button
                  type="button"
                  className="web3-panel__btn web3-panel__btn--primary"
                  disabled={busy || runtimeUnavailable}
                  onClick={() => openInPhantom(window.location.href)}
                >
                  Открыть в Phantom
                </button>
              )}
              {telegramWebView && (
                <button
                  type="button"
                  className="web3-panel__btn web3-panel__btn--ghost"
                  disabled={busy}
                  onClick={() => openInExternalBrowser(window.location.href)}
                >
                  Открыть во внешнем браузере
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
                  disabled={busy || runtimeUnavailable}
                  onClick={() => handleConnect(p.id)}
                >
                  {connectingProviderId === p.id ? 'Подключение...' : `Подключить ${p.label}`}
                </button>
              ))
          )}
        </div>
      ) : (
        <div className="web3-panel__connected">
          <div className="web3-panel__balance-card">
            <span className="web3-panel__balance-label">Баланс {symbol}</span>
            <span className="web3-panel__balance-val">{wallet.tokenBalanceCached ?? '0'}</span>
            <button type="button" className="web3-panel__btn web3-panel__btn--ghost" disabled={busy} onClick={refreshBalance}>
              {refreshingBalance ? 'Обновляем баланс...' : '↻ Обновить'}
            </button>
          </div>
          <div className="web3-panel__wallet-row">
            <span className="web3-panel__wallet-label">
              Кошелёк
              <InfoTip helpId="web3.wallet" title="Кошелёк" />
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
            Лимит на сегодня: {wallet.dailyClaimedTotal ?? 0} / {wallet.dailyClaimCap ?? 200} {symbol}
            <InfoTip helpId="web3.claim_cap" title="Лимит выплат" />
          </p>
          <div className="web3-panel__wallet-btns">
            <button
              type="button"
              className="web3-panel__btn web3-panel__btn--claim"
              disabled={busy || runtimeUnavailable}
              onClick={handleDailyClaim}
            >
              Claim {symbol}
            </button>
            <button
              type="button"
              className="web3-panel__btn web3-panel__btn--disconnect"
              disabled={busy}
              onClick={handleDisconnect}
            >
              {busy ? 'Выходим…' : 'Выйти из кошелька'}
            </button>
          </div>
        </div>
      )}

      {claimStatus?.message && (
        <p className={claimStatus.ok ? 'web3-panel__hint' : 'web3-panel__warn'}>
          {claimStatus.message}
        </p>
      )}

      {walletStatus?.message && (
        <p className={walletStatus.ok ? 'web3-panel__success' : 'web3-panel__error'} role="status">
          {walletStatus.message}
        </p>
      )}

      {connected && (wallet.rewards || []).length > 0 && (
        <div className="web3-panel__rewards">
          <h4 className="web3-panel__rewards-title">
            Награды токеном
            <InfoTip helpId="web3.rewards" title="Награды токеном" />
          </h4>
          {Object.entries(rewardsByCategory).map(([cat, items]) => (
            <div key={cat} className="web3-panel__reward-group">
              <p className="web3-panel__reward-group-title">{categoryLabels[cat] || cat}</p>
              <ul className="web3-panel__reward-list">
                {items.map((r) => {
                  const claimState = rewardClaimStates[r.id] || null;
                  const sending = claimState?.status === 'loading';
                  const received = claimState?.status === 'success' || r.status === 'claimed' || r.alreadyClaimed;
                  const waitText = formatRewardWait(r.nextClaimAt, clockNow);
                  const disabled = busy
                    || runtimeUnavailable
                    || !r.claimable
                    || received
                    || claimingRewardId !== null;
                  const buttonText = sending
                    ? 'Отправляем...'
                    : received
                      ? 'Получено'
                      : r.claimable
                        ? 'Claim'
                        : 'Недоступно';
                  return (
                  <li key={r.id} className={`web3-panel__reward${r.claimable ? ' web3-panel__reward--ready' : ''}`}>
                    <div className="web3-panel__reward-info">
                      <strong>{r.title}</strong>
                      <span className="web3-panel__reward-desc">{r.description}</span>
                      {!r.claimable && r.reason && (
                        <span className="web3-panel__reward-reason">{r.reason}</span>
                      )}
                      {waitText && (
                        <span className="web3-panel__reward-wait">Следующее получение через {waitText}</span>
                      )}
                      {claimState?.message && claimState.status !== 'loading' && (
                        <span
                          className={claimState.status === 'success'
                            ? 'web3-panel__reward-result web3-panel__reward-result--success'
                            : 'web3-panel__reward-result web3-panel__reward-result--error'}
                          role={claimState.status === 'error' ? 'alert' : 'status'}
                        >
                          {claimState.message}
                        </span>
                      )}
                    </div>
                    <div className="web3-panel__reward-action">
                      <span className="web3-panel__reward-amount">+{r.amount} {symbol}</span>
                      <button
                        type="button"
                        className="web3-panel__btn web3-panel__btn--claim"
                        disabled={disabled}
                        aria-busy={sending}
                        onClick={async () => {
                          const data = await handleClaim(r.id);
                          if (data) {
                            setHistory(null);
                            if (showHistory) loadHistory();
                          }
                        }}
                      >
                        {buttonText}
                      </button>
                    </div>
                  </li>
                  );
                })}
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
        {showHistory ? 'Скрыть историю' : 'История наград и транзакций'}
      </button>

      {showHistory && history && (
        <div className="web3-panel__history">
          {(history.rewardHistory || []).length === 0 ? (
            <p className="web3-panel__hint">Пока нет начислений</p>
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
          Выплаты отключены: на сервере не задан treasury wallet.
        </p>
      )}

      {error && <p className="web3-panel__error" role="alert">{error}</p>}
    </section>
  );
}
