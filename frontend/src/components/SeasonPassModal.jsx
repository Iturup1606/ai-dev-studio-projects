import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../utils/api';
import { useBodyScrollLock } from './GameButton';
import ResourceIcon from './ResourceIcon';
import { fmt } from '../app/gameUiShared';
import { trackGameEvent } from '../utils/gameAnalytics';
import { useI18n } from '../i18n';
import './SeasonPassModal.css';

const TRACKS = [
  { key: 'free', label: 'FREE', mult: '×1', art: '/images/season-pass/track-free.webp' },
  { key: 'gold', label: 'GOLD PASS', mult: '×2', art: '/images/season-pass/track-gold.webp' },
  { key: 'diamond', label: 'DIAMOND PASS', mult: '×3', art: '/images/season-pass/track-diamond.webp' },
];

const RARITY_COLOR = {
  rare: '#5aa7e0',
  epic: '#b27cff',
  legendary: '#f6cd5f',
  mythic: '#ff6b9d',
};

function countdown(ms, t) {
  const totalMin = Math.max(0, Math.ceil(ms / 60000));
  const d = Math.floor(totalMin / (60 * 24));
  const h = Math.floor((totalMin % (60 * 24)) / 60);
  if (d > 0) return t('seasonPass.timeDH', { d, h });
  if (h > 0) return t('seasonPass.timeH', { h });
  return t('seasonPass.timeM', { m: totalMin });
}

/** Компактный визуал одной награды (ресурс / герой / шмот). */
function RewardBits({ reward, track }) {
  const { t } = useI18n();
  if (!reward) return <span className="sp-reward-bit sp-reward-bit--empty">—</span>;
  const bits = [];
  if (reward.hero) {
    const color = RARITY_COLOR[reward.hero] || RARITY_COLOR.rare;
    bits.push(
      <span key="hero" className="sp-reward-bit sp-reward-bit--unit" style={{ '--r': color }}>
        <img className="sp-reward-card" src="/images/season-pass/reward-hero.webp" alt="" aria-hidden />
        <b>{t(`seasonPass.rarityHero.${RARITY_COLOR[reward.hero] ? reward.hero : 'rare'}`)}</b>
      </span>,
    );
  }
  if (reward.gear) {
    const color = RARITY_COLOR[reward.gear] || RARITY_COLOR.rare;
    bits.push(
      <span key="gear" className="sp-reward-bit sp-reward-bit--unit" style={{ '--r': color }}>
        <img className="sp-reward-card" src="/images/season-pass/reward-gear.webp" alt="" aria-hidden />
        <b>{t(`seasonPass.rarityGear.${RARITY_COLOR[reward.gear] ? reward.gear : 'rare'}`)}</b>
      </span>,
    );
  }
  const resRows = [
    ['gold', 'gold'], ['crystals', 'crystals'], ['wood', 'wood'], ['stone', 'stone'], ['bloodRubies', 'bloodRubies'],
  ];
  for (const [key, iconType] of resRows) {
    if (reward[key]) {
      bits.push(
        <span key={key} className="sp-reward-bit">
          <ResourceIcon type={iconType} size="xs" className="sp-reward-icon" />
          <b>{fmt(reward[key])}</b>
        </span>,
      );
    }
  }
  if (reward.summonCards) {
    // Бесплатная дорожка выдаёт карты золотого алтаря — жёлтые, платные — красные.
    const cardSrc = track === 'free'
      ? '/images/season-pass/reward-summon-cards-gold.webp'
      : '/images/season-pass/reward-summon-cards.webp';
    bits.push(<span key="sc" className="sp-reward-bit"><img className="sp-reward-emoji" src={cardSrc} alt="" /><b>{reward.summonCards}</b></span>);
  }
  if (reward.heroDust) {
    bits.push(<span key="hd" className="sp-reward-bit"><img className="sp-reward-emoji" src="/images/season-pass/reward-hero-dust.webp" alt="" /><b>{reward.heroDust}</b></span>);
  }
  return <>{bits}</>;
}

