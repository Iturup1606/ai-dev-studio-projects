import React from 'react';
import TabTitleRow from '../components/TabTitleRow';
import Web3TokenPanel from '../components/Web3TokenPanel';
import { catalogAsset } from '../utils/imageAssets';

export default function WalletTab({ userId, solana, onUserUpdate }) {
  const heroArt = catalogAsset('wallet', 'vaultHero');
  return (
    <div className="tab-content tab-content--wallet">
      <TabTitleRow title="Кошелёк Solana" />
      {heroArt && (
        <img
          className="wallet-tab__hero"
          src={heroArt}
          alt=""
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
        />
      )}
      <p className="wallet-tab__lead">
        Подключите Phantom, Backpack или Solflare для управления Web3-наградами.
      </p>
      <Web3TokenPanel userId={userId} solana={solana} onUserUpdate={onUserUpdate} embedded />
    </div>
  );
}
