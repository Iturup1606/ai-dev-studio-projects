import React from 'react';
import TabTitleRow from '../components/TabTitleRow';
import Web3TokenPanel from '../components/Web3TokenPanel';

export default function WalletTab({ userId, solana, onUserUpdate }) {
  return (
    <div className="tab-content tab-content--wallet">
      <TabTitleRow title="Кошелёк Solana" />
      <p className="wallet-tab__lead">
        Подключите Phantom, Backpack или Solflare, чтобы получать токены BLOOD на кошелёк.
      </p>
      <Web3TokenPanel userId={userId} solana={solana} onUserUpdate={onUserUpdate} embedded />
    </div>
  );
}
