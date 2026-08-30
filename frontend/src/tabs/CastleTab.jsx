import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { sceneBackgroundStyle } from '../constants/sceneBackgrounds';
import { assetUrl, uiAsset, buildingAsset, materialAsset, amuletAsset } from '../utils/imageAssets';
import { TAB_ICONS } from '../constants/tabIcons';
import NavIcon from '../components/NavIcon';
import ResourceIcon from '../components/ResourceIcon';
import ResourceRewardLine from '../components/ResourceRewardLine';
import SkillIcon from '../components/SkillIcon';
import EquipSprite from '../components/EquipSprite';
import GameButton from '../components/GameButton';
import LazyImg from '../components/LazyImg';
import StarRow from '../components/StarRow';
import { HelpButton, InfoTip, useInfo } from '../components/InfoTooltip';
import SummonOddsTable from '../components/SummonOddsTable';
import BattleTeamPowerPanel from '../components/BattleTeamPowerPanel';
import PvpSeasonPanel from '../components/PvpSeasonPanel';
import DisabledCtaHint, {
  pveFightDisabledReason,
  pvpFightDisabledReason,
  towerFightDisabledReason,
  altarSummonDisabledReason,
  altarGoldSummonDisabledReason,
} from '../components/DisabledCtaHint';
import { resolveBackpackItemDisplay, legacyBackpackFromItems, CHEST_META, equipImageSrc } from '../utils/backpackItems';
import { amuletName, amuletDesc, amuletBonus } from '../utils/equipText';
import {
  HEROES_CATALOG, HERO_LOCAL, heroThumbSrc, heroCodexPortraitSrc, heroCardThumbSrc, heroArenaStanceSrc,
  heroCodexPortraitStyle, heroCodexFrameClass, catalogCodexFrameClass, normalizeHeroRarity, rarityFrameClass,
  resolveLordAvatar, resolveLordAvatarTemplateId,
} from '../data/heroesCatalog';
import {
  formatHeroHp, heroMaxHpDisplay, resolveCombatProfile, formatCombatStat, COMBAT_STAT_ORDER, COMBAT_STAT_META,
} from '../utils/heroDisplay';
import { skillStatChips, formatSkillStatsLine } from '../utils/skillStats';
import {
  EXPERTISE_MAX_PER_STAT, EXPERTISE_STAT_ORDER, expertiseCostFor,
  expertiseStatMeta, formatExpertiseCost, expertiseResetCrystalCost,
} from '../utils/expertiseConfig';
import { useConfirm } from '../components/ConfirmDialog';
import HubSquadCard from '../components/HubSquadCard';
import IsoTownMap from '../components/IsoTownMap';
import ResourceBar from '../components/ResourceBar';
import TabTitleRow from '../components/TabTitleRow';
import TorchFlames from '../components/TorchFlames';
import HeroCard from '../components/HeroCard';
import SummonReveal from '../components/SummonReveal';
import {
  fmt,
  fmtIncPerSec,
  buildResourceRows,
  castleUpgradeCostDisplay,
  buildingUpgradeCostDisplay,
  bossImageForFloor,
  floorPreviewImage,
  isLockedFloor,
  heroMatchesCodexFilter,
  WORLDS,
  PATH_POSITIONS,
  TOWER_VISIBLE_RANGE,
  PVE_FLOOR_VISIBLE,
  BOSS_FLOOR_IMAGES,
  CASTLE_BUILDINGS,
  MAP_W,
  MAP_H,
  CASTLE_ROOMS,
  SUMMON_COST,
  GOLD_SUMMON_COST,
  DEFAULT_GOLD_SUMMON_PITY_MAX,
  SUMMON_PITY_MAX,
  ALTAR_CRYSTAL_PORTRAIT, ALTAR_GOLD_PORTRAIT,
  STAT_MAX,
  STAT_COLOR,
  HERO_CODEX_FILTERS,
  RARITY_STYLES,
  RARITY_LABEL,
  CDX_STAT_MAX,
  CDX_STAT_CLR,
  CDX_STAT_ICON,
  CDX_STAT_NAME,
  CASTLE_UPGRADES,
  DISPLAY_SLOTS,
  TREE_POSITIONS,
  layeredSceneBgStyle,
  RES_ICON_PATHS,
  HOME_FLOAT_ACTIONS,
  requiredCastleLevelForBuilding,
  requiredCastleLevelForDisplaySlot,
} from '../app/gameUiShared';

const HeroCodex = lazy(() => import('./HeroesTab').then((mod) => ({ default: mod.HeroCodex })));

const BattleScene = lazy(() => import('../components/BattleScene'));
const LazyHomeHubAtmosphere = lazy(() => import('../components/HomeHubAtmosphere'));

// Босс дня (1.8.1) открывается с 3 уровня Лорда — как рейтинг (NAV_TABS).
export const DAILY_BOSS_UNLOCK_LEVEL = 3;
// Арт кнопки на хабе — готовая стойка босса (новый арт не генерируем).
export const DAILY_BOSS_BTN_ART = '/images/monsters/battle-stance/boss_gravemaw_colossus.webp';
// Вход в обменник — тот же осколок, что служит там валютой.
export const BOSS_SHOP_BTN_ART = materialAsset('world_boss_shard');

/** Подпись текущих акций: неделя легендарок + сутки мификов (или без них). */
function offerSignature(user) {
  const st = user?.offerState;
  if (!st) return '';
  return `w${st.weekId}:d${st.mythicDayId ?? '-'}`;
}

function offerSeenKey(user) {
  return `aob_offer_seen_${user?.id || 'guest'}`;
}

function readOfferSeen(user) {
  try { return localStorage.getItem(offerSeenKey(user)) || ''; } catch { return ''; }
}