// Фолбэк-цены пропуска на случай, если каталог магазина недоступен. Основной
// источник — /api/real-shop/catalog (finalPriceUsd учитывает апгрейд
// Gold→Diamond за $20 для владельца Gold).
const PASS_USD_PRICE = { gold: 10, diamond: 30 };

export default function SeasonPassModal({ userId, onClose, onUserUpdate, navigate }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  const [sp, setSp] = useState(null);
  const [passPrices, setPassPrices] = useState(null); // { gold, diamond } из каталога магазина
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [flash, setFlash] = useState(null); // {day, track}
  const [showAllDays, setShowAllDays] = useState(false);
  const gridRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/season-pass/${userId}`);
      setSp(d.seasonPass);
      if (d.user) onUserUpdate?.(d.user);
    } catch (e) { setMsg(e.message || t('seasonPass.loadError')); }
  }, [userId, onUserUpdate, t]);

  useEffect(() => {
    trackGameEvent(userId, 'season_pass_open');
    load();
  }, [load, userId]);

  // Цены пассов — из публичного каталога магазина (тот же источник, что и Real
  // Shop). Сервер отдаёт finalPriceUsd с учётом владения Gold (апгрейд
  // Diamond за разницу), поэтому здесь апгрейд-цена не вычисляется вручную.
  useEffect(() => {
    api('/api/real-shop/catalog')
      .then((d) => {
        const prices = {};
        for (const p of d.products || []) {
          if (p.productId === 'season_pass_gold') prices.gold = p.finalPriceUsd ?? p.priceUsd;
          if (p.productId === 'season_pass_diamond') prices.diamond = p.finalPriceUsd ?? p.priceUsd;
        }
        setPassPrices(prices);
      })
      .catch(() => { /* остаётся фолбэк PASS_USD_PRICE */ });
  }, []);

  // Проскроллить к текущему дню при открытии.
  useEffect(() => {
    if (sp && gridRef.current) {
      const el = gridRef.current.querySelector('.sp-row--current');
      if (el) el.scrollIntoView({ block: 'center' });
    }
  }, [sp?.currentDay]); // eslint-disable-line react-hooks/exhaustive-deps

  function toast(t) { setMsg(t); setTimeout(() => setMsg(''), 2200); }

  async function claim(day, track) {
    if (busy) return;
    setBusy(true);
    try {
      const d = await api('/api/season-pass/claim', { userId, day, track });
      trackGameEvent(userId, 'season_pass_claim', { day, track });
      setSp(d.seasonPass);
      if (d.user) onUserUpdate?.(d.user);
      setFlash({ day, track });
      setTimeout(() => setFlash(null), 700);
    } catch (e) { toast(e.message || t('seasonPass.claimFailed')); }
    setBusy(false);
  }

  // Покупка дневного пропуска теперь за реальные деньги — ведём в магазин, где
  // оформляется крипто-платёж (Solana/USDC) за товар season_pass_gold/diamond.
  function buyPass(tier) {
    trackGameEvent(userId, 'season_pass_buy_intent', { tier });
    onClose?.();
    navigate?.('shop');
  }

  async function claimAll() {
    if (busy) return;
    setBusy(true);
    try {
      const d = await api('/api/season-pass/claim-all', { userId });
      trackGameEvent(userId, 'season_pass_claim_all', { count: d.claimedCount });
      setSp(d.seasonPass);
      if (d.user) onUserUpdate?.(d.user);
      toast(t('seasonPass.claimedCount', { count: d.claimedCount }));
    } catch (e) { toast(e.message || t('seasonPass.claimAllFailed')); }
    setBusy(false);
  }

  const body = (
    <div className="sp-overlay" onClick={onClose}>
      <div className="sp-modal" onClick={(e) => e.stopPropagation()}>
        <header className="sp-head">
          <div className="sp-head__title"><img src="/images/season-pass/season-pass-banner.webp" alt="" /> <span>Season Pass</span></div>
          <button type="button" className="sp-head__close" onClick={onClose} aria-label={t('common.close')}>✕</button>
        </header>

        {!sp ? (
          <p className="sp-loading">{msg || t('seasonPass.loadingPass')}</p>
        ) : (
          <>
            <div className="sp-subhead">
              <span className="sp-subhead__timer">⏳ {countdown(sp.msRemaining, t)}</span>
              <span className="sp-subhead__day">{t('seasonPass.dayOf', { current: sp.currentDay, total: sp.totalDays })}</span>
            </div>

            <section className="sp-reset-note" aria-label={t('seasonPass.resetAria')}>
              <strong>{t('seasonPass.resetTitle')}</strong>
              <span>{t('seasonPass.resetKeep')}</span>
              <span>{t('seasonPass.resetLose')}</span>
              {sp.resetPreview && (
                <small>
                  {t('seasonPass.resetPreview', { heroes: sp.resetPreview.preserved.heroes.length, crystals: fmt(sp.resetPreview.preserved.purchasedCrystals) })}
                </small>
              )}
            </section>

            {/* Заголовки дорожек + покупка */}
            <div className="sp-tracks">
              <div className="sp-track-col sp-track-col--daylabel" />
              {TRACKS.map((tr) => {
                const owned = tr.key === 'free' ? true : (tr.key === 'gold' ? sp.goldOwned : sp.diamondOwned);
                return (
                  <div key={tr.key} className={`sp-track-col sp-track-col--${tr.key} ${owned ? 'sp-track-col--owned' : ''}`}>
                    <img className="sp-track-art" src={tr.art} alt="" aria-hidden />
                    <div className="sp-track-name">{tr.label}<span className="sp-track-mult">{tr.mult}</span></div>
                    {tr.key !== 'free' && (
                      owned ? (
                        <div className="sp-track-owned">✓ {t('seasonPass.active')}</div>
                      ) : (
                        <button type="button" className={`sp-buy-btn sp-buy-btn--${tr.key}`} disabled={busy} onClick={() => buyPass(tr.key)}>
                          ${passPrices?.[tr.key] ?? PASS_USD_PRICE[tr.key]}
                        </button>
                      )
                    )}
                  </div>
                );
              })}
            </div>

            {/* Дни */}
            <div className="sp-grid" ref={gridRef}>
              {sp.days
                .filter((row) => showAllDays || (row.day >= Math.max(1, sp.currentDay - 2) && row.day <= Math.min(sp.totalDays, sp.currentDay + 4)))
                .map((row) => (
                <div key={row.day} className={`sp-row ${row.unlocked ? '' : 'sp-row--locked'} ${row.day === sp.currentDay ? 'sp-row--current' : ''}`}>
                  <div className="sp-daylabel">
                    <span className="sp-daylabel__d">DAY</span>
                    <span className="sp-daylabel__n">{row.day}</span>
                  </div>
                  {TRACKS.map((tr) => {
                    const cell = row[tr.key];
                    const cls = [
                      'sp-cell',
                      `sp-cell--${tr.key}`,
                      cell.claimed ? 'sp-cell--claimed' : '',
                      cell.claimable ? 'sp-cell--claimable' : '',
                      (flash && flash.day === row.day && flash.track === tr.key) ? 'sp-cell--flash' : '',
                    ].filter(Boolean).join(' ');
                    return (
                      <button
                        key={tr.key}
                        type="button"
                        className={cls}
                        disabled={!cell.claimable || busy}
                        onClick={() => cell.claimable && claim(row.day, tr.key)}
                      >
                        <span className="sp-cell__reward"><RewardBits reward={cell.reward} track={tr.key} /></span>
                        {cell.claimed && <span className="sp-cell__check" aria-hidden>✓</span>}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="sp-foot">
              <button type="button" className="sp-claimall" onClick={() => setShowAllDays((value) => !value)}>
                {showAllDays ? t('seasonPass.hideFar') : t('seasonPass.showAll', { total: sp.totalDays })}
              </button>
              {msg && <p className="sp-toast">{msg}</p>}
              <button
                type="button"
                className="sp-claimall"
                disabled={busy || sp.unclaimedCount === 0}
                onClick={claimAll}
              >
                🎁 {t('seasonPass.claimAll')}{sp.unclaimedCount > 0 ? ` (${sp.unclaimedCount})` : ''}
                <span className="sp-claimall__cost">{t('seasonPass.free')}</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );

  return createPortal(body, document.body);
}
