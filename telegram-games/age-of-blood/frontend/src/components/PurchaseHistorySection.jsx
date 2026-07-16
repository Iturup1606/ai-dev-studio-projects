import React, { useEffect, useState } from 'react';
import { api } from '../utils/api';
import { shopItemImage } from '../utils/imageAssets';
import { cosmeticDisplay } from '../utils/cosmeticStatus';
import { useI18n } from '../i18n';
import './PurchaseHistorySection.css';

const STATUS_LABEL = {
  pending: 'Ожидает оплаты',
  verifying: 'Проверяется',
  confirmed: 'Оплачено',
  granting: 'Начисляется',
  fulfilled: 'Получено',
  reconcile_pending: 'Требуется восстановление',
  failed: 'Ошибка',
};

function fmtDate(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch { return ''; }
}

function fmtAmount(amount, currency) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '—';
  if (currency === 'USDC') return `$${n % 1 === 0 ? n : n.toFixed(2)} USDC`;
  if (currency === 'SOL') return `${n.toFixed(4)} SOL`;
  return `${amount} ${currency || ''}`.trim();
}

export default function PurchaseHistorySection({ userId, onNavigate }) {
  const { locale } = useI18n();
  const [history, setHistory] = useState(null);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    (async () => {
      try {
        const data = await api(`/api/real-shop/purchases/${encodeURIComponent(userId)}`);
        if (alive) setHistory(Array.isArray(data?.history) ? data.history : []);
      } catch {
        if (alive) setHistory([]);
      }
    })();
    return () => { alive = false; };
  }, [userId]);

  if (!history || history.length === 0) return null;

  return (
    <section className="purchase-history">
      <h3 className="purchase-history__title">История покупок</h3>
      <ul className="purchase-history__list">
        {history.map((p) => {
          // cosmeticDisplay returns no image while a cosmetic's art is pending,
          // so we fall back to the generic icon instead of a broken <img>.
          const cosmetic = p.grantedItems?.cosmeticId
            ? cosmeticDisplay(p.grantedItems.cosmeticId, locale)
            : null;
          const img = shopItemImage(p.productId) || cosmetic?.image || null;
          const dest = p.destination;
          const canGo = dest?.area && dest.area !== 'balance' && onNavigate;
          return (
            <li key={p.orderId} className="purchase-history__row">
              <div className="purchase-history__icon">
                {img
                  ? <img src={img} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                  : <span className="purchase-history__emoji">🎁</span>}
              </div>
              <div className="purchase-history__info">
                <p className="purchase-history__name">{p.productName}</p>
                {p.grantedText && <p className="purchase-history__granted">{p.grantedText}</p>}
                {cosmetic?.pending && (
                  <p className="purchase-history__where">{cosmetic.status}</p>
                )}
                <p className="purchase-history__meta">
                  <span>{fmtDate(p.at)}</span>
                  <span>·</span>
                  <span>{fmtAmount(p.paidAmount, p.currency)}</span>
                  <span>·</span>
                  <span className={`purchase-history__status purchase-history__status--${p.status}`}>
                    {STATUS_LABEL[p.status] || p.status}
                  </span>
                </p>
                {dest?.location && <p className="purchase-history__where">{dest.location}</p>}
              </div>
              {canGo && (
                <button
                  type="button"
                  className="purchase-history__go"
                  onClick={() => onNavigate(dest.area)}
                >
                  {dest.buttonLabel || 'Перейти'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
