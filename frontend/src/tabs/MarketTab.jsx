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
import { equipAsset, materialAsset, uiAsset } from '../utils/imageAssets';
import SkillIcon from '../components/SkillIcon';
import { COMBAT_STAT_META } from '../utils/heroDisplay';
import EquipSprite from '../components/EquipSprite';
// Подписи статов вещи — существующий словарь рюкзака, а не свой набор:
// иначе рынок назовёт «ATK» иначе, чем карточка предмета в рюкзаке.
import { EQUIP_STAT_LABELS } from '../utils/backpackItems';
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

// Подписи статов — из словарей игры (expertiseStat / statUpgrade), чтобы
// рынок и карточка героя называли одно и то же одинаково.
const statName = (t, dict, key) => {
  const full = `${dict}.${key}`;
  return t(full) === full ? key : t(full);
};
/** Слоты — те же, что в игре (hero-gear GEAR_SLOTS). Тира у нас нет: на рынок
 *  попадает только легендарка, поэтому вместо него фильтруем по ковке. */
const GEAR_SLOTS = ['weapon', 'armor', 'helm', 'boots', 'ring'];
/** Порядок боевых статов — как в карточке героя, чтобы взгляд не переучивался. */
const COMBAT_ORDER = ['atk', 'def', 'hp', 'spd', 'crit', 'int'];
const HERO_STARS = [1, 2, 3, 4, 5];
const SORTS = ['new', 'priceAsc', 'priceDesc'];

/** Применяет фильтры к списку лотов. Считается на клиенте: лотов десятки. */
function applyFilters(lots, f) {
  let out = lots;
  if (f.slots.length) out = out.filter((l) => f.slots.includes(l.snapshot?.slot));
  if (f.rarities.length) out = out.filter((l) => f.rarities.includes(l.snapshot?.rarity));
  if (f.stars.length) out = out.filter((l) => f.stars.includes(l.snapshot?.stars));
  if (f.forgeMin) out = out.filter((l) => (l.snapshot?.forgeLevel || 0) >= Number(f.forgeMin));
  if (f.priceMin) out = out.filter((l) => l.price >= Number(f.priceMin));
  if (f.priceMax) out = out.filter((l) => l.price <= Number(f.priceMax));
  if (f.sort === 'priceAsc') out = [...out].sort((a, b) => a.price - b.price);
  if (f.sort === 'priceDesc') out = [...out].sort((a, b) => b.price - a.price);
  return out;
}

const EMPTY_FILTERS = {
  slots: [], rarities: [], stars: [], forgeMin: '', priceMin: '', priceMax: '', sort: 'new',
};

/**
 * Раскрытая карточка лота: ПРОКАЧКА, за которую платят.
 *
 * Без неё покупатель видит «легендарка 45 уровня» и не понимает, чем этот лот
 * отличается от соседнего вдвое дешевле. Данные — из снимка лота, а не из
 * профиля продавца: профиль мог измениться после выставления.
 */
