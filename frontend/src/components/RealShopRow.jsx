import React, { useState } from 'react';
import ResourceIcon from './ResourceIcon';
import NavIcon from './NavIcon';
import { UI_ICON_PATHS } from '../app/gameUiShared';
import { fmt } from '../utils/gameFormat';
import { shopItemImage, cosmeticImage, materialAsset } from '../utils/imageAssets';
import RealShopRewardPopover from './RealShopRewardPopover';
import { productName } from '../utils/shopText';
import { useI18n } from '../i18n';

function buildContentItems(reward, t) {
  if (!reward) return [];
  const items = [];

  if (reward.crystals) {
    items.push({ key: 'crystals', icon: <ResourceIcon type="crystals" size="sm" />, qty: fmt(reward.crystals) });
  }
  if (reward.summonCards) {
    items.push({ key: 'cards', icon: <ResourceIcon type="summonCards" size="sm" />, qty: reward.summonCards });
  }
  if (reward.epicHero) {
    items.push({
      key: 'epic-hero',
      icon: <NavIcon src={UI_ICON_PATHS.sword} alt="" />,
      qty: '1',
      label: t('shop.epicHero'),
    });
  }
  if (reward.epicEquipment) {
    items.push({
      key: 'epic-gear',
      icon: <NavIcon src={UI_ICON_PATHS.gears} alt="" />,
      qty: '1',
      label: t('shop.epicGear'),
    });
  }
  ['gold', 'wood', 'stone', 'iron'].forEach((k) => {
    if (reward[k]) {
      items.push({ key: k, icon: <ResourceIcon type={k} size="sm" />, qty: fmt(reward[k]) });
    }
  });
  if (reward.heroDust) {
    items.push({ key: 'dust', icon: <ResourceIcon type="heroDust" size="sm" />, qty: fmt(reward.heroDust) });
  }
  if (reward.bloodRubies) {
    items.push({ key: 'rubies', icon: <ResourceIcon type="bloodRubies" size="sm" />, qty: fmt(reward.bloodRubies) });
  }
  if (reward.materials) {
    Object.entries(reward.materials).forEach(([id, n]) => {
      items.push({ key: id, icon: <img className="shop-row__mat-img" src={materialAsset(id)} alt="" />, qty: n });
    });
  }
  if (reward.chests) {
    Object.entries(reward.chests).forEach(([id, n]) => {
      items.push({ key: id, icon: <span className="shop-row__chest-emoji">🎁</span>, qty: n });
    });
  }
  if (reward.battlePassPremium) {
    items.push({ key: 'bp', icon: <span className="shop-row__chest-emoji">🎫</span>, qty: 1, label: 'Premium' });
  }
  if (reward.battlePassElite) {
    items.push({ key: 'bp-elite', icon: <span className="shop-row__chest-emoji">💎</span>, qty: 1, label: 'Elite' });
  }
  if (reward.vipCredit) {
    items.push({ key: 'vip', icon: <ResourceIcon type="vip" size="sm" />, qty: fmt(reward.vipCredit) });
  }

  return items;
}

function rowIcon(product) {
  const productImg = shopItemImage(product.productId) || cosmeticImage(product.reward?.cosmeticId);
  if (productImg) {
    return (
      <img
        className="shop-row__product-img"
        src={productImg}
        alt=""
        onError={(e) => { e.currentTarget.style.display = 'none'; }}
      />
    );
  }
  if (product.category === 'diamonds') {
    return <ResourceIcon type="crystals" size="lg" />;
  }
  if (product.category === 'starter') {
    return product.reward?.summonCards
      ? <ResourceIcon type="summonCards" size="lg" />
      : <NavIcon src={UI_ICON_PATHS.crown} alt="" />;
  }
  if (product.category === 'season_pass' || product.category === 'battle_pass') {
    return <span className="shop-row__chest-emoji" style={{ fontSize: '1.75rem' }}>🎫</span>;
  }
  if (product.category === 'chests') {
    return <NavIcon src={UI_ICON_PATHS.resourceBox} alt="" />;
  }
  return <NavIcon src={UI_ICON_PATHS.resourceBox} alt="" />;
}

function ribbonLabel(product) {
  if (product.discountPercent) return `${product.discountPercent}%`;
  if (product.valuePercent) return `${product.valuePercent}%`;
  return null;
}

