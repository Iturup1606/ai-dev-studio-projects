import React, { useState } from 'react';
import { fmt } from '../utils/gameFormat';
import { TAB_ICONS } from '../constants/tabIcons';
import TabTitleRow from '../components/TabTitleRow';
import ResourceIcon from '../components/ResourceIcon';
import RealShopPanel from '../components/RealShopPanel';
import ExchangePanel from '../components/ExchangePanel';
import WalletTab from './WalletTab';
import { useI18n } from '../i18n';
import './ShopTab.css';

// 1.4.7: внутриигровой «золотой магазин» (пакеты за золото/алмазы) удалён —
// во вкладке остаётся только Real Shop (покупки за реальные деньги).
//
// 1.9.89 (постановка владельца): магазин стал БАЗАРОМ из трёх вкладок —
// обмен, магазин и кошелёк. Кошелёк переехал сюда с главной карты: деньги
// должны лежать там же, где покупки, а у крепости освободилось место.
//
// Кошелёк рендерится своим экраном целиком (WalletTab): у него собственная
// логика подключения и подписи, дублировать её здесь нечего. Свою шапку он
// прячет через embedded — заголовок уже есть у Базара.
const TABS = ['exchange', 'store', 'wallet'];

export default function ShopTab({
  userId,
  resources,
  localBonus,
  onUserUpdate,
  vip,
  user,
  onNavigate,
  initialTab = 'store',
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState(TABS.includes(initialTab) ? initialTab : 'store');

  const displayRes = {
    gold: resources?.gold || 0,
    crystals: resources?.crystals || 0,
  };

  return (
    <div className="tab-content shop-tab shop-tab--bazaar">
      <TabTitleRow titleImg={TAB_ICONS.shop} title={t('shop.tabTitle')} helpId="tabs.shop" />

      <header className="shop-tab__header">
        <div className="shop-tab__balance">
          <span className="shop-balance__chip">
            <ResourceIcon type="gold" size="md" />
            <b>{fmt(displayRes.gold)}</b>
          </span>
          <span className="shop-balance__chip shop-balance__chip--crystals">
            <ResourceIcon type="crystals" size="md" />
            <b>{fmt(displayRes.crystals)}</b>
          </span>
        </div>
      </header>

      <div className="shop-tabs" role="tablist">
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`shop-tabs__btn${tab === id ? ' shop-tabs__btn--active' : ''}`}
            data-testid={`shop-tab-${id}`}
            onClick={() => setTab(id)}
          >
            {t(`shop.tab.${id}`)}
          </button>
        ))}
      </div>

      {tab === 'exchange' && (
        <ExchangePanel userId={userId} resources={resources} user={user} onUserUpdate={onUserUpdate} />
      )}

      {tab === 'store' && (
        <RealShopPanel
          userId={userId}
          onUserUpdate={onUserUpdate}
          purchasedIds={user?.realShopPurchases || []}
          userCrystals={displayRes.crystals}
          lordLevel={user?.lord?.level || user?.lordLevel || 1}
          onNavigate={onNavigate}
        />
      )}

      {tab === 'wallet' && (
        <WalletTab
          userId={userId}
          user={user}
          solana={user?.solana}
          onUserUpdate={onUserUpdate}
          embedded
        />
      )}
    </div>
  );
}
