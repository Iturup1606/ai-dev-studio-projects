import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../utils/api';
import { openStarsInvoice } from '../platform';
import { useI18n } from '../i18n';
import { fmt, fmtFull } from '../utils/gameFormat';
import { assetUrl } from '../utils/imageAssets';
import { useBodyScrollLock } from '../components/GameButton';
import { trackGameEvent } from '../utils/gameAnalytics';
import './SeasonPassTab.css';

// ── Ассеты пакета season-pass (PNG, светлая тема) ──
const SP = (name) => assetUrl(`/images/ui/season-pass/${name}.png`);

// Три дорожки пропуска видны одновременно (колонки, не вкладки).
const TRACKS = [
  { key: 'free', art: '35_free_tab' },
  { key: 'gold', art: '33_gold_pass_tab', usd: 10 },
  { key: 'diamond', art: '34_diamond_pass_tab', usd: 30 },
];

// Верхняя панель ресурсов: реальные значения из props.resources.
const RES_SLOTS = [
  { key: 'gold', icon: '01_coins' },
  { key: 'stone', icon: '08_stone_reward' },
  { key: 'wood', icon: '03_logs' },
  { key: 'crystals', icon: '04_blue_gem' },
];

// Иконки наград по числовому ключу reward (см. backend season-pass).
const REWARD_ICON = {
  gold: '01_coins',
  wood: '03_logs',
  stone: '08_stone_reward',
  iron: '02_stone_resource',
  crystals: '04_blue_gem',
  bloodRubies: '07_blood_drop',
  summonCards: '09_magic_scroll',
  heroDust: '06_blue_crystal',
};
// Сундуки по редкости: синий — эпик, красный — легенда, коричневый — редкий.
const CHEST_ICON = { rare: '12_brown_chest', epic: '11_blue_chest', legendary: '13_red_chest', mythic: '13_red_chest' };

// Порядок перебора ключей reward: «главная» награда ячейки — первая найденная,
// остальные сворачиваются в бейдж «+N».
const REWARD_ORDER = ['heroChoice', 'hero', 'gearChoice', 'gear', 'chest', 'cosmetic', 'bloodRubies', 'summonCards', 'heroDust', 'crystals', 'gold', 'iron', 'stone', 'wood'];

// Цены вариантов покупки — из каталога backend/shop-catalog.js (Stars ≈ $).
const BUY_OPTIONS_FREE = [
  { productId: 'season_pass_gold', labelKey: 'seasonPass.buyGold', stars: 750, usd: 10, art: '33_gold_pass_tab' },
  { productId: 'season_pass_diamond', labelKey: 'seasonPass.buyDiamond', stars: 2300, usd: 30, art: '34_diamond_pass_tab' },
];
const BUY_OPTION_UPGRADE = { productId: 'season_pass_diamond', labelKey: 'seasonPass.upgradeToDiamond', stars: 1500, usd: 20, art: '34_diamond_pass_tab' };

// Поллинг reconcile после оплаты Stars: вебхук может прийти позже закрытия
// инвойса (тот же паттерн, что в RealShopPanel.handleBuyStars).
const RECONCILE_DELAYS_MS = [2000, 3000, 5000, 8000, 12000];

/** «22д 11ч» как на макете; без дней — «11ч», без часов — «45м». */
function formatCountdown(ms, t) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  if (d > 0) return t('seasonPass.timeDH', { d, h });
  if (h > 0) return t('seasonPass.timeH', { h });
  return t('seasonPass.timeM', { m });
}

/** t() с фолбэком на сырое значение, если ключа редкости нет в словаре. */
function tr(t, path, fallback) {
  const v = t(path);
  return v === path ? fallback : v;
}

/**
 * Куски награды ячейки: иконка + количество (или подпись редкости для
 * героя/снаряжения/сундука). Порядок — по REWARD_ORDER.
 */
function rewardBits(reward, t) {
  if (!reward) return [];
  const bits = [];
  for (const key of REWARD_ORDER) {
    const val = reward[key];
    if (!val) continue;
    if (key === 'hero' || key === 'heroChoice') {
      if (bits.some((b) => b.key === 'hero')) continue;
      bits.push({ key: 'hero', icon: '18_gift_box', label: tr(t, `seasonPass.rarityHero.${val}`, val) });
    } else if (key === 'gear' || key === 'gearChoice') {
      if (bits.some((b) => b.key === 'gear')) continue;
      bits.push({ key: 'gear', icon: '10_blue_shield_emblem', label: tr(t, `seasonPass.rarityGear.${val}`, val) });
    } else if (key === 'chest') {
      bits.push({ key, icon: CHEST_ICON[val] || CHEST_ICON.rare, label: tr(t, `seasonPass.rarity_${val}`, val) });
    } else if (key === 'cosmetic') {
      bits.push({ key, icon: '16_crown', label: null });
    } else {
      bits.push({ key, icon: REWARD_ICON[key], label: fmtFull(val) });
    }
  }
  return bits;
}

