import React from 'react';
import { shortenAddress } from '../utils/solanaWallet';
import { useSolanaWallet } from '../hooks/useSolanaWallet';
import './WalletConnectChip.css';

/**
 * Compact wallet entry on home hub — opens full wallet tab on tap.
 */
export default function WalletConnectChip({ userId, solana, onUserUpdate, onOpenWallet }) {
  const {
    config,
    loading,
    wallet,
    connected,
    symbol,
  } = useSolanaWallet(userId, solana, onUserUpdate);

  if (loading) {
    return (
      <div className="wallet-chip wallet-chip--loading" aria-hidden>
        <span className="wallet-chip__dot" />
      </div>
    );
  }

  const enabled = config?.enabled;

  return (
    <button
      type="button"
      className={`wallet-chip__btn${connected ? ' wallet-chip__btn--connected' : ''}${!enabled ? ' wallet-chip__btn--disabled' : ''}`}
      onClick={onOpenWallet}
      title={connected ? 'Solana кошелёк' : 'Подключить Solana кошелёк'}
      data-testid="hub-wallet-btn"
    >
      <span className="wallet-chip__icon" aria-hidden>⛓️</span>
      {connected ? (
        <>
          <span className="wallet-chip__addr">{shortenAddress(wallet.walletAddress, 4)}</span>
          <span className="wallet-chip__bal">{wallet.tokenBalanceCached ?? '0'} {symbol}</span>
        </>
      ) : (
        <span className="wallet-chip__label">{enabled ? 'Кошелёк' : 'Web3'}</span>
      )}
    </button>
  );
}
