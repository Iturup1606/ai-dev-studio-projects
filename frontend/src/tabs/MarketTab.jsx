import React, { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { TAB_ICONS } from '../constants/tabIcons';
import TabTitleRow from '../components/TabTitleRow';
import { api } from '../utils/api';
import { fmt } from '../utils/gameFormat';
import './MarketTab.css';

/**
 * Рынок игроков (макет market-v1).
 *
 * Правила — доступ, что продаётся, комиссия, торговые места — приходят с
 * сервера (`/api/market/config`). Своей копии у экрана нет: пороги и проценты
 * уже дважды расходились в этом проекте, когда интерфейс считал их сам.
 *
 * Сами лоты сюда ещё не приходят: расчёты в долларах и Solana ведёт линия
 * shop-* (напарник). Поэтому витрина показывает пустое состояние, а не
 * выдуманные карточки — обещать товар, которого нет, хуже честной пустоты.
 */
const TABS = ['heroes', 'equipment', 'materials'];

export default function MarketTab({ userId, user, onUserUpdate, onError }) {
  const { t } = useI18n();
  const [tab, setTab] = useState('heroes');
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!userId) return undefined;
    let alive = true;
    api(`/api/market/config/${encodeURIComponent(userId)}`)
      .then((d) => { if (alive && d?.slot) setCfg(d); })
      .catch(() => {});
    return () => { alive = false; };
  }, [userId]);

  async function buySlot() {
    if (busy || !cfg?.access?.allowed) return;
    setBusy(true);
    try {
      const d = await api('/api/market/slot/buy', { userId });
      if (d?.market) setCfg(d.market);
      if (d?.user) onUserUpdate?.(d.user);
    } catch (e) { onError?.(e); } finally { setBusy(false); }
  }

  const gold = user?.resources?.gold || 0;
  const locked = cfg && !cfg.access.allowed;
  const slotPrice = cfg?.slot?.priceGold || 0;

  return (
    <div className="tab-content market-tab">
      <TabTitleRow titleImg={TAB_ICONS.shop} title={t('market.title')} helpId="tabs.market" />

      {/* Порог доступа. Показываем ТЕКУЩИЙ уровень замка — иначе «откроется на
          10-м» не говорит игроку, сколько ему осталось. */}
      {locked && (
        <div className="market-gate">
          <span className="market-gate__lock" aria-hidden>🔒</span>
          <div className="market-gate__body">
            <p className="market-gate__title">
              {t('market.gateTitle', { n: cfg.minCastleLevel })}
            </p>
            <p className="market-gate__hint">
              {t('market.gateHint', { cur: cfg.castleLevel, need: cfg.minCastleLevel })}
            </p>
          </div>
        </div>
      )}

      <div className="market-tabs" role="tablist" aria-label={t('market.tabsAria')}>
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`market-tab-btn ${tab === id ? 'market-tab-btn--active' : ''}`}
            onClick={() => setTab(id)}
          >
            {t(`market.tab.${id}`)}
          </button>
        ))}
      </div>

      {/* Что продаётся в этой вкладке — правило с сервера, не подпись из головы. */}
      {cfg && (
        <p className="market-rule">
          {tab === 'heroes' && t('market.ruleHeroes', {
            rarities: cfg.heroRarities.map((r) => t(`market.rarity.${r}`)).join(', ').toLowerCase(),
            stars: cfg.heroMinStars,
          })}
          {tab === 'equipment' && t('market.ruleEquipment', {
            rarities: cfg.equipmentRarities.map((r) => t(`market.rarity.${r}`)).join(', ').toLowerCase(),
          })}
          {tab === 'materials' && t('market.ruleMaterials')}
        </p>
      )}

      <div className="market-board">
        <div className="market-board__empty">
          <span className="market-board__icon" aria-hidden>{tab === 'materials' ? '🧪' : '📜'}</span>
          <p className="market-board__title">
            {tab === 'materials' && cfg && !cfg.materialsEnabled
              ? t('market.materialsOff')
              : t('market.emptyTitle')}
          </p>
          <p className="market-board__hint">
            {tab === 'materials' && cfg && !cfg.materialsEnabled
              ? t('market.materialsOffHint')
              : t('market.emptyHint')}
          </p>
        </div>
      </div>

      {cfg && (
        <>
          <h3 className="market-section">{t('market.feesTitle')}</h3>
          <div className="market-fees">
            <div className="market-fee">
              <span className="market-fee__label">{t('market.feeListing')}</span>
              <b className="market-fee__value">🪙 {fmt(cfg.listingFeeGold)}</b>
              <small className="market-fee__note">{t('market.feeListingNote')}</small>
            </div>
            <div className="market-fee">
              <span className="market-fee__label">{t('market.feeSale')}</span>
              <b className="market-fee__value">{Math.round(cfg.saleCommissionPct * 100)}%</b>
              <small className="market-fee__note">{t('market.feeSaleNote')}</small>
            </div>
          </div>

          <h3 className="market-section">{t('market.slotsTitle')}</h3>
          <div className="market-slots">
            <div className="market-slots__count">
              <span>{t('market.slotsHave')}</span>
              <b>{cfg.slots.total} / {cfg.slot.max}</b>
              {cfg.slots.purchased > 0 && (
                <small>{t('market.slotsPurchased', { n: cfg.slots.purchased })}</small>
              )}
            </div>
            <button
              type="button"
              className="market-slots__buy"
              disabled={busy || !cfg.access.allowed || gold < slotPrice || cfg.slots.total >= cfg.slot.max}
              onClick={buySlot}
            >
              {t('market.slotBuy', { n: fmt(slotPrice), days: cfg.slot.days })}
            </button>
          </div>
          {gold < slotPrice && cfg.access.allowed && (
            <p className="market-slots__warn">{t('market.slotNoGold', { n: fmt(slotPrice - gold) })}</p>
          )}
        </>
      )}

      <p className="market-footer">{t('market.footer')}</p>
    </div>
  );
}
