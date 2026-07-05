import React, { useEffect, useRef, useState } from 'react';
import { shortenAddress } from '../utils/solanaWallet';
import { useSolanaWallet } from '../hooks/useSolanaWallet';
import './WalletConnectChip.css';

/**
 * Compact wallet connect — top-right on home hub.
 */
export default function WalletConnectChip({ userId, solana, onUserUpdate, onOpenProfile }) {
  const {
    config,
    loading,
    busy,
    error,
    setError,
    providers,
    wallet,
    connected,
    symbol,
    walletProviders,
    handleConnect,
    handleDisconnect,
    refreshBalance,
  } = useSolanaWallet(userId, solana, onUserUpdate);

  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function onDocClick(e) {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  if (loading) {
    return (
      <div className="wallet-chip wallet-chip--loading" aria-hidden>
        <span className="wallet-chip__dot" />
      </div>
    );
  }

  if (!config?.enabled) {
    return (
      <div className="wallet-chip">
        <button
          type="button"
          className="wallet-chip__btn wallet-chip__btn--disabled"
          title="Задайте SOLANA_TOKEN_MINT на сервере"
          onClick={() => setOpen((v) => !v)}
        >
          <span className="wallet-chip__icon" aria-hidden>⛓️</span>
          <span className="wallet-chip__label">Web3</span>
        </button>
        {open && (
          <div className="wallet-chip__menu">
            <p className="wallet-chip__hint">
              Токен ещё не настроен. Добавьте <code>SOLANA_TOKEN_MINT</code> в env сервера (devnet).
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="wallet-chip" ref={rootRef}>
      <button
        type="button"
        className={`wallet-chip__btn${connected ? ' wallet-chip__btn--connected' : ''}`}
        disabled={busy}
        onClick={() => {
          setError('');
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        aria-haspopup="true"
        title={connected ? 'Solana кошелёк' : 'Подключить Solana кошелёк'}
      >
        <span className="wallet-chip__icon" aria-hidden>⛓️</span>
        {connected ? (
          <>
            <span className="wallet-chip__addr">{shortenAddress(wallet.walletAddress, 4)}</span>
            <span className="wallet-chip__bal">{wallet.tokenBalanceCached ?? '0'} {symbol}</span>
          </>
        ) : (
          <span className="wallet-chip__label">Кошелёк</span>
        )}
      </button>

      {open && (
        <div className="wallet-chip__menu" role="menu">
          {!connected ? (
            <>
              <p className="wallet-chip__menu-title">Подключить кошелёк</p>
              {providers.length === 0 ? (
                <p className="wallet-chip__hint">
                  Установите Phantom, Backpack или Solflare и откройте игру в браузере.
                </p>
              ) : (
                walletProviders
                  .filter((p) => providers.some((x) => x.id === p.id))
                  .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="wallet-chip__menu-item"
                      disabled={busy}
                      onClick={() => {
                        handleConnect(p.id).then(() => setOpen(false));
                      }}
                    >
                      {p.icon} {p.label}
                    </button>
                  ))
              )}
            </>
          ) : (
            <>
              <div className="wallet-chip__menu-balance">
                <span>{wallet.tokenBalanceCached ?? '0'} {symbol}</span>
                <button type="button" className="wallet-chip__menu-link" disabled={busy} onClick={refreshBalance}>
                  ↻
                </button>
              </div>
              <p className="wallet-chip__menu-addr">{wallet.walletAddress}</p>
              {onOpenProfile && (
                <button
                  type="button"
                  className="wallet-chip__menu-item"
                  onClick={() => {
                    setOpen(false);
                    onOpenProfile();
                  }}
                >
                  🎁 Награды токена
                </button>
              )}
              <button
                type="button"
                className="wallet-chip__menu-item wallet-chip__menu-item--danger"
                disabled={busy}
                onClick={() => {
                  handleDisconnect().then(() => setOpen(false));
                }}
              >
                Отвязать
              </button>
            </>
          )}
          {error && <p className="wallet-chip__error">{error}</p>}
        </div>
      )}
    </div>
  );
}