function formatUsd(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  return Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}`;
}

/** Короткая подпись валюты на карточке: «SOL ≈0.5440» / «USDC 40». */
function currencyChipLabel(currency, finalPriceUsd, solUsdPrice) {
  if (currency === 'SOL') {
    return solUsdPrice > 0 && finalPriceUsd > 0
      ? `SOL ≈${(finalPriceUsd / solUsdPrice).toFixed(4)}`
      : 'SOL';
  }
  return `USDC ${finalPriceUsd}`;
}

export default function RealShopRow({
  product,
  paymentType,
  currency,
  currencies = [],
  onCurrencyChange,
  paymentOptions = null,
  finalPriceUsd,
  priceUsd,
  discountPercent,
  solUsdPrice,
  locked = false,
  lockedLabel,
  crystalPrice,
  originalCrystalPrice,
  userCrystals,
  disabled,
  busy,
  walletConnected,
  purchased,
  onBuy,
}) {
  const { t } = useI18n();
  const [rewardOpen, setRewardOpen] = useState(false);
  const items = buildContentItems(product.reward, t);
  const name = productName(t, product.productId, product.name);
  const lockLabel = lockedLabel || t('shop.lockedShort', { level: 3 });
  const ribbon = ribbonLabel(product);
  const bonusItems = items.filter((i) => i.key === 'vip');
  const isCrypto = paymentType === 'crypto';
  const crystalAffordable = !isCrypto ? (userCrystals || 0) >= (crystalPrice || 0) : true;

  const openRewards = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setRewardOpen(true);
  };

  return (
    <>
      {rewardOpen && (
        <RealShopRewardPopover product={product} onClose={() => setRewardOpen(false)} />
      )}

      <article className={`shop-row ${busy ? 'shop-row--busy' : ''} ${purchased ? 'shop-row--owned' : ''}`}>
        <div className="shop-row__icon-col">
          <button
            type="button"
            className="shop-row__icon-box"
            onClick={openRewards}
            aria-label={t('shop.rewardsOf', { name })}
            title={t('shop.showRewards')}
          >
            {ribbon && <span className="shop-row__ribbon">{ribbon}</span>}
            {rowIcon(product)}
          </button>
        </div>

        <div className="shop-row__center">
          <p className="shop-row__name">{name}</p>
          <div className="shop-row__items">
            {items.filter((i) => i.key !== 'vip').map((item) => (
              <button
                key={item.key}
                type="button"
                className="shop-row__item"
                title={item.label || t('shop.showRewards')}
                onClick={openRewards}
                aria-label={item.label || t('shop.showRewards')}
              >
                <span className="shop-row__item-icon">{item.icon}</span>
                <span className="shop-row__item-qty">{item.qty}</span>
              </button>
            ))}
          </div>
          {bonusItems.length > 0 && (
            <div className="shop-row__bonus">
              {bonusItems.map((item) => (
                <span key={item.key} className="shop-row__bonus-chip">
                  {item.icon} +{item.qty}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="shop-row__buy-col">
          {isCrypto ? (
            <>
              {discountPercent > 0 && priceUsd > finalPriceUsd && !locked && (
                <span className="shop-row__price-old">{formatUsd(priceUsd)}</span>
              )}
              <button
                type="button"
                className={`shop-row__buy ${locked ? 'shop-row__buy--locked' : ''}`}
                disabled={disabled || purchased || locked}
                onClick={onBuy}
                title={locked ? lockLabel : undefined}
              >
                {locked ? (
                  <span className="shop-row__buy-locked">🔒 {lockLabel}</span>
                ) : (
                  <>
                    <span className="shop-row__buy-icon">$</span>
                    <span className="shop-row__buy-val">{formatUsd(finalPriceUsd)}</span>
                  </>
                )}
              </button>
              {/* Выбор валюты стоит здесь, у цены, а не в плашке сверху: там */}
              {/* переключатель был незаметен, USDC оставался по умолчанию, и */}
              {/* игрок с одним SOL в кошельке уходил ни с чем. */}
              {!locked && currencies.length > 1 && typeof onCurrencyChange === 'function' ? (
                <div className="shop-row__pay">
                  <span className="shop-row__pay-label">{t('shop.pay.label')}</span>
                  <span className="shop-row__pay-opts">
                    {currencies.map((c) => {
                      const opt = c === 'SOL' ? paymentOptions?.sol : paymentOptions?.usdc;
                      const known = !!paymentOptions?.known && opt && opt.reason !== 'unknown';
                      const short = known && !opt.available;
                      const title = !known
                        ? undefined
                        : (opt.reason === 'ok'
                          ? t('shop.pay.tipOk')
                          : (opt.reason === 'no_ata' ? t('shop.pay.tipNoAta') : t('shop.pay.tipLow')));
                      return (
                        <button
                          key={c}
                          type="button"
                          className={`shop-row__pay-btn${currency === c ? ' shop-row__pay-btn--active' : ''}${short ? ' shop-row__pay-btn--short' : ''}`}
                          onClick={() => onCurrencyChange(c)}
                          title={title}
                          aria-pressed={currency === c}
                        >
                          {currencyChipLabel(c, finalPriceUsd, solUsdPrice)}
                        </button>
                      );
                    })}
                  </span>
                </div>
              ) : (
                <>
                  {!locked && currency === 'SOL' && solUsdPrice > 0 && finalPriceUsd > 0 && (
                    <span className="shop-row__price-alt">
                      ≈ {(finalPriceUsd / solUsdPrice).toFixed(4)} SOL
                    </span>
                  )}
                  {!locked && currency === 'USDC' && (
                    <span className="shop-row__price-alt">{finalPriceUsd} USDC</span>
                  )}
                </>
              )}
              {!locked && product.isUpgrade && (
                <span className="shop-row__price-alt shop-row__price-alt--upgrade">
                  {t('shop.upgrade')}
                </span>
              )}
            </>
          ) : (
            <>
              {originalCrystalPrice != null && originalCrystalPrice > crystalPrice && (
                <span className="shop-row__price-old">{fmt(originalCrystalPrice)} 💎</span>
              )}
              <button
                type="button"
                className={`shop-row__buy shop-row__buy--crystals ${crystalAffordable ? 'shop-row__buy--affordable' : ''}`}
                disabled={disabled || purchased || !crystalAffordable}
                onClick={onBuy}
                title={!crystalAffordable ? t('shop.notEnoughCrystals') : undefined}
              >
                <ResourceIcon type="crystals" size="sm" />
                <span className="shop-row__buy-val">{fmt(crystalPrice)}</span>
              </button>
            </>
          )}
          <p className="shop-row__limit">
            {product.oneTime
              ? (purchased ? t('shop.limitPurchased') : t('shop.limitOnce'))
              : t('shop.limitNone')}
          </p>
        </div>
      </article>
    </>
  );
}

// Переиспользуется во вкладке «Мои заказы» (MyOrdersPanel.jsx).
export { buildContentItems, rowIcon };
