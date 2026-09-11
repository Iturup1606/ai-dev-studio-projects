import React from 'react';
import GameButton, { useBodyScrollLock } from './GameButton';
import ResourceIcon from './ResourceIcon';
import ResourceRewardLine from './ResourceRewardLine';
import { fmt } from '../utils/gameFormat';
import { formatShopPrice, explorerMainnetTxUrl } from '../utils/solanaPay';
import { cosmeticDisplay } from '../utils/cosmeticStatus';
import { useI18n } from '../i18n';
import { productName, chestName, destinationText } from '../utils/shopText';
import { heroDisplayName } from '../utils/heroName';
import './RealShopPurchaseSuccess.css';

function buildGrantedLines(granted, product, locale, t) {
  const lines = [];
  const reward = product?.reward || {};

  if (granted?.crystals || reward.crystals) {
    lines.push({
      key: 'crystals',
      label: t('shop.success.diamonds'),
      node: (
        <span className="purchase-success__line-val">
          <ResourceIcon type="crystals" size="sm" />
          +{fmt(granted?.crystals ?? reward.crystals)}
        </span>
      ),
    });
  }

  const resources = {};
  ['gold', 'wood', 'stone', 'iron', 'summonCards'].forEach((k) => {
    const v = granted?.[k] ?? reward[k];
    if (v) resources[k] = v;
  });
  if (Object.keys(resources).length) {
    lines.push({
      key: 'resources',
      label: t('shop.success.resources'),
      node: <ResourceRewardLine reward={resources} fmt={fmt} iconSize="sm" />,
    });
  }

  const chests = granted?.chests || reward.chests;
  if (chests) {
    Object.entries(chests).forEach(([id, n]) => {
      lines.push({
        key: `chest-${id}`,
        label: chestName(t, id, id.replace(/_/g, ' ')),
        node: <span className="purchase-success__line-val">×{n}</span>,
      });
    });
  }

  if (granted?.vipCredit || reward.vipCredit) {
    lines.push({
      key: 'vip',
      label: t('shop.success.vipProgress'),
      node: <span className="purchase-success__line-val">+{fmt(granted?.vipCredit ?? reward.vipCredit)}</span>,
    });
  }

  if (granted?.battlePassPremium || reward.battlePassPremium) {
    lines.push({
      key: 'bp',
      label: t('shop.success.battlePass'),
      node: <span className="purchase-success__line-val">{t('shop.success.battlePassOn')}</span>,
    });
  }

  if (granted?.battlePassElite || reward.battlePassElite) {
    lines.push({
      key: 'bp-elite',
      label: t('shop.success.elitePass'),
      node: <span className="purchase-success__line-val">{t('shop.success.elitePassOn')}</span>,
    });
  }

  const cosmeticId = granted?.cosmeticId || reward.cosmeticId;
  if (cosmeticId) {
    // Never print the raw id; if the art isn't drawn yet say so instead of
    // showing a broken image or borrowing another cosmetic's art.
    const c = cosmeticDisplay(cosmeticId, locale);
    lines.push({
      key: 'cosmetic',
      label: t('shop.success.cosmetic'),
      node: (
        <span className="purchase-success__line-val">
          {c.name}
          {c.pending && <em className="purchase-success__soon"> — {c.status}</em>}
        </span>
      ),
    });
  }

  if (granted?.founderBadge || reward.founderBadge) {
    lines.push({
      key: 'founder',
      label: 'Founder Badge',
      node: <span className="purchase-success__line-val">{t('shop.success.received')}</span>,
    });
  }

  if (granted?.epicHero) {
    lines.push({
      key: 'epic-hero',
      label: t('shop.success.epicHero'),
      node: <span className="purchase-success__line-val">{heroDisplayName(t, granted.epicHero)}</span>,
    });
  }

  if (granted?.epicEquipment) {
    lines.push({
      key: 'epic-gear',
      label: t('shop.success.epicItem'),
      node: <span className="purchase-success__line-val">{granted.epicEquipment.name}</span>,
    });
  }

  return lines;
}

export default function RealShopPurchaseSuccess({
  product,
  granted,
  currency,
  paidAmount,
  signature,
  notice,
  onNavigate,
  onClose,
}) {
  useBodyScrollLock(true);
  const { locale, t } = useI18n();
  const lines = buildGrantedLines(granted, product, locale, t);
  const destination = notice?.destination || null;
  const destText = destinationText(t, destination);
  const grantedText = notice?.grantedText || '';

  const handleDestination = () => {
    if (destination?.area && onNavigate) onNavigate(destination.area);
    onClose();
  };

  return (
    <div className="purchase-success-overlay" onClick={onClose} role="presentation">
      <div
        className="purchase-success"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-labelledby="purchase-success-title"
      >
        <div className="purchase-success__glow" aria-hidden />
        <div className="purchase-success__icon-wrap" aria-hidden>
          <ResourceIcon type="crystals" size="lg" />
        </div>
        <h2 id="purchase-success-title" className="purchase-success__title">{t('shop.success.title')}</h2>
        <p className="purchase-success__product">{productName(t, product?.productId, product?.name)}</p>

        <p className="purchase-success__granted-badge">{t('shop.success.granted')}</p>

        <div className="purchase-success__rewards">
          <p className="purchase-success__rewards-label">{t('shop.success.youGot')}</p>
          {grantedText && <p className="purchase-success__granted-text">{grantedText}</p>}
          <ul className="purchase-success__list">
            {lines.map((line) => (
              <li key={line.key} className="purchase-success__item">
                <span className="purchase-success__item-label">{line.label}</span>
                {line.node}
              </li>
            ))}
          </ul>
        </div>

        {destination?.location && (
          <p className="purchase-success__location">{destText?.location}</p>
        )}

        {paidAmount != null && currency && (
          <p className="purchase-success__paid">
            {t('shop.success.paid')}{' '}
            <b>
              {currency === 'CRYSTALS'
                ? t('shop.success.paidCrystals', { n: fmt(paidAmount) })
                : formatShopPrice(paidAmount, currency)}
            </b>
          </p>
        )}

        {signature && (
          <a
            href={explorerMainnetTxUrl(signature)}
            target="_blank"
            rel="noopener noreferrer"
            className="purchase-success__tx"
          >
            {t('shop.success.viewTx')}
          </a>
        )}

        {destination?.area && destination.area !== 'balance' && onNavigate ? (
          <div className="purchase-success__actions">
            <GameButton type="button" className="btn btn-gold purchase-success__btn" onClick={handleDestination}>
              {destText?.button || t('shop.success.go')}
            </GameButton>
            <button type="button" className="purchase-success__later" onClick={onClose}>
              {t('shop.success.later')}
            </button>
          </div>
        ) : (
          <GameButton type="button" className="btn btn-gold purchase-success__btn" onClick={onClose}>
            {destText?.button || t('shop.success.done')}
          </GameButton>
        )}
      </div>
    </div>
  );
}
