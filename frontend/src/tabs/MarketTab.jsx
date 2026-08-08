import React, { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { TAB_ICONS } from '../constants/tabIcons';
import TabTitleRow from '../components/TabTitleRow';
import { api } from '../utils/api';
import { fmt } from '../utils/gameFormat';
// Суммы, которые игрок ПЛАТИТ, пишем полностью: fmt() сократил бы 500 000 до
// «500.0К», а точная цифра тут важнее компактности (та же причина, что у
// призов рейтинга).
const money = (n) => Math.round(Number(n) || 0).toLocaleString('ru-RU');
import { heroCardInsertSrc } from '../data/heroesCatalog';
import { equipAsset, materialAsset } from '../utils/imageAssets';
import './MarketTab.css';

/**
 * Рынок игроков (макет market-v1).
 *
 * Правила — доступ, что продаётся, комиссия, торговые места — приходят с
 * сервера (`/api/market/config`). Своей копии у экрана нет: пороги и проценты
 * уже дважды расходились в этом проекте, когда интерфейс считал их сам.
 *
 * Лоты приходят из `/api/market/listings` — витрина, выставление и отмена
 * работают на золоте. Перевод денег покупателя продавцу ведёт линия shop-*
 * (напарник): модуль лотов закрывает сделку по факту оплаты (settleSale).
 */
const TABS = ['heroes', 'equipment', 'materials'];

/** Валюты и редкости рисуем НАСТОЯЩИМ артом игры, а не эмодзи. */
const GOLD_ICON = '/images/ui/res/res-gold.webp';
const RARITY_COLOR = { mythic: '#e0504f', legendary: '#f0a32b', epic: '#a45cd9', rare: '#4d8fd9', common: '#8c8c8c' };

/** Иконка лота: у героя — арт карточки, у вещи — её спрайт, у материала — его иконка. */
function lotIcon(lot) {
  const s = lot?.snapshot || {};
  if (lot?.category === 'heroes') return heroCardInsertSrc(s.templateId);
  if (lot?.category === 'equipment') return equipAsset(s.recipeId);
  return materialAsset(s.materialId || s.recipeId);
}

/** Строка витрины. Анатомия разная по категориям — см. макет market-v1. */
function LotRow({ t, lot }) {
  const s = lot.snapshot || {};
  const color = RARITY_COLOR[s.rarity] || RARITY_COLOR.common;
  const stats = s.bonus
    ? Object.entries(s.bonus).filter(([, v]) => Number(v) > 0).map(([k, v]) => `+${v} ${k.toUpperCase()}`).join(' · ')
    : null;
  return (
    <div className="market-lot" style={{ '--lot-rarity': color }}>
      <span className="market-lot__art">
        <img src={lotIcon(lot)} alt="" loading="lazy" decoding="async" />
      </span>
      <span className="market-lot__body">
        <b className="market-lot__name">{s.name || lot.itemId}</b>
        {lot.category === 'heroes' && (
          <span className="market-lot__sub">
            {'★'.repeat(Math.max(0, s.stars || 0))}{'☆'.repeat(Math.max(0, 5 - (s.stars || 0)))}
            {s.level ? ` · ${t('market.lotLevel', { n: s.level })}` : ''}
          </span>
        )}
        {lot.category === 'equipment' && (
          <span className="market-lot__sub">
            {stats || '—'}{s.forgeLevel > 0 ? ` · +${s.forgeLevel}` : ''}
          </span>
        )}
        <span className="market-lot__seller">{t('market.lotSeller', { name: lot.sellerName || '—' })}</span>
      </span>
      <span className="market-lot__price">${lot.price}</span>
    </div>
  );
}

export default function MarketTab({ userId, user, onUserUpdate, onError }) {
  const { t } = useI18n();
  const [tab, setTab] = useState('heroes');
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [lots, setLots] = useState([]);

  useEffect(() => {
    if (!userId) return undefined;
    let alive = true;
    api(`/api/market/config/${encodeURIComponent(userId)}`)
      .then((d) => { if (alive && d?.slot) setCfg(d); })
      .catch(() => {});
    return () => { alive = false; };
  }, [userId]);

  // Витрина перезапрашивается при смене вкладки: фильтр по категории делает
  // сервер, чтобы экран не тянул все лоты и не резал их у себя.
  useEffect(() => {
    if (tab === 'materials') { setLots([]); return undefined; }
    let alive = true;
    api(`/api/market/listings?category=${tab}`)
      .then((d) => { if (alive && Array.isArray(d?.listings)) setLots(d.listings); })
      .catch(() => { if (alive) setLots([]); });
    return () => { alive = false; };
  }, [tab]);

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
        {lots.length > 0 ? (
          <div className="market-lots">
            {lots.map((lot) => <LotRow key={lot.id} t={t} lot={lot} />)}
          </div>
        ) : (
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
        )}
      </div>

      {cfg && (
        <>
          <h3 className="market-section">{t('market.feesTitle')}</h3>
          <div className="market-fees">
            <div className="market-fee">
              <span className="market-fee__label">{t('market.feeListing')}</span>
              <b className="market-fee__value">
                <img className="market-coin" src={GOLD_ICON} alt="" aria-hidden />
                {money(cfg.listingFeeGold)}
              </b>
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
              {t('market.slotBuy', { n: money(slotPrice), days: cfg.slot.days })}
            </button>
          </div>
          {gold < slotPrice && cfg.access.allowed && (
            <p className="market-slots__warn">{t('market.slotNoGold', { n: money(slotPrice - gold) })}</p>
          )}
        </>
      )}

      <p className="market-footer">{t('market.footer')}</p>
    </div>
  );
}
