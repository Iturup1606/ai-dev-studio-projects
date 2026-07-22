import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../utils/api';
import { normalizeAppError } from '../utils/gameFormat';
import { useI18n } from '../i18n';
import { useBodyScrollLock } from './GameButton';
import { rowIcon, buildContentItems } from './RealShopRow';
import { productName } from '../utils/shopText';
import './MyOrdersPanel.css';

const RECHECK_SECONDS = 60;

// «17 июля, 14:32» — в локали игрока, не сервера.
function formatOrderDate(locale, ts) {
  if (!ts) return '—';
  try {
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

function OrderBadge({ status }) {
  const { t } = useI18n();
  return <span className={`order-badge order-badge--${status}`}>{t(`shop.orders.status.${status}`)}</span>;
}

function OrderDetail({ order, onClose, onRecheck, recheckBusy, cooldownLeft, recheckError }) {
  const { t, locale } = useI18n();
  useBodyScrollLock(true);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const canRecheck = order.status === 'verifying' || order.status === 'under_review';
  const rewardItems = order.status === 'delivered' ? buildContentItems(order.rewardSnapshot, t) : [];

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="order-detail" onClick={onClose} role="presentation">
      <div
        className="order-detail__card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={t('shop.orders.detail.title')}
      >
        <h4 className="order-detail__title">{productName(t, order.productId, order.productName)}</h4>
        <OrderBadge status={order.status} />

        <dl className="order-detail__rows">
          <div className="order-detail__row">
            <dt>{t('shop.orders.detail.created')}</dt>
            <dd>{formatOrderDate(locale, order.createdAt)}</dd>
          </div>
          <div className="order-detail__row">
            <dt>{t('shop.orders.detail.amount')}</dt>
            <dd>{order.amount} {order.currency}</dd>
          </div>
          <div className="order-detail__row">
            <dt>{t('shop.orders.detail.tx')}</dt>
            <dd className="order-detail__mono">{order.transactionSignature || '—'}</dd>
          </div>
          <div className="order-detail__row">
            <dt>{t('shop.orders.detail.order')}</dt>
            <dd className="order-detail__mono">{order.orderId}</dd>
          </div>
        </dl>

        {order.status === 'under_review' && (
          <p className="order-detail__hint">{t('shop.orders.detail.underReviewHint')}</p>
        )}

        {rewardItems.length > 0 && (
          <div className="order-detail__reward">
            <p className="order-detail__reward-title">{t('shop.orders.detail.deliveredTitle')}</p>
            <div className="order-detail__reward-items">
              {rewardItems.map((item) => (
                <span key={item.key} className="order-detail__reward-item">
                  <span className="order-detail__reward-icon">{item.icon}</span>
                  <span className="order-detail__reward-qty">{item.qty}</span>
                  {item.label && <span className="order-detail__reward-label">{item.label}</span>}
                </span>
              ))}
            </div>
          </div>
        )}

        {canRecheck && (
          <button
            type="button"
            className="order-detail__recheck"
            disabled={recheckBusy || cooldownLeft > 0}
            onClick={() => onRecheck(order.orderId)}
          >
            {cooldownLeft > 0
              ? t('shop.orders.detail.recheckIn', { n: cooldownLeft })
              : t('shop.orders.detail.recheck')}
          </button>
        )}
        {recheckError && <p className="order-detail__error">{recheckError}</p>}

        <button type="button" className="order-detail__close" onClick={onClose}>
          {t('shop.orders.detail.close')}
        </button>
      </div>
    </div>,
    document.body,
  );
}

export default function MyOrdersPanel({ userId }) {
  const { t, locale } = useI18n();
  const [orders, setOrders] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selected, setSelected] = useState(null);
  const [recheckBusy, setRecheckBusy] = useState(false);
  const [recheckError, setRecheckError] = useState('');
  const [cooldownLeft, setCooldownLeft] = useState(0);

  const load = useCallback(async () => {
    try {
      const data = await api('/api/real-shop/my-orders');
      setOrders(Array.isArray(data?.orders) ? data.orders : []);
      setLoadFailed(false);
    } catch {
      setOrders([]);
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => { if (userId) load(); }, [userId, load]);

  // Обратный отсчёт кнопки «Проверить ещё раз» (60 сек — как cooldown на backend).
  useEffect(() => {
    if (cooldownLeft <= 0) return undefined;
    const id = setInterval(() => setCooldownLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [cooldownLeft > 0]);

  const openDetail = (order) => { setSelected(order); setRecheckError(''); };

  const recheck = useCallback(async (orderId) => {
    setRecheckBusy(true);
    setRecheckError('');
    try {
      const r = await api(`/api/real-shop/my-orders/${encodeURIComponent(orderId)}/recheck`, {});
      const updated = r?.order;
      if (updated) {
        setOrders((cur) => (cur || []).map((o) => (o.orderId === updated.orderId ? updated : o)));
        setSelected(updated);
      }
      setCooldownLeft(RECHECK_SECONDS);
    } catch (e) {
      // 429 — берём окно ожидания, которое прислал сервер.
      const wait = Number(e?.meta?.retryAfter) || RECHECK_SECONDS;
      setCooldownLeft(wait);
      if (e?.status !== 429) setRecheckError(normalizeAppError(e));
    } finally {
      setRecheckBusy(false);
    }
  }, []);

  const scrollToCatalog = () => {
    document.querySelector('.real-shop__top')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (orders === null) {
    return <p className="my-orders__hint">{t('shop.orders.loading')}</p>;
  }
  if (loadFailed) {
    return <p className="my-orders__hint my-orders__hint--err">{t('shop.orders.loadError')}</p>;
  }
  if (!orders.length) {
    return (
      <div className="my-orders__empty">
        <p className="my-orders__hint">{t('shop.orders.empty')}</p>
        <button type="button" className="my-orders__empty-cta" onClick={scrollToCatalog}>
          {t('shop.orders.emptyCta')}
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="my-orders__list">
        {orders.map((order) => (
          <button
            key={order.orderId}
            type="button"
            className="shop-row order-card"
            onClick={() => openDetail(order)}
          >
            <span className="order-card__icon shop-row__icon-box">
              {rowIcon({ productId: order.productId, category: order.category, reward: order.rewardSnapshot })}
            </span>
            <span className="order-card__center">
              <span className="shop-row__name">{productName(t, order.productId, order.productName)}</span>
              <span className="order-card__meta">
                {formatOrderDate(locale, order.createdAt)} · {order.amount} {order.currency}
              </span>
            </span>
            <OrderBadge status={order.status} />
          </button>
        ))}
      </div>
      {selected && (
        <OrderDetail
          order={selected}
          onClose={() => setSelected(null)}
          onRecheck={recheck}
          recheckBusy={recheckBusy}
          cooldownLeft={cooldownLeft}
          recheckError={recheckError}
        />
      )}
    </>
  );
}
