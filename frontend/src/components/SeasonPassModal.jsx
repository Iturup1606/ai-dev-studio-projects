import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../utils/api';
import { useBodyScrollLock } from './GameButton';
import ResourceIcon from './ResourceIcon';
import { fmt } from '../app/gameUiShared';
import { trackGameEvent } from '../utils/gameAnalytics';
import { useI18n } from '../i18n';
import './SeasonPassModal.css';

// 1.9.28: эмблемы тарифов из пакета season-pass-ui-pack-v1. Множителей «×2/×3»
// больше нет — дорожки различаются наградами по уровням, а не множителем.
const TRACKS = [
  { key: 'free', label: 'FREE', art: '/images/season-pass/tier-free.webp' },
  { key: 'gold', label: 'GOLD PASS', art: '/images/season-pass/tier-gold.webp' },
  { key: 'diamond', label: 'DIAMOND PASS', art: '/images/season-pass/tier-diamond.webp' },
];

/** Источники XP для вкладки «Задания» — те же, что начисляет сервер. */
const XP_TASKS = [
  { key: 'dailyQuest', icon: '/images/season-pass/task-daily.webp' },
  { key: 'dailyFive', icon: '/images/season-pass/task-daily.webp' },
  { key: 'weeklyQuest', icon: '/images/season-pass/task-weekly.webp' },
  { key: 'seasonQuest', icon: '/images/season-pass/task-seasonal.webp' },
  { key: 'worldBossWeekly', icon: '/images/season-pass/task-world-boss.webp' },
  { key: 'allianceWeekly', icon: '/images/season-pass/task-alliance.webp' },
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
  // Две вкладки макета: награды и задания (источники XP).
  const [tab, setTab] = useState('rewards');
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

  async function claim(level, track) {
    if (busy) return;
    setBusy(true);
    try {
      const d = await api('/api/season-pass/claim', { userId, level, track });
      trackGameEvent(userId, 'season_pass_claim', { level, track });
      setSp(d.seasonPass);
      if (d.user) onUserUpdate?.(d.user);
      setFlash({ day: level, track });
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
            <div className="sp-season">
              <img className="sp-season__emblem" src="/images/season-pass/season-eclipse.webp" alt="" aria-hidden />
              <div className="sp-season__text">
                <b className="sp-season__name">{t('seasonPass.seasonName')}</b>
                <span className="sp-subhead__timer">⏳ {countdown(sp.msRemaining, t)}</span>
              </div>
            </div>

            {/* Уровень и опыт — сердце новой механики: строки открываются им. */}
            <div className="sp-level">
              <span className="sp-level__badge" style={{ backgroundImage: 'url(/images/season-pass/level-badge.webp)' }}>
                {sp.level}
              </span>
              <div className="sp-level__bar">
                <i style={{ width: `${Math.min(100, Math.round(((sp.xpInLevel || 0) / (sp.xpPerLevel || 1)) * 100))}%` }} />
                <span className="sp-level__xp">{sp.xpInLevel} / {sp.xpPerLevel} XP</span>
              </div>
            </div>

            <div className="sp-tabs">
              {['rewards', 'tasks'].map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`sp-tab${tab === id ? ' is-active' : ''}`}
                  onClick={() => setTab(id)}
                >
                  {t(`seasonPass.tab_${id}`)}
                </button>
              ))}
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

            {tab === 'rewards' && (
            <>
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

            {/* Уровни: рядом с номером — три ячейки наград по дорожкам. */}
            <div className="sp-grid" ref={gridRef}>
              {(sp.levels || sp.days)
                .filter((row) => showAllDays || (row.level >= Math.max(1, sp.level - 2) && row.level <= Math.min(sp.maxLevel, sp.level + 5)))
                .map((row) => (
                <div key={row.level} className={`sp-row ${row.unlocked ? '' : 'sp-row--locked'} ${row.level === sp.level ? 'sp-row--current' : ''}`}>
                  <div className="sp-daylabel" style={{ backgroundImage: 'url(/images/season-pass/level-badge.webp)' }}>
                    <span className="sp-daylabel__n">{row.level}</span>
                  </div>
                  {TRACKS.map((tr) => {
                    const cell = row[tr.key];
                    const cls = [
                      'sp-cell',
                      `sp-cell--${tr.key}`,
                      cell.claimed ? 'sp-cell--claimed' : '',
                      cell.claimable ? 'sp-cell--claimable' : '',
                      (flash && flash.day === row.level && flash.track === tr.key) ? 'sp-cell--flash' : '',
                    ].filter(Boolean).join(' ');
                    return (
                      <button
                        key={tr.key}
                        type="button"
                        className={cls}
                        disabled={!cell.claimable || busy}
                        onClick={() => cell.claimable && claim(row.level, tr.key)}
                      >
                        <span className="sp-cell__reward"><RewardBits reward={cell.reward} track={tr.key} /></span>
                        {cell.claimed && <span className="sp-cell__check" aria-hidden>✓</span>}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>

            </>
            )}

            {tab === 'tasks' && (
              <div className="sp-tasks">
                <p className="sp-tasks__hint">{t('seasonPass.tasksHint')}</p>
                {XP_TASKS.map((task) => (
                  <div key={task.key} className="sp-task">
                    <img className="sp-task__icon" src={task.icon} alt="" aria-hidden />
                    <span className="sp-task__name">{t(`seasonPass.task_${task.key}`)}</span>
                    <b className="sp-task__xp">+{sp.xpSources?.[task.key] ?? 0} XP</b>
                  </div>
                ))}
                {sp.bonus?.earned > 0 && (
                  <p className="sp-tasks__bonus">
                    {t('seasonPass.bonusChests', { earned: sp.bonus.earned, claimed: sp.bonus.claimed, max: sp.bonus.maxPerSeason })}
                  </p>
                )}
              </div>
            )}

            <div className="sp-foot">
              <button type="button" className="sp-claimall" onClick={() => setShowAllDays((value) => !value)}>
                {showAllDays ? t('seasonPass.hideFar') : t('seasonPass.showAll', { total: sp.maxLevel })}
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
