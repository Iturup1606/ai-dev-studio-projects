import React from 'react';
import TabTitleRow from '../components/TabTitleRow';
import Web3TokenPanel from '../components/Web3TokenPanel';
import { catalogAsset } from '../utils/imageAssets';
import { useMainnetWallet } from '../hooks/useMainnetWallet';
import { useI18n } from '../i18n';

export default function WalletTab({ userId, solana, onUserUpdate }) {
  const { t } = useI18n();
  const heroArt = catalogAsset('wallet', 'vaultHero');
  const wallet = useMainnetWallet();
  const availableProviders = wallet.walletProviders.filter((p) => wallet.providers.some((x) => x.id === p.id));

  return (
    <div className="tab-content tab-content--wallet">
      <TabTitleRow title={t('wallet.title')} />
      {heroArt && (
        <img
          className="wallet-tab__hero"
          src={heroArt}
          alt=""
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
        />
      )}

      <section className="wallet-connect">
        <h3 className="wallet-connect__title">Кошелёк для покупок · SOL / USDC</h3>
        {wallet.connected ? (
          <div className="wallet-connect__row wallet-connect__row--ok">
            <span className="wallet-connect__addr">{wallet.shorten(wallet.walletAddress)}</span>
            <button type="button" className="wallet-connect__disconnect" onClick={wallet.handleDisconnect}>
              Отключить
            </button>
          </div>
        ) : availableProviders.length > 0 ? (
          <div className="wallet-connect__row">
            {availableProviders.map((p) => (
              <button
                key={p.id}
                type="button"
                className="wallet-connect__btn"
                disabled={wallet.busy}
                onClick={() => wallet.handleConnect(p.id)}
              >
                {p.icon} {p.label}
              </button>
            ))}
          </div>
        ) : (
          <p className="wallet-connect__hint">
            Кошелёк подключается автоматически при покупке в магазине. Поддерживаются Phantom, Backpack и Solflare.
          </p>
        )}
      </section>

      <p className="wallet-tab__lead">
        {t('wallet.lead')}
      </p>
      <Web3TokenPanel userId={userId} solana={solana} onUserUpdate={onUserUpdate} embedded />
    </div>
  );
}
