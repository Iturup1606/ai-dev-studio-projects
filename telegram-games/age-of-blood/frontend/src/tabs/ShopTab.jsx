import React from 'react';
import { fmt } from '../utils/gameFormat';
import { TAB_ICONS } from '../constants/tabIcons';
import TabTitleRow from '../components/TabTitleRow';
import ResourceIcon from '../components/ResourceIcon';
import RealShopPanel from '../components/RealShopPanel';
import { useI18n } from '../i18n';
import './ShopTab.css';

export default function ShopTab({
  userId,
  resources,
  localBonus,
  onUserUpdate,
  vip,
  user,
  onNavigate,
}) {
  const { t } = useI18n();
  const vipDiscount = vip?.shopDiscount || 0;

  const displayRes = {
    gold: resources.gold || 0,
    crystals: resources.crystals || 0,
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
        {vipDiscount > 0 && (
          <div className="shop-tab__vip">
            <ResourceIcon type="vip" size="sm" />
            <span>{t('shop.vipDiscount', { level: vip.level, percent: Math.round(vipDiscount * 100) })}</span>
          </div>
        )}
      </header>

      <RealShopPanel
        userId={userId}
        onUserUpdate={onUserUpdate}
        purchasedIds={user?.realShopPurchases || []}
        userCrystals={displayRes.crystals}
        lordLevel={user?.lord?.level || user?.lordLevel || 1}
        onNavigate={onNavigate}
      />
    </div>
  );
}
