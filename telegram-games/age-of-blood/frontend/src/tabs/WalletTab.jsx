import React from 'react';
import TabTitleRow from '../components/TabTitleRow';
import Web3TokenPanel from '../components/Web3TokenPanel';
import { catalogAsset } from '../utils/imageAssets';
import { useI18n } from '../i18n';

export default function WalletTab({ userId, solana, onUserUpdate }) {
  const { t } = useI18n();
  const heroArt = catalogAsset('wallet', 'vaultHero');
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
      <p className="wallet-tab__lead">
        {t('wallet.lead')}
      </p>
      <Web3TokenPanel userId={userId} solana={solana} onUserUpdate={onUserUpdate} embedded />
    </div>
  );
}