function LotDetails({ t, snapshot }) {
  // Все навыки, а не только прокачанные: герои на витрине без прокачки, и
  // набор умений — единственное, чем один мифик отличается от другого.
  const skills = (snapshot?.skills || []).filter(Boolean);
  const combat = COMBAT_ORDER
    .map((key) => [key, Number(snapshot?.combat?.[key])])
    .filter(([, v]) => Number.isFinite(v) && v > 0);
  const expertise = Object.entries(snapshot?.expertise || {}).filter(([, v]) => Number(v) > 0);
  const stats = Object.entries(snapshot?.statLevels || {}).filter(([, v]) => Number(v) > 1);
  if (!skills.length && !combat.length && !expertise.length && !stats.length) {
    return <p className="market-details__none">{t('market.noUpgrades')}</p>;
  }
  return (
    <div className="market-details">
      {combat.length > 0 && (
        <div className="market-details__block">
          <span className="market-details__label">{t('market.combat')}</span>
          {/* Иконки те же, что в карточке героя (COMBAT_STAT_META): покупатель
              читает цифры привычным взглядом, а не разгадывает подписи. */}
          <div className="market-details__stats">
            {combat.map(([key, value]) => {
              const meta = COMBAT_STAT_META[key];
              return (
                <span key={key} className="market-stat" title={meta?.label || key}>
                  <img src={uiAsset(meta?.icon)} alt="" aria-hidden className="market-stat__icon" />
                  <b>{key === 'crit' ? `${value}%` : fmt(value)}</b>
                  <small>{meta?.label || key.toUpperCase()}</small>
                </span>
              );
            })}
          </div>
        </div>
      )}
      {skills.length > 0 && (
        <div className="market-details__block">
          <span className="market-details__label">{t('market.skills')}</span>
          {/* Тот же компонент, что в карточке героя: картинка навыка с
              запасным эмодзи и бейдж уровня. Своей отрисовки быть не должно —
              иначе рынок и карточка разойдутся в виде одного и того же навыка. */}
          <div className="market-details__skills">
            {skills.map((sk) => (
              <SkillIcon key={sk.slot} skill={sk} size="sm" showLevel={sk.level || 0} />
            ))}
          </div>
        </div>
      )}
      {expertise.length > 0 && (
        <div className="market-details__block">
          <span className="market-details__label">{t('market.expertise')}</span>
          <div className="market-details__chips">
            {expertise.map(([k, v]) => (
              <span key={k} className="market-chip">{statName(t, 'expertiseStat', k)} <b>+{v}</b></span>
            ))}
          </div>
        </div>
      )}
      {stats.length > 0 && (
        <div className="market-details__block">
          <span className="market-details__label">{t('market.statLevels')}</span>
          <div className="market-details__chips">
            {stats.map(([k, v]) => (
              <span key={k} className="market-chip">{statName(t, 'statUpgrade', k)} <b>{v}</b></span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Строка витрины. Анатомия разная по категориям — см. макет market-v1. */
function LotRow({ t, lot, open, onToggle, canBuy, buyHint, onBuy, forgePct }) {
  const s = lot.snapshot || {};
  const color = RARITY_COLOR[s.rarity] || RARITY_COLOR.common;
  const stats = s.bonus
    ? Object.entries(s.bonus).filter(([, v]) => Number(v) > 0).map(([k, v]) => `+${v} ${k.toUpperCase()}`).join(' · ')
    : null;
  return (
    <div className={`market-lot ${open ? 'market-lot--open' : ''}`} style={{ '--lot-rarity': color }}>
      <button type="button" className="market-lot__head" onClick={onToggle} aria-expanded={open}>
      <span className="market-lot__art">
        {lot.category === 'equipment'
          ? <EquipSprite src={lotIcon(lot)} variant="cell" />
          : <img src={lotIcon(lot)} alt="" loading="lazy" decoding="async" />}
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
            {s.forgeLevel > 0 && <b className="market-forge">+{s.forgeLevel}</b>}
            {stats || '—'}
          </span>
        )}
        <span className="market-lot__seller">{t('market.lotSeller', { name: lot.sellerName || '—' })}</span>
      </span>
      <span className="market-lot__price">${lot.price}</span>
      </button>
      <div className="market-lot__actions">
        <button
          type="button"
          className="market-lot__buy"
          disabled={!canBuy}
          onClick={(e) => { e.stopPropagation(); onBuy?.(lot); }}
          title={canBuy ? undefined : buyHint}
        >
          {t('market.buy')}
        </button>
      </div>
      {open && lot.category === 'heroes' && <LotDetails t={t} snapshot={s} />}
      {open && lot.category === 'equipment' && (
        <div className="market-details">
          {/* Ковка отдельным блоком, как навыки у героя: за неё платят так же,
              и её вклад надо назвать числом, а не спрятать в подпись. */}
          {s.forgeLevel > 0 && (
            <div className="market-details__block">
              <span className="market-details__label">{t('market.forge')}</span>
              <div className="market-details__chips">
                <span className="market-chip market-chip--forge">
                  +{s.forgeLevel}
                  {forgePct != null && <b> +{Math.round(s.forgeLevel * forgePct * 100)}%</b>}
                </span>
              </div>
            </div>
          )}
          <div className="market-details__block">
            <span className="market-details__label">{t('market.itemStats')}</span>
            <div className="market-details__chips">
              {Object.entries(s.bonus || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => (
                <span key={k} className="market-chip">
                  {EQUIP_STAT_LABELS[k] || k.toUpperCase()} <b>+{v}</b>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function MarketTab({ userId, user, onUserUpdate, onError }) {
  const { t } = useI18n();
  const [tab, setTab] = useState('heroes');
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [lots, setLots] = useState([]);
  const [openLot, setOpenLot] = useState(null);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [buyMsg, setBuyMsg] = useState('');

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

  // Сброс фильтров при смене вкладки: слоты вещей бессмысленны для героев.
  useEffect(() => { setFilters(EMPTY_FILTERS); setOpenLot(null); }, [tab]);

  const toggle = (key, value) => setFilters((f) => ({
    ...f,
    [key]: f[key].includes(value) ? f[key].filter((x) => x !== value) : [...f[key], value],
  }));

  async function buyLot(lot) {
    setBuyMsg('');
    try {
      await api('/api/market/listing/buy', { userId, lotId: lot.id });
    } catch (e) {
      // Пока расчёты не подключены, сервер честно отвечает отказом — показываем
      // его текст, а не молчим и не делаем вид, что покупка прошла.
      setBuyMsg(e?.message || t('market.buyFailed'));
    }
  }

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
  const shown = applyFilters(lots, filters);

  return (
    <div className="tab-content market-tab">
      <TabTitleRow titleImg={TAB_ICONS.shop} title={t('market.title')} helpId="tabs.market" />

      {/* Порог доступа. Показываем ТЕКУЩИЙ уровень замка — иначе «откроется на
          10-м» не говорит игроку, сколько ему осталось. */}
      {/* Пока торговля закрыта, показываем ИМЕННО это, а не порог по замку:
          «качай замок» для того, чего ещё нет, только сбивает с толку. Условие
          по замку идёт второй строкой, чтобы игрок знал оба сразу. */}
      {cfg && !cfg.tradingEnabled && (
        <div className="market-gate">
          <span className="market-gate__lock" aria-hidden>🔒</span>
          <div className="market-gate__body">
            <p className="market-gate__title">{t('market.seasonGateTitle', { n: cfg.opensInSeason })}</p>
            <p className="market-gate__hint">
              {t('market.seasonGateHint')}
              {' '}
              {cfg.castleReady
                ? t('market.castleReady', { n: cfg.minCastleLevel })
                : t('market.castleNotReady', { cur: cfg.castleLevel, need: cfg.minCastleLevel })}
            </p>
          </div>
        </div>
      )}
      {cfg && cfg.tradingEnabled && locked && (
        <div className="market-gate">
          <span className="market-gate__lock" aria-hidden>🔒</span>
          <div className="market-gate__body">
            <p className="market-gate__title">{t('market.gateTitle', { n: cfg.minCastleLevel })}</p>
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
          {/* Пороги по звёздам РАЗНЫЕ по редкости (защита от мультов), и
              прокачанного героя рынок не берёт: продавец сначала делает сброс.
              Оба числа приходят с сервера. */}
          {tab === 'heroes' && t('market.ruleHeroes', {
            legendary: cfg.heroMinStarsByRarity?.legendary ?? cfg.heroMinStars,
            mythic: cfg.heroMinStarsByRarity?.mythic ?? cfg.heroMinStars,
          })}
          {tab === 'equipment' && t('market.ruleEquipment', {
            rarities: cfg.equipmentRarities.map((r) => t(`market.rarity.${r}`)).join(', ').toLowerCase(),
          })}
          {tab === 'materials' && t('market.ruleMaterials')}
        </p>
      )}

      {/* Фильтры. Набор зависит от вкладки: у вещей слот и ковка, у героев
          редкость и звёзды. Тира у нас нет — на рынок идёт только легендарка. */}
      {tab !== 'materials' && (
        <div className="market-filters">
          {tab === 'equipment' && (
            <div className="market-filters__row">
              <span className="market-filters__label">{t('market.fSlot')}</span>
              <div className="market-filters__chips">
                {GEAR_SLOTS.map((sl) => (
                  <button
                    key={sl}
                    type="button"
                    className={`market-fchip ${filters.slots.includes(sl) ? 'is-on' : ''}`}
                    onClick={() => toggle('slots', sl)}
                  >
                    {t(`market.slot.${sl}`)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {tab === 'equipment' && (
            <div className="market-filters__row">
              <span className="market-filters__label">{t('market.fForge')}</span>
              <input
                className="market-finput"
                type="number"
                min="0"
                max="10"
                placeholder="0"
                value={filters.forgeMin}
                onChange={(e) => setFilters((f) => ({ ...f, forgeMin: e.target.value }))}
              />
            </div>
          )}
          {tab === 'heroes' && (
            <div className="market-filters__row">
              <span className="market-filters__label">{t('market.fRarity')}</span>
              <div className="market-filters__chips">
                {(cfg?.heroRarities || []).map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`market-fchip market-fchip--${r} ${filters.rarities.includes(r) ? 'is-on' : ''}`}
                    onClick={() => toggle('rarities', r)}
                  >
                    {t(`market.rarity.${r}`)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {tab === 'heroes' && (
            <div className="market-filters__row">
              <span className="market-filters__label">{t('market.fStars')}</span>
              <div className="market-filters__chips">
                {HERO_STARS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`market-fchip ${filters.stars.includes(n) ? 'is-on' : ''}`}
                    onClick={() => toggle('stars', n)}
                  >
                    {n}★
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="market-filters__row">
            <span className="market-filters__label">{t('market.fPrice')}</span>
            <input
              className="market-finput"
              type="number"
              placeholder={t('market.fMin')}
              value={filters.priceMin}
              onChange={(e) => setFilters((f) => ({ ...f, priceMin: e.target.value }))}
            />
            <span className="market-filters__dash">—</span>
            <input
              className="market-finput"
              type="number"
              placeholder={t('market.fMax')}
              value={filters.priceMax}
              onChange={(e) => setFilters((f) => ({ ...f, priceMax: e.target.value }))}
            />
            <select
              className="market-fselect"
              value={filters.sort}
              onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value }))}
            >
              {SORTS.map((k) => <option key={k} value={k}>{t(`market.sort.${k}`)}</option>)}
            </select>
            <button type="button" className="market-fclear" onClick={() => setFilters(EMPTY_FILTERS)}>✕</button>
          </div>
        </div>
      )}

      {buyMsg && <p className="market-buymsg">{buyMsg}</p>}

      <div className="market-board">
        {shown.length > 0 ? (
          <div className="market-lots">
            {shown.map((lot) => (
              <LotRow
                key={lot.id}
                t={t}
                lot={lot}
                open={openLot === lot.id}
                onToggle={() => setOpenLot(openLot === lot.id ? null : lot.id)}
                forgePct={cfg?.forgeBonusPerLevel ?? null}
                canBuy={!!cfg?.access?.allowed}
                buyHint={cfg?.access?.error || ''}
                onBuy={buyLot}
              />
            ))}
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
              <img className="market-coin" src={GOLD_ICON} alt="" aria-hidden />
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
