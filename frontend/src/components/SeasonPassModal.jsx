import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../utils/api';
import { useBodyScrollLock } from './GameButton';
import ResourceIcon from './ResourceIcon';
import { fmt } from '../app/gameUiShared';
import { trackGameEvent } from '../utils/gameAnalytics';
import { useI18n } from '../i18n';
import { PASS_LAYOUT, pbox } from './passLayout';
import useStageEditor from './useStageEditor';
import './SeasonPassModal.css';

// 1.9.28: эмблемы тарифов из пакета season-pass-ui-pack-v1. Множителей «×2/×3»
// больше нет — дорожки различаются наградами по уровням, а не множителем.
const TRACKS = [
  { key: 'free', label: 'FREE', art: '/images/season-pass/tier-free.webp' },
  { key: 'gold', label: 'GOLD PASS', art: '/images/season-pass/tier-gold.webp' },
  { key: 'diamond', label: 'DIAMOND PASS', art: '/images/season-pass/tier-diamond.webp' },
];

/** Ресурсы верхней планки — привычный игроку набор с главного экрана
 *  (1.9.29, замечание владельца «верни старые иконки»), а не набор с картинки
 *  макета: на планке должны быть те же ресурсы, что и во всей игре. */
const RES_KEYS = ['gold', 'wood', 'stone', 'iron'];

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

