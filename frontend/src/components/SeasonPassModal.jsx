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

/** Иконки сундуков вех — из пакета season-pass-ui-pack-v1. */
const CHEST_ART = {
  rare: '/images/season-pass/chest-rare.webp',
  epic: '/images/season-pass/chest-epic.webp',
  legendary: '/images/season-pass/chest-legendary.webp',
};

/**
 * Визуал одной награды: иконка, число и ПОДПИСЬ под ним — как в макете
 * («ПЫЛЬ ГЕРОЯ», «РУБИНЫ КРОВИ»). Подпись даётся только там, где иконка сама
 * себя не объясняет: у золота и дерева она лишний шум.
 *
 * Каждая иконка помечена ключом правки (data-edit-key), поэтому в режиме «✎»
 * её можно двигать и масштабировать отдельно от остальных — по типу награды,
 * а не по конкретной ячейке.
 */
function RewardBits({ reward, track, at }) {
  const { t } = useI18n();
  if (!reward) return <span className="sp-reward-bit sp-reward-bit--empty">—</span>;
  // Стиль отдельной иконки из режима правки: ключ один на ТИП награды, поэтому
  // одно движение переставляет все иконки этого типа во всех тридцати строках.
  const ico = at || (() => undefined);
  const bits = [];

  // Вехи: сундук / снаряжение / герой — крупной картинкой с подписью, а не
  // голым числом (в макете дни 1, 10, 20 и 30 выделены именно так).
  const chest = reward.chest || null;
  const gear = reward.gearChoice || reward.gear || null;
  const hero = reward.heroChoice || reward.hero || null;
  // Подпись — только редкость: что это герой, а что снаряжение, видно по
  // картинке, а «легендарный герой на выбор» в ячейку шириной в четверть
  // экрана не помещается и лезет на соседние.
  const BIG = [
    chest && { id: 'chest', src: CHEST_ART[chest] || CHEST_ART.rare, rarity: chest },
    gear && { id: 'gear', src: '/images/season-pass/reward-gear.webp', rarity: gear },
    hero && { id: 'hero', src: '/images/season-pass/reward-hero.webp', rarity: hero },
  ].filter(Boolean);
  for (const big of BIG) {
    bits.push(
      <span key={big.id} className="sp-reward-bit sp-reward-bit--big" style={{ '--r': RARITY_COLOR[big.rarity] || RARITY_COLOR.rare }}>
        <img
          className="sp-reward-chest"
          data-edit-key={`pass.icon.${big.id}`}
          data-edit-inline=""
          style={ico(`icon.${big.id}`)}
          src={big.src}
          alt=""
          aria-hidden
        />
        <em className="sp-reward-bit__label">{t(`seasonPass.rarity_${big.rarity}`)}</em>
      </span>,
    );
  }

  // Подпись ставим там, где число без неё не читается: рубины, карты, пыль.
  // У золота, дерева, камня, железа и алмазов иконка говорит сама за себя.
  const RES_ROWS = [
    { key: 'gold', icon: 'gold', label: false },
    { key: 'wood', icon: 'wood', label: false },
    { key: 'stone', icon: 'stone', label: false },
    { key: 'iron', icon: 'iron', label: false },
    { key: 'crystals', icon: 'crystals', label: false },
    { key: 'bloodRubies', icon: 'bloodRubies', label: true },
  ];
  for (const row of RES_ROWS) {
    if (!reward[row.key]) continue;
    bits.push(
      <span key={row.key} className="sp-reward-bit">
        <span className="sp-reward-ico" data-edit-key={`pass.icon.${row.key}`} data-edit-inline="" style={ico(`icon.${row.key}`)}>
          <ResourceIcon type={row.icon} size="xs" className="sp-reward-icon" />
        </span>
        <b>{fmt(reward[row.key])}</b>
        {row.label && <em className="sp-reward-bit__label">{t(`seasonPass.label_${row.key}`)}</em>}
      </span>,
    );
  }
  if (reward.summonCards) {
    // Бесплатная дорожка выдаёт карты золотого алтаря — жёлтые, платные — красные.
    const cardSrc = track === 'free'
      ? '/images/season-pass/reward-summon-cards-gold.webp'
      : '/images/season-pass/reward-summon-cards.webp';
    bits.push(
      <span key="sc" className="sp-reward-bit">
        <img className="sp-reward-emoji" data-edit-key="pass.icon.cards" data-edit-inline="" style={ico('icon.cards')} src={cardSrc} alt="" aria-hidden />
        <b>{reward.summonCards}</b>
        <em className="sp-reward-bit__label">{t('seasonPass.label_summonCards')}</em>
      </span>,
    );
  }
  if (reward.heroDust) {
    bits.push(
      <span key="hd" className="sp-reward-bit">
        <img className="sp-reward-emoji" data-edit-key="pass.icon.dust" data-edit-inline="" style={ico('icon.dust')} src="/images/season-pass/reward-hero-dust.webp" alt="" aria-hidden />
        <b>{reward.heroDust}</b>
        <em className="sp-reward-bit__label">{t('seasonPass.label_heroDust')}</em>
      </span>,
    );
  }
  return <>{bits}</>;
}