export function CastleHubScreen({
  // Длительность стройки считает СЕРВЕР (publicBuildingUpgrades). Карта города
  // держала собственную копию формулы, и она отстала: игроку обещали 27м 9с,
  // а строилось 3ч 56м. Та же болезнь, что уже была у бонусов замка.
  buildingUpgrades,
  onNavigate,
  onNavigateTo,
  progressGoals,
  onDailyClaimOpen,
  onQuestClaim,
  claimingQuestId,
  lordLevel,
  lordNick,
  lord,
  lordAvatarSrc,
  resources,
  income,
  heroes,
  activeSquad,
  onOpenMail,
  mailSummary,
  socialSummary,
  onOpenSeasonPass,
  seasonPass,
  user,
  userId,
  solana,
  onUserUpdate,
  onLockedNav,
  power = 0,
  vip,
  vipNotify = false,
  pveTier = 0,
}) {
  const { t } = useI18n();
  const squadHeroes = activeSquad.map((uid) => heroes.find((h) => h.uid === uid) || null);
  const [hubSquadsCollapsed, setHubSquadsCollapsed] = useState(true);
  // Значок «новое» у раздела «Оффер» (1.9.37): сервер присылает подпись текущих
  // акций, а мы помним последнюю просмотренную. Сменилась неделя или включили
  // акцию — подпись другая, значок вернулся.
  const [offerSeen, setOfferSeen] = useState(() => readOfferSeen(user));
  const offerSig = offerSignature(user);
  const offerIsNew = Boolean(offerSig) && offerSig !== offerSeen;
  const markOfferSeen = useCallback((u) => {
    const sig = offerSignature(u);
    if (!sig) return;
    setOfferSeen(sig);
    try { localStorage.setItem(offerSeenKey(u), sig); } catch { /* приватный режим */ }
  }, []);

  // ── Раскладка оверлеев хаба ──
  // Fixed-процентные позиции сломались на телефонах (другое соотношение
  // сторон): рейтинг, пасс и отряд «слетали». Теперь рейтинг — чип в ряду
  // валют, пасс и отряд — обычный поток правой колонки. Fixed остался только
  // у кошелька (слева по центру, одинаково на всех экранах).
  const HUB_LAYOUT = {
    wallet: { scale: 0.8, x: 7.1, y: 58.2 },
  };
  const hubProps = (key, baseClass = '') => {
    const o = HUB_LAYOUT[key];
    return {
      className: baseClass || undefined,
      style: o ? {
        position: 'fixed',
        left: `${o.x}%`,
        top: `${o.y}%`,
        right: 'auto',
        bottom: 'auto',
        margin: 0,
        transform: `translate(-50%, -50%) scale(${o.scale || 1})`,
        zIndex: 40,
      } : undefined,
    };
  };

  function heroStatus(hero) {
    if (activeSquad.includes(hero.uid)) return t('hub.heroInSquad');
    return t('hub.heroInCastle');
  }

  return (
    <div className="castle-hub">
      {/* 1.4: изометрическая карта города — кликабельные здания + drag-скролл */}
      <IsoTownMap
        user={user}
        userId={userId}
        buildingUpgrades={buildingUpgrades}
        resources={resources}
        onNavigate={onNavigate}
        onNavigateTo={onNavigateTo}
        onUserUpdate={onUserUpdate}
      />
      {/* Атмосферу с двумя жаровнями убрали: они были рассчитаны на старый
          статичный фон и на изо-карте горели посреди пустой земли. Огни и так
          нарисованы в самом арте карты. */}
      <div className="castle-hub__vignette" aria-hidden />

      <header className="castle-hub__top castle-hub__top--v2">
        {/* Ряд 1 — сырьё во всю ширину самого верха: золото/дерево/камень/руда */}
        <div className="hub-strip hub-strip--res">
          {['gold', 'wood', 'stone', 'iron'].map((k) => {
            // income приходит в секунду — на плашке показываем привычный «в час»
            const perHour = Math.round((income?.[k] || 0) * 3600);
            return (
              <span key={k} className="hub-chip">
                <span className="hub-chip__icon"><ResourceIcon type={k} size="sm" /></span>
                <span className="hub-chip__col">
                  <b className="hub-chip__val">{fmt(resources?.[k] || 0)}</b>
                  {perHour > 0 && <em className="hub-chip__rate">+{fmt(perHour)}{t('common.perHourShort')}</em>}
                </span>
              </span>
            );
          })}
        </div>

        {/* Ряд 2 — круглый аватар без рамки-карточки + премиум-валюты и очки замка */}
        <div className="hub-row2">
          <button
            type="button"
            className="hub-avatar"
            onClick={() => onNavigate('profile')}
            aria-label={t('hub.profile')}
          >
            <img className="hub-avatar__img" src={lordAvatarSrc} alt="" />
            <span className="hub-avatar__lvl">{lordLevel}</span>
          </button>
          <div className="hub-row2__right">
            {/* Премиум-валюты: «+» ведёт в магазин, как в референсных градостроях.
                1.9.37: алмазы вернулись на главную — без них игрок не видел свой
                баланс там, где его чаще всего и проверяют. */}
            <span className="hub-chip hub-chip--prem">
              <span className="hub-chip__icon"><ResourceIcon type="crystals" size="sm" /></span>
              <b className="hub-chip__val">{fmt(resources?.crystals || 0)}</b>
              <button
                type="button"
                className="hub-chip__plus"
                onClick={() => onNavigate('shop')}
                aria-label={t('hub.buyCrystals')}
              >+</button>
            </span>
            <span className="hub-chip hub-chip--prem">
              <span className="hub-chip__icon"><ResourceIcon type="bloodRubies" size="sm" /></span>
              <b className="hub-chip__val">{fmt(user?.bloodRubies || 0)}</b>
              <button
                type="button"
                className="hub-chip__plus"
                onClick={() => onNavigate('shop')}
                aria-label={t('hub.buyRubies')}
              >+</button>
            </span>
            {/* Очки замка — третьим чипом в том же ряду: не «слетает» на мобиле */}
            <span className="hub-chip hub-chip--prem hub-chip--prosperity" title={t('hub.prosperity')}>
              <span className="hub-chip__icon"><img className="hub-prosperity__icon" src={TAB_ICONS.castle} alt="" /></span>
              <b className="hub-chip__val">{fmt(user?.prosperity || 0)}</b>
            </span>
          </div>
        </div>
      </header>

      <div className="castle-hub__right-col">
        {onOpenSeasonPass && (
          <button
            type="button"
            className="castle-hub__season-pass"
            onClick={onOpenSeasonPass}
            aria-label="Season Pass"
          >
            <img className="castle-hub__season-pass-ticket" src="/images/season-pass/season-pass-banner.webp" alt="" aria-hidden />
            <span className="castle-hub__season-pass-body">
              <span className="castle-hub__season-pass-title">Season Pass</span>
              <span className="castle-hub__season-pass-day">
                {seasonPass ? t('castle.seasonPass.day', { current: seasonPass.currentDay, total: seasonPass.totalDays }) : t('castle.seasonPass.rewards')}
              </span>
            </span>
            {seasonPass?.unclaimedCount > 0 && (
              <span className="castle-hub__season-pass-badge">{seasonPass.unclaimedCount}</span>
            )}
          </button>
        )}

        {/* Три отряда: лидер + мощь, как в референсных градостроях.
            Кнопка-стрелка прячет отряды 2–3. */}
        <aside className="castle-hub__squad-panel castle-hub__squad-panel--v2" data-testid="hub-squad-panel">
          {(hubSquadsCollapsed ? [0] : [0, 1, 2]).map((i) => {
            const uids = user?.squads?.[i] || (i === 0 ? activeSquad.filter(Boolean) : []);
            const leader = uids[0] ? heroes.find((h) => h.uid === uids[0]) : null;
            return (
              <button key={i} type="button" className="hub-squad-row" onClick={() => onNavigate('heroes')}>
                <span className="hub-squad-row__avatar">
                  {leader ? (
                    <img src={heroCodexPortraitSrc(leader)} alt="" onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
                  ) : (
                    <span className="hub-squad-row__q">?</span>
                  )}
                  {/* Номер отряда — угловой шеврон на квадратной рамке */}
                  <i className="hub-squad-row__idx">{i + 1}</i>
                </span>
                <span className="hub-squad-row__meta" title={`${t('heroes.squadTab', { n: i + 1 })} · ${uids.length}/3`}>
                  {/* Мощь ЭТОГО отряда (squadPowers[i], единая шкала сервера);
                      аккаунтный power — только фолбэк для боевого отряда 1. */}
                  <b><img className="hub-squad-row__pw-icon" src="/images/rating/icons/mode-power.webp" alt="" aria-hidden />{fmt(user?.squadPowers?.[i] || (i === 0 ? power : 0) || 0)}</b>
                  <span className="hub-squad-row__bar"><i style={{ width: uids.length ? '100%' : '0%' }} /></span>
                </span>
              </button>
            );
          })}
          <button
            type="button"
            className="hub-squad-collapse"
            onClick={() => setHubSquadsCollapsed((v) => !v)}
            aria-label={hubSquadsCollapsed ? t('heroes.showSquads') : t('heroes.hideSquads')}
          >
            {hubSquadsCollapsed ? '▾' : '▴'}
          </button>
        </aside>
      </div>

      <nav {...hubProps('wallet', 'castle-hub__side-left')}>
        {/* «Замок» убран: здание открывается прямо с карты. */}
        {/* Босс дня (1.8.1) — над кошельком; до 3 уровня Лорда — замок и SoonModal. */}
        {(() => {
          const bossLocked = (lordLevel || 1) < DAILY_BOSS_UNLOCK_LEVEL;
          return (
            <button
              type="button"
              className={`castle-hub__side-btn${bossLocked ? ' castle-hub__side-btn--locked' : ''}`}
              onClick={() => (bossLocked
                ? onLockedNav?.(t('hub.navLocked', { tab: t('hub.worldBoss'), level: DAILY_BOSS_UNLOCK_LEVEL }))
                : onNavigate('worldBoss'))}
              data-testid="hub-daily-boss-btn"
            >
              <span className="castle-hub__side-icon-wrap castle-hub__side-icon-wrap--daily-boss">
                <img className="castle-hub__side-img" src={DAILY_BOSS_BTN_ART} alt="" />
                {bossLocked && <span className="castle-hub__side-lock" aria-hidden>🔒</span>}
              </span>
              <span className="castle-hub__side-label">{t('hub.worldBoss')}</span>
            </button>
          );
        })()}
        {/* Строителей в боковой колонке хаба НЕТ (решение владельца 2.0.9):
            комната открывается вкладкой изнутри замка, рядом с Витриной, и
            дублировать вход на главной незачем — колонка и так плотная. */}
        {/* Обменник осколков (1.9.65) — под мировым боссом: осколки падают там,
            тратятся здесь, и путь между ними должен быть в один шаг. */}
        <button
          type="button"
          className="castle-hub__side-btn"
          onClick={() => onNavigate('bossShop')}
          data-testid="hub-boss-shop-btn"
        >
          <span className="castle-hub__side-icon-wrap castle-hub__side-icon-wrap--boss-shop">
            <img className="castle-hub__side-img" src={BOSS_SHOP_BTN_ART} alt="" />
          </span>
          <span className="castle-hub__side-label">{t('hub.bossShop')}</span>
        </button>
        {/* 1.9.89: кошелёк уехал во вкладку Базара («Магазин» → «Кошелёк»).
            Деньги должны лежать там же, где покупки, а у крепости было четыре
            кнопки в столбик — по одной на каждый отдельный экран. */}
        <button
          type="button"
          className="castle-hub__side-btn"
          onClick={() => { markOfferSeen(user); onNavigate('offer'); }}
          data-testid="hub-offer-btn"
        >
          {/* «NEW» ведёт себя как +1 у почты и событий: появляется, когда в
              разделе что-то новое (сменилась неделя или включили акцию), и
              гаснет, как только игрок туда зашёл. Значок висит НАД иконкой и
              вне круглой оправы: у неё overflow: hidden, внутри его срезало. */}
          {offerIsNew && <span className="castle-hub__new-badge">NEW</span>}
          <span className="castle-hub__side-icon-wrap">
            <NavIcon src="/images/ui/offer/limited-offer.svg" alt="" />
          </span>
          <span className="castle-hub__side-label">{t('hub.offer')}</span>
        </button>
      </nav>

      {/* CTA «В бой» убрана: вход в бой — через арену на карте. */}

      <div className="castle-hub__float-actions">
        {HOME_FLOAT_ACTIONS.map((action) => (
          <div key={action.key} {...hubProps(action.key, 'castle-hub__float-wrap')}>
            <button
              type="button"
              className="castle-hub__float-btn"
              onClick={() => (action.key === 'mail' ? onOpenMail() : onNavigate(action.key))}
              title={t(`hub.${action.key}`)}
              aria-label={t(`hub.${action.key}`)}
            >
              <span className="castle-hub__float-icon">
                {action.img ? <NavIcon src={action.img} alt="" /> : action.icon}
              </span>
              {action.key === 'events' && (() => {
                const n = (user?.dailyQuests || []).filter((q) => q.claimable && !q.claimed).length;
                return n > 0 ? <span className="castle-hub__mail-badge">+{Math.min(9, n)}</span> : null;
              })()}
              {action.key === 'mail' && (() => {
                const mailN = (mailSummary?.unreadCount || 0) + (mailSummary?.claimableCount || 0);
                const socialN = (socialSummary?.requests || 0) + (socialSummary?.unreadDm || 0);
                const total = mailN + socialN;
                return total > 0 ? <span className="castle-hub__mail-badge">{Math.min(99, total)}</span> : null;
              })()}
            </button>
            <span className="castle-hub__float-caption">{t(`hub.${action.key}`)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
export function CastleMapBuilding({ building, onClick, expeditionReady }) {
  const { t } = useI18n();
  const [pressed, setPressed] = useState(false);
  const isBeacon = building.id === 'beacon';
  const buildingName = building.nameKey ? t(building.nameKey) : building.name;

  return (
    <button
      className={`map-building ${pressed ? 'map-building-pressed' : ''} ${isBeacon && expeditionReady ? 'map-building-ready' : ''}`}
      style={{
        left: building.x, top: building.y,
        width: building.w, height: building.h,
        '--bld-glow': building.glow,
      }}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => { setPressed(false); onClick(building); }}
      onPointerLeave={() => setPressed(false)}
    >
      {/* Тень под зданием */}
      <div className="map-bld-shadow" />

      {/* Изображение здания */}
      <div className="map-bld-img">
        <img
          src={building.img}
          alt={buildingName}
          onError={e => { e.target.style.display = 'none'; e.target.nextSibling.style.display = 'flex'; }}
        />
        {/* Fallback если нет картинки */}
        <div className="map-bld-fallback" style={{ display: 'none' }}>
          <span>{building.icon}</span>
        </div>
      </div>

      {/* Бейдж действия */}
      {building.badge && (
        <div className="map-bld-badge">{building.badge}</div>
      )}

      {/* Надпись */}
      <div className="map-bld-label">
        <span className="map-bld-name">{buildingName}</span>
      </div>

      {/* Пульс если экспедиция готова */}
      {isBeacon && expeditionReady && (
        <div className="map-bld-pulse" />
      )}
    </button>
  );
}

// ============================================================
//  ЗАМОК — Улучшения зданий + Витрина существ
// ============================================================

export function QueueTimer({ finishAt, label, onSpeedup, resources }) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [secLeft, setSecLeft] = useState(Math.max(0, Math.round((finishAt - Date.now())/1000)));

  useEffect(() => {
    const t = setInterval(() => {
      setSecLeft(Math.max(0, Math.round((finishAt - Date.now())/1000)));
    }, 1000);
    return () => clearInterval(t);
  }, [finishAt]);

  const h = Math.floor(secLeft / 3600);
  const m = Math.floor((secLeft % 3600) / 60);
  const s = secLeft % 60;
  const timeLabel = h > 0 ? `${h}${t('common.hShort')} ${m}${t('common.mShort')}` : m > 0 ? `${m}${t('common.mShort')} ${s}${t('common.sShort')}` : `${s}${t('common.sShort')}`;
  const speedupCost = speedupCostFor(secLeft);

  return (
    <div className="queue-timer">
      <div className="queue-timer-info">
        <span className="queue-timer-label">⏳ {label}</span>
        <span className="queue-timer-time">{secLeft > 0 ? timeLabel : t('castle.queue.ready')}</span>
      </div>
      {secLeft > 0 && (
        <button
          className="queue-speedup-btn"
          disabled={(resources.crystals||0) < speedupCost}
          onClick={async () => {
            // Ускорение тратит алмазы — подтверждаем с ценой, как прочие траты.
            if (!(await confirm({ title: t('confirm.speedupTitle'), message: t('confirm.speedupMsg', { cost: speedupCost }), confirmLabel: t('confirm.speedupOk') }))) return;
            onSpeedup();
          }}
        >
          {t('castle.queue.speedup', { n: speedupCost })} <ResourceIcon type="crystals" size="xs" />
        </button>
      )}
    </div>
  );
}

// Здания, которые улучшаются прямо на карте города.
const MOVED_TO_TOWN_MAP = new Set(['gold_mine', 'sawmill', 'quarry', 'iron_mine', 'arena', 'kuznitsa']);

/**
 * Цена ускорения — ЗЕРКАЛО backend economy.speedupCost (1.9.40).
 *
 * Жалоба игрока: «время и алмазы в улучшениях показывают старое». Здесь стояла
 * линейная формула ~6💎/мин из 1.5.8, а сервер с 1.9.38 считает затухающую
 * 120 × часы^0.75. Расхождение било в обе стороны: за шестиминутное ускорение
 * клиент просил 36💎 вместо 21, а за девятичасовое — 3420💎 вместо 649.
 *
 * Копия остаётся, потому что цена пересчитывается каждую секунду по остатку
 * таймера и запросом её не покрыть. Чтобы формулы больше не разъехались, их
 * совпадение проверяет backend/tests/speedup-cost-mirror.test.js.
 */
function speedupCostFor(secondsRemaining) {
  // 2.0.9: кривая насыщается к мягкому потолку — самое долгое улучшение в игре
  // стоит 4 999💎 вместо прежних 15 583. Константа обязана совпадать с
  // SPEEDUP_SOFT_CAP в backend/economy.js (паритет стережёт тест).
  const SOFT_CAP = 6100;
  const hours = Math.max(0, Number(secondsRemaining) || 0) / 3600;
  const raw = 120 * Math.pow(hours, 0.75);
  return Math.max(10, Math.round(SOFT_CAP * (1 - Math.exp(-raw / SOFT_CAP))));
}

// 1.9.39: своей копии формулы времени здесь БОЛЬШЕ НЕТ. Была
// 60×1.35^(lvl-1) — зеркало старого бэкенда; после переработки 1.9.38 сервер
// пошёл по полосам 1.55/1.70/1.55, и надпись начала врать втрое («20 минут»
// против фактических двух часов). Цена и время приходят готовыми в
// user.buildingUpgrades — считает их тот же код, что и роут улучшения.
function fmtDurShort(sec, t) {
  const h = Math.floor(sec / 3600); const m = Math.floor((sec % 3600) / 60); const s = sec % 60;
  if (h > 0) return `${h}${t('common.hShort')} ${m}${t('common.mShort')}`;
  if (m > 0) return `${m}${t('common.mShort')} ${s}${t('common.sShort')}`;
  return `${s}${t('common.sShort')}`;
}

export function CastleUpgradesSection({ buildings, resources, onUpgrade, castleLevel, constructionDiscount, constructionQueue, onSpeedupConstruction, onGoCastleUpgrade, buildingUpgrades }) {
  const { t } = useI18n();
  const confirm = useConfirm();

  return (
    <div className="cu-list">
      {constructionQueue?.type === 'building' && (
        <QueueTimer
          finishAt={constructionQueue.finishAt}
          label={t('castle.build.constructing', { name: (() => { const u = CASTLE_UPGRADES.find(x=>x.id===constructionQueue.key); return u ? (u.nameKey ? t(u.nameKey) : u.name) : constructionQueue.key; })() })}
          onSpeedup={onSpeedupConstruction}
          resources={resources}
        />
      )}
      {constructionQueue?.type === 'castle' && (
        <p className="cds-hint">{t('castle.build.castleBusy')}</p>
      )}
      {/* Ресурсные здания и арена переехали на карту города — в этой вкладке
          остаются только те, которых на карте нет. */}
      {CASTLE_UPGRADES.filter((u) => !MOVED_TO_TOWN_MAP.has(u.id)).map(upg => {
        const lvl  = buildings[upg.id]?.level || 1;
        // Сервер прислал готовые цену и время (скидки уже учтены). Фолбэк на
        // старую копию оставлен только для ответов старого сервера.
        const srv = buildingUpgrades?.[upg.id] || null;
        const cost = srv
          ? Math.round(Number(srv.cost?.[upg.resource]) || 0)
          : Math.round(buildingUpgradeCostDisplay(lvl, upg.id) * (1 - (constructionDiscount || 0)));
        // Зачёркнутая цена ДО скидки. Сервер отдаёт только итог со скидкой
        // (server.js publicBuildingUpgrades: cost = base * (1 - totalDiscount)),
        // поэтому базу восстанавливаем делением на известную клиенту скидку
        // исследования «Строительство» (research.construction * 0.05).
        const rawCost = constructionDiscount > 0
          ? Math.round(cost / (1 - constructionDiscount))
          : cost;
        const maxed = lvl >= 20;
        const gated = (castleLevel || 1) < requiredCastleLevelForBuilding(lvl);
        const busy  = !!constructionQueue;
        const canAfford = !gated && !busy && (resources[upg.resource] || 0) >= cost;

        return (
          <div key={upg.id} className="cu-card" style={{ '--cu-color': upg.color }}>
            <div className="cu-card-left">
              <div className="cu-icon-wrap">
                {upg.img ? (
                  <img className="cu-icon cu-icon--image" src={upg.img} alt="" />
                ) : (
                  <span className="cu-icon">{upg.icon}</span>
                )}
                <span className="cu-lvl-badge">{t('common.lvlShort', { n: lvl })}</span>
              </div>
              <div className="cu-info">
                <p className="cu-name">{upg.nameKey ? t(upg.nameKey) : upg.name}</p>
                <p className="cu-desc">{upg.descKey ? t(upg.descKey) : upg.desc}</p>
                <p className="cu-bonus">{upg.bonusKey ? t(upg.bonusKey, upg.bonusParams(lvl)) : upg.bonus(lvl)}</p>
              </div>
            </div>
            <div className="cu-right">
              {/* Прогресс-бар уровня */}
              <div className="cu-progress">
                <div className="cu-progress-fill" style={{ width:`${(lvl/20)*100}%`, background: upg.color }} />
              </div>
              {maxed ? (
                <span className="cu-maxed">{t('common.max')}</span>
              ) : gated ? (
                <button
                  type="button"
                  className="cu-gated cu-gated-btn"
                  onClick={() => onGoCastleUpgrade?.(requiredCastleLevelForBuilding(lvl))}
                >
                  {t('castle.build.needCastle', { n: requiredCastleLevelForBuilding(lvl) })}
                </button>
              ) : (
                <button
                  className={`cu-btn ${canAfford ? 'cu-btn-active' : 'cu-btn-locked'}`}
                  onClick={async () => {
                    if (!canAfford) return;
                    const dur = Number(srv?.durationSec) || 0;
                    const ok = await confirm({
                      title: t('confirm.buildUpgradeTitle'),
                      message: t('confirm.buildUpgradeMsg', {
                        cost: fmt(cost),
                        res: t(`resources.${upg.resource}`),
                        time: fmtDurShort(dur, t),
                        speedup: speedupCostFor(dur),
                      }),
                      confirmLabel: t('confirm.buildUpgradeOk'),
                    });
                    if (ok) onUpgrade(upg.id);
                  }}
                  disabled={!canAfford}
                >
                  <NavIcon src={RES_ICON_PATHS[upg.resource]} alt="" className="cu-btn__res-icon" />
                  {fmt(cost)}
                  {constructionDiscount > 0 && rawCost !== cost && (
                    <s className="cu-cost-orig"> {fmt(rawCost)}</s>
                  )}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CastleDisplaySection({ heroes, displaySlots, onAssign, castleLevel, displayInfo }) {
  const { t } = useI18n();
  const [pickingSlot, setPickingSlot] = useState(null);
  // 1.9.73: делитель, множители редкости, комплект и лимит считает СЕРВЕР
  // (publicDisplayInfo). Раньше здесь жили копии этих формул, и после каждой
  // правки баланса витрина показывала не то, что давала на самом деле.
  // Значения ниже — фолбэк на случай старого снапшота профиля.
  const DISPLAY_BONUS_DIVISOR = displayInfo?.divisor ?? 10;
  const rarityMultTable = displayInfo?.rarityMult || null;
  const unlockedCount = displayInfo?.unlockedSlots
    ?? (castleLevel >= 13 ? 6 : castleLevel >= 10 ? 5 : castleLevel >= 7 ? 4 : castleLevel >= 4 ? 3 : 2);

  // 1.9.40 (жалоба владельца: «проценты большие»): значение НЕ процент.
  // Витрина даёт ПЛОСКУЮ прибавку floor(стат / 10) к соответствующему стату
  // всего отряда, а интерфейс печатал её со знаком «%» — герой с выносливостью
  // 580 показывался как «+58%», хотя на деле это +58 единиц, то есть около
  // +10% к отряду. Знак процента убран, осталось честное число.
  function heroRarityMult(hero) {
    if (!rarityMultTable) return 1;
    return rarityMultTable[String(hero?.rarity || '').toLowerCase()] ?? 1;
  }

  function getBoostValue(slotDef, heroUid) {
    if (!heroUid) return 0;
    const hero = heroes.find(h => h.uid === heroUid);
    if (!hero) return 0;
    const stat = (hero.stats || {})[slotDef.boost] || 0;
    // 1.9.73: редкость множит вклад слота — так же, как на сервере.
    return Math.floor((stat / DISPLAY_BONUS_DIVISOR) * heroRarityMult(hero));
  }

  // 1.9.73: выставить можно столько героев, сколько открыто слотов — раньше
  // предел был жёстко два, и открытие пятого-шестого слота ничего не давало.
  const DISPLAY_MAX = displayInfo?.heroLimit ?? unlockedCount;
  /**
   * Считаем ТОЛЬКО то, что игрок видит: слот открыт по уровню замка и герой в
   * нём реально есть в коллекции (2.0.27, жалоба игрока AuroKai «снял героев и
   * не могу поставить обратно, список не открывается»).
   *
   * Раньше считались все записи подряд. После сброса замок откатывается к
   * первому, а мифики удаляются — в displaySlots оставались записи для
   * ЗАКРЫТЫХ слотов и мёртвых героев. Счётчик показывал «4/3», atLimit
   * становился true, пустые слоты уходили в disabled — и окно выбора героя не
   * открывалось вовсе. Снять «лишних» было нельзя: их нет на экране.
   *
   * Сервер такие записи теперь чистит сам (ensureDisplaySlots), но считать
   * видимое — правильнее в любом случае: цифра на экране обязана совпадать с
   * тем, что под ней нарисовано.
   */
  const visibleSlotIds = new Set(DISPLAY_SLOTS.slice(0, unlockedCount).map((s) => s.id));
  const placedCount = Object.entries(displaySlots)
    .filter(([slotId, uid]) => uid && visibleSlotIds.has(slotId) && heroes.some((h) => h.uid === uid))
    .length;
  const atLimit = placedCount >= DISPLAY_MAX;
  const sameElementActive = !!displayInfo?.sameElementActive;
  const sameElementPct = Math.round((displayInfo?.sameElementBonus || 0) * 100);

  return (
    <div className="cds-wrap">
      <p className="cds-hint">{t('castle.display.hint')}</p>
      <p className="cds-limit">{t('castle.display.limit', { placed: placedCount, max: DISPLAY_MAX })}</p>
      <p className="cds-rule">{t('castle.display.rarityRule')}</p>
      {sameElementPct > 0 && (
        <p className={`cds-rule${sameElementActive ? ' cds-rule--on' : ''}`}>
          {sameElementActive
            ? t('castle.display.setActive', { pct: sameElementPct })
            : t('castle.display.setHint', { pct: sameElementPct })}
        </p>
      )}

      <div className="cds-grid">
        {DISPLAY_SLOTS.map((slot, idx) => {
          const isLocked     = idx >= unlockedCount;
          const assignedUid  = displaySlots[slot.id] || null;
          const assignedHero = heroes.find(h => h.uid === assignedUid);
          const boostVal     = getBoostValue(slot, assignedUid);
          const local        = assignedHero ? (HERO_LOCAL[assignedHero.templateId] || {}) : null;
          const portrait     = local?.portrait || null;

          if (isLocked) {
            return (
              <div key={slot.id} className="cds-slot cds-slot-locked">
                <span className="cds-slot-lock-icon">🔒</span>
                <p className="cds-slot-name">{t('castle.display.needCastle', { n: requiredCastleLevelForDisplaySlot(idx) })}</p>
              </div>
            );
          }

          // Лимит 2/2: пустые слоты неактивны, пока не снимут героя. Занятые — тапаются (снять/сменить).
          // Слот с "мёртвым" uid (assignedUid есть, assignedHero не нашёлся — герой
          // удалён/зафьюжен) НЕ блокируем никогда: сервер (ensureDisplaySlots,
          // 2.0.27) чистит такие записи на каждом свежем чтении профиля, но между
          // чтениями (тёплый инстанс отдаёт кэш без fresh) запись может ненадолго
          // повиснуть — и раньше !assignedHero считал такой слот пустым и запирал
          // его вместе с atLimit, не давая нажать "Убрать".
          const blockedByLimit = !assignedUid && atLimit;
          return (
            <button
              key={slot.id}
              className={`cds-slot ${assignedHero ? 'cds-slot-filled' : 'cds-slot-empty'}${blockedByLimit ? ' cds-slot-limited' : ''}`}
              style={{ '--slot-color': slot.color }}
              disabled={blockedByLimit}
              onClick={() => setPickingSlot(slot.id)}
            >
              {/* Иконка типа буста */}
              <div className="cds-slot-type">
                {slot.img ? <NavIcon src={slot.img} alt="" className="cds-slot-typeimg" /> : <span>{slot.icon}</span>}
              </div>

              {/* Портрет или пустое */}
              <div className="cds-slot-portrait">
                {/* Множитель редкости — пилюлей в углу (1.9.75, макет Figma). */}
                {assignedHero && heroRarityMult(assignedHero) > 1 && (
                  <b className="cds-slot-mult">×{heroRarityMult(assignedHero)}</b>
                )}
                {assignedHero ? (
                  portrait
                    ? <img src={portrait} alt={assignedHero.name} />
                    : <span className="cds-slot-emoji">{local?.element || '⚔️'}</span>
                ) : (
                  <span className="cds-slot-plus">＋</span>
                )}
              </div>

              {/* Инфо */}
              <p className="cds-slot-name">
                {assignedHero ? assignedHero.name.split(' ')[0] : (slot.nameKey ? t(slot.nameKey) : slot.name)}
              </p>
              <p className="cds-slot-desc">
                {assignedHero
                  ? (
                    <span style={{ color: slot.color }}>
                      +{boostVal} {slot.descKey ? t(slot.descKey) : slot.desc}
                    </span>
                  )
                  : <span style={{opacity:0.5}}>{slot.descKey ? t(slot.descKey) : slot.desc}</span>
                }
              </p>
            </button>
          );
        })}
      </div>

      {/* Итоговые бонусы */}
      {Object.values(displaySlots).some(Boolean) && (
        <div className="cds-total">
          <p className="cds-total-title"><ResourceIcon type="power" size="sm" /> {t('castle.display.activeBonuses')}</p>
          {DISPLAY_SLOTS.map(slot => {
            const val = getBoostValue(slot, displaySlots[slot.id]);
            if (!val) return null;
            return (
              <div key={slot.id} className="cds-total-row">
                <span className="cds-total-label">{slot.img ? <NavIcon src={slot.img} alt="" className="cds-inline-icon" /> : slot.icon} {slot.nameKey ? t(slot.nameKey) : slot.name}</span>
                <span style={{color:slot.color}}>+{val} {slot.descKey ? t(slot.descKey) : slot.desc}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Пикер героя */}
      {pickingSlot !== null && (
        <div className="sheet-overlay" onClick={() => setPickingSlot(null)}>
          <div className="sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-handle" />
            <button
              type="button"
              className="sheet-close"
              onClick={() => setPickingSlot(null)}
              aria-label={t('common.close')}
              style={{ position: 'absolute', top: 10, right: 12, background: 'none', border: 'none', color: 'var(--text-dim)', fontSize: 22, lineHeight: 1, cursor: 'pointer' }}
            >
              ✕
            </button>
            <h3 style={{fontFamily:'Cinzel',color:'var(--gold-bright)',margin:'0 0 6px',display:'inline-flex',alignItems:'center',gap:6}}>
              {(() => { const sl = DISPLAY_SLOTS.find(s=>s.id===pickingSlot); return sl?.img ? <NavIcon src={sl.img} alt="" className="cds-inline-icon" /> : sl?.icon; })()} {t('castle.display.pickHeroTitle')}
            </h3>
            <p style={{fontSize:11,color:'var(--text-dim)',margin:'0 0 12px'}}>
              {(() => { const sl = DISPLAY_SLOTS.find(s=>s.id===pickingSlot); return sl ? (sl.descKey ? t(sl.descKey) : sl.desc) : ''; })()}
            </p>
            <div className="heroes-grid" style={{maxHeight:'55vh',overflowY:'auto'}}>
              <button className="hero-card" style={{justifyContent:'center',alignItems:'center',minHeight:70}}
                onClick={() => { onAssign(pickingSlot, null); setPickingSlot(null); }}>
                <span style={{fontSize:20}}>{t('castle.display.remove')}</span>
              </button>
              {[...heroes].sort((a,b) => {
                const slot = DISPLAY_SLOTS.find(s=>s.id===pickingSlot);
                return (b.stats?.[slot?.boost]||0) - (a.stats?.[slot?.boost]||0);
              }).map(h => {
                const slot  = DISPLAY_SLOTS.find(s=>s.id===pickingSlot);
                const boost = Math.floor(((h.stats?.[slot?.boost]||0)/8));
                return (
                  <HeroCard key={h.uid} hero={h}
                    selected={Object.values(displaySlots).includes(h.uid)}
                    onClick={() => { onAssign(pickingSlot, h.uid); setPickingSlot(null); }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
//  ИССЛЕДОВАТЕЛЬСКИЙ ИНСТИТУТ
// ============================================================
export function AmuletsSection({ userId, resources, onUserUpdate, lordLevel }) {
  const { t } = useI18n();
  const [data, setData] = useState(null);
  const [msg, setMsg]   = useState('');
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const d = await api(`/api/amulets/list/${userId}`);
      setData(d);
    } catch (e) { setMsg(e.message); setLoadError(e.message); }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  async function handleUpgrade(amuletId) {
    try {
      const res = await api('/api/amulets/upgrade', { userId, amuletId, lordLevel });
      onUserUpdate(res.user);
      setMsg(t('castle.amulets.upgraded'));
      setTimeout(() => setMsg(''), 1500);
      load();
    } catch (e) { setMsg(e.message); setTimeout(() => setMsg(''), 2500); }
  }

  if (!data) {
    return (
      <div className="relics-wrap">
        {loadError ? (
          <>
            <p className="sheet-error">{loadError}</p>
            <button type="button" className="btn btn-ghost" onClick={load}>{t('common.retry')}</button>
          </>
        ) : (
          <p className="empty-text">{t('common.loading')}</p>
        )}
      </div>
    );
  }

  return (
    <div className="relics-wrap">
      <p className="cds-hint">{t('castle.amulets.hint', { n: data.maxSlots })}</p>
      <p className="amulet-slots-count">{t('castle.amulets.slotsUsed', { used: data.slotsUsed, max: data.maxSlots })}</p>
      {msg && <p className="forge-msg">{msg}</p>}
      <div className="relics-list">
        {(data.amulets || []).map(a => {
          const locked = a.level === 0 && lordLevel < a.unlockLordLevel;
          const noSlots = a.level === 0 && (data.slotsUsed + a.slots > data.maxSlots);
          return (
            <div key={a.id} className={`relic-card ${locked || noSlots ? 'relic-card-locked' : ''}`}>
              <span className="relic-icon">
                <img src={amuletAsset(a.id)} alt="" className="relic-icon__img" onError={(e) => { e.target.style.display = 'none'; }} />
              </span>
              <div className="relic-info">
                <p className="relic-name">
                  {amuletName(t, a.id, a.name)} <span className="institute-tier">{t('castle.tierShort', { level: a.level, max: a.maxLevel })}</span>
                  <span className="relic-slot-tag"> · {a.slots} {a.slots===1?t('castle.amulets.slotOne'):t('castle.amulets.slotMany')}</span>
                </p>
                <p className="relic-desc">{a.level > 0 ? amuletDesc(t, a) : t('castle.amulets.notBought')}</p>
                {a.level >= a.maxLevel && <p className="relic-bonus100">{amuletBonus(t, a.id, a.bonusAtMax)}</p>}
                {locked && <p className="relic-locked-msg">{t('castle.amulets.needLord', { n: a.unlockLordLevel })}</p>}
                {!locked && noSlots && <p className="relic-locked-msg">{t('castle.amulets.noSlots', { n: a.slots })}</p>}
              </div>
              {a.maxed ? (
                <span className="cu-maxed">{t('common.max')}</span>
              ) : (
                <button className="btn-tiny" disabled={locked || noSlots || (resources[a.costRes]||0) < a.nextCost}
                  onClick={() => handleUpgrade(a.id)}>
                  <ResourceIcon type={a.costRes} size="xs" /> {fmt(a.nextCost)}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Институт (1.9.71, решение владельца): раздел закрыт целиком — «убери всё, что
 * там есть, и напиши скоро».
 *
 * Уже купленные исследования НЕ сбрасываются и продолжают давать бонусы: закрыт
 * только экран покупки, как это было сделано с амулетами в 1.9.67. Открыть
 * обратно — снять флаг ниже, вся прежняя разметка лежит рядом нетронутой.
 */
const INSTITUTE_CLOSED = true;

export function InstituteSection({ userId, resources, onUserUpdate, researchQueue, onSpeedupResearch, onGoCastleUpgrade }) {
  const { t } = useI18n();
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState('');
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const d = await api(`/api/research/list/${userId}`);
      setData(d);
    } catch (e) { setMsg(e.message); setLoadError(e.message); }
  }, [userId]);

  useEffect(() => { if (!INSTITUTE_CLOSED) load(); }, [load]);
  // После завершения исследования — обновить список (пока раздел закрыт, не ходим на сервер вовсе).
  useEffect(() => { if (!INSTITUTE_CLOSED && !researchQueue) load(); }, [researchQueue]);

  async function handleUpgrade(nodeId) {
    try {
      const res = await api('/api/research/upgrade', { userId, nodeId });
      onUserUpdate(res.user);
      setMsg(t('castle.institute.started'));
      setTimeout(() => setMsg(''), 1500);
      load();
    } catch (e) { setMsg(e.message); setTimeout(() => setMsg(''), 2000); }
  }

  if (INSTITUTE_CLOSED) {
    return (
      <div className="institute-wrap institute-soon">
        <p className="amulets-soon__badge">{t('soon.text')}</p>
        <p className="amulets-soon__text">{t('castle.institute.soon')}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="institute-wrap">
        {loadError ? (
          <>
            <p className="sheet-error">{loadError}</p>
            <button type="button" className="btn btn-ghost" onClick={load}>{t('common.retry')}</button>
          </>
        ) : (
          <p className="empty-text">{t('common.loading')}</p>
        )}
      </div>
    );
  }

  if (!data.unlocked) {
    return (
      <div className="institute-locked">
        <span className="institute-locked-icon">🔬</span>
        <p>{t('castle.institute.lockedLevel', { n: data.unlockCastleLevel })}</p>
        <p className="cds-hint">{t('castle.institute.lockedHint')}</p>
        {onGoCastleUpgrade && (
          <button type="button" className="btn btn-gold institute-locked-btn" onClick={onGoCastleUpgrade}>
            {t('castle.institute.upgradeCastle')}
          </button>
        )}
      </div>
    );
  }


  return (
    <div className="institute-wrap">
      <p className="cds-hint">{t('castle.institute.hint')}</p>
      {msg && <p className="forge-msg">{msg}</p>}
      {researchQueue && (
        <QueueTimer
          finishAt={researchQueue.finishAt}
          label={t('castle.institute.researching', { name: data.nodes.find(n=>n.id===researchQueue.nodeId)?.name || researchQueue.nodeId })}
          onSpeedup={onSpeedupResearch}
          resources={resources}
        />
      )}
      {(data.categories || []).map(cat => {
        const nodesInCat = (data.nodes || []).filter(n => n.category === cat.id);
        if (!nodesInCat.length) return null;
        return (
          <div key={cat.id} className="institute-category">
            <h4 className="institute-category-title">{cat.icon} {cat.name}</h4>
            <div className="institute-list">
              {nodesInCat.map(node => (
                <div key={node.id} className="institute-card">
                  <span className="institute-icon">{node.icon}</span>
                  <div className="institute-info">
                    <p className="institute-name">{node.name} <span className="institute-tier">{node.tier}/{node.maxTier}</span></p>
                    <p className="institute-desc">{node.desc}</p>
                    <p className="institute-effect">{t('castle.institute.current', { n: Math.round(node.currentEffect*100) })}</p>
                  </div>
                  {node.maxed ? (
                    <span className="cu-maxed">{t('common.max')}</span>
                  ) : (
                    <button
                      className="btn-tiny"
                      disabled={!!researchQueue || (resources[node.costRes]||0) < node.nextCost}
                      onClick={() => handleUpgrade(node.id)}
                    >
                      <ResourceIcon type={node.costRes} size="xs" /> {fmt(node.nextCost)}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Оболочка комнаты замка.
 *
 * 2.0.9: сверху появилась ПОЛОСА ВКЛАДОК по комнатам (замечание владельца:
 * «надо было сюда строителей добавить вкладку»). Раньше комнаты открывались
 * только поштучно с карты города: чтобы из Витрины попасть к Строителям, надо
 * было выйти в замок и снова искать вход. Теперь соседняя комната — в один тап.
 *
 * В полосе только настоящие комнаты: «Магазин» и «Рынок» из CASTLE_ROOMS ведут
 * в отдельные вкладки игры (у них поле navigate), и мешать их сюда нельзя —
 * переход выкинул бы игрока из замка без предупреждения.
 *
 * @param onRoom (key) => void — переключение комнаты; без него полоса не
 *   рисуется вовсе, и старые вызовы CastleRoomShell работают как прежде.
 */
export function CastleRoomShell({ titleImg, title, bg, roomKey, onBack, onRoom, castleLevel = 1, helpId, helpTitle, helpChildren, children }) {
  const { t } = useI18n();
  /**
   * В полосе ровно ДВЕ комнаты — «Витрина» и «Строители» (решение владельца).
   * Полный список из шести пунктов не влезал в ширину телефона и превращался в
   * прокручиваемую ленту, где текущая вкладка тонула среди остальных.
   */
  const ROOM_TABS = ['display', 'builders'];
  // Полоса относится только к этим двум комнатам и показывается ТОЛЬКО в них
  // (2.0.15). Раньше она рисовалась в любой комнате с onRoom — и в кузнице
  // висели «Витрина» с замком и «Строители», которых там быть не должно.
  const rooms = onRoom && ROOM_TABS.includes(roomKey)
    ? ROOM_TABS.map((key) => CASTLE_ROOMS.find((r) => r.key === key)).filter(Boolean)
    : [];
  return (
    <div className={`castle-room${roomKey ? ` castle-room--${roomKey}` : ''}`}>
      <div className="castle-room__bg" style={layeredSceneBgStyle(bg)} aria-hidden />
      {roomKey && <TorchFlames preset={roomKey} className="torch-flames--room" />}
      <div className="castle-room__overlay" aria-hidden />
      <div className="castle-room__content">
        <button type="button" className="castle-room__back" onClick={onBack}>{t('castle.backToCastle')}</button>
        {title && (
          <TabTitleRow titleImg={titleImg} title={title} helpId={helpId} helpTitle={helpTitle || title}>
            {helpChildren}
          </TabTitleRow>
        )}
        {rooms.length > 0 && (
          <nav className="castle-room__tabs" aria-label={t('castle.roomsNav')}>
            {rooms.map((room) => {
              const locked = (room.unlockCastleLevel || 1) > (castleLevel || 1);
              const label = room.labelKey ? t(room.labelKey) : room.label;
              return (
                <button
                  key={room.key}
                  type="button"
                  className={`castle-room__tab${room.key === roomKey ? ' is-active' : ''}${locked ? ' is-locked' : ''}`}
                  onClick={() => !locked && room.key !== roomKey && onRoom(room.key)}
                  disabled={locked}
                  aria-current={room.key === roomKey ? 'page' : undefined}
                  title={locked ? t('castle.roomLocked', { label, n: room.unlockCastleLevel }) : label}
                >
                  <NavIcon src={room.img} alt="" className="castle-room__tab-icon" />
                  <span className="castle-room__tab-label">{locked ? `🔒 ${label}` : label}</span>
                </button>
              );
            })}
          </nav>
        )}
        <div className="castle-room__panel">{children}</div>
      </div>
    </div>
  );
}

export function CastleTreasuryPanel({ treasury, resources, userId, onUserUpdate, onError, castleInvestment }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [batch, setBatch] = useState(2000);

  if (!treasury) return null;

  async function donate(resType) {
    if (busy) return;
    const amount = Math.floor(batch);
    const have = resources?.[resType] || 0;
    if (amount < treasury.minBatch || have < amount) return;
    setBusy(true);
    try {
      const data = await api('/api/castle/donate', { userId, resType, amount });
      onUserUpdate(data.user);
    } catch (e) {
      onError?.(e);
    }
    setBusy(false);
  }

  async function claimMilestone(milestoneId) {
    if (busy) return;
    setBusy(true);
    try {
      const data = await api('/api/castle/treasury/claim', { userId, milestoneId });
      onUserUpdate(data.user);
    } catch (e) {
      onError?.(e);
    }
    setBusy(false);
  }

  return (
    <div className="castle-treasury-card">
      <div className="castle-treasury-card__head">
        <h3 className="castle-treasury-card__title">{t('castle.treasury.title')}</h3>
        <span className="castle-treasury-card__pts">{t('castle.treasury.pointsWeek', { n: treasury.points })}</span>
      </div>
      <p className="castle-treasury-card__hint">
        {t('castle.treasury.hint', { cap: fmt(treasury.dailyCap) })}
      </p>
      <div className="castle-treasury-card__batch">
        <label className="castle-treasury-card__batch-label">{t('castle.treasury.batch')}</label>
        <input
          type="range"
          min={treasury.minBatch}
          max={10000}
          step={500}
          value={Math.min(batch, 10000)}
          onChange={(e) => setBatch(Number(e.target.value))}
        />
        <span>{fmt(batch)}</span>
      </div>
      <div className="castle-treasury-card__actions">
        <button type="button" className="btn-tiny" disabled={busy || (resources?.wood || 0) < batch} onClick={() => donate('wood')}>
          <ResourceIcon type="wood" size="xs" /> {fmt(batch)}
        </button>
        <button type="button" className="btn-tiny" disabled={busy || (resources?.stone || 0) < batch} onClick={() => donate('stone')}>
          <ResourceIcon type="stone" size="xs" /> {fmt(batch)}
        </button>
      </div>
      {castleInvestment && (
        <div className="castle-treasury-card__invest">
          {castleInvestment.active ? (
            <span>{t('castle.treasury.investActive', { pct: Math.round((castleInvestment.bonus || 0) * 1000) / 10, h: Math.ceil((castleInvestment.msRemaining || 0) / 3600000) })}</span>
          ) : (
            <button type="button" className="btn-tiny" disabled={busy || (resources?.gold || 0) < (castleInvestment.costGold || 4000)}
              onClick={async () => {
                setBusy(true);
                try {
                  const data = await api('/api/castle/invest', { userId });
                  onUserUpdate(data.user);
                } catch (e) { onError?.(e); }
                setBusy(false);
              }}>
              {t('castle.treasury.invest')} {fmt(castleInvestment.costGold || 4000)}<ResourceIcon type="gold" size="xs" /> {t('castle.treasury.investSuffix', { pct: Math.round((castleInvestment.bonus || 0.0125) * 1000) / 10 })}
            </button>
          )}
        </div>
      )}
      <div className="castle-treasury-card__milestones">
        {treasury.milestones?.map((m) => (
          <div key={m.id} className={`castle-treasury-milestone ${m.claimed ? 'castle-treasury-milestone--claimed' : ''}`}>
            <span className="castle-treasury-milestone__pts">{t('castle.treasury.pts', { n: m.points })}</span>
            <span className="castle-treasury-milestone__reward">
              <ResourceRewardLine reward={m.reward} fmt={fmt} iconSize="xs" />
              {m.reward.heroDust ? t('castle.treasury.dust', { n: m.reward.heroDust }) : ''}
            </span>
            {m.claimable && (
              <button type="button" className="btn-tiny castle-treasury-milestone__claim" disabled={busy} onClick={() => claimMilestone(m.id)}>
                {t('common.claim')}
              </button>
            )}
            {m.claimed && <span className="castle-treasury-milestone__done">✓</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

export function CastleHubTab({
  onOpenRoom,
  onNavigate,
  onStartExpedition,
  onClaimExpedition,
  expedition,
  expeditionTimeLeft,
  castleLevel,
  resources,
  onCastleUpgrade,
  constructionQueue,
}) {
  const { t } = useI18n();
  const castleUpgradeCost = castleUpgradeCostDisplay(castleLevel);
  // Замок качается до 20 (backend MAX_CASTLE_LEVEL): нужен для гейтов зданий
  // (замок 10) и слотов витрины (замок 13). Раньше UI капил на 5 — гейты были
  // недостижимы. Каждый уровень даёт +1% защиты отряду (см. подпись ниже).
  const castleMaxed = (castleLevel || 1) >= 20;

  function openRoom(room) {
    if (room.navigate) {
      onNavigate(room.navigate);
      return;
    }
    onOpenRoom(room.key);
  }

  return (
    <div className="castle-hub-tab">
      <div className="castle-hub-tab__bg" aria-hidden />
      <Suspense fallback={null}>
        <LazyHomeHubAtmosphere className="home-hub-atmosphere--tab" />
      </Suspense>
      <div className="castle-hub-tab__overlay" aria-hidden />
      <div className="castle-hub-tab__content">
        <TabTitleRow titleImg={TAB_ICONS.castle} title={t('castle.title')} helpId="tabs.castle" />

        <div className="castle-level-card">
          <div className="castle-level-left">
            <span className="castle-level-icon-wrap">
              <NavIcon src={TAB_ICONS.castle} alt="" className="castle-level-icon-img" />
            </span>
            <div>
              <p className="castle-level-title">{t('castle.levelTitle', { n: castleLevel || 1 })}</p>
              <p className="castle-level-sub">{t('castle.levelSub')}</p>
              <p className="castle-level-bonus">🛡️ {t('castle.defenseBonus', { pct: Math.max(0, (castleLevel || 1) - 1) })}</p>
            </div>
          </div>
          {castleMaxed ? (
            <span className="cu-maxed">{t('common.max')}</span>
          ) : constructionQueue?.type === 'castle' ? null : (
            <button
              className="btn-tiny castle-level-upgrade-btn"
              disabled={!!constructionQueue || (resources.gold || 0) < castleUpgradeCost}
              onClick={onCastleUpgrade}
            >
              {t('castle.upgradeDot')} <ResourceIcon type="gold" size="xs" /> {fmt(castleUpgradeCost)}
            </button>
          )}
        </div>

        {expedition.active ? (
          <div className={`castle-expedition-bar ${expedition.ready ? 'ced-ready' : ''}`}>
            <span>{t('castle.expedition.title')}</span>
            {expedition.ready
              ? <button className="btn-tiny expedition-claim-btn" type="button" onClick={onClaimExpedition}>
                  <img src="/images/ui/hub/hub-claim-rewards.webp" alt="" />
                  {t('castle.expedition.claim')}
                </button>
              : <span className="ced-timer">⏱ {expeditionTimeLeft}</span>}
          </div>
        ) : (
          <button type="button" className="castle-expedition-start" onClick={onStartExpedition}>
            {t('castle.expedition.start')}
          </button>
        )}

        <div className="castle-rooms-grid">
          {CASTLE_ROOMS.map((room) => {
            const locked = (room.unlockCastleLevel || 1) > (castleLevel || 1);
            return (
            <button
              key={room.key}
              type="button"
              className={`castle-room-card ${locked ? 'castle-room-card--locked' : ''}`}
              onClick={() => !locked && openRoom(room)}
              disabled={locked}
            >
              <span className="castle-room-card__icon-wrap">
                <NavIcon src={room.img} alt="" className="castle-room-card__icon" />
              </span>
              <span className="castle-room-card__label">
                {locked ? t('castle.roomLocked', { label: room.labelKey ? t(room.labelKey) : room.label, n: room.unlockCastleLevel }) : (room.labelKey ? t(room.labelKey) : room.label)}
              </span>
            </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function AltarSummonButton({ count, resources, onSummon, busy }) {
  const { t } = useI18n();
  const costs = count === 10 ? SUMMON_COST.multi : SUMMON_COST.single;
  const cards = resources?.summonCards || 0;
  const crystals = resources?.crystals || 0;
  const useCards = cards >= costs.cards;
  const canAfford = useCards ? true : crystals >= costs.crystals;
  const label = count === 10 ? t('castle.altar.summonX10') : t('castle.altar.summon');
  const disabled = busy || !canAfford;
  const hint = disabled ? altarSummonDisabledReason({ busy, canAfford, count, t }) : null;

  return (
    <div className="altar-summon-btn-wrap">
      <GameButton
        type="button"
        className={`altar-summon-btn ${count === 10 ? 'altar-summon-btn--multi' : ''} ${!canAfford ? 'altar-summon-btn--disabled' : ''}`}
        disabled={disabled}
        loading={busy}
        debounceMs={600}
        onClick={() => onSummon(count)}
      >
        <span className="altar-summon-btn__label">{label}</span>
        <span className="altar-summon-btn__cost">
          {useCards ? (
            <>
              <img src={RES_ICON_PATHS.summonCards} alt="" className="altar-summon-btn__icon" />
              <span>{cards}/{costs.cards}</span>
            </>
          ) : (
            <>
              <ResourceIcon type="crystals" size="sm" className="altar-summon-btn__gem" />
              <span>{crystals}/{costs.crystals}</span>
            </>
          )}
        </span>
      </GameButton>
      <DisabledCtaHint reason={hint} />
    </div>
  );
}

export function AltarGoldSummonButton({ count, resources, onSummon, busy, goldSummonLeft, goldSummonCost }) {
  const { t } = useI18n();
  // Цена — с сервера (user.goldSummonCost из publicState, 1.8.2); фолбэк —
  // локальная константа gameUiShared на случай старого backend.
  const cost = count === 10
    ? (goldSummonCost?.multi || GOLD_SUMMON_COST.multi)
    : (goldSummonCost?.single || GOLD_SUMMON_COST.single);
  const gold = resources?.gold || 0;
  const canAfford = gold >= cost;
  // Дневной лимит золотого алтаря (backend GOLD_SUMMON_DAILY_LIMIT = 30):
  // ×10 недоступен, если призывов осталось меньше 10.
  const limitReached = goldSummonLeft != null && goldSummonLeft < count;
  const label = count === 10 ? t('castle.altar.summonX10') : t('castle.altar.summon');
  const disabled = busy || !canAfford || limitReached;
  const hint = disabled && !limitReached ? altarGoldSummonDisabledReason({ busy, canAfford, count, t }) : null;

  return (
    <div className="altar-summon-btn-wrap">
      <GameButton
        type="button"
        className={`altar-summon-btn altar-summon-btn--gold ${count === 10 ? 'altar-summon-btn--multi' : ''} ${!canAfford || limitReached ? 'altar-summon-btn--disabled' : ''}`}
        disabled={disabled}
        loading={busy}
        debounceMs={600}
        onClick={() => onSummon(count)}
      >
        <span className="altar-summon-btn__label">{label}</span>
        <span className="altar-summon-btn__cost">
          <NavIcon src={RES_ICON_PATHS.gold} alt="" className="altar-summon-btn__icon" />
          <span>{fmt(gold)}/{fmt(cost)}</span>
        </span>
      </GameButton>
      <DisabledCtaHint reason={hint} />
    </div>
  );
}

const ALTAR_BANNERS = ['crystal', 'gold'];

// 1.8.2: карта призыва за 200К🪙/48ч избыточна при цене призыва 200К🪙 — кнопка
// покупки скрыта. Пропы onBuyGoldCard/goldCardNextAt оставлены в сигнатуре для
// совместимости вызовов; backend-роут /api/summon/buy-card-gold продолжает
// работать (deprecated) для старых клиентов.
export function AltarPanel({ onSummon, onGoldSummon, onBuyGoldCard, onBack, lastPulls, onDismissPulls, resources, summonPity = 0, heroes = [], goldSummonLeft, goldSummonPity = 0, goldSummonPityMax, goldCardNextAt = 0, goldSummonCost }) {
  const { t } = useI18n();
  const [altarTab, setAltarTab] = useState('summon');
  const [summonBanner, setSummonBanner] = useState('crystal');
  const [busy, setBusy] = useState(false);
  const [summonError, setSummonError] = useState('');
  const touchStartX = useRef(null);
  const bannerIdx = ALTAR_BANNERS.indexOf(summonBanner);

  function goToBanner(idx) {
    if (idx < 0 || idx >= ALTAR_BANNERS.length) return;
    setSummonBanner(ALTAR_BANNERS[idx]);
  }
  function handleTouchStart(e) { touchStartX.current = e.touches[0].clientX; }
  function handleTouchEnd(e) {
    if (touchStartX.current == null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) < 40) return;
    goToBanner(dx < 0 ? bannerIdx + 1 : bannerIdx - 1);
  }
  const ownedTemplateIds = useMemo(() => new Set((heroes || []).map((h) => h.templateId)), [heroes]);
  const pityLeft = Math.max(0, SUMMON_PITY_MAX - (summonPity % SUMMON_PITY_MAX));
  const pityPct = Math.min(100, Math.round(((summonPity % SUMMON_PITY_MAX) / SUMMON_PITY_MAX) * 100));

  async function handleSummon(count) {
    setBusy(true);
    setSummonError('');
    try {
      await onSummon(count);
    } catch (e) {
      setSummonError(e?.message || t('castle.altar.summonErr'));
    } finally {
      setBusy(false);
    }
  }

  async function handleGoldSummon(count) {
    setBusy(true);
    setSummonError('');
    try {
      await onGoldSummon(count);
    } catch (e) {
      setSummonError(e?.message || t('castle.altar.summonErr'));
    } finally {
      setBusy(false);
    }
  }

  // pityMax приходит с backend (user.goldSummonPityMax); фолбэк — 40.
  const goldPityMax = goldSummonPityMax > 0 ? goldSummonPityMax : DEFAULT_GOLD_SUMMON_PITY_MAX;
  const goldPityPct = Math.min(100, Math.round((goldSummonPity / goldPityMax) * 100));

  if (lastPulls && lastPulls.length > 0) {
    return (
      <div className="altar-screen altar-screen--reveal" data-testid="altar-panel">
        <SummonReveal pulls={lastPulls} title={t('castle.altar.result')} onDone={onDismissPulls}
          onAgain={() => (summonBanner === 'gold' ? handleGoldSummon(lastPulls.length) : handleSummon(lastPulls.length))} />
      </div>
    );
  }

  return (
    <div className="altar-screen" data-testid="altar-panel">
      <div className="altar-screen__backdrop" aria-hidden="true">
        <TorchFlames preset="altar" />
      </div>

      <div className="altar-screen__content">
        <div className="altar-screen__header">
          <button type="button" className="altar-screen__back" onClick={onBack}>‹</button>
          <h2 className="altar-screen__title">{t('castle.altar.title')}</h2>
          <div className="altar-screen__wallet">
            <div className="altar-wallet-chip" title={t('castle.altar.cardsTitle')}>
              <img
                src={summonBanner === 'gold' ? RES_ICON_PATHS.summonCardsGold : RES_ICON_PATHS.summonCards}
                alt=""
              />
              <span>{resources?.summonCards || 0}</span>
            </div>
            <div className="altar-wallet-chip" title={t('castle.altar.crystalsTitle')}>
              <img src={RES_ICON_PATHS.crystals} alt="" onError={(e) => { e.target.outerHTML = '💎'; }} />
              <span>{resources?.crystals || 0}</span>
            </div>
          </div>
          <HelpButton helpId="tabs.altar" title={t('castle.altar.helpTitle')} className="help-btn--on-dark" />
        </div>

        <div className="altar-tabs altar-tabs--compact">
          <button type="button" className={`altar-tab-btn altar-tab-btn--img ${altarTab === 'summon' ? 'altar-tab-active' : ''}`}
            onClick={() => setAltarTab('summon')}>
            <NavIcon src={TAB_ICONS.altar} alt="" className="altar-tab-btn__icon" />
            <span>{t('castle.altar.tabSummon')}</span>
          </button>
          <button type="button" className={`altar-tab-btn altar-tab-btn--img ${altarTab === 'codex' ? 'altar-tab-active' : ''}`}
            onClick={() => setAltarTab('codex')}>
            <NavIcon src={uiAsset('/images/ui/heroes-codex-book.png')} alt="" className="altar-tab-btn__icon" />
            <span>{t('castle.altar.tabCodex')}</span>
          </button>
        </div>

        {altarTab === 'summon' ? (
          <div className="altar-banner" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
            <div className="altar-banner-pager">
              <button type="button" className="altar-banner-pager__arrow" disabled={bannerIdx === 0} onClick={() => goToBanner(bannerIdx - 1)} aria-label={t('castle.altar.prevBanner')}>‹</button>
              <div className="altar-banner-pager__title">
                <span>{summonBanner === 'gold' ? t('castle.altar.goldBanner') : t('castle.altar.crystalBanner')}</span>
                <div className="altar-banner-pager__dots">
                  {ALTAR_BANNERS.map((b, i) => (
                    <span key={b} className={`altar-banner-pager__dot ${i === bannerIdx ? 'altar-banner-pager__dot--active' : ''}`} />
                  ))}
                </div>
              </div>
              <button type="button" className="altar-banner-pager__arrow" disabled={bannerIdx === ALTAR_BANNERS.length - 1} onClick={() => goToBanner(bannerIdx + 1)} aria-label={t('castle.altar.nextBanner')}>›</button>
            </div>

            {summonBanner === 'crystal' ? (
              <>
                <div className="altar-portrait">
                  <div className="altar-portrait__frame">
                    <img src={ALTAR_CRYSTAL_PORTRAIT} alt={t('castle.altar.crystalPortraitAlt')} className="altar-portrait__img" draggable={false} />
                    <div className="altar-portrait__shine" aria-hidden="true" />
                  </div>
                </div>

                <div className="altar-pity">
                  <div className="altar-pity__bar">
                    <div className="altar-pity__fill" style={{ width: `${Math.max(pityPct, pityPct > 0 ? 3 : 0)}%` }} />
                    <span className="altar-pity__chest">🎁</span>
                  </div>
                  <span className="altar-pity__label">{summonPity % SUMMON_PITY_MAX}/{SUMMON_PITY_MAX}</span>
                </div>

                <div className="altar-guarantee">
                  <p className="altar-guarantee__main">
                    {pityLeft <= 1
                      ? t('castle.altar.pityGuaranteed')
                      : <>{t('castle.altar.pityAccruedA')} <b>{SUMMON_PITY_MAX}</b> {t('castle.altar.pityAccruedB')}</>}
                  </p>
                  {pityLeft > 1 && (
                    <p className="altar-guarantee__sub">
                      {t('castle.altar.pityLeft', { n: pityLeft, word: pityLeft < 5 ? t('castle.altar.pityWordFew') : t('castle.altar.pityWordMany') })}
                    </p>
                  )}
                </div>

                <SummonOddsTable />

                <div className="altar-summon-row">
                  <AltarSummonButton count={1} resources={resources} onSummon={handleSummon} busy={busy} />
                  <AltarSummonButton count={10} resources={resources} onSummon={handleSummon} busy={busy} />
                </div>
              </>
            ) : (
              <>
                <div className="altar-portrait altar-portrait--gold">
                  <div className="altar-portrait__frame altar-portrait__frame--gold">
                    <img src={ALTAR_GOLD_PORTRAIT} alt={t('castle.altar.goldPortraitAlt')} className="altar-portrait__img" draggable={false} />
                    <div className="altar-portrait__shine" aria-hidden="true" />
                  </div>
                </div>

                <div className="altar-pity">
                  <div className="altar-pity__bar">
                    <div className="altar-pity__fill" style={{ width: `${Math.max(goldPityPct, goldPityPct > 0 ? 3 : 0)}%` }} />
                    <span className="altar-pity__chest">🎁</span>
                  </div>
                  <span className="altar-pity__label">{goldSummonPity}/{goldPityMax}</span>
                </div>

                <div className="altar-guarantee">
                  <p className="altar-guarantee__main">
                    {t('castle.altar.goldMaxA')} <b>{t('castle.altar.goldMaxRarity')}</b>
                  </p>
                  <p className="altar-guarantee__sub">{t('castle.altar.goldEpicChance')}</p>
                  <p className="altar-guarantee__sub">{t('castle.altar.goldPityGuarantee', { n: goldPityMax })}</p>
                  {goldSummonLeft != null && (
                    <p className="altar-guarantee__sub">{t('castle.altar.goldLeftToday', { n: goldSummonLeft })}</p>
                  )}
                </div>

                <SummonOddsTable variant="gold" />

                <div className="altar-summon-row">
                  <AltarGoldSummonButton count={1} resources={resources} onSummon={handleGoldSummon} busy={busy} goldSummonLeft={goldSummonLeft} goldSummonCost={goldSummonCost} />
                  <AltarGoldSummonButton count={10} resources={resources} onSummon={handleGoldSummon} busy={busy} goldSummonLeft={goldSummonLeft} goldSummonCost={goldSummonCost} />
                </div>
              </>
            )}
            {summonError && <p className="forge-msg">{summonError}</p>}
          </div>
        ) : (
          <div className="altar-codex-wrap">
            <Suspense fallback={<p className="empty-text">{t('castle.altar.loadingCodex')}</p>}>
              <HeroCodex ownedTemplateIds={ownedTemplateIds} />
            </Suspense>
          </div>
        )}
      </div>
    </div>
  );
}

