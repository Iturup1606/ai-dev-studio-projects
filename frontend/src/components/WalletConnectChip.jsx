import React from 'react';
import { shortenAddress } from '../utils/solanaWallet';
import { useSolanaWallet } from '../hooks/useSolanaWallet';
import { useI18n } from '../i18n';
import './WalletConnectChip.css';

/**
 * Compact wallet entry on home hub — opens full wallet tab on tap.
 */
export default function WalletConnectChip({ userId, solana, onUserUpdate, onOpenWallet }) {
  const { t } = useI18n();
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
      title={connected ? t('wallet.chipTitle') : t('wallet.chipConnectTitle')}
      data-testid="hub-wallet-btn"
    >
      <span className="wallet-chip__icon" aria-hidden>⛓️</span>
      {connected ? (
        <>
          <span className="wallet-chip__addr">{shortenAddress(wallet.walletAddress, 4)}</span>
          <span className="wallet-chip__bal">{wallet.tokenBalanceCached ?? '0'} {symbol}</span>
        </>
      ) : (
        <span className="wallet-chip__label">{enabled ? t('wallet.chipLabel') : 'Web3'}</span>
      )}
    </button>
  );
}