export default function SeasonPassModal({ userId, resources, onClose, onUserUpdate, navigate }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  const [sp, setSp] = useState(null);
  const [passPrices, setPassPrices] = useState(null); // { gold, diamond } из каталога магазина
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [flash, setFlash] = useState(null); // {day, track}
  const [showAllDays, setShowAllDays] = useState(false);
  // Две вкладки макета: награды и задания (источники XP).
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
  // Открываемся так, чтобы текущий уровень встал В ПОДСВЕЧЕННОЕ окно фона:
  // красная рамка нарисована на картинке четвёртой сверху и не двигается,
  // поэтому список подводим к ней, а не центрируем как попало.
  // Красная рамка нарисована НА ФОНЕ четвёртой сверху и не двигается. Поэтому
  // по умолчанию список не прокручивается вовсе: показываем окно из шести
  // уровней так, чтобы уровень игрока стоял ровно в подсвеченной рамке.
  // Полную таблицу можно открыть кнопкой — там уже включается прокрутка, а
  // подсветку ведёт сама строка (см. .sp-lrow.is-current в стилях).
  const HIGHLIGHT_ROW_INDEX = 3;
  // Список листается целиком: игрок должен видеть, какие награды впереди
  // (замечание владельца). Подсветку текущего дня ведёт сам фон — своей мы
  // не рисуем, иначе подсвеченных строк становится две.
  const visibleLevels = sp?.levels || [];

  useEffect(() => {
    if (!sp || !gridRef.current) return;
    const el = gridRef.current.querySelector('.sp-lrow.is-current');
    if (el) gridRef.current.scrollTop = Math.max(0, el.offsetTop - el.clientHeight * HIGHLIGHT_ROW_INDEX);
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

  // ── Сцена: фон пакета как сетка, элементы в его рамках (1.9.28) ──
  // Режим правки (1.9.29, просьба владельца): «✎» включает перетаскивание всех
  // иконок и ресурсов, «⧉» кладёт готовые координаты в буфер.
  const editor = useStageEditor();
  const at = (key, rect) => editor.styleFor(`pass.${key}`, pbox(rect));
  const L = PASS_LAYOUT;
  const bg = '/images/season-pass/season-pass-rewards-bg.webp';

  const body = (
    <div className="sp-overlay" onClick={onClose}>
      <div
        className={`sp-stage${editor.editing ? ' is-editing' : ''}`}
        style={{ '--sp-bg': `url(${bg})` }}
        ref={editor.stageRef}
        onClick={(e) => e.stopPropagation()}
        {...editor.handlers}
      >
        <div className="sp-stage__editor">
          <button
            type="button"
            className={`sp-stage__editor-btn${editor.editing ? ' is-on' : ''}`}
            onClick={() => editor.setEditing(!editor.editing)}
            title={t('alliance.editor.toggle')}
          >✎</button>
          {editor.editing && (
            <>
              <button type="button" className="sp-stage__editor-btn" onClick={editor.copy} title={t('alliance.editor.copy')}>⧉ {editor.count}</button>
              <button type="button" className="sp-stage__editor-btn" onClick={editor.reset} title={t('alliance.editor.reset')}>⟲</button>
            </>
          )}
        </div>
        <button type="button" className="sp-stage__box sp-stage__hit sp-stage__home" data-edit-key="pass.home" style={at('home', L.home)} onClick={onClose}>
          <span aria-hidden>‹</span> HOME
        </button>

        {!sp ? (
          <p className="sp-loading">{msg || t('seasonPass.loadingPass')}</p>
        ) : (
          <>
            {RES_KEYS.map((res, i) => (
              <span key={res} className="sp-stage__box sp-stage__res" data-edit-key={`pass.res${i}`} style={at(`res${i}`, L.res[i])}>
                <ResourceIcon type={res} size="sm" />
                {fmt(Math.floor(resources?.[res] || 0))}
              </span>
            ))}

            <div className="sp-stage__box sp-stage__title" data-edit-key="pass.title" style={at('title', L.title)}>{t('seasonPass.title')}</div>
            <div className="sp-stage__box sp-stage__season" data-edit-key="pass.season" style={at('season', L.season)}>{t('seasonPass.seasonName')}</div>
            <div className="sp-stage__box sp-stage__timer" data-edit-key="pass.timer" style={at('timer', L.timer)}>
              <span aria-hidden>🕐</span> {countdown(sp.msRemaining, t)}
            </div>

            {/* Пропуск снова дневной (1.9.29): в значке — день сезона, шкала
                показывает, сколько сезона пройдено. */}
            <div className="sp-stage__box sp-stage__level" data-edit-key="pass.levelBadge" style={at('levelBadge', L.levelBadge)}>{sp.currentDay}</div>
            <div className="sp-stage__box sp-stage__xp" data-edit-key="pass.xpBar" style={at('xpBar', L.xpBar)}>
              <i style={{ width: `${Math.min(100, Math.round((sp.currentDay / (sp.totalDays || 1)) * 100))}%` }} />
              <b>{t('seasonPass.dayOf', { current: sp.currentDay, total: sp.totalDays })}</b>
            </div>

            <>
                {/* Карточки тарифов: рамки нарисованы на фоне — своих подложек
                    не рисуем, внутрь кладём эмблему, подпись и цену. */}
                {TRACKS.map((tr, i) => {
                  const owned = tr.key === 'free' ? true : (tr.key === 'gold' ? sp.goldOwned : sp.diamondOwned);
                  const price = passPrices?.[tr.key] ?? PASS_USD_PRICE[tr.key];
                  return (
                    <button
                      key={tr.key}
                      type="button"
                      className={`sp-stage__box sp-stage__hit sp-stage__tier sp-stage__tier--${tr.key}`}
                      data-edit-key={`pass.tier${i}`}
                      style={at(`tier${i}`, L.tiers[i])}
                      disabled={tr.key === 'free' || owned || busy}
                      onClick={() => buyPass(tr.key)}
                    >
                      <img className="sp-stage__tier-art" src={tr.art} alt="" aria-hidden />
                      <span className="sp-stage__tier-name">{tr.label}</span>
                      {tr.key !== 'free' && (
                        <b className="sp-stage__tier-price">{owned ? `✓ ${t('seasonPass.active')}` : `$${price}`}</b>
                      )}
                      {tr.key === 'diamond' && !owned && (
                        <span className="sp-stage__tier-perks">
                          <em>💎 {t('seasonPass.perkRubies')}</em>
                          <em>⚔ {t('seasonPass.perkHero')}</em>
                        </span>
                      )}
                    </button>
                  );
                })}

                {/* Список уровней прокручивается внутри своей области. */}
                <div
                  className="sp-stage__box sp-stage__list is-scroll"
                  data-edit-key="pass.list"
                  style={at('list', L.list)}
                  ref={gridRef}
                >
                  {visibleLevels.map((row) => (
                    <div key={row.level} className={`sp-lrow${row.level === sp.currentDay ? ' is-current' : ''}${row.unlocked ? '' : ' is-locked'}`}>
                      <span className="sp-lrow__badge">{row.level}</span>
                      {TRACKS.map((tr) => {
                        const cell = row[tr.key];
                        return (
                          <button
                            key={tr.key}
                            type="button"
                            className={`sp-lrow__cell${cell.claimed ? ' is-claimed' : ''}${cell.claimable ? ' is-claimable' : ''}`}
                            disabled={!cell.claimable || busy}
                            onClick={() => cell.claimable && claim(row.level, tr.key)}
                          >
                            <RewardBits reward={cell.reward} track={tr.key} />
                            {cell.claimed && <span className="sp-lrow__check" aria-hidden>✓</span>}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
            </>

            <button
              type="button"
              className="sp-stage__box sp-stage__hit sp-stage__claim"
              data-edit-key="pass.claimAll"
              style={at('claimAll', L.claimAll)}
              disabled={busy || sp.unclaimedCount === 0}
              onClick={claimAll}
            >
              {t('seasonPass.claimAll')}{sp.unclaimedCount > 0 ? ` (${sp.unclaimedCount})` : ''}
            </button>
            <button
              type="button"
              className="sp-stage__box sp-stage__hit sp-stage__upgrade"
              data-edit-key="pass.upgrade"
              style={at('upgrade', L.upgrade)}
              disabled={busy || sp.diamondOwned}
              onClick={() => buyPass(sp.goldOwned ? 'diamond' : 'gold')}
            >
              {t('seasonPass.upgrade')}
            </button>

            {msg && <p className="sp-toast">{msg}</p>}
          </>
        )}
      </div>
    </div>
  );

  return createPortal(body, document.body);
}
