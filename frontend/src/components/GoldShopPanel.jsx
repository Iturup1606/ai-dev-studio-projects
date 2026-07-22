import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../utils/api';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import { RES_META } from '../app/gameUiShared';
import { useI18n } from '../i18n';
import ResourceIcon from './ResourceIcon';

const PACK_ICONS = {
  wood_pack: '🪵',
  stone_pack: '🪨',
  iron_pack: '⛏️',
  resource_box: '📦',
  material_starter: '🧪',
  hero_shards: '🃏',
  xp_boost: '✨',
};

function packName(t, packId) {
  const key = `shop.packs.${packId}.name`;
  const s = t(key);
  return s === key ? packId : s;
}

/** Чипы награды пакета: ресурсы иконками, материалы/XP текстом. */
function GiveChips({ give, t }) {
  const chips = [];
  for (const [type, amount] of Object.entries(give || {})) {
    if (type === 'materials') {
      const text = Object.entries(amount)
        .map(([mid, qty]) => `${qty}× ${t(`material.name.${mid}`)}`)
        .join(' · ');
      chips.push(<span key="materials" className="shop-give-chip shop-give-chip--text">{text}</span>);
    } else if (type === 'lordXp') {
      chips.push(
        <span key="lordXp" className="shop-give-chip shop-give-chip--text">
          {t('shop.gold.lordXp', { n: fmt(amount) })}
        </span>,
      );
    } else if (RES_META[type]) {
      chips.push(
        <span key={type} className="shop-give-chip">
          <ResourceIcon type={type} size="sm" />
          <b>{fmt(amount)}</b>
        </span>,
      );
    }
  }
  return <div className="shop-give-chips">{chips}</div>;
}

function PriceChips({ price, crossed = false }) {
  return (
    <span className={`shop-price-chips ${crossed ? 'shop-price-chips--old' : ''}`.trim()}>
      {Object.entries(price || {}).map(([type, amount]) => (
        <span key={type} className="shop-give-chip">
          <ResourceIcon type={type} size="sm" />
          <b>{fmt(amount)}</b>
        </span>
      ))}
    </span>
  );
}

function cooldownLabel(t, until, now) {
  const ms = until - now;
  if (ms <= 0) return null;
  const days = ms / 86400000;
  if (days >= 1) return t('shop.gold.cooldownInDays', { n: Math.ceil(days) });
  const hours = ms / 3600000;
  if (hours >= 1) return t('shop.gold.cooldownInHours', { n: Math.ceil(hours) });
  return t('shop.gold.cooldownInMins', { n: Math.max(1, Math.ceil(ms / 60000)) });
}

/**
 * Внутриигровой «золотой магазин»: пакеты из SHOP_CATALOG (backend) +
 * «Сделки дня» со скидкой. Покупка идёт через onBuy → /api/shop/buy-pack.
 */
export default function GoldShopPanel({ userId, resources, onBuy }) {
  const { t } = useI18n();
  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [buyingId, setBuyingId] = useState(null);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    try {
      const data = await api(`/api/shop/status/${encodeURIComponent(userId)}`);
      setStatus(data);
      setLoadError('');
    } catch (e) {
      setLoadError(normalizeAppError(e));
    }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  // Перерендер для отсчёта кулдаунов: cooldownUntil приходит с backend
  // для любого пакета с cooldownDays (hero_shards, material_starter, xp_boost, ...).
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const canAfford = useCallback((price) => Object.entries(price || {})
    .every(([type, amount]) => (resources?.[type] || 0) >= amount), [resources]);

  const priceText = useCallback((price) => Object.entries(price || {})
    .map(([type, amount]) => `${fmt(amount)} ${String(t(`resources.${type}`)).toLowerCase()}`)
    .join(' + '), [t]);

  async function buy(packId, price, dealId = null) {
    if (buyingId) return;
    const ok = window.confirm(t('shop.gold.confirm', {
      name: packName(t, packId),
      price: priceText(price),
    }));
    if (!ok) return;
    setBuyingId(packId);
    try {
      await onBuy({ id: packId }, dealId);
      // Обновить кулдауны после покупки (профиль уже обновил onBuy).
      await load();
    } finally {
      setBuyingId(null);
    }
  }

  const deals = status?.deals || [];
  const packs = status?.packs || [];
  const cooldownByPack = {};
  packs.forEach((p) => { if (p.cooldownUntil) cooldownByPack[p.id] = p.cooldownUntil; });

  function renderCard({ packId, give, price, originalPrice = null, discount = 0, dealId = null }) {
    const cooldownUntil = cooldownByPack[packId];
    const cooldown = cooldownUntil ? cooldownLabel(t, cooldownUntil, now) : null;
    const affordable = canAfford(price);
    const disabled = buyingId != null || !!cooldown || !affordable;
    return (
      <div key={dealId || packId} className={`shop-card ${dealId ? 'shop-card--deal' : ''}`.trim()}>
        {dealId && discount > 0 && (
          <span className="shop-deal-badge">−{Math.round(discount * 100)}%</span>
        )}
        <span className="shop-card-icon" aria-hidden="true">{PACK_ICONS[packId] || '🛒'}</span>
        <h4 className="shop-card-name">{packName(t, packId)}</h4>
        <GiveChips give={give} t={t} />
        {originalPrice && (
          <PriceChips price={originalPrice} crossed />
        )}
        <button
          type="button"
          className={`shop-buy-btn ${affordable && !cooldown ? 'shop-buy-active' : ''}`.trim()}
          disabled={disabled}
          onClick={() => buy(packId, price, dealId)}
        >
          {cooldown
            ? <span>{cooldown}</span>
            : <span className="shop-buy-btn__price"><PriceChips price={price} /></span>}
        </button>
      </div>
    );
  }

  return (
    <section className="gold-shop" aria-labelledby="gold-shop-title">
      <h3 id="gold-shop-title" className="shop-section__title">{t('shop.gold.title')}</h3>

      {loadError && <p className="shop-tab__msg">{t('shop.gold.loadError', { error: loadError })}</p>}
      {!status && !loadError && <p className="shop-tab__msg">{t('shop.loading')}</p>}

      {deals.length > 0 && (
        <div className="shop-section">
          <h4 className="shop-section__title shop-section__title--sub">{t('shop.gold.dealsTitle')}</h4>
          <div className="shop-grid">
            {deals.map((d) => renderCard({
              packId: d.packId,
              give: d.give,
              price: d.price,
              originalPrice: d.originalPrice,
              discount: d.discount,
              dealId: d.id,
            }))}
          </div>
        </div>
      )}

      {packs.length > 0 && (
        <div className="shop-section">
          <div className="shop-grid">
            {packs.map((p) => renderCard({
              packId: p.id,
              give: p.give,
              price: p.price,
            }))}
          </div>
        </div>
      )}
    </section>
  );
}