/** Содержимое ячейки: главная награда + бейдж «+N», если наград несколько. */
function CellContent({ reward, t }) {
  const bits = rewardBits(reward, t);
  if (!bits.length) return <span className="sp-tab__cell-empty">—</span>;
  const main = bits[0];
  return (
    <>
      <img className="sp-tab__cell-icon" src={SP(main.icon)} alt="" aria-hidden />
      {main.label && <b className="sp-tab__cell-amount">{main.label}</b>}
      {bits.length > 1 && <span className="sp-tab__cell-more">+{bits.length - 1}</span>}
    </>
  );
}

/**
 * Светлый экран сезонного пропуска (редизайн тёмной SeasonPassModal по
 * PNG-макету). Точка рендера — GameLayout (showSeasonPass), старый компонент
 * SeasonPassModal.jsx сохранён и не используется.
 */
export default function SeasonPassTab({ userId, resources, onClose, onUserUpdate, onNavigate }) {
  const { t, locale } = useI18n();
  useBodyScrollLock(true);
  const [sp, setSp] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [buyOpen, setBuyOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const listRef = useRef(null);
  const mountedRef = useRef(true);
  // StrictMode в dev монтирует дважды: cleanup первого маунта сбрасывает флаг,
  // поэтому на каждом маунте возвращаем true — иначе load() никогда не
  // применяет ответ и экран зависает на скелетоне.
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/season-pass/${userId}`);
      if (!mountedRef.current) return;
      setSp(d.seasonPass);
      setMsg('');
      if (d.user) onUserUpdate?.(d.user);
    } catch (e) {
      if (mountedRef.current) setMsg(e.message || t('seasonPass.loadError'));
    }
  }, [userId, onUserUpdate, t]);

  useEffect(() => {
    trackGameEvent(userId, 'season_pass_open');
    load();
  }, [load, userId]);

  // Тикающий обратный отсчёт до конца сезона.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // При открытии проскроллить таблицу к текущему дню (по центру окна).
  useEffect(() => {
    if (!sp || !listRef.current) return;
    const list = listRef.current;
    const el = list.querySelector('.sp-tab__row.is-current');
    if (el) list.scrollTop = Math.max(0, el.offsetTop - (list.clientHeight - el.clientHeight) / 2);
  }, [sp?.currentDay]); // eslint-disable-line react-hooks/exhaustive-deps

  function toast(text) {
    setMsg(text);
    setTimeout(() => { if (mountedRef.current) setMsg(''); }, 2600);
  }

  async function claim(level, track) {
    if (busy) return;
    setBusy(true);
    try {
      const d = await api('/api/season-pass/claim', { userId, level, track });
      trackGameEvent(userId, 'season_pass_claim', { level, track });
      if (!mountedRef.current) return;
      setSp(d.seasonPass);
      if (d.user) onUserUpdate?.(d.user);
    } catch (e) {
      if (mountedRef.current) toast(e.message || t('seasonPass.claimFailed'));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  async function claimAll() {
    if (busy) return;
    setBusy(true);
    try {
      const d = await api('/api/season-pass/claim-all', { userId });
      trackGameEvent(userId, 'season_pass_claim_all', { count: d.claimedCount });
      if (!mountedRef.current) return;
      setSp(d.seasonPass);
      if (d.user) onUserUpdate?.(d.user);
      toast(t('seasonPass.claimedCount', { count: d.claimedCount }));
    } catch (e) {
      if (mountedRef.current) toast(e.message || t('seasonPass.claimAllFailed'));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  async function pollReconcile() {
    for (const delay of RECONCILE_DELAYS_MS) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (!mountedRef.current) return null;
      try {
        const r = await api('/api/real-shop/reconcile', { userId });
        if (r?.count > 0 && r.user) return r;
      } catch { /* очередная попытка перекроет сетевой сбой */ }
    }
    return null;
  }

  // Покупка/апгрейд за Telegram Stars: заказ → инвойс → поллинг reconcile →
  // перезагрузка состояния пропуска (паттерн RealShopPanel.handleBuyStars).
  async function buyPass(option) {
    if (busy) return;
    setBusy(true);
    trackGameEvent(userId, 'season_pass_buy_intent', { productId: option.productId });
    try {
      const created = await api('/api/real-shop/orders/stars', { userId, productId: option.productId });
      const status = await openStarsInvoice(created.invoiceLink);
      // cancelled/failed — игрок сам передумал, ошибкой не считаем.
      if (status !== 'paid') return;
      const reconciled = await pollReconcile();
      if (!mountedRef.current) return;
      if (reconciled?.user) onUserUpdate?.(reconciled.user);
      await load();
      if (!mountedRef.current) return;
      setBuyOpen(false);
      if (reconciled) {
        toast(option.productId === 'season_pass_diamond'
          ? t('seasonPass.diamondActivated')
          : t('seasonPass.goldActivated'));
      } else {
        // Вебхук ещё не дошёл — не сбой, а процесс (см. RealShopPanel).
        toast(t('seasonPass.buyPending'));
      }
    } catch (e) {
      if (mountedRef.current) toast(e.message || t('seasonPass.buyFailed'));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  const goldOwned = !!sp?.goldOwned;
  const diamondOwned = !!sp?.diamondOwned;
  /** Куплена ли дорожка. Бесплатная — всегда, платные — по флагам сервера. */
  const ownedTrack = (key) => (key === 'free' ? true : (key === 'gold' ? goldOwned : diamondOwned));

  const endMs = sp?.endAt ? (typeof sp.endAt === 'number' ? sp.endAt : Date.parse(sp.endAt)) : null;
  const remaining = endMs ? Math.max(0, endMs - now) : Math.max(0, sp?.msRemaining || 0);
  const totalDays = sp?.totalDays || 30;
  const progressPct = sp ? Math.min(100, Math.round((sp.currentDay / totalDays) * 100)) : 0;
  const buyOptions = goldOwned && !diamondOwned ? [BUY_OPTION_UPGRADE] : BUY_OPTIONS_FREE;

  const body = (
    <div className="sp-tab">
      <div
        className="sp-tab__inner"
        style={{
          '--sp-resbar-bg': `url(${SP('25_top_resource_bar_large')})`,
          '--sp-progress-fill': `url(${SP('32_progress_bar')})`,
        }}
      >
        {/* ── Верхняя панель: домой + ресурсы ── */}
        <header className="sp-tab__top">
          <button type="button" className="sp-tab__home" onClick={onClose} aria-label={t('common.backHome')}>
            <img src={SP('24_home_button')} alt="" aria-hidden />
          </button>
          <div className="sp-tab__resbar">
            {RES_SLOTS.map((slot) => (
              <span key={slot.key} className="sp-tab__res">
                <img className="sp-tab__res-icon" src={SP(slot.icon)} alt="" aria-hidden />
                {/* Панель узкая: здесь компактный fmt (183K), полные числа —
                    только в ячейках наград. */}
                <b>{fmt(Math.floor(resources?.[slot.key] || 0))}</b>
              </span>
            ))}
            <button type="button" className="sp-tab__plus" onClick={() => onNavigate?.('shop')} aria-label="+">
              <img src={SP('27_plus_button')} alt="" aria-hidden />
            </button>
          </div>
        </header>

        {/* ── Заголовок ── */}
        <div className="sp-tab__head">
          <img className="sp-tab__ornament" src={SP('29_ornament_divider_top')} alt="" aria-hidden />
          <div className="sp-tab__title-panel">
            <img className="sp-tab__title-bg" src={SP('28_title_panel')} alt="" aria-hidden />
            <span className="sp-tab__title-text">{t('seasonPass.title')}</span>
          </div>
          <div className="sp-tab__season">
            <img src={SP('20_small_gold_diamond')} alt="" aria-hidden />
            <span>{t('seasonPass.seasonName')}</span>
            <img src={SP('20_small_gold_diamond')} alt="" aria-hidden />
          </div>
        </div>

        {!sp ? (
          msg ? <p className="sp-tab__error">{msg}</p> : (
            <div className="sp-tab__skeleton" aria-label={t('seasonPass.loadingPass')}>
              <i /><i /><i /><i /><i />
            </div>
          )
        ) : (
          <>
            {/* ── День сезона и таймер — как на макете: слева большой круг
                «ДЕНЬ + номер», справа капсула таймера, «День X / Y»
                и прогресс-бар; хинт под всем блоком ── */}
            <div className="sp-tab__dayblock">
              <div className="sp-tab__daycircle">
                <img src={SP('30_day_circle_frame')} alt="" aria-hidden />
                <span className="sp-tab__daycircle-label">
                  {tr(t, 'seasonPass.dayLabel', locale === 'zh' ? '天' : (locale === 'en' ? 'DAY' : 'ДЕНЬ'))}
                </span>
                <b>{sp.currentDay}</b>
              </div>
              <div className="sp-tab__dayinfo">
                <div className="sp-tab__timer">
                  <img className="sp-tab__timer-bg" src={SP('31_timer_panel')} alt="" aria-hidden />
                  <span className="sp-tab__timer-text">{formatCountdown(remaining, t)}</span>
                </div>
                <div className="sp-tab__progress">
                  <span className="sp-tab__progress-label">{t('seasonPass.dayOf', { current: sp.currentDay, total: totalDays })}</span>
                  <div className="sp-tab__progress-track">
                    <i style={{ width: `${progressPct}%` }} />
                  </div>
                </div>
              </div>
            </div>
            <div className="sp-tab__hint">{t('seasonPass.hint')}</div>

            {/* ── Таблица наград: строка = день, колонки = дорожки ── */}
            <div className="sp-tab__listwrap">
              <div className="sp-tab__list" ref={listRef}>
              <div className="sp-tab__row sp-tab__row--head">
                <span className="sp-tab__daymark sp-tab__daymark--stub" aria-hidden />
                {TRACKS.map((tr) => (
                  <div key={tr.key} className={`sp-tab__colhead sp-tab__colhead--${tr.key}`}>
                    <img src={SP(tr.art)} alt="" aria-hidden />
                    {tr.usd != null && (
                      <b className="sp-tab__colprice">{ownedTrack(tr.key) ? `✓ ${t('seasonPass.active')}` : `$${tr.usd}`}</b>
                    )}
                    {tr.key === 'gold' && goldOwned && (
                      <img className="sp-tab__colbadge" src={SP('16_crown')} alt="" aria-hidden />
                    )}
                    {tr.key === 'diamond' && diamondOwned && (
                      <img className="sp-tab__colbadge" src={SP('17_red_diamond_badge')} alt="" aria-hidden />
                    )}
                  </div>
                ))}
              </div>
              {(sp.levels || []).map((row) => (
                <div key={row.level} className={`sp-tab__row${row.level === sp.currentDay ? ' is-current' : ''}`}>
                  <span className={`sp-tab__daymark${row.unlocked ? '' : ' is-future'}`}>
                    <img src={SP('37_day_marker_blank')} alt="" aria-hidden />
                    <b>{row.level}</b>
                  </span>
                  {TRACKS.map((tr) => {
                    const cell = row[tr.key] || {};
                    const owned = ownedTrack(tr.key);
                    // Тир не куплен: награда видна сквозь приглушение, маленький
                    // замочек в углу, тап по ячейке ведёт в панель покупки.
                    const trackLocked = !owned && !!cell.reward;
                    const canClaim = !!cell.claimable && owned;
                    let cls = 'sp-tab__cell';
                    if (cell.claimed) cls += ' is-claimed';
                    else if (canClaim) cls += ' is-claimable';
                    if (!row.unlocked) cls += ' is-future';
                    if (trackLocked) cls += ' is-track-locked';
                    return (
                      <button
                        key={tr.key}
                        type="button"
                        className={cls}
                        disabled={busy || (!canClaim && !trackLocked)}
                        title={trackLocked ? t('seasonPass.locked') : undefined}
                        onClick={() => {
                          if (canClaim) claim(row.level, tr.key);
                          else if (trackLocked) setBuyOpen(true);
                        }}
                      >
                        {/* Фон 36_reward_cell_checked НЕ используем: его
                            впечатанные красный кристалл и вторая галочка
                            конфликтуют с контентом ячейки и расходятся с
                            макетом (там забранная ячейка — пергамент + галочка
                            14 справа по центру). */}
                        <CellContent reward={cell.reward} t={t} />
                        {cell.claimed && <img className="sp-tab__cell-check" src={SP('14_green_checkmark')} alt="✓" />}
                        {trackLocked && <span className="sp-tab__cell-lock" aria-hidden>🔒</span>}
                      </button>
                    );
                  })}
                </div>
              ))}
              </div>
              {/* Декоративный золотой скроллбар у правого края (как на макете);
                  реальный скролл — нативный, скрытый. */}
              <img className="sp-tab__scrollbar" src={SP('38_vertical_scrollbar')} alt="" aria-hidden />
            </div>

            {/* ── Кнопки покупки платных дорожек: полоса под списком,
                выровнена по колонкам сетки (не перекрывает награды) ── */}
            {(!goldOwned || !diamondOwned) && (
              <div className="sp-tab__colcta">
                <span aria-hidden />
                <span aria-hidden />
                {!goldOwned ? (
                  <button
                    type="button"
                    className="sp-tab__colcta-btn sp-tab__colcta-btn--gold"
                    disabled={busy}
                    onClick={() => setBuyOpen(true)}
                  >
                    {t('seasonPass.buyGold')} · $10
                  </button>
                ) : <span aria-hidden />}
                {!diamondOwned ? (
                  <button
                    type="button"
                    className="sp-tab__colcta-btn sp-tab__colcta-btn--diamond"
                    disabled={busy}
                    onClick={() => setBuyOpen(true)}
                  >
                    {t('seasonPass.buyDiamond')} · $30
                  </button>
                ) : <span aria-hidden />}
              </div>
            )}

            {/* ── Разделитель + подсказка про скролл (ромбы по бокам,
                как на макете) ── */}
            <img className="sp-tab__divider" src={SP('19_ornament_divider_long')} alt="" aria-hidden />
            <div className="sp-tab__scrollhint">
              <img className="sp-tab__scrollhint-diamond" src={SP('20_small_gold_diamond')} alt="" aria-hidden />
              <img className="sp-tab__scrollhint-arrow" src={SP('22_down_arrow_gold')} alt="" aria-hidden />
              <span>{t('seasonPass.scrollHint', { from: Math.min(sp.currentDay + 3, totalDays) })}</span>
              <img className="sp-tab__scrollhint-diamond" src={SP('20_small_gold_diamond')} alt="" aria-hidden />
            </div>

            {/* ── Нижние кнопки ── */}
            <footer className="sp-tab__footer">
              <button
                type="button"
                className="sp-tab__claimall"
                disabled={busy || sp.unclaimedCount === 0}
                onClick={claimAll}
              >
                <img src={SP('39_claim_all_button')} alt="" aria-hidden />
                {/* У PNG русский текст впечатан — для EN/ZH рисуем свой поверх
                    на непрозрачной подложке в цвет кнопки (см. CSS). */}
                {locale !== 'ru' && (
                  <span className="sp-tab__btn-text sp-tab__btn-text--light">
                    {t('seasonPass.claimAll')}{sp.unclaimedCount > 0 ? ` (${sp.unclaimedCount})` : ''}
                  </span>
                )}
              </button>
              {diamondOwned ? (
                <div className="sp-tab__maxpass">
                  <img src={SP('17_red_diamond_badge')} alt="" aria-hidden />
                  <span>{t('seasonPass.maxPass')}</span>
                </div>
              ) : (
                <button
                  type="button"
                  className="sp-tab__upgrade"
                  disabled={busy}
                  onClick={() => setBuyOpen(true)}
                >
                  <img src={SP('40_get_pass_button')} alt="" aria-hidden />
                  {/* Как и у кнопки 39: для EN/ZH — свой текст поверх
                      на непрозрачной подложке в цвет кнопки (см. CSS). */}
                  {locale !== 'ru' && (
                    <span className="sp-tab__btn-text sp-tab__btn-text--gold">{t('seasonPass.upgradePass')}</span>
                  )}
                </button>
              )}
            </footer>
          </>
        )}

        {/* ── Панель покупки пропуска (Telegram Stars) ── */}
        {buyOpen && sp && (
          <div className="sp-tab__buy" onClick={() => { if (!busy) setBuyOpen(false); }}>
            <div className="sp-tab__buy-sheet" onClick={(e) => e.stopPropagation()}>
              <h3 className="sp-tab__buy-title">{t('seasonPass.upgradePass')}</h3>
              <img className="sp-tab__buy-ornament" src={SP('19_ornament_divider_long')} alt="" aria-hidden />
              {buyOptions.map((opt) => (
                <button
                  key={opt.productId + opt.stars}
                  type="button"
                  className="sp-tab__buy-opt"
                  disabled={busy}
                  onClick={() => buyPass(opt)}
                >
                  <img className="sp-tab__buy-opt-art" src={SP(opt.art)} alt="" aria-hidden />
                  <span className="sp-tab__buy-opt-label">{t(opt.labelKey)}</span>
                  <span className="sp-tab__buy-opt-price">
                    <img src={SP('20_small_gold_diamond')} alt="" aria-hidden />
                    {opt.stars}⭐ · ${opt.usd}
                  </span>
                </button>
              ))}
              <button type="button" className="sp-tab__buy-close" disabled={busy} onClick={() => setBuyOpen(false)}>
                {t('common.close')}
              </button>
            </div>
          </div>
        )}

        {msg && sp && <p className="sp-tab__toast">{msg}</p>}
      </div>
    </div>
  );

  return createPortal(body, document.body);
}