const PASS_USD_PRICE = { gold: 10, diamond: 30 };

export default function SeasonPassModal({ userId, resources, onClose, onUserUpdate, navigate }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  const [sp, setSp] = useState(null);
  const [passPrices, setPassPrices] = useState(null); // { gold, diamond } из каталога магазина
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [flash, setFlash] = useState(null); // {day, track}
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
  // При открытии показываем текущий день по центру окна: рамки строк рисует
  // CSS, поэтому привязываться к четвёртой строке фона больше не нужно.
  // Список листается целиком: игрок должен видеть, какие награды впереди.
  // Подсветка привязана к СТРОКЕ текущего дня и едет вместе с ней при
  // прокрутке (просьба владельца: «если день 15 — свечение на 15»).
  const visibleLevels = sp?.levels || [];

  useEffect(() => {
    if (!sp || !gridRef.current) return;
    const list = gridRef.current;
    const el = list.querySelector('.sp-lrow.is-current');
    if (el) list.scrollTop = Math.max(0, el.offsetTop - (list.clientHeight - el.clientHeight) / 2);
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
                <span className="sp-reward-ico" data-edit-key="pass.icon.topRes" data-edit-inline="" style={editor.styleFor('pass.icon.topRes', undefined)}>
                  <ResourceIcon type={res} size="sm" />
                </span>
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
                      <img className="sp-stage__tier-art" data-edit-key="pass.icon.tierArt" data-edit-inline="" style={editor.styleFor('pass.icon.tierArt', undefined)} src={tr.art} alt="" aria-hidden />
                      <span className="sp-stage__tier-name">{tr.label}</span>
                      {tr.key !== 'free' && (
                        <b className="sp-stage__tier-price">{owned ? `✓ ${t('seasonPass.active')}` : `$${price}`}</b>
                      )}
                      {tr.key === 'diamond' && (
                        <span className="sp-stage__tier-flag" data-edit-key="pass.bestFlag" style={editor.styleFor('pass.bestFlag', undefined)}>
                          {t('seasonPass.bestChoice')}
                        </span>
                      )}
                      {tr.key === 'diamond' && !owned && (
                        <span className="sp-stage__tier-perks">
                          {/* Числа рубинов тут не пишем: они менялись каждой
                              правкой таблицы и врали (просьба владельца). */}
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
                      <span className="sp-lrow__badge" data-edit-key="pass.icon.dayBadge" data-edit-inline="" style={editor.styleFor('pass.icon.dayBadge', undefined)}>{row.level}</span>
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
                            <RewardBits reward={cell.reward} track={tr.key} at={(k) => editor.styleFor(`pass.${k}`, undefined)} />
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
